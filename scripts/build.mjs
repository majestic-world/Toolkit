// Publishes L2 Toolkit as a Native AOT app and optionally packages its installer.
//   windows: dotnet publish win-<arch>; --installer runs Inno Setup (packaging/windows/Setup.iss).
//   macos:   dotnet publish osx-<arch>, assembles and ad-hoc signs "L2 Toolkit.app";
//            --installer creates the .dmg with create-dmg.
//   linux:   dotnet publish linux-<arch>.
// Native AOT cannot cross-compile between operating systems, so each platform must be built
// on its own OS. Output goes to build/<configuration>/<rid>/publish/, tool logs to build/logs/<rid>/.
//
// node scripts/build.mjs [--platform windows|macos|linux] [--architecture x64|arm64]
//                        [--configuration Release|Debug] [--installer]
import { accessSync, chmodSync, constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { machine } from 'node:os';
import { basename, delimiter, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readAppVersion } from './app-version.mjs';
import {
    closeBuildConsole, completeBuildConsole, completeBuildStep, formatCount, initializeBuildConsole, invokeBuildTool,
    readBuildLog, skipBuildStep, startBuildStep, stopBuildStep, writeBuildNote,
} from './build-console.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const appName = 'L2 Toolkit';
const project = join(root, 'src/L2Toolkit.csproj');
const assets = join(root, 'src/Assets');
const publishProperties = [
    '-p:PublishAot=true',
    '-p:OptimizationPreference=Speed',
    '-p:StackTraceSupport=false',
    '-p:InvariantGlobalization=true',
];

// Case-insensitive choice, returned in its canonical spelling.
function choose(name, value, allowed) {
    const match = allowed.find(item => item.toLowerCase() === String(value).toLowerCase());
    if (!match) throw new Error(`--${name} must be one of: ${allowed.join(', ')} (got "${value}").`);
    return match;
}

function parseOptions() {
    const hostArchitecture = { x86_64: 'x64', amd64: 'x64', arm64: 'arm64', aarch64: 'arm64' }[machine().toLowerCase()] ?? machine();
    const { values } = parseArgs({
        options: {
            platform: { type: 'string', default: 'windows' },
            architecture: { type: 'string', default: hostArchitecture },
            configuration: { type: 'string', default: 'Release' },
            installer: { type: 'boolean', default: false },
        },
    });
    return {
        platform: choose('platform', values.platform, ['windows', 'macos', 'linux']),
        architecture: choose('architecture', values.architecture, ['x64', 'arm64']),
        configuration: choose('configuration', values.configuration, ['Release', 'Debug']),
        installer: values.installer,
    };
}

function findOnPath(name) {
    const extensions = process.platform === 'win32' ? ['', ...(process.env.PATHEXT ?? '.EXE').split(';')] : [''];
    for (const directory of (process.env.PATH ?? '').split(delimiter)) {
        if (!directory) continue;
        for (const extension of extensions) {
            const candidate = join(directory, name + extension);
            try {
                accessSync(candidate, constants.X_OK);
                if (statSync(candidate).isFile()) return candidate;
            } catch {
                // Not in this directory.
            }
        }
    }
    return null;
}

function findInnoSetupCompiler() {
    const command = findOnPath('ISCC.exe');
    if (command) return command;
    const candidates = [
        process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs/Inno Setup 6/ISCC.exe'),
        process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Inno Setup 6/ISCC.exe'),
        process.env.ProgramFiles && join(process.env.ProgramFiles, 'Inno Setup 6/ISCC.exe'),
    ];
    return candidates.find(candidate => candidate && existsSync(candidate)) ?? null;
}

// Returns the log that holds the diagnostic: stderr when the tool wrote there.
function diagnosticLog(log) {
    const errorLog = `${log}.stderr`;
    return existsSync(errorLog) && statSync(errorLog).size > 0 ? errorLog : log;
}

const fileSize = path => `${(statSync(path).size / 1024 / 1024).toFixed(1)} MB`;

let options;
try {
    options = parseOptions();
} catch (error) {
    process.stderr.write(`  ${error.message}\n`);
    process.exit(1);
}
const { platform, architecture, configuration, installer } = options;
const rid = `${{ windows: 'win', macos: 'osx', linux: 'linux' }[platform]}-${architecture}`;
const publishDir = join(root, `build/${configuration}/${rid}/publish`);
const logs = join(root, `build/logs/${rid}`);

// English tool output keeps log parsing independent of the machine's locale.
process.env.DOTNET_CLI_UI_LANGUAGE = 'en';
process.env.DOTNET_NOLOGO = '1';
process.env.DOTNET_CLI_TELEMETRY_OPTOUT = '1';

let exitCode = 0;
try {
    const platformTitle = { windows: 'Windows', macos: 'macOS', linux: 'Linux' }[platform];
    const version = readAppVersion(root);
    initializeBuildConsole(`${appName} ${version} Build - ${configuration}|${rid}${installer ? ' + installer' : ''}`, root);
    mkdirSync(logs, { recursive: true });
    for (const entry of readdirSync(logs, { withFileTypes: true })) {
        if (entry.isFile()) rmSync(join(logs, entry.name));
    }

    // ── Toolchain ─────────────────────────────────────────────────────────
    startBuildStep('Checking toolchain');
    const hostPlatform = { windows: 'win32', macos: 'darwin', linux: 'linux' }[platform];
    if (process.platform !== hostPlatform) {
        stopBuildStep(`Native AOT for ${platformTitle} must be built on ${platformTitle}`, '', '');
        throw new Error(`Run this build on ${platformTitle}; Native AOT does not cross-compile between operating systems.`);
    }
    if (installer && platform === 'linux') {
        stopBuildStep('no Linux installer is defined', '', '');
        throw new Error('The --installer switch supports windows (Inno Setup) and macos (.dmg).');
    }
    if (installer && platform === 'windows' && (configuration !== 'Release' || architecture !== 'x64')) {
        stopBuildStep('Setup.iss packages Release|win-x64 only', '', '');
        throw new Error('The Windows installer requires --configuration Release and --architecture x64.');
    }

    const dotnet = findOnPath('dotnet');
    if (!dotnet) {
        stopBuildStep('dotnet not found', '', '');
        throw new Error('Install the .NET 10 SDK and make sure dotnet is on PATH.');
    }
    let log = join(logs, 'toolchain.log');
    if ((await invokeBuildTool(dotnet, ['--version'], log, root)) !== 0) {
        stopBuildStep('dotnet --version failed', diagnosticLog(log), '.');
        throw new Error(`dotnet --version failed. See ${log}`);
    }
    const tools = [`dotnet ${readBuildLog(log).find(line => line)}`];

    let iscc = null;
    if (platform === 'windows' && installer) {
        iscc = findInnoSetupCompiler();
        if (!iscc) {
            stopBuildStep('Inno Setup 6 not found', '', '');
            throw new Error('Install Inno Setup 6 or put ISCC.exe on PATH.');
        }
        tools.push('Inno Setup 6');
    }
    if (platform === 'macos') {
        const required = installer ? ['codesign', 'create-dmg'] : ['codesign'];
        for (const tool of required) {
            if (!findOnPath(tool)) {
                stopBuildStep(`${tool} not found`, '', '');
                throw new Error(`Install ${tool} (create-dmg: brew install create-dmg; codesign: Xcode Command Line Tools).`);
            }
        }
        tools.push(...required);
    }
    completeBuildStep(tools.join(', '));

    // ── Restore ──────────────────────────────────────────────────────────
    startBuildStep('Restoring packages');
    log = join(logs, 'restore.log');
    if ((await invokeBuildTool(dotnet, ['restore', project, '-r', rid, '-tl:off', '-v:minimal', ...publishProperties], log, root, rid)) !== 0) {
        stopBuildStep('failed', diagnosticLog(log), ': error |error NU\\d+');
        throw new Error(`dotnet restore failed. See ${log}`);
    }
    const upToDate = readBuildLog(log).some(line => line.includes('All projects are up-to-date for restore'));
    completeBuildStep(upToDate ? 'up to date' : 'restored');

    // ── Publish ──────────────────────────────────────────────────────────
    startBuildStep('Publishing Native AOT');
    log = join(logs, 'publish.log');
    const publishArgs = ['publish', project, '-c', configuration, '-r', rid, '--no-restore', '-tl:off', '-v:minimal', ...publishProperties];
    if ((await invokeBuildTool(dotnet, publishArgs, log, root, rid)) !== 0) {
        stopBuildStep('failed', diagnosticLog(log), ': error ');
        throw new Error(`dotnet publish failed. See ${log}`);
    }
    const executable = join(publishDir, platform === 'windows' ? `${appName}.exe` : appName);
    const warnings = new Set(readBuildLog(log)
        .filter(line => /: warning /i.test(line))
        .map(line => line.trim().replace(/\s+\[[^\]]+\]$/, ''))).size;
    let detail = `${basename(executable)} ${fileSize(executable)}`;
    if (warnings) detail += `, ${formatCount(warnings, 'warning', 'warnings')}`;
    completeBuildStep(detail);
    let artifact = publishDir;

    // ── Platform packaging ───────────────────────────────────────────────
    if (platform === 'windows') {
        if (!installer) {
            skipBuildStep('Creating installer', 'not requested (make dist)');
        } else {
            startBuildStep('Creating installer');
            log = join(logs, 'installer.log');
            if ((await invokeBuildTool(iscc, [`/DMyAppVersion=${version}`, join(root, 'packaging/windows/Setup.iss')], log, root, 'Inno Setup')) !== 0) {
                stopBuildStep('failed', diagnosticLog(log), 'Error|error');
                throw new Error(`Inno Setup failed. See ${log}`);
            }
            artifact = join(root, `Setup/${appName} Installer.exe`);
            completeBuildStep(`${basename(artifact)} ${fileSize(artifact)}`);
        }
    } else if (platform === 'macos') {
        const bundle = join(publishDir, `${appName}.app`);
        startBuildStep('Assembling app bundle');
        rmSync(bundle, { recursive: true, force: true });
        const macosDir = join(bundle, 'Contents/MacOS');
        const resourcesDir = join(bundle, 'Contents/Resources');
        mkdirSync(macosDir, { recursive: true });
        mkdirSync(resourcesDir, { recursive: true });
        // Publish output: AOT binary plus native .dylib files; earlier installers stay out.
        const files = readdirSync(publishDir, { withFileTypes: true }).filter(entry => entry.isFile() && extname(entry.name) !== '.dmg');
        for (const file of files) copyFileSync(join(publishDir, file.name), join(macosDir, file.name));
        chmodSync(join(macosDir, appName), 0o755);
        // Info.plist versions follow APP_VERSION in the bundle copy.
        const plist = readFileSync(join(root, 'packaging/macos/Info.plist'), 'utf8')
            .replace(/(<key>CFBundle(?:ShortVersionString|Version)<\/key>\s*<string>)[^<]*/g, (_, head) => head + version);
        writeFileSync(join(bundle, 'Contents/Info.plist'), plist);
        copyFileSync(join(assets, 'favicon.icns'), join(resourcesDir, 'favicon.icns'));
        completeBuildStep(formatCount(files.length, 'file', 'files'));

        startBuildStep('Signing bundle (ad-hoc)');
        log = join(logs, 'codesign.log');
        if ((await invokeBuildTool('codesign', ['--deep', '--force', '--sign', '-', bundle], log, root)) !== 0) {
            stopBuildStep('failed', diagnosticLog(log), '.');
            throw new Error(`codesign failed. See ${log}`);
        }
        completeBuildStep('ad-hoc');
        artifact = bundle;

        if (!installer) {
            skipBuildStep('Creating installer', 'not requested (--installer)');
        } else {
            startBuildStep('Creating installer');
            const dmg = join(publishDir, `${appName}.dmg`);
            rmSync(dmg, { force: true });
            log = join(logs, 'installer.log');
            const dmgArgs = [
                '--volname', appName,
                '--volicon', join(assets, 'favicon.icns'),
                '--window-pos', '200', '120',
                '--window-size', '560', '400',
                '--icon-size', '128',
                '--icon', `${appName}.app`, '140', '200',
                '--hide-extension', `${appName}.app`,
                '--app-drop-link', '420', '200',
                dmg, bundle,
            ];
            if ((await invokeBuildTool('create-dmg', dmgArgs, log, root, 'create-dmg')) !== 0) {
                stopBuildStep('failed', diagnosticLog(log), '.');
                throw new Error(`create-dmg failed. See ${log}`);
            }
            artifact = dmg;
            completeBuildStep(`${basename(dmg)} ${fileSize(dmg)}`);
        }
    }

    writeBuildNote(`Output: ${artifact}`);
    completeBuildConsole(`${appName} built for ${rid}`, logs);
} catch (error) {
    stopBuildStep('', '', '');
    process.stderr.write(`  ${error.message}\n`);
    exitCode = 1;
} finally {
    closeBuildConsole();
}
process.exitCode = exitCode;
