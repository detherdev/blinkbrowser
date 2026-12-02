// Launches an isolated Chrome for Testing window with Citrus Browser preloaded and a persistent local profile
// so API keys, site quirks, and compiled skills survive restarts without touching your personal Chrome profile.
//
// Usage:
//   pnpm launch:citrus                  # launches dist/ (builds first if dist/ is missing)
//   pnpm launch:citrus -- --build       # rebuilds dist/ before launching
//   pnpm launch:citrus -- https://...   # opens a specific start URL
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { findChrome } from './find-chrome.mjs';

const root = resolve(import.meta.dirname, '..');
const distDir = join(root, 'dist');
const argv = process.argv.slice(2);
const forceBuild = argv.includes('--build');
const noBuild = argv.includes('--no-build');
const startUrl = argv.find(a => !a.startsWith('--'));

if ((!existsSync(join(distDir, 'manifest.json')) && !noBuild) || forceBuild) {
  console.log('Building Citrus Browser extension into dist/...');
  execFileSync('corepack', ['pnpm', 'run', 'build'], { cwd: root, stdio: 'inherit' });
}

const profileDir = process.env.CITRUS_PROFILE_DIR || join(homedir(), '.citrus-dev-profile');
mkdirSync(profileDir, { recursive: true });

const chromeBin = findChrome();
const args = [
  `--user-data-dir=${profileDir}`,
  `--load-extension=${distDir}`,
  '--use-mock-keychain',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-search-engine-choice-screen',
  ...(startUrl ? [startUrl] : []),
];

console.log(`Launching Citrus Browser...`);
console.log(`  Chrome:    ${chromeBin}`);
console.log(`  Extension: ${distDir}`);
console.log(`  Profile:   ${profileDir}`);
console.log(`  Shortcut:  Alt+Shift+C (or click the Citrus icon in the toolbar)`);

const child = spawn(chromeBin, args, { detached: true, stdio: 'ignore' });
child.unref();
