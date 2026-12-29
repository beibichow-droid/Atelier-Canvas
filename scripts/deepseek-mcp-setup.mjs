import { readFile, writeFile, mkdir, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseDocument, isSeq, isMap } from 'yaml';

const ID = 'atelier-canvas-mcp';
const NAME = 'qiaodoumayi-canvas';
const PLUGIN = '@deepseek-ai/dsh-mcp-client';
const read = file => readFile(file, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });

// DSH Desktop loads the "desktop" profile.
export async function configureDeepSeekMcp({ operation, desired, dshHome, probe, profile = 'desktop', clientName = 'DeepSeek Harness' }) {
  const configPath = path.join(dshHome, 'profiles', profile, 'cordis.patch.yml');
  const original = await read(configPath);
  const configExists = original !== null;
  const document = parseDocument(original ?? '[]\n');
  if (document.errors.length || !isSeq(document.contents) || document.contents.items.some(row => !isMap(row))) {
    const issue = `${clientName} 配置不是有效的 YAML 配置列表，已保留原文件。`;
    if (operation === 'status') return { configured: false, present: configExists, configExists, configPath, issue };
    throw new Error(issue);
  }
  const rows = document.contents.items;
  const matches = rows.filter(row => row.get('id') === ID);
  if (matches.length > 1 || rows.some(row => row.get('id') !== ID && (
    row.getIn(['config', 'serverName']) === NAME || row.hasIn(['config', 'servers', NAME])
  ))) {
    const issue = `${clientName} 已有其他同名画布连接，请先在客户端检查，未覆盖配置。`;
    if (operation === 'status') return { configured: false, present: true, configExists, configPath, issue };
    throw new Error(issue);
  }
  const row = matches[0];
  const otherServerCount = rows.filter(item => item.get('id') !== ID).length;
  if (row?.has('name') && row.get('name') !== PLUGIN) {
    const issue = `${clientName} 配置项名称冲突，已保留原文件。`;
    if (operation === 'status') return { configured: false, present: true, configExists, configPath, otherServerCount, issue };
    throw new Error(issue);
  }
  if (row?.has('config') && !isMap(row.get('config'))) {
    const issue = `${clientName} 画布配置格式不正确，已保留原文件。`;
    if (operation === 'status') return { configured: false, present: true, configExists, configPath, otherServerCount, issue };
    throw new Error(issue);
  }
  const current = row?.get('config')?.toJSON();
  const configured = row?.get('name') === PLUGIN && row.get('disabled') !== true &&
    current?.serverName === NAME && current.transport === 'stdio' && !current.url &&
    current.command === desired.command && JSON.stringify(current.args || []) === JSON.stringify(desired.args) &&
    Object.entries(desired.env).every(([key, value]) => current.env?.[key] === value);
  if (operation === 'status') {
    const stale = !!row && !configured;
    const issue = !stale ? undefined : row.get('disabled') === true ? '连接已被停用，点击修复即可重新启用。' : '路径、协议或本机密钥已变更，点击修复即可同步。';
    return { configured: !!configured, present: !!row, configExists, configPath, otherServerCount, stale, ...(issue ? { issue } : {}) };
  }
  if (operation === 'remove') {
    if (!row) return { configured: false, present: false, removed: false, changed: false, configExists, configPath, otherServerCount };
    const index = rows.indexOf(row);
    rows.splice(index, 1);
    await mkdir(path.dirname(configPath), { recursive: true });
    if (await read(configPath) !== original) throw new Error('配置刚被其他程序更新，请重试。');
    let backupPath;
    if (original !== null) {
      backupPath = `${configPath}.atelier-${Date.now()}-${randomUUID().slice(0, 8)}.bak`;
      await writeFile(backupPath, original, { flag: 'wx', mode: 0o600 });
    }
    const temporary = `${configPath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, document.toString(), { flag: 'wx', mode: 0o600 });
      if (await read(configPath) !== original) throw new Error('配置刚被其他程序更新，请重试。');
      await rename(temporary, configPath);
    } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    return { configured: false, present: false, removed: true, changed: true, configExists, configPath, backupPath, otherServerCount };
  }
  let verification;
  try { verification = await probe(desired); }
  catch { throw new Error(`MCP 自检失败，未修改 ${clientName} 配置。请确认 Atelier 本机服务已启动。`); }
  let backupPath;
  if (!configured) {
    const config = { ...current, serverName: NAME, transport: 'stdio', ...desired,
      env: { ...current?.env, ...desired.env } };
    delete config.url;
    delete config.headers;
    if (row) {
      row.set('name', PLUGIN);
      row.set('disabled', false);
      row.set('config', document.createNode(config));
    } else {
      document.add({ id: ID, name: PLUGIN, config });
    }
    await mkdir(path.dirname(configPath), { recursive: true });
    if (await read(configPath) !== original) throw new Error('配置刚被其他程序更新，请重试。');
    if (original !== null) {
      backupPath = `${configPath}.atelier-${Date.now()}-${randomUUID().slice(0, 8)}.bak`;
      await writeFile(backupPath, original, { flag: 'wx', mode: 0o600 });
    }
    const temporary = `${configPath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, document.toString(), { flag: 'wx', mode: 0o600 });
      if (await read(configPath) !== original) throw new Error('配置刚被其他程序更新，请重试。');
      await rename(temporary, configPath);
    } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  }
  return { configured: true, present: true, configExists: true, changed: !configured, otherServerCount, configPath, backupPath, ...verification };
}
