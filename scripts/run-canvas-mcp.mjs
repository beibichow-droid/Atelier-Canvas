import { runCanvasMcp } from './canvas-mcp.mjs';
import { runCanvasCommand } from './canvas-command.mjs';
(process.argv[2] === '--client-config' ? runCanvasCommand(process.argv.slice(3)) : runCanvasMcp())
  .catch(error => { console.error(error.message); process.exitCode = 1; });
