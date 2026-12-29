import { invoke } from '@tauri-apps/api/core';
import { hasRustProxyFetchBackend, isTauriEnvironment } from './tauriProxy';
import { sanitizePlatformUserFacingMessage } from './platformUserMessage';
import { sharedEndpointId } from '../config/endpointConnections';

export type PlatformAuth = {
  baseUrl: string;
  systemToken: string;
  userId: string;
};

const PLATFORM_PROXY_TARGET_HEADER = 'X-Platform-Proxy-Target';

/** 管理接口使用站点根地址：Comfly 在 .org，Soon 集成接口在 soonstudio.ai。 */
export function normalizePlatformApiBaseUrl(baseUrl: string): string {
  const root = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!root) return 'https://ai.comfly.org';
  try {
    const u = new URL(root.startsWith('http') ? root : `https://${root}`);
    const host = u.hostname.toLowerCase();
    if (host === 'ai.comfly.chat' || host === 'www.ai.comfly.chat') {
      u.hostname = 'ai.comfly.org';
      return u.origin;
    }
    if (sharedEndpointId(u.origin) === 'soonstudio') return 'https://soonstudio.ai';
    return u.origin;
  } catch {
    return root;
  }
}

function buildAuthHeaders(auth: PlatformAuth): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token = String(auth.systemToken || '').trim();
  if (token) {
    headers.Authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
  }
  const userId = String(auth.userId || '').trim();
  if (userId) headers[sharedEndpointId(normalizePlatformApiBaseUrl(auth.baseUrl)) === 'soonstudio'
    ? 'X-SoonStudio-User-Id' : 'New-API-User'] = userId;
  return headers;
}

function shouldUseRendererPlatformProxy(): boolean {
  if (typeof window === 'undefined') return false;
  if (import.meta.env.DEV && !isTauriEnvironment()) return true;
  const w = window as unknown as { __LINGO_ELECTRON_NATIVE_SHELL__?: unknown; __LINGO_SIDECAR__?: unknown };
  return Boolean(w.__LINGO_ELECTRON_NATIVE_SHELL__ && !w.__LINGO_SIDECAR__);
}

function resolvePlatformApiUrl(baseUrl: string, path: string, targetOrigin?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  if (shouldUseRendererPlatformProxy()) {
    return `/api/platform-proxy${normalizedPath}`;
  }

  const root = targetOrigin || normalizePlatformApiBaseUrl(baseUrl);
  return `${root}${normalizedPath}`;
}

export function assertPlatformApiSuccess(payload: unknown, _context?: string): void {
  if (!payload || typeof payload !== 'object') return;
  const root = payload as Record<string, unknown>;
  if (root.success === false || root.ok === false) {
    const msg = sanitizePlatformUserFacingMessage(
      String(root.message || '平台请求失败'),
      '平台请求失败',
    );
    throw new Error(msg);
  }
}

function parsePlatformApiPayload<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('平台返回数据格式异常');
  }
}

export async function platformApiFetch<T = unknown>(params: {
  auth: PlatformAuth;
  path: string;
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  /** 为 false 时不校验 JSON 里的 success 字段（如 /api/pricing） */
  assertSuccess?: boolean;
  /** Tauri proxy_fetch 超时（秒），默认 120 */
  timeoutSecs?: number;
  /** 覆盖管理站根地址。Soon 账户积分在 api.soonstudio.ai，不在 soonstudio.ai。 */
  targetOrigin?: string;
}): Promise<T> {
  const { auth, path, method = 'GET', body, signal, assertSuccess = true, timeoutSecs = 120, targetOrigin } = params;
  const url = resolvePlatformApiUrl(auth.baseUrl, path, targetOrigin);
  const headers = buildAuthHeaders(auth);

  if (shouldUseRendererPlatformProxy()) {
    headers[PLATFORM_PROXY_TARGET_HEADER] = targetOrigin || normalizePlatformApiBaseUrl(auth.baseUrl);
    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(
        sanitizePlatformUserFacingMessage(text || `HTTP ${res.status}`, '平台请求失败'),
      );
    }
    if (!text.trim()) {
      return {} as T;
    }
    const payload = parsePlatformApiPayload<T>(text);
    if (assertSuccess) assertPlatformApiSuccess(payload, path);
    return payload;
  }

  if (hasRustProxyFetchBackend()) {
    const responseText = await invoke<string>('proxy_fetch', {
      args: {
        url,
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        timeoutSecs,
      },
    });
    const payload = parsePlatformApiPayload<T>(responseText);
    if (assertSuccess) assertPlatformApiSuccess(payload, path);
    return payload;
  }

  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      sanitizePlatformUserFacingMessage(text || `HTTP ${res.status}`, '平台请求失败'),
    );
  }
  if (!text.trim()) {
    return {} as T;
  }
  let payload: T;
  try {
    payload = JSON.parse(text) as T;
  } catch {
    return text as T;
  }
  if (assertSuccess) assertPlatformApiSuccess(payload, path);
  return payload;
}

const SOON_ACCOUNT_API_HOSTS = new Set(['api.soonstudio.ai', 'api-hk.soonstudio.ai', 'api-us.soonstudio.ai']);

/** 余额与 Key 用量文档：站点域名走 api.soonstudio.ai，已选 api / api-hk / api-us 则留在该线路。 */
export function soonAccountApiOrigin(baseUrl: string): string {
  try {
    const raw = String(baseUrl || '').trim();
    const host = new URL(raw.startsWith('http') ? raw : `https://${raw}`).hostname.toLowerCase();
    if (SOON_ACCOUNT_API_HOSTS.has(host)) return `https://${host}`;
  } catch {
    /* site hosts use the documented API origin */
  }
  return 'https://api.soonstudio.ai';
}

/** 只读查询令牌和普通 sk-soon Key 可查账户积分。集成令牌只用于同步分组密钥。 */
export function resolveSoonBalanceToken(candidates: Array<string | null | undefined>): string {
  const tokens = candidates.map((token) => String(token || '').trim().replace(/^Bearer\s+/i, '')).filter(Boolean);
  return tokens.find((token) => token.startsWith('sk-soon-query'))
    || tokens.find((token) => token.startsWith('sk-soon') && !token.startsWith('sk-soon-integration'))
    || '';
}

/** GET /v1/account/balance → { object, unit, balance }。积分原样返回，不是 New API 配额。 */
export function parseSoonAccountBalance(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const root = payload as Record<string, unknown>;
  if (root.object !== 'account_balance') return null;
  const balance = typeof root.balance === 'number' ? root.balance : Number(String(root.balance ?? '').trim());
  return Number.isFinite(balance) ? balance : null;
}

export async function fetchSoonAccountBalance(baseUrl: string, token: string, signal?: AbortSignal): Promise<number> {
  const payload = await platformApiFetch({
    auth: { baseUrl, systemToken: token, userId: '' },
    path: '/v1/account/balance',
    signal,
    targetOrigin: soonAccountApiOrigin(baseUrl),
    assertSuccess: false,
    timeoutSecs: 60,
  });
  const balance = parseSoonAccountBalance(payload);
  if (balance === null) throw new Error('Soon 未返回账户积分余额');
  return balance;
}

export function isComflyLikePlatformUrl(url: string | undefined | null): boolean {
  const raw = String(url || '').trim().toLowerCase();
  if (!raw) return false;
  try {
    const host = new URL(raw.startsWith('http') ? raw : `https://${raw}`).hostname;
    return host.includes('comfly') || host.includes('t8star');
  } catch {
    return raw.includes('comfly') || raw.includes('t8star');
  }
}
