import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const exec = promisify(execFile);
const settings = JSON.stringify({
  modelProvider: '', toolPermission: 'strict', allowNonWorkspaceAccess: false, useG1Credits: false,
});

function cliPath() {
  const local = process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA || os.homedir(), 'agy', 'bin', 'agy.exe')
    : path.join(os.homedir(), '.local', 'bin', 'agy');
  return existsSync(local) ? local : 'agy';
}

class SessionCreationError extends Error {}

function cliError(error, diagnostic = '', method = '') {
  if (error?.code === 'ENOENT') return new Error('未找到 Antigravity CLI，请安装 Google 官方 agy 后重新检测连接。');
  if (method === 'session/new' && /database was initialized by another opener|want trajectory ID|database is locked/i.test(diagnostic)) {
    return new SessionCreationError('Antigravity CLI 的本地会话数据库发生冲突，本轮提示尚未提交。请稍后继续。');
  }
  if (/authenticat|not logged in|sign.in|log.in|credential/i.test(diagnostic)) return new Error('请先在 Antigravity CLI（agy）登录 Google 账号，再检测连接。');
  if (/unknown model|model .*not (found|available)|invalid model/i.test(diagnostic)) return new Error('当前 Antigravity 账号不可用此模型，请重新检测连接。');
  if (/quota|resource.exhausted|rate.limit/i.test(diagnostic)) return new Error('Antigravity 模型额度不足或达到频率限制，请稍后再试。');
  if (method === 'session/new' && (error?.code === -32603 || /failed to create conversation|internal error/i.test(diagnostic))) {
    return new SessionCreationError('Antigravity CLI 创建本地会话失败，本轮提示尚未提交。请稍后继续。');
  }
  if (method) {
    const code = Number.isInteger(error?.code) ? `（RPC ${error.code}）` : '';
    return new Error(`Antigravity CLI 在 ${method} 阶段失败${code}，请查看 CLI 的 ACP 日志。`);
  }
  return new Error(error?.killed ? 'Antigravity 请求超时' : 'Antigravity 请求失败，请检查 CLI 版本、网络与账号状态。');
}

// The CLI can open the embedded video by its file URI inside this turn's workspace.
async function stageVideo(block, number, options) {
  const bytes = Buffer.from(block.data, 'base64');
  let ext, mimeType;
  if (bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) {
    ext = 'webm'; mimeType = 'video/webm';
  } else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'AVI ') {
    ext = 'avi'; mimeType = 'video/x-msvideo';
  } else if (['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(bytes.toString('ascii', 4, 8))) {
    const mov = block.mimeType === 'video/quicktime' || bytes.toString('ascii', 8, 12) === 'qt  ';
    ext = mov ? 'mov' : 'mp4'; mimeType = mov ? 'video/quicktime' : 'video/mp4';
  } else {
    throw new Error('视频附件无法识别。请确认链接返回 MP4、MOV、WebM 或 AVI 视频文件。');
  }
  const name = `reference-${number}.${ext}`;
  const file = path.join(options.cwd, name);
  await writeFile(file, bytes, { mode: 0o600, signal: options.signal });
  return [
    { type: 'text', text: `视频附件文件名：${name}` },
    { type: 'resource', resource: { uri: pathToFileURL(file).href, mimeType, blob: block.data } },
  ];
}

