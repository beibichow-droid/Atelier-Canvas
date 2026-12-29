import { spawnSync } from 'node:child_process';
import { cp, copyFile, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'third_party/procedural-terrains');
const target = path.join(root, 'public/tools/procedural-terrains');
const upstream = JSON.parse(await readFile(path.join(source, 'ATELIER-UPSTREAM.json'), 'utf8'));
await readFile(path.join(target, 'textures/terrain/pbr/catalog.json'));
// The checked-in studio is isolated from the canvas dependencies, including Three.js.
const built = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--config', 'atelier.vite.config.js'], { cwd: source, stdio: 'inherit', windowsHide: true });
if (built.status !== 0) process.exit(built.status || 1);
await mkdir(target, { recursive: true });
await rm(path.join(target, 'assets'), { recursive: true, force: true });
await cp(path.join(source, 'dist/assets'), path.join(target, 'assets'), { recursive: true, force: true });
await copyFile(path.join(source, 'dist/index.html'), path.join(target, 'index.html'));
await copyFile(path.join(source, 'LICENSE'), path.join(target, 'LICENSE.txt'));
await writeFile(path.join(target, 'upstream.json'), JSON.stringify(upstream, null, 2));
const assets = await readdir(path.join(target, 'assets'));
console.log(`Packaged Procedural Terrains ${upstream.version}: ${assets.length} local bundles; ${upstream.commit}`);
