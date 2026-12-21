// Publishes one Windows installer to GitHub Releases as the new Latest release.
// Adapted from the phoenix-pipeline-deploy skill to the AppUpdater contract (src/Utilities/AppUpdater.cs):
// - Feed: releases/latest, so drafts and pre-releases never reach installed apps.
// - Tag: the numeric APP_VERSION itself (3.14), compared as System.Version with missing parts = 0.
// - Asset: the first .exe of the release; the client checks its size and GitHub sha256 digest.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const env = process.env;
const interactive = Boolean(process.stdout.isTTY) && !env.CI && !env.NO_COLOR && env.TERM !== 'dumb' &&
    process.stdout.columns >= 56;
const rgb = (r, g, b) => (interactive ? `\x1b[38;2;${r};${g};${b}m` : '');
const gold = rgb(0xf8, 0xcc, 0x7a);
const muted = rgb(0x93, 0x99, 0xac);
const green = rgb(0x72, 0xd6, 0xad);
const red = rgb(0xff, 0x80, 0x7d);
const bold = interactive ? '\x1b[1m' : '';
const reset = interactive ? '\x1b[0m' : '';
const frames = [...'⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'];
const oneDecimal = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const twoDecimals = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Runs a native tool and returns its trimmed stdout; on failure the error carries stdout and stderr.
function tool(program, args) {
    return new Promise((resolve, reject) => {
        const child = spawn(program, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        const stdout = [];
        const all = [];
        child.stdout.on('data', chunk => {
            stdout.push(chunk);
            all.push(chunk);
        });
        child.stderr.on('data', chunk => all.push(chunk));
        child.once('error', reject);
        child.once('close', code => {
            if (code === 0) resolve(Buffer.concat(stdout).toString('utf8').trim());
            else reject(new Error(`${program} saiu com código ${code}:\n${Buffer.concat(all).toString('utf8').trim()}`));
        });
    });
}

// Same rule as AppUpdater.ParseVersion: "3.8", "v3.8.1" -> System.Version with missing parts = 0.
function parseAppVersion(text) {
    const value = String(text ?? '').trim().replace(/^[vV]+/, '');
    if (!/^\d+(\.\d+){1,3}$/.test(value)) return null;
    const parts = value.split('.').map(Number);
    if (parts.some(part => part > 0x7fffffff)) return null;
    while (parts.length < 4) parts.push(0);
    return parts;
}

function compareVersions(a, b) {
    for (let i = 0; i < 4; i++) {
        if (a[i] !== b[i]) return a[i] - b[i];
    }
    return 0;
}

// ProductVersion from the PE version resource (VS_VERSIONINFO > StringFileInfo > StringTable).
export function readProductVersion(data) {
    try {
        if (data.readUInt16LE(0) !== 0x5a4d) return null;
        const pe = data.readUInt32LE(0x3c);
        if (data.readUInt32LE(pe) !== 0x4550) return null;
        const sectionCount = data.readUInt16LE(pe + 6);
        const optionalHeader = pe + 24;
        const sections = optionalHeader + data.readUInt16LE(pe + 20);
        const directories = optionalHeader + (data.readUInt16LE(optionalHeader) === 0x20b ? 112 : 96);
        const toOffset = rva => {
            for (let i = 0; i < sectionCount; i++) {
                const section = sections + i * 40;
                const address = data.readUInt32LE(section + 12);
                const size = Math.max(data.readUInt32LE(section + 8), data.readUInt32LE(section + 16));
                if (rva >= address && rva < address + size) return rva - address + data.readUInt32LE(section + 20);
            }
            return null;
        };
        const resources = toOffset(data.readUInt32LE(directories + 2 * 8));
        if (resources === null) return null;
        // Entry offset for an id in a resource directory; the first entry when id is undefined.
        const entry = (directory, id) => {
            const count = data.readUInt16LE(directory + 12) + data.readUInt16LE(directory + 14);
            for (let i = 0; i < count; i++) {
                const item = directory + 16 + i * 8;
                if (id === undefined || data.readUInt32LE(item) === id) return data.readUInt32LE(item + 4);
            }
            return null;
        };
        const subdirectory = offset => (offset !== null && offset & 0x80000000 ? resources + (offset & 0x7fffffff) : null);
        const names = subdirectory(entry(resources, 16)); // RT_VERSION
        const languages = names === null ? null : subdirectory(entry(names, undefined));
        const leaf = languages === null ? null : entry(languages, undefined);
        if (leaf === null || leaf & 0x80000000) return null;
        const start = toOffset(data.readUInt32LE(resources + leaf));
        if (start === null) return null;
        const align = offset => start + ((offset - start + 3) & ~3);

        const readBlock = offset => {
            const length = data.readUInt16LE(offset);
            const valueLength = data.readUInt16LE(offset + 2);
            const isText = data.readUInt16LE(offset + 4) === 1;
            const end = offset + length;
            let keyEnd = offset + 6;
            while (data.readUInt16LE(keyEnd) !== 0) keyEnd += 2;
            const key = data.toString('utf16le', offset + 6, keyEnd);
            const valueStart = align(keyEnd + 2);
            const valueEnd = Math.min(end, valueStart + (isText ? valueLength * 2 : valueLength));
            const value = isText ? data.toString('utf16le', valueStart, valueEnd).split('\0')[0] : null;
            const children = [];
            for (let child = align(valueEnd); length && child < end;) {
                const block = readBlock(child);
                if (!block.length) break;
                children.push(block);
                child = align(child + block.length);
            }
            return { key, value, length, children };
        };
        const info = readBlock(start);
        for (const fileInfo of info.children.filter(block => block.key === 'StringFileInfo')) {
            for (const table of fileInfo.children) {
                const product = table.children.find(block => block.key === 'ProductVersion');
                if (product) return product.value;
            }
        }
        return null;
    } catch (error) {
        if (error instanceof RangeError) return null;
        throw error;
    }
}

export async function githubRelease({ appName, repository, version, asset, assetName, build, branch = 'main', dryRun = false }) {
    const started = performance.now();
    const count = dryRun ? 2 : 8;
    const tag = version;
    const ref = `refs/tags/${tag}`;
    const download = `https://github.com/${repository}/releases/download/${tag}/${assetName}`;
    let step = 0;
    let commit;
    let appVersion;
    let size;
    let digest;

    async function runStep(label, action) {
        step++;
        const stepStarted = performance.now();
        let ok = false;
        let spinner = null;
        const line = `${muted}${step}/${count}${reset}  ${label}`;
        if (interactive) {
            process.stdout.write(`  ${gold}${frames[0]}${reset}  ${line}`);
            let frame = 0;
            spinner = setInterval(() => process.stdout.write(`\r  ${gold}${frames[++frame % frames.length]}${reset}`), 85);
        } else {
            process.stdout.write(`  ${line}`);
        }
        try {
            const result = await action();
            ok = true;
            return result;
        } finally {
            clearInterval(spinner);
            const milliseconds = Math.floor(performance.now() - stepStarted);
            const elapsed = milliseconds < 1000 ? `${milliseconds} ms` : `${oneDecimal.format(milliseconds / 1000)} s`;
            if (interactive) {
                const mark = ok ? `${green}✓` : `${red}×`;
                const padding = ' '.repeat(Math.max(2, 32 - label.length));
                process.stdout.write(`\r  ${mark}${reset}  ${line}${padding}${muted}${elapsed}${reset}\n`);
            } else {
                process.stdout.write(` - ${ok ? 'OK' : 'FALHA'} (${elapsed})\n`);
            }
        }
    }

    async function assertReleaseCommit() {
        if ((await tool('git', ['branch', '--show-current'])) !== branch || (await tool('git', ['rev-parse', 'HEAD'])) !== commit) {
            throw new Error(`Publique a partir da ${branch}, sem trocar de commit durante o build.`);
        }
        if (await tool('git', ['status', '--porcelain', '--untracked-files=all'])) {
            throw new Error('Há alterações locais. Faça commit antes de publicar ou use make deploy-preview.');
        }
    }

    async function assertRemote() {
        const remote = (await tool('git', ['ls-remote', '--refs', 'origin', `refs/heads/${branch}`, ref])).split(/\r?\n/);
        if (!remote.includes(`${commit}\trefs/heads/${branch}`)) {
            throw new Error(`A ${branch} local difere de origin/${branch}. Sincronize os commits antes de publicar.`);
        }
        if ((await tool('git', ['tag', '--list', tag])) || remote.some(line => line.includes('\trefs/tags/'))) {
            throw new Error(`A tag ${tag} já existe. Use uma nova versão.`);
        }
        // A renamed origin can still redirect to the official repository. Never publish to a fork.
        const origin = await tool('git', ['remote', 'get-url', 'origin']);
        const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(origin);
        if (!match) throw new Error('O remoto origin precisa apontar para um repositório do github.com.');
        const info = JSON.parse(await tool('gh', ['repo', 'view', `github.com/${match[1]}`, '--json', 'nameWithOwner,latestRelease,viewerPermission']));
        if (info.nameWithOwner !== repository || !['WRITE', 'MAINTAIN', 'ADMIN'].includes(info.viewerPermission)) {
            throw new Error(`Confira o destino de origin e a permissão de escrita em ${repository}.`);
        }
        // Installed apps only update when the tag is above their version; an equal or lower tag would be ignored.
        const latest = info.latestRelease?.tagName;
        if (latest) {
            const latestVersion = parseAppVersion(latest);
            if (!latestVersion) throw new Error(`A tag da release Latest (${latest}) não é uma versão numérica.`);
            if (compareVersions(appVersion, latestVersion) <= 0) throw new Error(`A versão ${version} precisa superar a release Latest ${latest}.`);
        }
    }

    async function getVerifiedRelease(draft) {
        // Read Latest itself for the published release, not just a release that happens to share the tag.
        const query = ['release', 'view', '--repo', `github.com/${repository}`, '--json',
            'tagName,targetCommitish,isDraft,isPrerelease,assets,url,databaseId'];
        if (draft) query.push(tag);
        const release = JSON.parse(await tool('gh', query));
        if (release.tagName !== tag || release.targetCommitish !== commit || release.isDraft !== draft || release.isPrerelease) {
            throw new Error(`A release ${tag} não corresponde ao commit ou ao canal Latest.`);
        }
        // AppUpdater installs the first .exe asset, so the installer must be the only one.
        const installers = release.assets.filter(item => item.name.toLowerCase().endsWith('.exe'));
        const [installer] = installers;
        if (installers.length !== 1 || installer.name !== assetName || installer.state !== 'uploaded' ||
            installer.size !== size || installer.digest !== digest) {
            throw new Error(`O anexo ${assetName} no GitHub não corresponde ao instalador local. Confira também a versão do gh.`);
        }
        // GitHub can use a temporary untagged URL until the draft is published.
        if (!draft && installer.url !== download) throw new Error(`A URL do anexo publicado difere de ${download}.`);
        return release;
    }

    try {
        commit = await tool('git', ['rev-parse', 'HEAD']);
        appVersion = parseAppVersion(version);
        if (!/^[0-9]+(\.[0-9]+){1,3}$/.test(version) || !appVersion) {
            throw new Error(`A versão ${version} precisa ser numérica, como 3.14 ou 3.14.1.`);
        }
        if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*\.exe$/.test(assetName)) {
            throw new Error('Use um nome de anexo .exe que o GitHub preserve na URL.');
        }
        // Staging under build/ keeps the git-ignored build output untouched and the tree clean.
        const staged = join('build', 'release', tag, assetName);
        const create = ['release', 'create', tag, staged, '--repo', `github.com/${repository}`,
            '--target', commit, '--title', tag, '--generate-notes', '--draft'];
        const mode = dryRun ? 'Prévia' : 'Deploy';
        process.stdout.write(`\n  ${gold}╭─  ─╮  ${bold}${appName}${reset}  ${muted}/  ${mode} · Latest${reset}\n`);
        process.stdout.write(`  ${gold}  ✦     ${reset}${repository}\n`);
        process.stdout.write(`  ${gold}╰─  ─╯  ${tag}  ${muted}·  ${commit.slice(0, 7)}${reset}\n\n`);

        if (!dryRun) {
            await runStep('Verificar acesso e destino', async () => {
                await assertReleaseCommit();
                await tool('gh', ['auth', 'status', '--hostname', 'github.com', '--active']);
                await assertRemote();
            });
        }
        await runStep('Compilar e gerar instalador', () => tool(build[0], build.slice(1)));
        const data = await runStep('Conferir versão do instalador', async () => {
            const bytes = await readFile(asset);
            if (!bytes.length || readProductVersion(bytes)?.trim() !== version) {
                throw new Error(`O instalador ${asset} não está na versão ${version}.`);
            }
            await mkdir(dirname(staged), { recursive: true });
            await writeFile(staged, bytes);
            return bytes;
        });
        size = data.length;
        digest = `sha256:${createHash('sha256').update(data).digest('hex')}`;
        process.stdout.write(`       ${muted}${staged}  ·  ${twoDecimals.format(size / 1024 / 1024)} MiB\n       ${digest}${reset}\n`);

        let summary;
        if (dryRun) {
            const shown = create.map(arg => (/\s/.test(arg) ? `"${arg}"` : arg)).join(' ');
            process.stdout.write(`\n  ${muted}gh ${shown}\n  ${download}${reset}\n`);
            summary = 'Prévia concluída. Nada foi publicado.';
        } else {
            await runStep(`Conferir ${branch} e tag`, async () => {
                await assertReleaseCommit();
                await assertRemote();
            });
            const url = await runStep('Enviar rascunho ao GitHub', () => tool('gh', create));
            process.stdout.write(`       ${gold}${url}${reset}\n`);
            const draft = await runStep('Verificar anexo no GitHub', async () => {
                const release = await getVerifiedRelease(true);
                if (release.url !== url) throw new Error('O rascunho encontrado não é o que acabou de ser criado.');
                return release;
            });
            await runStep('Publicar e verificar Latest', async () => {
                // Uploads can outlast another release. Recheck before making this draft visible.
                await assertRemote();
                await tool('gh', ['api', '--hostname', 'github.com', '--method', 'PATCH',
                    `repos/${repository}/releases/${draft.databaseId}`, '-F', 'draft=false', '-f', 'make_latest=true', '--silent']);
                await getVerifiedRelease(false);
            });
            process.stdout.write(`       ${gold}${download}${reset}\n`);
            await runStep('Sincronizar tag local', async () => {
                await tool('git', ['fetch', '--no-tags', 'origin', `${ref}:${ref}`]);
                if ((await tool('git', ['rev-parse', `${ref}^{commit}`])) !== commit) {
                    throw new Error(`A tag ${tag} não aponta para o commit publicado.`);
                }
            });
            summary = `Release ${tag} publicada.`;
        }
        const duration = `${oneDecimal.format((performance.now() - started) / 1000)} s`;
        process.stdout.write(`\n  ${green}${bold}${summary}${reset}  ${muted}${duration}${reset}\n\n`);
        return 0;
    } catch (error) {
        process.stderr.write(`\n  ${red}Falha:${reset} ${error.message}\n`);
        return 1;
    }
}
