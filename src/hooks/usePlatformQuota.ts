import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { hasRustProxyFetchBackend } from '../utils/tauriProxy';
import { fetchSoonAccountBalance, normalizePlatformApiBaseUrl, parseSoonAccountBalance, resolveSoonBalanceToken } from '../utils/platformApi';
import { sanitizePlatformUserFacingMessage } from '../utils/platformUserMessage';
import { persistPlatformEndpointState, platformAuthSnapshot, platformRequestGuard, subscribePlatformAuth } from '../utils/platformEndpointState';
import { sharedEndpointId } from '../config/endpointConnections';

const STORAGE_KEYS = {
  PLATFORM_USER_SELF_CACHE: 'qiaodoumayi_platform_user_self_cache',
} as const;
const QUOTA_REFRESH_EVENT = 'qiaodoumayi_api_task_sent';

type PlatformUserInfo = {
  name?: string;
  username?: string;
  avatar?: string;
  avatar_url?: string;
  image?: string;
  picture?: string;
  [k: string]: unknown;
};

async function fetchPlatformUserSelf(params: {
  baseUrl: string;
  systemToken: string;
  userId: string;
  signal?: AbortSignal;
}): Promise<PlatformUserInfo> {
  const { baseUrl, systemToken, userId, signal } = params;
  const apiRoot = normalizePlatformApiBaseUrl(baseUrl);
  const url = `${apiRoot}/api/user/self`;
  const headers: Record<string, string> = {
    Authorization: systemToken.startsWith('Bearer ') ? systemToken : `Bearer ${systemToken}`,
    'New-API-User': userId,
  };

  const useRendererProxy =
    (import.meta.env.DEV && !hasRustProxyFetchBackend() && typeof window !== 'undefined') ||
    (typeof window !== 'undefined' &&
      Boolean(
        (window as unknown as { __LINGO_ELECTRON_NATIVE_SHELL__?: unknown; __LINGO_SIDECAR__?: unknown })
          .__LINGO_ELECTRON_NATIVE_SHELL__ &&
          !(window as unknown as { __LINGO_SIDECAR__?: unknown }).__LINGO_SIDECAR__,
      ));

  if (useRendererProxy) {
    const res = await fetch('/api/platform-proxy/api/user/self', {
      method: 'GET',
      headers: {
        ...headers,
        'X-Platform-Proxy-Target': apiRoot,
      },
      signal,
    });
    if (!res.ok) throw new Error(await res.text());
    return (await res.json()) as PlatformUserInfo;
  }

  if (hasRustProxyFetchBackend()) {
    const responseText = await invoke<string>('proxy_fetch', {
      args: {
        url,
        method: 'GET',
        headers,
        timeoutSecs: 60,
      },
    });
    try {
      return JSON.parse(responseText) as PlatformUserInfo;
    } catch {
      throw new Error('平台API返回非 JSON');
    }
  }

  const res = await fetch(url, { method: 'GET', headers, signal });
  if (!res.ok) throw new Error(await res.text());
  return (await res.json()) as PlatformUserInfo;
}

function readSoonBalanceCandidates(systemToken: string): string[] {
  const candidates = [systemToken];
  try {
    candidates.push(localStorage.getItem('qiaodoumayi_global_key') || '');
    const rows = JSON.parse(localStorage.getItem('qiaodoumayi_platform_group_tokens') || '[]') as unknown;
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row && typeof row === 'object' && typeof (row as { key?: unknown }).key === 'string') {
          candidates.push((row as { key: string }).key);
        }
      }
    }
  } catch {
    /* ignore unreadable local keys */
  }
  return candidates;
}

function readCachedUserInfo(): PlatformUserInfo | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PLATFORM_USER_SELF_CACHE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as PlatformUserInfo;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedUserInfo(userInfo: PlatformUserInfo) {
  try {
    localStorage.setItem(STORAGE_KEYS.PLATFORM_USER_SELF_CACHE, JSON.stringify(userInfo));
    persistPlatformEndpointState();
  } catch {
    // ignore cache failures
  }
}

function resolveAvatarUrl(userInfo: PlatformUserInfo | null): string | null {
  if (!userInfo) return null;
  const v =
    (typeof userInfo.avatar_url === 'string' && userInfo.avatar_url) ||
    (typeof userInfo.avatar === 'string' && userInfo.avatar) ||
    (typeof userInfo.image === 'string' && userInfo.image) ||
    (typeof userInfo.picture === 'string' && userInfo.picture) ||
    null;
  return v || null;
}

function resolveDisplayName(userInfo: PlatformUserInfo | null): string | null {
  if (!userInfo) return null;
  const v =
    (typeof userInfo.name === 'string' && userInfo.name) ||
    (typeof userInfo.username === 'string' && userInfo.username) ||
    null;
  return v || null;
}

function toNumberMaybe(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v.trim());
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function normalizeUserSelfPayload(raw: PlatformUserInfo): PlatformUserInfo {
  const obj = raw as Record<string, unknown>;
  const nested = obj.data;
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    return { ...obj, ...(nested as PlatformUserInfo) };
  }
  return raw;
}

