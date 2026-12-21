import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// APP_VERSION from .env is the only version source; L2Toolkit.csproj reads the same value for the assembly version.
export function readAppVersion(root) {
    const file = join(root, '.env');
    if (!existsSync(file)) throw new Error(`Missing ${file} with APP_VERSION=<major.minor.patch>.`);
    const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const match = /^APP_VERSION=([0-9]+(?:\.[0-9]+){1,3})[ \t]*\r?$/m.exec(text);
    if (!match) throw new Error(`APP_VERSION in ${file} must look like 3.8.0.`);
    return match[1];
}
