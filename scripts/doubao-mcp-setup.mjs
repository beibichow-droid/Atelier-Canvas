import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename, unlink, stat } from 'node:fs/promises';
import path from 'node:path';
import { doubaoNative } from './doubao-mcp-native.mjs';

const NAME = 'qiaodoumayi-canvas';
const TOOLS = ['canvas_get_state', 'canvas_capabilities', 'canvas_execute', 'canvas_get_task', 'canvas_read_image', 'canvas_save_image'];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const fingerprint = launch => createHash('sha256').update(JSON.stringify(launch)).digest('hex');

// Executes in Doubao's signed-in renderer, using the same API and native runtime as its own form.
// This is a private desktop API: check its contract before making any change.
export async function doubaoPageOperation(input) {
  const bootDeadline = Date.now() + 10000;
  while (!window['@flow-web/desktop:stable'] || !document.querySelector('[data-testid="chat_input_input"], [data-testid="workspace-switch-chip"]')) {
    if (Date.now() >= bootDeadline) throw new Error('renderer_not_ready');
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  const wr = await new Promise(resolve => window['@flow-web/desktop:stable'].push([
    ['atelier_connector_' + crypto.randomUUID()], {}, require => resolve(require),
  ]));
  const findApi = () => Object.entries(wr.m).filter(([, factory]) => {
    const source = factory.toString(); return source.includes('Sf:') && source.includes('SI:');
  });
  if (!findApi().length) await wr.e('1383');
  const candidates = findApi();
  if (candidates.length !== 1) throw new Error('unsupported_api');
  const api = wr(Number(candidates[0][0])).Sf;
  const list = await api.AGWManageListUserConnectors({ keyword: input.name, page_size: 100, page_token: '' });
  if (list.code || !Array.isArray(list.data?.items) || list.data.has_more) throw new Error('incomplete_list');
  const matches = list.data.items.filter(item => item.name === input.name);
  if (matches.length > 1) throw new Error('duplicate_name');
  let current = null;
  if (matches.length) {
    const detail = await api.AGWManageGetConnectorDetail({ connector_id: matches[0].connector_id, skill_type: 1 });
    if (detail.code || !detail.data?.connector || detail.data.connector.skill_type !== 1) throw new Error('not_personal_connector');
    current = detail.data.connector;
  }
  if (input.operation === 'inspect') return { current };
  // A concurrent edit must not be overwritten by a stale installation request.
  if (JSON.stringify(current?.mcp_config ?? null) !== JSON.stringify(input.previous?.mcp_config ?? null)
    || (current?.connector_id ?? null) !== (input.previous?.connector_id ?? null)) throw new Error('concurrent_edit');
  const old = current?.mcp_config?.stdio_config;
  const config = { transport_type: 3, stdio_config: {
    command: input.launch.command, params: input.launch.args,
    env: { ...old?.env, ...input.launch.env },
  } };
  const same = current?.mcp_config?.transport_type === 3 && old?.command === config.stdio_config.command
    && JSON.stringify(old.params || []) === JSON.stringify(config.stdio_config.params)
    && Object.entries(input.launch.env).every(([key, value]) => old.env?.[key] === value);
  let connectorId = current?.connector_id;
  if (!same) {
    const result = current
      ? await api.AGWManageUpdatePersonalConnector({ connector_id: connectorId, name: input.name, mcp_config: config })
      : await api.AGWManageCreatePersonalConnector({ name: input.name, mcp_config: config });
    if (result.code || !result.data?.connector?.connector_id) throw new Error('registration_failed');
    connectorId = result.data.connector.connector_id;
  }
  if (current?.enabled === false) {
    const result = await api.AGWManageSetConnectorEnabled({ connector_id: connectorId, skill_type: 1, enabled: true });
    if (result.code) throw new Error('enable_failed');
  }
  await window.neotix.taskMode.runtime.triggerUpdate();
  const deadline = Date.now() + 30000;
  let retried = false;
  while (Date.now() < deadline) {
    const snapshot = await window.neotix.taskMode.connector.queryLocalConnectors({});
    const item = snapshot.connectors?.find(entry => entry.connectorId === connectorId);
    if (item?.enabled && item.status === 'READY') {
      const all = await window.neotix.mcp.getAllTools();
      const entry = all.connectors?.find(value => value.connectorId === connectorId);
      const parsed = entry?.toolsJson ? JSON.parse(entry.toolsJson) : [];
      const names = (Array.isArray(parsed) ? parsed : parsed.tools || []).map(tool => tool.name);
      if (!input.tools.every(tool => names.includes(tool))) throw new Error('missing_tools');
      return { connectorId, changed: !same || current?.enabled === false, toolCount: input.tools.length, clientReady: true };
    }
    if (item && ['INSTALL_FAILED', 'START_FAILED', 'AUTH_FAILED'].includes(item.status)) {
      if (!same || retried || item.status === 'AUTH_FAILED') throw new Error('runtime_failed');
      retried = true;
      await window.neotix.taskMode.connector.retryConnector({ connectorId });
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('ready_timeout');
}

async function targets(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, { redirect: 'error', signal: AbortSignal.timeout(2000) });
  const entries = await response.json();
  return entries.filter(item => item.type === 'page' && /^(chrome|doubao):\/\/doubao-chat\//.test(item.url));
}
function localSocket(value, port) {
  const url = new URL(value);
  if (url.protocol !== 'ws:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || Number(url.port) !== port) {
    throw new Error('豆包本机连接地址无效。');
  }
  return value;
}
async function pageRequest(native, page, port, input) {
  const response = await native('evaluate', { url: localSocket(page.webSocketDebuggerUrl, port), method: 'Runtime.evaluate',
    params: { expression: `(${doubaoPageOperation.toString()})(${JSON.stringify(input)})`, awaitPromise: true, returnByValue: true } });
  if (response.error || response.result?.exceptionDetails || !response.result?.result?.value) {
    // Do not expose renderer exceptions or expressions, which can contain the local access token.
    throw new Error('豆包未完成连接注册或工具加载。请确认已登录豆包工作；若刚升级豆包，请更新 Atelier 后重试。');
  }
  return response.result.result.value;
}
async function waitStopped(native, processId) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if ((await native('inspect')).processId !== processId) return;
    await sleep(500);
  }
  throw new Error('豆包仍在保存当前工作，已停止配置；请稍后重试。');
}

export async function withDoubaoPage(action, { native = doubaoNative } = {}) {
  const info = await native('inspect');
  let port = info.debugPort;
  let owned = false, stopped = false, startedProcess;
  try {
    if (port === null || port === undefined) {
      if (info.processId) { await native('stop', { processId: info.processId }); await waitStopped(native, info.processId); stopped = true; }
      const startedAt = Date.now();
      const started = await native('start-debug', { profile: info.profile });
      owned = true; startedProcess = started.processId;
      port = 0;
      for (let attempt = 0; attempt < 40; attempt++) {
        const file = path.join(info.profile, 'DevToolsActivePort');
        try {
          if ((await stat(file)).mtimeMs >= startedAt) port = Number((await readFile(file, 'utf8')).split('\n')[0]);
        } catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (port > 0) break;
        await sleep(250);
      }
    } else if (port === 0) {
      port = Number((await readFile(path.join(info.profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
    }
    if (!(port > 0 && port <= 65535)) throw new Error('豆包自动连接服务未就绪，请重试。');
    let page;
    const pageDeadline = Date.now() + 15000;
    while (Date.now() < pageDeadline) {
      try { page = (await targets(port))[0]; } catch {}
      if (page) break;
      await sleep(250);
    }
    if (!page) throw new Error('豆包工作界面尚未就绪，请完成登录后重试。');
    return await action(input => pageRequest(native, page, port, input), { restarted: owned, version: info.version });
  } finally {
    if (owned) {
      // Restore ordinary startup even after registration failure; no debugging port is left enabled.
      await native('stop', { processId: startedProcess });
      await waitStopped(native, startedProcess);
      await native('start', { profile: info.profile });
    } else if (stopped) {
      await native('start', { profile: info.profile });
    }
  }
}


export async function configureDoubaoMcp({ operation, desired, home, verification }, { withPage = withDoubaoPage } = {}) {
  const configPath = path.join(home, '.qiaodoumayi', 'connectors', 'doubao.json');
  const hash = fingerprint(desired);
  let receipt;
  try { receipt = JSON.parse(await readFile(configPath, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (operation === 'status') {
    const present = !!receipt;
    const configured = receipt?.fingerprint === hash;
    const stale = present && !configured;
    return {
      configured, present, configExists: present, configPath, stale,
      verifiedAt: receipt?.verifiedAt,
      ...(stale ? { issue: '路径或本机密钥已变更，点击修复即可同步到豆包。' } : {}),
    };
  }
  await mkdir(path.dirname(configPath), { recursive: true });
  const lock = `${configPath}.lock`;
  try { await writeFile(lock, String(process.pid), { flag: 'wx', mode: 0o600 }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const pid = Number(await readFile(lock, 'utf8'));
    try { process.kill(pid, 0); throw new Error('豆包正在配置中，请等待完成后再试。'); }
    catch (failure) { if (failure.code !== 'ESRCH') throw failure; }
    await unlink(lock);
    await writeFile(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
  }
  let backupPath;
  try {
    const installed = await withPage(async (request, info) => {
      const { current } = await request({ operation: 'inspect', name: NAME });
      const launch = { ...desired, command: /\s/.test(desired.command) ? `"${desired.command}"` : desired.command };
      const old = current?.mcp_config?.stdio_config;
      const unchanged = current?.mcp_config?.transport_type === 3 && old?.command === launch.command
        && JSON.stringify(old.params || []) === JSON.stringify(launch.args)
        && Object.entries(launch.env).every(([key, value]) => old.env?.[key] === value);
      if (current && (!unchanged || current.enabled === false)) {
        backupPath = `${configPath}.${Date.now()}-${randomUUID().slice(0, 8)}.bak`;
        await writeFile(backupPath, JSON.stringify(current), { flag: 'wx', mode: 0o600 });
      }
      const result = await request({ operation: 'install', name: NAME, launch, previous: current, tools: TOOLS });
      if (!result.clientReady || result.toolCount !== TOOLS.length) throw new Error('豆包工具尚未加载，未标记为配置成功。');
      return { ...result, clientRestarted: info.restarted, clientVersion: info.version };
    });
    const saved = { connectorId: installed.connectorId, fingerprint: hash, verifiedAt: new Date().toISOString() };
    const temporary = `${configPath}.${randomUUID()}.tmp`;
    try { await writeFile(temporary, JSON.stringify(saved), { flag: 'wx', mode: 0o600 }); await rename(temporary, configPath); }
    finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    return { configured: true, configPath, backupPath, ...verification, ...installed, verifiedAt: saved.verifiedAt };
  } finally { await unlink(lock); }
}
