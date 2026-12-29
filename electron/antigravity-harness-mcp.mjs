// Advertise this turn's Harness tools to agy. The canvas executes calls after its permission checks.
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

const tools = JSON.parse(await readFile(process.argv[2], 'utf8'));
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method } = JSON.parse(line);
  if (id == null) continue;
  const reply = { jsonrpc: '2.0', id };
  if (method === 'initialize') {
    reply.result = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'atelier-harness', version: '1' } };
  } else if (method === 'tools/list') {
    reply.result = { tools };
  } else if (method === 'ping') {
    reply.result = {};
  } else {
    reply.error = { code: -32601, message: 'Tool execution is handled by Atelier Harness.' };
  }
  process.stdout.write(JSON.stringify(reply) + '\n');
}
