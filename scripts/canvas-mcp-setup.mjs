import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdir, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { resolveChatCodexPath } from '../electron/codex-executable.cjs';
import { configureDoubaoMcp } from './doubao-mcp-setup.mjs';
import { refreshQwenworkMcp } from './qwenwork-mcp-setup.mjs';
import { configureDeepSeekMcp } from './deepseek-mcp-setup.mjs';

const run = promisify(execFile);
const NAME = 'qiaodoumayi-canvas';
const TOOLS = ['canvas_get_state', 'canvas_capabilities', 'canvas_execute', 'canvas_get_task', 'canvas_read_image', 'canvas_save_image'];
const clientPath = value => value.startsWith('\\\\?\\UNC\\') ? `\\\\${value.slice(8)}` : value.replace(/^\\\\\?\\/, '');
const read = file => readFile(file, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });
const object = value => value && typeof value === 'object' && !Array.isArray(value);

function sameServer(current, desired) {
  return current && current.enabled !== false && current.disabled !== true && !current.url && !current.serverUrl &&
    (!current.type || current.type === 'stdio') &&
    current.command === desired.command && JSON.stringify(current.args || []) === JSON.stringify(desired.args) &&
    Object.entries(desired.env).every(([key, value]) => current.env?.[key] === value);
}

export async function probeCanvasMcp(launch) {
  const startedAt = Date.now();
  const client = new Client({ name: 'atelier-connection-check', version: '1.0.0' });
  const transport = new StdioClientTransport({ ...launch, stderr: 'pipe' });
  // Do not surface subprocess output: a third-party runtime can include credentials in errors.
  transport.stderr?.resume();
  try {
    await client.connect(transport, { timeout: 10000 });
    const names = (await client.listTools({}, { timeout: 10000 })).tools.map(tool => tool.name);
    if (TOOLS.some(name => !names.includes(name))) throw new Error('MCP 工具不完整，请更新 Atelier 后重试。');
    const response = await client.callTool({ name: 'canvas_get_state', arguments: {} }, undefined, { timeout: 12000 });
    return {
      toolCount: TOOLS.length,
      totalToolCount: names.length,
      tools: names,
      canvasReady: !response.isError && response.structuredContent?.ok !== false,
      latencyMs: Date.now() - startedAt,
      verifiedAt: new Date().toISOString(),
    };
  } finally { await client.close(); }
}

