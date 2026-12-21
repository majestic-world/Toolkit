// Console output for scripts/build.mjs: one line per finished step, a spinner with the
// live status of the running tool, and an error excerpt with the log path on failure.
// Tool output always goes to log files. When stdout is not a terminal (IDE, CI, another
// script capturing output) the same steps print as plain lines.
import { spawn } from 'node:child_process';
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, rmSync, statSync } from 'node:fs';
import { sep } from 'node:path';

const out = process.stdout;
const interactive = Boolean(out.isTTY);
const unicode = interactive && Boolean(process.env.WT_SESSION || process.env.TERM_PROGRAM);
const glyphs = unicode
    ? { frames: [...'⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'], ok: '✔', fail: '✖', skip: '·', ellipsis: '…' }
    : { frames: ['|', '/', '-', '\\'], ok: '+', fail: 'x', skip: '-', ellipsis: '~' };
const paint = code => (interactive ? text => `\x1b[${code}m${text}\x1b[0m` : text => text);
const cyan = paint(36);
const green = paint(32);
const red = paint(31);
const gray = paint(37);
const darkGray = paint(90);
const hideCursor = '\x1b[?25l';
const showCursor = '\x1b[?25h';

let state = null;

export function initializeBuildConsole(title, root) {
    state = { started: performance.now(), step: null, stepStarted: 0, root };
    if (interactive) {
        process.once('SIGINT', () => {
            out.write(showCursor);
            process.exit(130);
        });
    }
    out.write(`\n  ${cyan(title)}\n\n`);
}

export function closeBuildConsole() {
    if (state && interactive) out.write(showCursor);
}

// Elapsed time as "850ms", "12.4s" or "1m 05s".
export function formatDuration(milliseconds) {
    const seconds = milliseconds / 1000;
    if (seconds < 1) return `${Math.round(milliseconds)}ms`;
    if (seconds < 60) return `${seconds.toFixed(1)}s`;
    return `${Math.floor(seconds / 60)}m ${String(Math.floor(seconds % 60)).padStart(2, '0')}s`;
}

function clearSpinnerLine() {
    if (!interactive) return;
    out.write(`\r${' '.repeat(Math.max(1, (out.columns ?? 80) - 1))}\r`);
}

// Interactive output shows the running step until its result line replaces it;
// plain output prints only the result line.
export function startBuildStep(title) {
    state.step = title;
    state.stepStarted = performance.now();
    if (interactive) out.write(cyan(`  ${glyphs.frames[0]} ${title}`));
}

function writeStepResult(mark, color, detail) {
    clearSpinnerLine();
    const elapsed = formatDuration(performance.now() - state.stepStarted);
    out.write(`${color(`  ${mark} `)}${state.step.padEnd(34)}${detail ? gray(`${detail}  `) : ''}${darkGray(elapsed)}\n`);
    state.step = null;
}

export function completeBuildStep(detail) {
    writeStepResult(glyphs.ok, green, detail);
}

export function skipBuildStep(title, reason) {
    startBuildStep(title);
    clearSpinnerLine();
    out.write(darkGray(`  ${glyphs.skip} ${title.padEnd(34)}${reason}`) + '\n');
    state.step = null;
}

// Marks the running step as failed and shows the matching lines of its log, without
// MSBuild's trailing [project]. The terminal gets paths relative to the repository
// root; plain output keeps them absolute so an IDE can open the file.
export function stopBuildStep(detail, log, errorPattern) {
    if (!state?.step) return;
    writeStepResult(glyphs.fail, red, detail);
    if (!log || !existsSync(log)) return;
    const pattern = new RegExp(errorPattern, 'i');
    const prefix = interactive && state.root ? state.root.replace(/[\\/]+$/, '') + sep : null;
    const lines = new Set();
    for (const raw of readBuildLog(log)) {
        if (!pattern.test(raw)) continue;
        let line = raw.trim().replace(/\s+\[[^\]]+\]$/, '');
        if (prefix && line.toLowerCase().startsWith(prefix.toLowerCase())) line = line.slice(prefix.length);
        lines.add(line);
        if (lines.size === 15) break;
    }
    for (const line of lines) out.write(red(`      ${line}`) + '\n');
    out.write(darkGray(`      Log: ${log}`) + '\n');
}