function pickBalanceFromObject(obj: Record<string, unknown>): number | null {
  // 常见余额键优先级
  const directKeys = [
    'quota',
    'balance',
    'credit',
    'total_credit',
    'totalCredit',
    'remain_quota',
    'remaining_quota',
    'remainingQuota',
    'available_quota',
    'availableQuota',
  ];
  for (const k of directKeys) {
    const n = toNumberMaybe(obj[k]);
    if (n !== null) return n;
  }

  // 常见嵌套节点（data/result/user/credits）
  const nestedKeys = ['data', 'result', 'user', 'credits', 'account', 'quota_info', 'quotaInfo'];
  for (const nk of nestedKeys) {
    const child = obj[nk];
    if (child && typeof child === 'object' && !Array.isArray(child)) {
      const n = pickBalanceFromObject(child as Record<string, unknown>);
      if (n !== null) return n;
    }
  }

  return null;
}

export function usePlatformQuota() {
  const scope = useSyncExternalStore(subscribePlatformAuth, platformAuthSnapshot);
  const [globalBaseUrl, userId, systemToken] = useMemo(() => JSON.parse(scope) as string[], [scope]);
  const effectiveBaseUrl = normalizePlatformApiBaseUrl(globalBaseUrl);
  const isSoon = sharedEndpointId(globalBaseUrl) === 'soonstudio';
  const balanceToken = useMemo(
    () => (isSoon ? resolveSoonBalanceToken(readSoonBalanceCandidates(systemToken)) : ''),
    [isSoon, systemToken, scope],
  );
  const cachedUserInfo = useMemo(() => {
    const cached = readCachedUserInfo();
    if (!cached) return null;
    const accountBalance = cached.object === 'account_balance';
    return isSoon === accountBalance ? cached : null;
  }, [scope, isSoon]);
  const [state, setState] = useState<{ scope: string; loading: boolean; error: string | null; userInfo: PlatformUserInfo | null }>(
    () => ({ scope, loading: false, error: null, userInfo: cachedUserInfo }),
  );
  const userInfo = state.scope === scope ? state.userInfo : cachedUserInfo;

  const refreshInFlightRef = useRef<AbortController | null>(null);
  const lastRefreshAtRef = useRef(0);

  const refreshOnce = useCallback(async () => {
    if (isSoon ? !balanceToken : (!systemToken || !userId)) return;

    refreshInFlightRef.current?.abort();
    const ac = new AbortController();
    refreshInFlightRef.current = ac;

    const assertCurrent = platformRequestGuard({ baseUrl: effectiveBaseUrl, systemToken, userId }, ac.signal);
    setState(previous => ({ scope, loading: true, error: null, userInfo: previous.scope === scope ? previous.userInfo : cachedUserInfo }));
    const failureLabel = isSoon ? '获取积分余额失败' : '获取用户信息失败';
    try {
      assertCurrent();
      const userJson = isSoon
        ? {
            object: 'account_balance',
            unit: 'credits',
            balance: await fetchSoonAccountBalance(globalBaseUrl, balanceToken, ac.signal),
          }
        : normalizeUserSelfPayload(
            await fetchPlatformUserSelf({
              baseUrl: effectiveBaseUrl,
              systemToken,
              userId,
              signal: ac.signal,
            }),
          );
      assertCurrent();
      setState({ scope, userInfo: userJson, loading: false, error: null });
      writeCachedUserInfo(userJson);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      const msg = e instanceof Error ? e.message : String(e);
      const sanitized = sanitizePlatformUserFacingMessage(msg, failureLabel);
      if (refreshInFlightRef.current === ac && !ac.signal.aborted) setState(previous => ({ ...previous, error: sanitized.startsWith(failureLabel) ? sanitized : `${failureLabel}：${sanitized}` }));
    } finally {
      if (refreshInFlightRef.current === ac && !ac.signal.aborted) setState(previous => previous.scope === scope ? { ...previous, loading: false } : previous);
    }
  }, [isSoon, balanceToken, systemToken, userId, effectiveBaseUrl, globalBaseUrl, scope, cachedUserInfo]);

  useEffect(() => {
    if (isSoon ? !balanceToken : (!systemToken || !userId)) {
      refreshInFlightRef.current?.abort();
      setState({ scope, userInfo: null, error: null, loading: false });
      return;
    }
    void refreshOnce();
    return () => refreshInFlightRef.current?.abort();
  }, [isSoon, balanceToken, systemToken, userId, scope, refreshOnce]);

  useEffect(() => {
    const onApiTaskSent = () => {
      if (isSoon ? !balanceToken : (!systemToken || !userId)) return;
      const now = Date.now();
      // 防止一次点击触发多路并发请求导致短时间重复刷新
      if (now - lastRefreshAtRef.current < 1500) return;
      lastRefreshAtRef.current = now;
      void refreshOnce();
    };

    window.addEventListener(QUOTA_REFRESH_EVENT, onApiTaskSent as EventListener);
    return () => {
      window.removeEventListener(QUOTA_REFRESH_EVENT, onApiTaskSent as EventListener);
      refreshInFlightRef.current?.abort();
    };
  }, [isSoon, balanceToken, systemToken, userId, effectiveBaseUrl, refreshOnce]);

  const balance = useMemo(() => {
    if (!userInfo) return null;
    if (isSoon) return parseSoonAccountBalance(userInfo);
    return pickBalanceFromObject(userInfo as Record<string, unknown>);
  }, [userInfo, isSoon]);

  return {
    loading: state.scope === scope && state.loading,
    error: state.scope === scope ? state.error : null,
    balance,
    balanceIsCredits: isSoon,
    balanceTokenPresent: Boolean(balanceToken),
    avatarUrl: resolveAvatarUrl(userInfo),
    displayName: resolveDisplayName(userInfo),
    systemTokenPresent: Boolean(systemToken),
    userIdPresent: Boolean(userId),
  };
}
