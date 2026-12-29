#!/usr/bin/env node

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

export const DEFAULT_PRODUCTION_API_BASE_URL = 'http://127.0.0.1:47328/production/v1';

function normalizeBaseUrl(value) {
  const url = new URL(String(value || DEFAULT_PRODUCTION_API_BASE_URL));
  const hostname = url.hostname.toLowerCase();
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '::1', '[::1]'].includes(hostname)) {
    throw new Error('Production MCP 只允许连接本机 HTTP API');
  }
  url.pathname = url.pathname.replace(/\/+$/, '');
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

function safeText(value, max = 500) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function result(data) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: data && typeof data === 'object' ? data : { value: data },
  };
}

function failure(error) {
  const message = error instanceof Error ? error.message : String(error || '未知错误');
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  };
}

export function createProductionApiClient(options = {}) {
  const baseUrl = normalizeBaseUrl(options.baseUrl || process.env.QDM_PRODUCTION_API_BASE_URL);
  const token = safeText(options.token ?? process.env.QDM_PRODUCTION_API_TOKEN, 512);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Math.max(1_000, Math.min(Number(options.timeoutMs) || 12_000, 60_000));
  if (typeof fetchImpl !== 'function') throw new Error('当前 Node.js 不支持 fetch');

  async function request(path, init = {}, authRequired = true) {
    if (authRequired && !token) {
      throw new Error('缺少 QDM_PRODUCTION_API_TOKEN，请从画布“自动运行 → 本机 API”复制接入信息');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = {
        Accept: 'application/json',
        ...(authRequired ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
        ...(init.headers || {}),
      };
      const response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });
      const text = await response.text();
      let payload;
      try {
        payload = text ? JSON.parse(text) : {};
      } catch {
        payload = { ok: false, error: safeText(text, 500) || `HTTP ${response.status}` };
      }
      if (!response.ok) {
        throw new Error(safeText(payload?.error, 500) || `Production API 请求失败：HTTP ${response.status}`);
      }
      return payload;
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('Production API 请求超时');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  const post = (path, body, idempotencyKey) => request(path, {
    method: 'POST',
    headers: { 'Idempotency-Key': safeText(idempotencyKey, 160) },
    body: JSON.stringify(body || {}),
  });

  return {
    baseUrl,
    health: () => request('/health', {}, false),
    state: () => request('/state'),
    command: (commandId) => request(`/commands/${encodeURIComponent(safeText(commandId, 180))}`),
    runRecipe: ({ recipeId, bindings = {}, inputs = [], callbackUrl, idempotencyKey }) => post('/runs', {
      recipeId: safeText(recipeId, 160),
      bindings,
      ...(inputs.length ? { inputs } : {}),
      ...(callbackUrl ? { callbackUrl: safeText(callbackUrl, 2048) } : {}),
    }, idempotencyKey),
    controlRun: ({ runId, operation, idempotencyKey }) => post(
      `/runs/${encodeURIComponent(safeText(runId, 180))}/${operation}`,
      {},
      idempotencyKey,
    ),
  };
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const ADDITIVE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const CONTROL = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
const EXTERNAL_INPUT = z.object({
  slotId: z.string().min(1).max(128),
  kind: z.enum(['image', 'video', 'audio', 'text', 'character', 'scene']).optional(),
  name: z.string().max(240).optional(),
  url: z.string().url().max(4096).optional(),
  filePath: z.string().max(2048).optional(),
  text: z.string().max(100000).optional(),
  source: z.enum(['browser', 'desktop', 'web', 'api']).optional(),
}).refine((value) => [value.url, value.filePath, value.text].filter((item) => Boolean(item?.trim())).length === 1, {
  message: '每个外部输入必须且只能提供 url、filePath、text 之一',
});

export function createProductionMcpServer(options = {}) {
  const api = options.api || createProductionApiClient(options);
  const server = new McpServer({
    name: 'qiaodoumayi-production',
    version: '1.0.0',
  }, {
    instructions: [
      '这是桥豆麻衣酱的受控生产接口。',
      '先调用 production_get_state 查看 Recipe、当前任务和可用并发。',
      '写操作必须提供稳定且唯一的 idempotencyKey；重试同一请求必须复用原键。',
      '不要假设任务已经完成，使用返回的 commandId 查询 production_get_command。',
    ].join('\n'),
  });

  server.registerTool('production_health', {
    description: '检查桥豆麻衣酱桌面生产 API 是否已启动和开启。',
    annotations: READ_ONLY,
  }, async () => {
    try { return result(await api.health()); } catch (error) { return failure(error); }
  });

  server.registerTool('production_get_state', {
    description: '读取可用 Recipe、当前 Production Run、队列和最近 API 请求；不会读取画布媒体正文。',
    annotations: READ_ONLY,
  }, async () => {
    try { return result(await api.state()); } catch (error) { return failure(error); }
  });

  server.registerTool('production_get_command', {
    description: '使用 commandId 查询外部生产请求的执行结果和对应 runId。',
    inputSchema: { commandId: z.string().min(1).max(180) },
    annotations: READ_ONLY,
  }, async ({ commandId }) => {
    try { return result(await api.command(commandId)); } catch (error) { return failure(error); }
  });

  server.registerTool('production_run_recipe', {
    description: '按 Recipe 启动画布生产。仍然遵守幽灵预览、审批、权限、硬并发队列和自动保存规则。',
    inputSchema: {
      recipeId: z.string().min(1).max(160),
      bindings: z.record(z.string().min(1).max(128)).optional(),
      inputs: z.array(EXTERNAL_INPUT).max(8).optional().describe('可选；把浏览器 URL、桌面文件或文本直接导入画布并绑定到 Recipe 输入槽。'),
      callbackUrl: z.string().url().max(2048).optional().describe('可选；任务完成或失败时接收一次 JSON POST，失败自动重试三次。'),
      idempotencyKey: z.string().min(1).max(160),
    },
    annotations: ADDITIVE,
  }, async ({ recipeId, bindings, inputs, callbackUrl, idempotencyKey }) => {
    try { return result(await api.runRecipe({ recipeId, bindings, inputs, callbackUrl, idempotencyKey })); } catch (error) { return failure(error); }
  });

  for (const [operation, name, description] of [
    ['pause', 'production_pause_run', '暂停当前生产任务和尚未派发的队列步骤。'],
    ['resume', 'production_resume_run', '从持久化状态继续生产任务。'],
    ['cancel', 'production_cancel_run', '取消尚未提交的步骤；已提交给远端的生成不会被伪装成已撤回。'],
    ['retry', 'production_retry_run', '精准重试失败的生成、执行或成品保存步骤。'],
  ]) {
    server.registerTool(name, {
      description,
      inputSchema: {
        runId: z.string().min(1).max(180),
        idempotencyKey: z.string().min(1).max(160),
      },
      annotations: operation === 'resume' || operation === 'retry' ? ADDITIVE : CONTROL,
    }, async ({ runId, idempotencyKey }) => {
      try { return result(await api.controlRun({ runId, operation, idempotencyKey })); } catch (error) { return failure(error); }
    });
  }

  return server;
}

export async function runProductionMcpServer(options = {}) {
  const server = createProductionMcpServer(options);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}

const isDirectRun = Boolean(process.argv[1]) && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isDirectRun) {
  runProductionMcpServer().catch((error) => {
    console.error(`[qiaodoumayi-production-mcp] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