// "1 warning", "2 warnings".
export function formatCount(count, singular, plural) {
    return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
}

export function writeBuildNote(text) {
    clearSpinnerLine();
    out.write(darkGray(`    ${text}`) + '\n');
}

export function completeBuildConsole(summary, logDirectory) {
    out.write(`\n${green(`  ${glyphs.ok} ${summary} `)}${darkGray(`in ${formatDuration(performance.now() - state.started)}`)}\n`);
    if (logDirectory) out.write(darkGray(`    Logs: ${logDirectory}`) + '\n');
    out.write('\n');
}

// Tool logs are UTF-8 or the ANSI code page (Inno Setup).
function decode(bytes) {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder('windows-1252').decode(bytes);
    }
}

export function readBuildLog(path) {
    return decode(readFileSync(path)).split(/\r?\n/);
}

const leaf = path => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop();

// What the tool is doing now, from the tail of its growing log: the MSBuild output
// of dotnet restore/publish ("Project -> file", ILC native code generation) or the
// file Inno Setup is compressing.
function getLogStatus(path) {
    if (!existsSync(path)) return '';
    const fd = openSync(path, 'r');
    let bytes;
    try {
        const size = fstatSync(fd).size;
        bytes = Buffer.alloc(Math.min(8192, size));
        readSync(fd, bytes, 0, bytes.length, size - bytes.length);
    } finally {
        closeSync(fd);
    }
    const lines = decode(bytes).split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i].trim();
        let match;
        if ((match = /^([\w.-]+) -> (.+)$/i.exec(line))) return `${match[1]} -> ${leaf(match[2])}`;
        if (/^Generating native code/i.test(line)) return 'generating native code';
        if ((match = /^Restored (.+?)( \(in .+\))?\.?$/i.exec(line))) return `restored ${leaf(match[1])}`;
        if (/^Determining projects to restore/i.test(line)) return 'resolving packages';
        if ((match = /^Compressing: (.+)$/i.exec(line))) return `compressing ${leaf(match[1])}`;
        if ((match = /^(Compiling|Reading|Preprocessing|Parsing) .+/i.exec(line))) return match[0];
    }
    return '';
}

function renderSpinner(frame, status, label) {
    const glyph = glyphs.frames[frame % glyphs.frames.length];
    const elapsed = formatDuration(performance.now() - state.stepStarted);
    const width = Math.max(20, (out.columns ?? 80) - 1);
    const head = `  ${glyph} ${state.step}${label ? `  ${label}` : ''}`;
    const room = width - head.length - elapsed.length - 4;
    let tail = '';
    if (room > 8 && status) tail = status.length > room ? status.slice(0, room - 1) + glyphs.ellipsis : status;
    const middle = `  ${tail}`.padEnd(Math.max(0, width - head.length - elapsed.length));
    out.write(`\r${cyan(head)}${darkGray(middle)}${darkGray(elapsed)}`);
}

// Runs a tool with stdout in log (stderr in log.stderr, removed when empty) and a spinner
// showing its latest log line. Resolves to the exit code. Standard input is empty, so
// console prompts take their default.
export function invokeBuildTool(file, args, log, workingDirectory, label = '') {
    const errorLog = `${log}.stderr`;
    const stdout = openSync(log, 'w');
    const stderr = openSync(errorLog, 'w');
    return new Promise((resolve, reject) => {
        let timer = null;
        let settled = false;
        const finish = (error, code) => {
            if (settled) return;
            settled = true;
            clearInterval(timer);
            if (interactive) out.write(showCursor);
            closeSync(stdout);
            closeSync(stderr);
            if (statSync(errorLog).size === 0) rmSync(errorLog);
            if (error) reject(error);
            else resolve(code ?? 1);
        };
        const child = spawn(file, args, { cwd: workingDirectory, stdio: ['ignore', stdout, stderr], windowsHide: true });
        child.once('error', error => finish(error));
        child.once('close', code => finish(null, code));
        if (interactive) {
            out.write(hideCursor);
            let frame = 0;
            let status = '';
            timer = setInterval(() => {
                if (frame % 3 === 0) status = getLogStatus(log);
                renderSpinner(frame++, status, label);
            }, 100);
        }
    });
}
