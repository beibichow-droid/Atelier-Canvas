import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(rootDir);
// Run the installed CLI in this process so Windows does not need an npx/cmd wrapper tree.
await import('@tauri-apps/cli/tauri.js');
