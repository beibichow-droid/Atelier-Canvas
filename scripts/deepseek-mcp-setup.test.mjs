import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { configureCanvasMcp } from './canvas-mcp-setup.mjs';

const request = { client: 'deepseek', operation: 'install', token: 'private-test-token',
  launch: { command: process.execPath, args: ['D:\\中文 路径\\server.cjs'] } };
const probe = async () => ({ toolCount: 6, canvasReady: true });
async function fixture(t) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'atelier-deepseek-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  return { home };
}

test('DeepSeek desktop YAML preserves settings and comments, backs up, repairs and installs idempotently', async t => {
  const { home } = await fixture(t);
  const dshHome = path.join(home, 'redirected-dsh');
  const file = path.join(dshHome, 'profiles', 'desktop', 'cordis.patch.yml');
  await mkdir(path.dirname(file), { recursive: true });
  const original = '# keep settings\n- id: existing-mcp\n  name: "@deepseek-ai/dsh-mcp-client"\n  config:\n    serverName: existing\n    command: keep\n';
  await writeFile(file, original);
  const input = { ...request, client: 'deepseek' };
  const options = { home, dshHome, probe };
  assert.equal((await configureCanvasMcp({ ...input, operation: 'status' }, options)).configured, false);
  const installed = await configureCanvasMcp(input, options);
  assert.equal(installed.configPath, file);
  assert.equal(installed.toolCount, 6);
  assert.equal(await readFile(installed.backupPath, 'utf8'), original);
  const contents = await readFile(file, 'utf8');
  const rows = parse(contents);
  assert.match(contents, /# keep settings/);
  assert.deepEqual(rows[0], parse(original)[0]);
  assert.deepEqual(rows[1].config, { serverName: 'qiaodoumayi-canvas', transport: 'stdio',
    ...input.launch, env: { QDM_PRODUCTION_API_TOKEN: input.token } });
  assert.equal((await configureCanvasMcp(input, options)).changed, false);
  assert.equal(await readFile(file, 'utf8'), contents);
  assert.equal((await readdir(path.dirname(file))).length, 2);
  const updated = { ...input, token: 'rotated-token', launch: { command: process.execPath, args: ['D:\\new path\\server.cjs'] } };
  assert.equal((await configureCanvasMcp({ ...updated, operation: 'status' }, options)).configured, false);
  assert.equal((await configureCanvasMcp(updated, options)).changed, true);
  assert.equal((await configureCanvasMcp({ ...updated, operation: 'status' }, options)).configured, true);
  assert.equal(JSON.stringify(installed).includes(input.token), false);
});

test('DeepSeek refuses invalid YAML, collisions, failed probes and concurrent writes without replacing them', async t => {
  const { home } = await fixture(t);
  const file = path.join(home, '.dsh', 'profiles', 'desktop', 'cordis.patch.yml');
  await mkdir(path.dirname(file), { recursive: true });
  const input = { ...request, client: 'deepseek' };
  for (const original of ['broken: [', '{}', '- wrong', '- id: atelier-canvas-mcp\n  name: other\n',
    '- id: atelier-canvas-mcp\n  config: wrong\n',
    '- id: other\n  config:\n    serverName: qiaodoumayi-canvas\n',
    '- id: mcp-manager\n  config:\n    servers:\n      qiaodoumayi-canvas: {}\n']) {
    await writeFile(file, original);
    await assert.rejects(configureCanvasMcp(input, { home, probe }), /配置|连接/);
    assert.equal(await readFile(file, 'utf8'), original);
  }
  await writeFile(file, '[]\n');
  await assert.rejects(configureCanvasMcp(input, { home, probe: async () => { throw new Error(input.token); } }), /MCP 自检失败/);
  assert.equal(await readFile(file, 'utf8'), '[]\n');
  const concurrent = '- id: new-setting\n';
  await assert.rejects(configureCanvasMcp(input, { home, probe: async () => {
    await writeFile(file, concurrent); return probe();
  } }), /其他程序更新/);
  assert.equal(await readFile(file, 'utf8'), concurrent);
  assert.deepEqual(await readdir(path.dirname(file)), ['cordis.patch.yml']);
});

test('DeepSeek status reports invalid YAML gracefully and remove preserves comments and other plugins', async t => {
  const { home } = await fixture(t);
  const file = path.join(home, '.dsh', 'profiles', 'desktop', 'cordis.patch.yml');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, 'broken: [');
  const badStatus = await configureCanvasMcp({ ...request, client: 'deepseek', operation: 'status' }, { home });
  assert.equal(badStatus.configured, false);
  assert.ok(badStatus.issue);

  const original = '# keep comment\n- id: keep-me\n  name: "@deepseek-ai/dsh-mcp-client"\n  config:\n    serverName: keep\n    command: keep\n';
  await writeFile(file, original);
  await configureCanvasMcp({ ...request, client: 'deepseek', operation: 'install' }, { home, probe });
  const removed = await configureCanvasMcp({ ...request, client: 'deepseek', operation: 'remove' }, { home, probe });
  assert.equal(removed.removed, true);
  assert.ok(removed.backupPath);
  const after = await readFile(file, 'utf8');
  assert.match(after, /# keep comment/);
  assert.equal(parse(after).length, 1);
  assert.equal(parse(after)[0].id, 'keep-me');
});
