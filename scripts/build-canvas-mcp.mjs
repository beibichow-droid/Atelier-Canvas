import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
await build({ entryPoints: [fileURLToPath(new URL('./run-canvas-mcp.mjs', import.meta.url))],
  outfile: fileURLToPath(new URL('../src-tauri/resources/canvas-mcp/server.cjs', import.meta.url)),
  bundle: true, platform: 'node', format: 'cjs', target: 'node18', minify: true,
  // psd-ui-mcp.mjs 在 CJS 下改用 __dirname，import.meta 为空属预期。
  logOverride: { 'empty-import-meta': 'silent' } });
await build({ entryPoints: [fileURLToPath(new URL('./run-canvas-mcp-setup.mjs', import.meta.url))],
  outfile: fileURLToPath(new URL('../src-tauri/resources/canvas-mcp/setup.cjs', import.meta.url)),
  bundle: true, platform: 'node', format: 'cjs', target: 'node18', minify: true });
