import { readFile } from 'node:fs/promises';
import path from 'node:path';

// The running desktop exposes this authenticated local MCP endpoint for its own tools.
// Configuration uses QwenWork's confirmation flow; never auto-approve its trust dialog.
export async function refreshQwenworkMcp(tools, { home, fetchImpl = fetch, pause = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  let connection;
  try { connection = JSON.parse(await readFile(path.join(home, '.qwenworkcn', 'mcp-adaptor.config'), 'utf8')); }
  catch { throw new Error('连接配置已准备好。请安装并登录千问办公，然后点击检测并修复连接，无需手动填表。'); }
  const url = new URL(connection.url);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password || !url.port) {
    throw new Error('千问办公本机连接地址无效，未发送凭据。');
  }
  const apiKey = connection.headers?.['x-api-key'];
  if (typeof apiKey !== 'string' || !apiKey) throw new Error('请先在千问办公完成登录，再检测并修复连接。');
  const call = async (name, args) => {
    try {
      const response = await fetchImpl(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(100000),
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
      const message = await response.json();
      const result = message.result;
      if (!response.ok || message.error || result?.isError) throw new Error('client_call_failed');
      const value = result?.structuredContent || JSON.parse(result.content.find(item => item.type === 'text').text);
      if (!value.ok) throw new Error('client_action_failed');
      return value.data;
    } catch { throw new Error('千问办公连接尚未就绪，或连接确认被取消／超时。请保持千问办公打开，并在提示中确认此连接后重试；无需重新填表。'); }
  };
  const key = 'qwenwork.settings.connector.custom.qiaodoumayi-canvas';
  const ready = state => state?.enabled && state.status === 'connected' && tools.every(name => state.tools?.some(tool => tool.name === name));
  let state = await call('qw_query', { key });
  if (!ready(state)) {
    // QwenWork asks the user to confirm this action in its own window.
    await call('qw_action', { key, action: 'enable' });
    for (let attempt = 0; attempt < 60; attempt++) {
      state = await call('qw_query', { key });
      if (ready(state)) break;
      if (['failed', 'needs-auth', 'needs-setup'].includes(state?.status)) break;
      await pause(500);
    }
  }
  if (!ready(state)) throw new Error('千问办公尚未加载全部画布工具，请点击检测并修复连接。');
  return { clientReady: true, toolCount: tools.length };
}