async function acpTurn(request, options, emit, harness) {
  const child = spawn(cliPath(), ['--settings', settings, 'acp', '--include-default-customizations=false'], {
    ...options, stdio: ['pipe', 'pipe', 'pipe'],
  });
  let failure;
  let diagnostic = '';
  let text = '';
  let sequence = 0;
  const stopped = new Promise(resolve => { child.once('exit', resolve); child.once('error', resolve); });
  const output = createInterface({ input: child.stdout });
  const lines = output[Symbol.asyncIterator]();
  const deadline = setTimeout(() => { failure = new Error('Antigravity 请求超时'); child.kill(); }, 315_000);
  child.on('error', e => { failure = cliError(e); output.close(); });
  child.stdin.on('error', () => {}); // A closed process also closes stdout.
  child.stderr.setEncoding('utf8').on('data', chunk => { diagnostic = (diagnostic + chunk).slice(-2000); });
  const send = message => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  async function call(method, params) {
    options.signal?.throwIfAborted();
    const id = ++sequence;
    send({ id, method, params });
    for (;;) {
      const line = await lines.next();
      if (line.done) throw failure || cliError(null, diagnostic, method);
      const event = JSON.parse(line.value);
      // Intercept only structured calls to the MCP tools advertised for this turn.
      // Returning to the Harness loop leaves workspace access and approvals with the canvas.
      if (method === 'session/prompt' && harness) {
        const update = event.method === 'session/update' ? event.params?.update
          : event.method === 'session/request_permission' ? event.params?.toolCall : undefined;
        const tool = harness.tools.get(update?.name);
        const input = update?.rawInput ?? update?.args;
        if (tool && input && typeof input === 'object' && !Array.isArray(input)) {
          const args = { ...input };
          if (!Object.hasOwn(tool.inputSchema.properties || {}, 'toolSummary')) delete args.toolSummary;
          return { toolCalls: [{ id: update.toolCallId || randomUUID(), type: 'function', function: { name: tool.name, arguments: JSON.stringify(args) } }] };
        }
      }
      if (!event.method && event.id === id) {
        if (event.error) throw cliError(event.error, JSON.stringify(event.error), method);
        return event.result;
      }
      if (event.method === 'session/update') {
        const update = event.params?.update;
        if (update?.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
          text += update.content.text;
          emit({ type: 'text', delta: update.content.text });
        } else if (request.action === 'agent' && update?.sessionUpdate === 'agent_thought_chunk' && update.content?.type === 'text') {
          emit({ type: 'reasoning', delta: update.content.text });
        }
      } else if (event.id != null && event.method) {
        // This is a canvas text node. The CLI does not get client file, terminal or tool permissions.
        // Reject the tool call instead of cancelling the whole turn so the model can still reply with text.
        if (event.method === 'session/request_permission') {
          const opts = Array.isArray(event.params?.options) ? event.params.options : [];
          const reject = opts.find(opt => opt?.kind === 'reject_once' || opt?.kind === 'reject_always');
          send({
            id: event.id,
            result: {
              outcome: reject?.optionId
                ? { outcome: 'selected', optionId: reject.optionId }
                : { outcome: 'cancelled' },
            },
          });
        } else {
          send({ id: event.id, error: { code: -32601, message: 'Unsupported client method' } });
        }
      }
    }
  }
  try {
    const { agentCapabilities } = await call('initialize', { protocolVersion: 1, clientCapabilities: {} });
    const media = request.media || [];
    if (media.some(block => block.type === 'image') && !agentCapabilities?.promptCapabilities?.image) throw new Error('请更新 Antigravity CLI 以支持参考图片和视频画面。');
    const prompt = [];
    let videoNumber = 0;
    for (const block of media) {
      if (block.type === 'text' && typeof block.text === 'string') {
        prompt.push({ type: 'text', text: block.text });
      } else if (block.type === 'image' && /^image\/[\w.+-]+$/.test(block.mimeType) && typeof block.data === 'string' && block.data.length) {
        prompt.push({ type: 'image', mimeType: block.mimeType, data: block.data });
      } else if (block.type === 'video' && typeof block.data === 'string' && block.data.length) {
        if (!agentCapabilities?.promptCapabilities?.embeddedContext) throw new Error('当前 Antigravity CLI 不支持文件附件。请更新 CLI 或切换到「发送画面」。');
        prompt.push(...await stageVideo(block, ++videoNumber, options));
      } else {
        throw new Error('无效的 Antigravity 媒体输入');
      }
    }
    const { sessionId, models } = await call('session/new', { cwd: options.cwd, mcpServers: harness ? [harness.server] : [] });
    if (!models?.availableModels?.some(m => m.modelId === request.model)) throw cliError(null, 'model not available');
    await call('session/set_model', { sessionId, modelId: request.model });
    prompt.push({ type: 'text', text: request.prompt });
    const turn = await call('session/prompt', { sessionId, prompt });
    if (turn.toolCalls) return { text, toolCalls: turn.toolCalls };
    if (turn.stopReason !== 'end_turn' || !text.trim()) {
      if (turn.stopReason === 'max_tokens') {
        throw new Error('Antigravity 输出达到长度上限（max_tokens），请重试或精简要求。');
      }
      if (media.length && media.every(block => block.type === 'text')) {
        throw new Error('Antigravity 收到原链接后未返回完整回复。可在「参考素材」切换到「发送画面」后重试。');
      }
      const reason = turn.stopReason && turn.stopReason !== 'end_turn' ? `（${turn.stopReason}）` : '';
      throw new Error(`Antigravity 未返回完整回复${reason}，请检查模型是否支持当前素材。`);
    }
    return { text };
  } finally {
    clearTimeout(deadline);
    output.close();
    child.stdin.destroy();
    child.kill();
    await stopped;
  }
}