// Only documented user-level locations are writable by the connector.
export async function configureCanvasMcp({ client, operation, launch, token }, {
  home = os.homedir(), codexHome = process.env.CODEX_HOME || path.join(home, '.codex'),
  appData = home === os.homedir() ? process.env.APPDATA : undefined,
  claudeConfigDir = home === os.homedir() ? process.env.CLAUDE_CONFIG_DIR : undefined,
  dshHome = (home === os.homedir() && process.env.DSH_HOME) || path.join(home, '.dsh'),
  resolveCodex = resolveChatCodexPath, probe = probeCanvasMcp,
  doubaoOptions, refreshQwenwork = refreshQwenworkMcp,
} = {}) {
  if (!['codex', 'workbuddy', 'cursor', 'trae', 'doubao', 'qwenwork', 'claude', 'grokbot', 'deepseek', 'antigravity'].includes(client) || !['status', 'install', 'probe', 'remove'].includes(operation)) throw new Error('不支持的连接器操作。');
  if (client === 'trae' && process.platform !== 'win32') throw new Error('TRAE 一键配置目前支持 Windows 国内版。');
  if (!launch?.command || !Array.isArray(launch.args) || !token) throw new Error('本机连接信息尚未就绪。');
  const desired = { command: launch.command === 'node' ? process.execPath : clientPath(launch.command), args: launch.args.map(clientPath),
    env: { ...launch.env, QDM_PRODUCTION_API_TOKEN: token } };
  if (operation === 'probe') {
    let verification;
    try { verification = await probe(desired); }
    catch { throw new Error('MCP 工具自检失败，请确认 Atelier 本机服务已启动且运行文件完整。'); }
    return { probed: true, ...verification };
  }
  if (client === 'deepseek') return configureDeepSeekMcp({ operation, desired, dshHome, probe });
  if (client === 'doubao') {
    if (operation === 'remove') {
      throw new Error('豆包连接由客户端自身管理；为避免强制重启豆包，请在豆包的「插件 · 技能 · 伙伴」中停用或删除 qiaodoumayi-canvas。');
    }
    let verification;
    if (operation === 'install') {
      try { verification = await probe(desired); }
      catch { throw new Error('MCP 自检失败，未修改豆包连接。请确认 Atelier 本机服务已启动。'); }
    }
    return configureDoubaoMcp({ operation, desired, home, verification }, doubaoOptions);
  }
  // Claude Code keeps user-scoped MCP servers in ~/.claude.json, available in every project.
  // Antigravity keeps global MCP servers in ~/.gemini/config/mcp_config.json.
  const configPath = client === 'grokbot' ? path.join(home, '.qiaodoumayi', 'connectors', 'grokbot.json')
    : client === 'claude' ? path.join(claudeConfigDir || home, '.claude.json')
    : client === 'antigravity' ? path.join(home, '.gemini', 'config', 'mcp_config.json')
    : client === 'trae' ? path.join(appData || path.join(home, 'AppData', 'Roaming'), 'Trae CN', 'User', 'mcp.json')
    : client === 'codex' ? path.join(codexHome, 'config.toml') : path.join(home, client === 'qwenwork' ? '.qwenworkcn' : `.${client}`, 'mcp.json');
  const clientName = client === 'grokbot' ? 'Grok Bot' : client === 'claude' ? 'Claude Code' : client === 'antigravity' ? 'Antigravity' : client === 'qwenwork' ? '千问办公' : client === 'cursor' ? 'Cursor' : client === 'trae' ? 'TRAE' : 'WorkBuddy';
  // Grok Bot executes this on the user's computer; its hosted MCP store is not a local mcp.json.
  const localCommand = client === 'grokbot' ? { command: desired.command,
    args: [...desired.args, '--client-config', configPath],
    ...(desired.env.ELECTRON_RUN_AS_NODE ? { env: { ELECTRON_RUN_AS_NODE: desired.env.ELECTRON_RUN_AS_NODE } } : {}) } : undefined;
  let codex;
  const cli = async args => {
    codex ||= resolveCodex();
    try {
      return (await run(codex, args, { windowsHide: true, timeout: 15000, maxBuffer: 256 * 1024,
        cwd: home, env: { ...process.env, CODEX_HOME: codexHome } })).stdout;
    } catch { throw new Error('Codex 配置操作失败，请确认 Codex 已安装且配置文件可读取。原配置备份会保留。'); }
  };
  const original = await read(configPath);
  const configExists = original !== null;
  let current, document, otherServerCount = 0;
  if (client === 'codex') {
    let servers;
    try {
      servers = JSON.parse(await cli(['mcp', 'list', '--json']));
      if (!Array.isArray(servers)) throw new Error('invalid_codex_list');
    } catch (error) {
      if (operation === 'status') {
        return { configured: false, present: false, configExists, configPath, installed: false,
          issue: '未检测到可用的 Codex CLI，请先安装或打开 Codex。' };
      }
      throw error;
    }
    const entry = servers.find(item => item.name === NAME);
    otherServerCount = servers.filter(item => item.name !== NAME).length;
    current = entry ? { ...entry.transport, enabled: entry.enabled } : null;
  } else {
    try { document = original === null ? {} : JSON.parse(original.replace(/^\uFEFF/, '')); }
    catch {
      if (operation === 'status') {
        return { configured: false, present: true, configExists, configPath,
          issue: `${clientName} 配置不是有效 JSON，已保留原文件。请先在 ${clientName} 中修复配置。`,
          ...(localCommand ? { localCommand } : {}) };
      }
      throw new Error(`${clientName} 配置不是有效 JSON，已保留原文件。请先在 ${clientName} 中修复配置。`);
    }
    if (!object(document) || (document.mcpServers !== undefined && !object(document.mcpServers))) {
      if (operation === 'status') {
        return { configured: false, present: true, configExists, configPath,
          issue: `${clientName} 配置格式不正确，已保留原文件。`,
          ...(localCommand ? { localCommand } : {}) };
      }
      throw new Error(`${clientName} 配置格式不正确，已保留原文件。`);
    }
    current = document.mcpServers?.[NAME];
    otherServerCount = Object.keys(document.mcpServers || {}).filter(key => key !== NAME).length;
    if (client === 'qwenwork' && (current?._source || current?._builtinId || current?._managedByPlugin)) {
      if (operation === 'status') {
        return { configured: false, present: true, configExists, configPath, managed: true, otherServerCount,
          issue: '千问办公已有同名受管理连接，未覆盖；请先在客户端检查此连接的归属。' };
      }
      throw new Error('千问办公已有同名受管理连接，未覆盖；请先在客户端检查此连接的归属。');
    }
  }
  const configured = sameServer(current, desired);
  if (operation === 'status') {
    const stale = !!current && !configured;
    const issue = !stale ? undefined
      : client === 'qwenwork' && current?.enabled === false
        ? '配置已写入，请在千问办公中确认信任并启用。'
        : current?.enabled === false || current?.disabled === true
          ? '连接已被停用，点击修复即可重新启用。'
          : '路径、协议或本机密钥已变更，点击修复即可同步。';
    return {
      configured: !!configured, present: !!current, configExists, configPath, otherServerCount, stale,
      ...(client === 'codex' ? { installed: true } : {}),
      ...(issue ? { issue } : {}),
      ...(localCommand ? { localCommand } : {}),
    };
  }
  if (operation === 'remove') {
    if (!current) {
      return { configured: false, present: false, removed: false, changed: false, configExists, configPath, otherServerCount,
        ...(localCommand ? { localCommand } : {}) };
    }
    if (await read(configPath) !== original) throw new Error('配置刚被其他程序更新，请重试。');
    let backupPath;
    if (original !== null) {
      backupPath = `${configPath}.atelier-${Date.now()}-${randomUUID().slice(0, 8)}.bak`;
      await writeFile(backupPath, original, { flag: 'wx', mode: 0o600 });
    }
    if (client === 'codex') {
      await cli(['mcp', 'remove', NAME]);
      const remaining = JSON.parse(await cli(['mcp', 'list', '--json']));
      if (Array.isArray(remaining) && remaining.some(item => item.name === NAME)) {
        throw new Error('Codex 配置移除后核对失败，请重试。');
      }
    } else {
      delete document.mcpServers[NAME];
      const temporary = `${configPath}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, `${JSON.stringify(document, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
        if (await read(configPath) !== original) throw new Error('配置刚被其他程序更新，请重试。');
        await rename(temporary, configPath);
      } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    }
    return { configured: false, present: false, removed: true, changed: true, configExists, configPath, backupPath, otherServerCount,
      ...(localCommand ? { localCommand } : {}) };
  }
  // A failed handshake must not replace a working client configuration.
  let verification;
  try { verification = await probe(desired); }
  catch { throw new Error('MCP 自检失败，未修改客户端配置。请确认 Node.js 与 Atelier 运行文件可用。'); }
  let backupPath;
  // These clients watch mcp.json. Replacing it also refreshes an existing connection.
  if (!configured || client === 'cursor' || client === 'trae') {
    await mkdir(path.dirname(configPath), { recursive: true });
    if (await read(configPath) !== original) throw new Error('配置刚被其他程序更新，请重试。');
    if (!configured && original !== null) {
      backupPath = `${configPath}.atelier-${Date.now()}-${randomUUID().slice(0, 8)}.bak`;
      await writeFile(backupPath, original, { flag: 'wx', mode: 0o600 });
    }
    if (client === 'codex') {
      const envArgs = Object.entries(desired.env).flatMap(([key, value]) => ['--env', `${key}=${value}`]);
      await cli(['mcp', 'add', NAME, ...envArgs, '--', desired.command, ...desired.args]);
      const installed = JSON.parse(await cli(['mcp', 'get', NAME, '--json']));
      if (!sameServer({ ...installed.transport, enabled: installed.enabled }, desired)) throw new Error('Codex 配置写入后核对失败，请重试。');
    } else {
      document.mcpServers = { ...document.mcpServers, [NAME]: { ...current, ...desired,
        env: { ...current?.env, ...desired.env }, disabled: false,
        ...(current?.enabled === false ? { enabled: true } : {}) } };
      delete document.mcpServers[NAME].url;
      delete document.mcpServers[NAME].serverUrl;
      if (client === 'cursor' || client === 'qwenwork' || client === 'claude') document.mcpServers[NAME].type = 'stdio';
      else delete document.mcpServers[NAME].type;
      if (client === 'claude') delete document.mcpServers[NAME].disabled;
      // Leave a new or changed QwenWork connector disabled until its own trust prompt is approved.
      if (client === 'qwenwork') document.mcpServers[NAME].enabled = false;
      const temporary = `${configPath}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, `${JSON.stringify(document, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
        if (await read(configPath) !== original) throw new Error('配置刚被其他程序更新，请重试。');
        await rename(temporary, configPath);
      } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    }
  }
  const loaded = client === 'qwenwork' ? await refreshQwenwork(TOOLS, { home }) : {};
  if (client === 'qwenwork' && (!loaded.clientReady || loaded.toolCount !== TOOLS.length)) throw new Error('千问办公工具尚未加载，请点击检测并修复连接。');
  return { configured: true, present: true, configExists: true, changed: !configured, otherServerCount, refreshRequested: client === 'cursor' || client === 'trae', configPath, backupPath, ...verification, ...loaded,
    ...(localCommand ? { localCommand } : {}) };
}
