import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { configureCanvasMcp } from './canvas-mcp-setup.mjs';

test('Grok Bot local commands use the real MCP tools without exposing credentials or changing Grok settings', async t => {
  const home = await mkdtemp(path.join(tmpdir(), "atelier-grok-中文 O'Brien-"));
  const cleanup = async folder => {
    assert.ok(path.resolve(folder).startsWith(path.resolve(tmpdir()) + path.sep));
    await rm(folder, { recursive: true, force: true });
  };
  t.after(() => cleanup(home));
  const token = 'private"grok\\token', calls = [];
  let readonly = false, failWithToken = false;
  const server = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, `Bearer ${token}`);
    let body = ''; for await (const chunk of req) body += chunk;
    const request = JSON.parse(body); calls.push(request);
    const denied = readonly && request.operation === 'action';
    res.writeHead(denied ? 403 : 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(denied ? { ok: false } : failWithToken ? { ok: false, error: token }
      : request.operation === 'image' ? { ok: true, data: Buffer.from('original-image-bytes').toString('base64'), mimeType: 'image/png' }
      : request.operation === 'action' ? { ok: true, taskId: 'task-1', status: 'queued', completed: false }
      : { ok: true, projectId: 'project-1', documentSessionId: 'session-1', nodes: [] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const launch = { command: process.execPath, args: [fileURLToPath(new URL('../src-tauri/resources/canvas-mcp/server.cjs', import.meta.url))],
    env: { QDM_CANVAS_API_URL: `http://127.0.0.1:${server.address().port}/canvas/v1/request` } };
  const setup = await configureCanvasMcp({ client: 'grokbot', operation: 'install', launch, token }, { home });
  assert.equal(setup.toolCount, 6);
  assert.equal(setup.clientReady, undefined);
  assert.equal(JSON.stringify(setup).includes(token), false);
  assert.equal((await configureCanvasMcp({ client: 'grokbot', operation: 'install', launch, token }, { home })).changed, false);
  const stale = await configureCanvasMcp({ client: 'grokbot', operation: 'status', launch, token: 'rotated' }, { home });
  assert.equal(stale.present, true); assert.equal(stale.configured, false);
  await assert.rejects(access(path.join(home, '.grokbot')));
  const run = async (tool, args) => {
    const argv = [...setup.localCommand.args, tool];
    if (args !== undefined) {
      const file = path.join(home, '参数.json');
      await writeFile(file, `\uFEFF${JSON.stringify(args)}`);
      argv.push('--input', file);
    }
    return new Promise((resolve, reject) => {
      const child = spawn(setup.localCommand.command, argv, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = '', stderr = '';
      child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { stderr += data; });
      child.on('error', reject);
      child.on('close', code => { try {
        assert.equal((output + stderr).includes(token), false);
        assert.equal((output + stderr).includes(JSON.stringify(token).slice(1, -1)), false);
        resolve({ code, result: JSON.parse(output) });
      } catch (error) { reject(error); } });
    });
  };
  const listed = (await run('--list-tools')).result.tools;
  assert.equal(listed.length, 18);
  assert.ok(listed.some(tool => tool.name === 'game_run_tool'));
  assert.ok(listed.some(tool => tool.name === 'sketch_ui_draw_layer'));
  assert.ok(listed.some(tool => tool.name === 'canvas_psd_read'));
  assert.equal((await run('canvas_get_state')).result.structuredContent.projectId, 'project-1');
  const scope = { projectId: 'project-1', documentSessionId: 'session-1' };
  await run('game_get_tool', { toolId: 'starter-character' });
  assert.deepEqual(calls.at(-1), { operation: 'capabilities', payload: { gameToolId: 'starter-character' } });
  const game = { toolId: 'starter-character', model: 'model-a', channel: 'fal', parameters: { description: '森林信使', size: 48 } };
  const role = await run('game_run_tool', { ...scope, requestId: 'role', ...game });
  assert.equal(role.result.structuredContent.completed, false);
  assert.deepEqual(calls.at(-1), { ...scope, requestId: 'role', operation: 'action', action: 'game_run_tool', payload: game });
  const action = { ...scope, requestId: 'stable-request', action: 'write_text', payload: { text: '中文画布' } };
  const submitted = await run('canvas_execute', action);
  assert.equal(submitted.code, 0);
  assert.equal(submitted.result.structuredContent.completed, false);
  assert.deepEqual(calls.at(-1), { operation: 'action', ...action });
  const count = calls.length;
  assert.equal((await run('canvas_execute', { action: 'write_text' })).code, 1);
  assert.equal((await run('unknown_tool')).code, 1);
  assert.equal(calls.length, count);
  readonly = true;
  assert.equal((await run('game_run_tool', { ...scope, requestId: 'blocked', ...game })).code, 1);
  const denied = await run('canvas_execute', action);
  assert.equal(denied.code, 1); assert.equal(denied.result.isError, true);
  const image = await run('canvas_read_image', { ...scope, nodeId: 'node-1' });
  const saved = JSON.parse(image.result.content[1].text);
  t.after(() => cleanup(path.dirname(saved.filePath)));
  assert.equal(await readFile(saved.filePath, 'utf8'), 'original-image-bytes');
  failWithToken = true;
  assert.equal((await run('canvas_get_state')).code, 1);
  await writeFile(setup.configPath, `{"broken":"${token}`);
  assert.equal((await run('canvas_get_state')).code, 1);
});
