/**
 * 生产环境 Tauri 打包（跳过 NSIS/DMG 安装包，输出可直接运行的可执行文件与旁挂运行资源）。
 * 用法：npm run tauri:build:prod -> src-tauri/target/release/app(.exe)
 */
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync, writeFileSync, existsSync, cpSync, copyFileSync, mkdirSync } from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const cargoTargetDir = join(rootDir, 'src-tauri', 'target');

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';

const viteEnv = {
  ...process.env,
  CARGO_TARGET_DIR: cargoTargetDir,
};

const releaseDir = isMac
  ? join(cargoTargetDir, 'universal-apple-darwin', 'release')
  : join(cargoTargetDir, 'release');
const exeName = isWin ? 'app.exe' : 'app';
const builtAppPath = join(releaseDir, exeName);

console.log('[tauri-build-prod] Building Atelier desktop release');
console.log(`[tauri-build-prod] Output: ${releaseDir} (binary only, skip installer)`);

if (isWin) {
  const washManifest = JSON.parse(readFileSync(join(rootDir, 'src-tauri/resources/image-wash/manifest.json'), 'utf8'));
  if (washManifest.url) execSync('node scripts/configure-image-wash-download.mjs --check', { stdio: 'inherit', cwd: rootDir });
  else console.log('[image-wash] 本地模型目录模式：用户可在质感增强中选择已解压的模型文件夹。');
}

console.log('Building frontend (vite production)...');
execSync('vite build --config vite.config.production.ts', {
  stdio: 'inherit',
  cwd: rootDir,
  env: viteEnv,
});

try {
  const distIndexPath = join(rootDir, 'dist', 'index.html');
  let html = readFileSync(distIndexPath, 'utf8');
  html = html.replace(/\s+crossorigin(?:="[^"]*")?/g, '');
  writeFileSync(distIndexPath, html, 'utf8');
  console.log('[tauri-build-prod] Removed crossorigin attributes from dist/index.html');
} catch (e) {
  console.warn('[tauri-build-prod] Failed to patch dist/index.html:', e);
}

const tauriArgs = isMac
  ? ['build', '--target', 'universal-apple-darwin', '--no-bundle']
  : ['build', '--no-bundle'];

console.log(
  isMac
    ? 'Building Tauri binary (universal macOS, no installer)...'
    : `Building Tauri binary... (${tauriArgs.join(' ')})`
);

execSync(`npx tauri ${tauriArgs.join(' ')}`, {
  stdio: 'inherit',
  cwd: rootDir,
  env: viteEnv,
});

if (!existsSync(builtAppPath)) {
  throw new Error(`[tauri-build-prod] Expected binary not found: ${builtAppPath}`);
}

// --no-bundle does not copy bundle.resources. Keep the portable runtime beside the EXE.
const config = JSON.parse(readFileSync(join(rootDir, 'src-tauri/tauri.conf.json'), 'utf8'));
for (const [source, destination] of Object.entries(config.bundle.resources)) {
  const target = join(releaseDir, destination);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(join(rootDir, 'src-tauri', source), target, { recursive: true, force: true });
}
if (isWin) {
  copyFileSync(process.execPath, join(releaseDir, 'node.exe'));
  const targetLicense = join(releaseDir, 'node-LICENSE.txt');
  const license = await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`);
  if (!license.ok) throw new Error(`Node license download failed: HTTP ${license.status}`);
  writeFileSync(targetLicense, await license.text());
}
console.log('[tauri-build-prod] Portable resources updated (electron, node_modules, cli, Node runtime).');
console.log('[tauri-build-prod] App ready:');
console.log(`  ${builtAppPath}`);
