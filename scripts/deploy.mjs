// make deploy / make deploy-preview: builds the installer with make dist and publishes it as the Latest release.
// node scripts/deploy.mjs [--dry-run] [--make <make executable>]
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readAppVersion } from './app-version.mjs';
import { githubRelease } from './github-release.mjs';

let version;
let values;
try {
    ({ values } = parseArgs({
        options: {
            'dry-run': { type: 'boolean', default: false },
            make: { type: 'string', default: 'make' },
        },
    }));
    process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
    version = readAppVersion(process.cwd());
} catch (error) {
    process.stderr.write(`  ${error.message}\n`);
    process.exit(1);
}

// Installed apps read releases/latest and install its first .exe asset (src/Utilities/AppUpdater.cs).
// Releases up to 3.13 published the installer as L2.Toolkit.Installer.exe (GitHub turns spaces into dots); keep that name.
process.exitCode = await githubRelease({
    appName: 'L2 Toolkit',
    repository: 'majestic-world/Toolkit',
    branch: 'main',
    version,
    asset: 'Setup/L2 Toolkit Installer.exe',
    assetName: 'L2.Toolkit.Installer.exe',
    build: [values.make, '-s', '--no-print-directory', 'dist'],
    dryRun: values['dry-run'],
});
