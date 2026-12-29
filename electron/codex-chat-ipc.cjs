const path = require('node:path');
const { pathToFileURL } = require('node:url');

function registerCodexChatHandlers(ipcMain) {
  const runs = new Map();
  const replies = new Map();
  ipcMain.handle('lingo-codex-chat-tool-result', (event, requestId, callId, result) => {
    const key = `${event.sender.id}:${requestId}:${callId}`;
    const reply = replies.get(key);
    if (!reply) throw new Error('工具请求已结束或不存在');
    replies.delete(key);
    reply(result);
  });
  ipcMain.handle('lingo-codex-chat-cancel', (event, requestId) => {
    runs.get(`${event.sender.id}:${requestId}`)?.abort();
  });
  ipcMain.handle('lingo-codex-chat-run', async (event, requestId, request) => {
    if (!/^[a-zA-Z0-9-]{1,100}$/.test(requestId) || !['models', 'chat', 'agent', 'studio-agent'].includes(request?.action)) throw new Error('无效的 Codex 请求');
    const key = `${event.sender.id}:${requestId}`;
    if (runs.has(key)) throw new Error('Codex 请求 ID 重复');
    const controller = new AbortController();
    runs.set(key, controller);
    const abort = () => controller.abort();
    event.sender.once('destroyed', abort);
    const timer = setTimeout(abort, request.action === 'models' ? 120000 : 1800000);
    const emit = (payload) => {
      if (!event.sender.isDestroyed()) event.sender.send('lingo-codex-chat-event', { requestId, payload });
    };
    try {
      emit({ type: 'started' });
      const { runCodexChat } = await import(pathToFileURL(path.join(__dirname, 'codex-chat-worker.mjs')).href);
      return await runCodexChat(request, emit, controller.signal, params => new Promise(resolve => {
        replies.set(`${key}:${params.callId}`, resolve);
        emit({ type: 'toolRequest', ...params });
      }));
    } finally {
      clearTimeout(timer);
      event.sender.removeListener('destroyed', abort);
      runs.delete(key);
      for (const replyKey of replies.keys()) if (replyKey.startsWith(`${key}:`)) replies.delete(replyKey);
    }
  });
}

module.exports = { registerCodexChatHandlers };
