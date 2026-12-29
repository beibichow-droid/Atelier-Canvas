import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

// A command transport for agents that can execute locally but host their MCP connectors in the cloud.
// Keep tool validation, permissions, project scoping and task semantics in the existing MCP server.
export async function runCanvasCommand([configPath, tool = '--list-tools', inputFlag, inputPath, ...extra]) {
  let token = '', client;
  try {
    if (!configPath || extra.length || (inputFlag !== undefined && (inputFlag !== '--input' || !inputPath))) {
      throw new Error('用法：--client-config <配置路径> [--list-tools|工具名称] [--input <UTF-8 JSON 文件>]');
    }
    const args = inputPath ? JSON.parse((await readFile(inputPath, 'utf8')).replace(/^\uFEFF/, '')) : {};
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('工具参数必须是 JSON 对象。');
    let config;
    try { config = JSON.parse((await readFile(configPath, 'utf8')).replace(/^\uFEFF/, '')); }
    catch { throw new Error('无法读取本机连接配置，请在 Atelier 的 Grok Bot 面板检测并修复连接。'); }
    const launch = config.mcpServers?.['qiaodoumayi-canvas'];
    token = launch?.env?.QDM_PRODUCTION_API_TOKEN || '';
    if (!launch?.command || !Array.isArray(launch.args) || !token || launch.disabled || launch.enabled === false) {
      throw new Error('本机连接未准备好，请在 Atelier 的 Grok Bot 面板检测并修复连接。');
    }
    client = new Client({ name: 'atelier-local-command', version: '1.0.0' });
    const transport = new StdioClientTransport({ ...launch, stderr: 'pipe' });
    transport.stderr?.resume();
    await client.connect(transport, { timeout: 10000 });
    const tools = await client.listTools({}, { timeout: 10000 });
    if (tool !== '--list-tools' && !tools.tools.some(item => item.name === tool)) throw new Error('未知画布工具，请先运行 --list-tools。');
    const result = tool === '--list-tools' ? tools : await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 90000 });
    // Shell output cannot display MCP image blocks. Preserve actual bytes for local image viewing.
    for (const [index, block] of (result.content || []).entries()) {
      if (block.type !== 'image') continue;
      const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[block.mimeType];
      if (!extension) throw new Error('不支持的图片格式。');
      const folder = await mkdtemp(path.join(tmpdir(), 'atelier-canvas-image-'));
      const filePath = path.join(folder, `image.${extension}`);
      await writeFile(filePath, Buffer.from(block.data, 'base64'), { flag: 'wx' });
      result.content[index] = { type: 'text', text: JSON.stringify({ filePath, mimeType: block.mimeType }) };
    }
    process.stdout.write(`${JSON.stringify(result, (_key, value) => typeof value === 'string' ? value.replaceAll(token, '[redacted]') : value)}\n`);
    if (result.isError) process.exitCode = 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stdout.write(`${JSON.stringify({ isError: true, error: token ? message.replaceAll(token, '[redacted]') : message })}\n`);
    process.exitCode = 1;
  } finally { await client?.close().catch(() => {}); }
}
