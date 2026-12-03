import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const RELEASE_DIR = join(ROOT, 'release');

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function collectFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function assertDistValid(name, distDir, cssDir, expectedVersion, disallowMaps) {
  const manifestPath = join(distDir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`${name}: missing ${manifestPath}. Run "npm run build" first.`);
  }

  const manifest = readJson(manifestPath);
  if (manifest.version !== expectedVersion) {
    throw new Error(
      `${name}: manifest version "${manifest.version}" does not match expected "${expectedVersion}".`,
    );
  }

  if (!existsSync(cssDir)) {
    throw new Error(`${name}: missing compiled assets directory ${cssDir}.`);
  }
  const cssFiles = readdirSync(cssDir).filter((f) => f.endsWith('.css'));
  if (cssFiles.length === 0) {
    throw new Error(`${name}: no compiled CSS file found in ${cssDir}.`);
  }
  const hasContent = cssFiles.some((f) => statSync(join(cssDir, f)).size > 0);
  if (!hasContent) {
    throw new Error(`${name}: compiled CSS in ${cssDir} is empty.`);
  }

  if (disallowMaps) {
    const mapFiles = collectFiles(distDir).filter((f) => f.endsWith('.map'));
    if (mapFiles.length > 0) {
      throw new Error(`${name}: unexpected sourcemap files in dist: ${mapFiles.join(', ')}`);
    }
  }
}

function createZip(distDir, outZipPath) {
  rmSync(outZipPath, { force: true });
  execFileSync('zip', ['-r', '-q', outZipPath, '.', '-x', '*.DS_Store', '*/.DS_Store'], { cwd: distDir });
  const sizeKb = (statSync(outZipPath).size / 1024).toFixed(1);
  console.log(`  -> ${outZipPath} (${sizeKb} KB)`);
}

function main() {
  const rootPkg = readJson(join(ROOT, 'package.json'));
  const version = rootPkg.version;

  const chromeDist = join(ROOT, 'chrome', 'dist');
  const safariDist = join(ROOT, 'safari', 'dist');

  assertDistValid('chromium', chromeDist, join(chromeDist, 'assets'), version, true);
  assertDistValid('safari', safariDist, join(safariDist, 'popup', 'assets'), version, false);

  mkdirSync(RELEASE_DIR, { recursive: true });

  console.log(`Packaging v${version}...`);
  createZip(chromeDist, join(RELEASE_DIR, `my-purchases-collector-chromium-${version}.zip`));
  createZip(safariDist, join(RELEASE_DIR, `my-purchases-collector-safari-${version}.zip`));
  console.log('Done.');
}

main();