async function promptWithAcp(request, options, emit, harness) {
  try {
    return await acpTurn(request, options, emit, harness);
  } catch (error) {
    if (!(error instanceof SessionCreationError)) throw error;
    // Only session/new can reach this branch. No prompt or tool call has been submitted.
    await delay(400, undefined, { signal: options.signal });
    return acpTurn(request, options, emit, harness);
  }
}

export async function runAntigravityChat(request, emit, signal) {
  if (!['models', 'chat', 'agent'].includes(request.action)) throw new Error('不支持的 Antigravity 操作');
  const cwd = path.join(os.tmpdir(), 'atelier-antigravity-chat');
  await mkdir(cwd, { recursive: true });
  const env = { ...process.env };
  delete env.GEMINI_API_KEY;
  delete env.AGY_ADC_AUTH;
  const options = { cwd, env, signal, windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
  const args = ['--settings', settings];
  let mediaDirectory;
  try {
    if (request.action === 'models') {
      const task = exec(cliPath(), [...args, 'models'], { ...options, timeout: 30_000 });
      task.child.stdin.end();
      const { stdout } = await task;
      const models = stdout.split(/\r?\n/).map(line => /^([a-z0-9][a-z0-9.-]*)[\t ]+\S/.exec(line.trim())?.[1]).filter(Boolean);
      return { models };
    }
    if (!/^[a-z0-9][a-z0-9.-]*$/.test(request.model) || !request.prompt?.trim()) throw new Error('无效的 Antigravity 模型或输入');
    if (request.media?.some(block => block.type === 'video')) {
      mediaDirectory = await mkdtemp(path.join(os.tmpdir(), 'atelier-antigravity-video-'));
      options.cwd = mediaDirectory;
    }
    if (request.action !== 'agent' || !request.tools?.length) return await promptWithAcp(request, options, emit);
    const directory = await mkdtemp(path.join(os.tmpdir(), 'atelier-harness-tools-'));
    try {
      const manifest = path.join(directory, 'tools.json');
      await writeFile(manifest, JSON.stringify(request.tools), { mode: 0o600 });
      const name = 'atelier_' + randomUUID().slice(0, 8);
      const server = { name, command: process.execPath,
        args: [fileURLToPath(new URL('./antigravity-harness-mcp.mjs', import.meta.url)), manifest],
        env: [{ name: 'ELECTRON_RUN_AS_NODE', value: '1' }] };
      const tools = new Map(request.tools.map(tool => ['mcp_' + name + '_' + tool.name, tool]));
      return await promptWithAcp(request, options, emit, { server, tools });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (error.code || error.killed) throw cliError(error, error.stderr);
    throw error;
  } finally {
    if (mediaDirectory) await rm(mediaDirectory, { recursive: true, force: true, maxRetries: 3 });
  }
}
