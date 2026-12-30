import { isKlingNativeOfficialModel } from '../config/klingOfficial';
import { getOfficialImageConfig } from '../config/officialImageModels';
import { isGoogleOfficialModel } from '../config/googleOfficialModels';
import { isAntigravityModel } from '../config/antigravityModels';
import { geminiWebMode } from '../config/geminiWebModels';
import {
  resolveNanoBananaProComflyApiModelName,
  GEN_NODE_EXCLUDED_TOOL_CONFIG_MODEL_IDS,
} from '../config/api.constants';
import {
  isFalCanvasModelId,
  normalizePricingLookupModelName,
  pricingResolutionSuffixes,
  resolveFalCanvasPricingBaseName,
} from './platformFalPricing';
import { normalizePlatformApiBaseUrl, platformApiFetch, type PlatformAuth } from './platformApi';
import { persistPlatformEndpointState, platformAuthSnapshot, platformRequestGuard } from './platformEndpointState';
import { normalizeSoonStudioPricing, soonStudioGroupPriceDetail, type SoonModelPrice, type SoonSellDiscounts } from './soonStudioPricing';
import { sharedEndpointId } from '../config/endpointConnections';
import { isOpenRouterModel, isOpenRouterUrl } from '../config/openRouterModels';
import { HAPPY_WAN_COMFLY_MODEL_ID, isHappyWanComflyModel } from './happyWanComfly';
import { isSoonStudioOpenRouterSend, soonOpenRouterChannelTokenGroups } from './openRouterSoon';
import { getRunwareSendPlatform, isRunwareModel } from './runwareSoon';
import { isReplicateModel } from './replicate';
import { isRunningHubModel } from './runningHubApi';
import type { SavedApiKeyItem } from './savedApiKeys';
import {
    notifySavedApiKeysChanged,
    savedApiKeyIdFromPlatformGroup,
    SAVED_API_KEYS_STORAGE_KEY,
    DELETED_API_KEY_IDS_STORAGE_KEY,
    loadDeletedApiKeyIds,
    isDeletedApiKeyId,
} from './savedApiKeys';
import { isDeepSeekOfficialChatModel, isDeepSeekOfficialUrl } from './deepseekOfficial';
import { isMimoOfficialChatModel, isMimoOfficialUrl } from './mimoOfficial';

/** New-API 内部算力：1 USD = 500000 quota */
export const PLATFORM_QUOTA_PER_USD = 500_000;

export const PLATFORM_GROUP_TOKENS_STORAGE_KEY = 'qiaodoumayi_platform_group_tokens';
export const PLATFORM_GROUP_TOKENS_CHANGED_EVENT = 'qiaodoumayi_platform_group_tokens_changed';
export const PLATFORM_PRICING_CACHE_STORAGE_KEY = 'qiaodoumayi_platform_pricing_cache_v1';
export const PLATFORM_GROUP_AUTO = '__auto__';
/** 使用设置页该模型 API KEY 字段（非平台 qdm 分组令牌） */
export const PLATFORM_GROUP_MODEL_KEY = '__model_key__';
export const PLATFORM_GROUP_MODEL_KEY_LABEL = '模型 Key';

/**
 * 令牌/分组显示名：首字母大写，其余小写（中文不受影响）。
 * 保留「模型 Key」「默认」等固定文案；「自动（xxx）/自动·xxx」只格式化分组名。
 */
export function formatPlatformGroupDisplayLabel(raw: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return s;
  if (s === PLATFORM_GROUP_MODEL_KEY_LABEL || s === 'Key' || s === '默认') return s;

  const autoParen = s.match(/^自动[（(](.+)[）)]$/);
  if (autoParen) {
    return `自动（${formatPlatformGroupDisplayLabel(autoParen[1])}）`;
  }
  const autoDot = s.match(/^自动·(.+)$/);
  if (autoDot) {
    return `自动·${formatPlatformGroupDisplayLabel(autoDot[1])}`;
  }

  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

export const PLATFORM_ASYNC_TASK_PRICE_HINT = '具体看异步任务的价格为准';
/** 分组列表窄列展示用（完整说明见 title / 悬停） */
export const PLATFORM_ASYNC_TASK_PRICE_HINT_SHORT = '异步任务计价';
export const PLATFORM_TOKEN_NAME_PREFIX = 'qdm-';

export type PlatformGroupTokenItem = {
  group: string;
  key: string;
  tokenId?: number;
  name: string;
  updatedAt: number;
};

export type PricingModelEntry = {
  model_name: string;
  enable_groups?: string[];
  tags?: string;
  /** 0=倍率(Token)，1=固定价格(按次) */
  quota_type?: number;
  model_price?: number;
  model_ratio?: number;
  completion_ratio?: number;
  /** 图像类按量倍率（部分模型与 model_ratio 并存） */
  image_ratio?: number;
  soonStudio?: SoonModelPrice;
};

export type PricingCache = {
  source?: 'soonstudio';
  /** 这份价格表属于哪个站。切站后不能拿另一站的渠道来筛模型 Key。 */
  endpointId?: string;
  soonSellDiscounts?: SoonSellDiscounts;
  fetchedAt: number;
  autoGroups: string[];
  /** pricing 里模型 enable_groups 的并集（用于模型路由） */
  allGroups: string[];
  /** 账号实际可分配给令牌的渠道分组（pricing.usable_group） */
  usableGroups: string[];
  usableGroupLabels: Record<string, string>;
  /** 渠道分组倍率 group_ratio */
  groupRatio: Record<string, number>;
  models: PricingModelEntry[];
};

type PlatformApiEnvelope<T> = {
  success?: boolean;
  message?: string;
  data?: T;
};

type RemoteTokenItem = {
  id?: number;
  name?: string;
  key?: string;
  /** 标准 New-API 单分组 */
  group?: string;
  /** Comfly 等 fork：逗号分隔的多选渠道分组 */
  groups?: string;
  params?: string;
  status?: number;
  unlimited_quota?: boolean;
  expired_time?: number;
  remain_quota?: number;
  model_limits_enabled?: boolean;
  model_limits?: string;
  allow_ips?: string;
  cross_group_retry?: boolean;
  notice_threshold?: number;
};

function parseRemoteTokenGroups(token: RemoteTokenItem | undefined | null): string[] {
  if (!token) return [];
  const fromGroups = String(token.groups || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (fromGroups.length > 0) return fromGroups;

  const legacyGroup = String(token.group || '').trim();
  if (legacyGroup) return [legacyGroup];

  if (token.params) {
    try {
      const parsed = JSON.parse(token.params) as Record<string, unknown>;
      const fromParams = String(parsed.group || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (fromParams.length > 0) return fromParams;
    } catch {
      // ignore invalid params json
    }
  }
  return [];
}

function remoteTokenMatchesGroup(token: RemoteTokenItem | undefined | null, group: string): boolean {
  const groups = parseRemoteTokenGroups(token);
  if (groups.length === 1 && groups[0] === group) return true;
  if (groups.includes(group) && groups.length === 1) return true;
  return inferGroupFromPlatformTokenName(String(token?.name || '')) === group;
}

function remoteTokenGroup(token: RemoteTokenItem | undefined | null): string {
  return parseRemoteTokenGroups(token)[0] || '';
}

function buildRemoteTokenGroupPayload(group: string): { group: string; groups: string } {
  return { group, groups: group };
}

function inferGroupFromPlatformTokenName(name: string | undefined | null): string {
  const n = String(name || '').trim();
  if (!n.startsWith(PLATFORM_TOKEN_NAME_PREFIX)) return '';
  return n.slice(PLATFORM_TOKEN_NAME_PREFIX.length).trim();
}

/** qdm-* 令牌以名称为准解析分组（列表 API 常缺 groups 或误填 default） */
function resolveRemotePlatformTokenGroup(token: RemoteTokenItem): string {
  const tokenName = String(token.name || '').trim();
  if (tokenName.startsWith(PLATFORM_TOKEN_NAME_PREFIX)) {
    const fromName = inferGroupFromPlatformTokenName(tokenName);
    if (fromName) return fromName;
  }
  return remoteTokenGroup(token);
}

function findRemoteTokenByGroupName(
  remoteTokens: RemoteTokenItem[],
  group: string,
): RemoteTokenItem | undefined {
  const name = buildTokenName(group);
  return remoteTokens.find(
    (t) =>
      t.status !== 2 &&
      String(t.name || '').trim() === name &&
      String(t.name || '').startsWith(PLATFORM_TOKEN_NAME_PREFIX),
  );
}

function findRemoteTokenByGroup(
  remoteTokens: RemoteTokenItem[],
  group: string,
): RemoteTokenItem | undefined {
  const byName = findRemoteTokenByGroupName(remoteTokens, group);
  if (byName) return byName;
  return remoteTokens.find((t) => {
    if (t.status === 2) return false;
    const tokenName = String(t.name || '').trim();
    if (!tokenName.startsWith(PLATFORM_TOKEN_NAME_PREFIX)) return false;
    if (remoteTokenGroup(t) === group) return true;
    return resolveRemotePlatformTokenGroup(t) === group;
  });
}

function collectRemotePlatformTokensByGroup(
  remoteTokens: RemoteTokenItem[],
): Map<string, RemoteTokenItem> {
  const map = new Map<string, RemoteTokenItem>();
  for (const token of remoteTokens) {
    if (token.status === 2) continue;
    const tokenName = String(token.name || '').trim();
    if (!tokenName.startsWith(PLATFORM_TOKEN_NAME_PREFIX)) continue;
    const group = resolveRemotePlatformTokenGroup(token);
    if (!group) continue;
    const prev = map.get(group);
    if (!prev || (token.id || 0) > (prev.id || 0)) {
      map.set(group, token);
    }
  }
  return map;
}

const GROUP_TAG_COLORS: Record<string, { color: string; textColor: string }> = {
  default: { color: '#e5e7eb', textColor: '#374151' },
  origin: { color: '#fce7f3', textColor: '#9d174d' },
  ssvip: { color: '#dcfce7', textColor: '#365314' },
  svip: { color: '#fee2e2', textColor: '#991b1b' },
  vvip: { color: '#fee2e2', textColor: '#7f1d1d' },
  vip: { color: '#cffafe', textColor: '#155e75' },
  fal: { color: '#dbeafe', textColor: '#1e40af' },
  'fal.ai-all': { color: '#dbeafe', textColor: '#1e40af' },
  cc: { color: '#ede9fe', textColor: '#5b21b6' },
  'cc优质': { color: '#ffedd5', textColor: '#9a3412' },
  'sora-vip': { color: '#e0e7ff', textColor: '#3730a3' },
  'claude优质': { color: '#dbeafe', textColor: '#334155' },
  'claude官': { color: '#dbeafe', textColor: '#334155' },
  'claude标准': { color: '#fef9c3', textColor: '#854d0e' },
  'openai优质-高速': { color: '#ffedd5', textColor: '#9a3412' },
  'openai盲-优质': { color: '#dcfce7', textColor: '#365314' },
  'AZ-优质': { color: '#f3e8ff', textColor: '#6b21a8' },
  '国内专线': { color: '#e0f2fe', textColor: '#1e3a8a' },
  '国内专线2': { color: '#e0e7ff', textColor: '#312e81' },
  'gemini优质': { color: '#dcfce7', textColor: '#365314' },
  'gemini-t3': { color: '#ffedd5', textColor: '#9a3412' },
  'gemini-noretry': { color: '#fef9c3', textColor: '#854d0e' },
  'image标准': { color: '#e0f2fe', textColor: '#0c4a6e' },
  'aws-claude': { color: '#dbeafe', textColor: '#334155' },
  'veo&grok-优质1': { color: '#e0e7ff', textColor: '#312e81' },
  'veo&grok-优质2': { color: '#ede9fe', textColor: '#5b21b6' },
  'veo&grok-备用1': { color: '#dbeafe', textColor: '#1e3a8a' },
  'veo&grok-备用2': { color: '#e0f2fe', textColor: '#0c4a6e' },
  '国产特价': { color: '#dcfce7', textColor: '#365314' },
};

/** 与 SettingsPanel KEY_TAG_PRESETS / CUSTOM_TAG_COLOR_ROTATION 一致 */
const GROUP_TAG_COLOR_FALLBACK_PALETTE: { color: string; textColor: string }[] = [
  { color: '#e0e7ff', textColor: '#312e81' },
  { color: '#fce7f3', textColor: '#9d174d' },
  { color: '#dcfce7', textColor: '#365314' },
  { color: '#ffedd5', textColor: '#9a3412' },
  { color: '#e0f2fe', textColor: '#0c4a6e' },
  { color: '#ede9fe', textColor: '#5b21b6' },
  { color: '#fef9c3', textColor: '#854d0e' },
  { color: '#fee2e2', textColor: '#991b1b' },
];

const SOON_FAL_CHANNEL_GROUPS = ['fal', 'fal.ai-all', 'media'];

/** Soon 上走 Fal 队列的分组令牌，不包含 default / origin 等聊天分组。 */
export function isSoonFalChannelGroup(group: string): boolean {
  const name = group.trim().toLowerCase();
  return SOON_FAL_CHANNEL_GROUPS.includes(name) || name.startsWith('fal.') || name.startsWith('fal-') || name.startsWith('fal/');
}

function currentGatewayIsSoon(): boolean {
  try {
    return sharedEndpointId(localStorage.getItem('qiaodoumayi_global_base_url') || '') === 'soonstudio';
  } catch {
    return false;
  }
}

function soonFalChannelTokenGroups(groups: string[]): string[] {
  const present = new Set(groups);
  const ordered = SOON_FAL_CHANNEL_GROUPS.filter((group) => present.has(group));
  for (const group of groups) {
    if (isSoonFalChannelGroup(group) && !ordered.includes(group)) ordered.push(group);
  }
  return ordered;
}

const GROUP_PRIORITY = [
  'default',
  'origin',
  'ssvip',
  'svip',
  'vip',
  'vvip',
  'fal',
  'fal.ai-all',
  'openai优质-高速',
  'claude官',
  'claude优质',
  'cc',
  'cc优质',
  'gemini优质',
  'AZ-优质',
  '国内专线',
  '国内专线2',
  'image标准',
  'aws-claude',
  'gemini-noretry',
  'gemini-t3',
  'veo&grok-优质1',
  'veo&grok-优质2',
  'veo&grok-备用1',
  'veo&grok-备用2',
  'sora-vip',
];

export function getPlatformGroupTagColors(group: string): { color: string; textColor: string } {
  if (group === PLATFORM_GROUP_MODEL_KEY) {
    return { color: '#e2e8f0', textColor: '#334155' };
  }
  return colorForGroup(group);
}

function colorForGroup(group: string): { color: string; textColor: string } {
  if (GROUP_TAG_COLORS[group]) return GROUP_TAG_COLORS[group];
  let hash = 0;
  for (let i = 0; i < group.length; i += 1) hash = (hash * 31 + group.charCodeAt(i)) >>> 0;
  const palette = GROUP_TAG_COLOR_FALLBACK_PALETTE;
  return palette[hash % palette.length];
}

function notifyPlatformGroupTokensChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(PLATFORM_GROUP_TOKENS_CHANGED_EVENT));
}

let platformGroupTokensCacheKey = '';
let platformGroupTokensCache: PlatformGroupTokenItem[] | null = null;

export function loadPlatformGroupTokens(): PlatformGroupTokenItem[] {
  try {
    const raw = localStorage.getItem(PLATFORM_GROUP_TOKENS_STORAGE_KEY) ?? '';
    if (platformGroupTokensCache && raw === platformGroupTokensCacheKey) {
      return platformGroupTokensCache.filter((item) => !isDeletedApiKeyId(`platform-group-${item.group}`));
    }
    const parsed = raw ? (JSON.parse(raw) as PlatformGroupTokenItem[]) : [];
    if (!Array.isArray(parsed)) {
      platformGroupTokensCacheKey = raw;
      platformGroupTokensCache = [];
      return [];
    }
    const items = parsed
      .filter((x) => x && typeof x.group === 'string' && String(x.key || '').trim())
      .map((x) => ({
        group: String(x.group).trim(),
        key: normalizePlatformTokenKey(String(x.key || '').trim()),
        tokenId: typeof x.tokenId === 'number' ? x.tokenId : undefined,
        name: String(x.name || `${PLATFORM_TOKEN_NAME_PREFIX}${x.group}`),
        updatedAt: typeof x.updatedAt === 'number' ? x.updatedAt : Date.now(),
      }))
      .filter((x) => isValidStoredTokenKey(x.key) && !isDeletedApiKeyId(`platform-group-${x.group}`));
    platformGroupTokensCacheKey = raw;
    platformGroupTokensCache = items;
    return items;
  } catch {
    return [];
  }
}

export function savePlatformGroupTokens(items: PlatformGroupTokenItem[]): void {
  items = items.filter((item) => !isDeletedApiKeyId(`platform-group-${item.group}`));
  const json = JSON.stringify(items);
  localStorage.setItem(PLATFORM_GROUP_TOKENS_STORAGE_KEY, json);
  platformGroupTokensCacheKey = json;
  platformGroupTokensCache = items;
  persistPlatformEndpointState();
  notifyPlatformGroupTokensChanged();
}

export function resetPlatformTokenMemoryCaches(): void {
  platformGroupTokensCacheKey = '';
  platformGroupTokensCache = null;
  pricingCacheKey = '';
  pricingCacheMem = null;
}

export function getPlatformGroupToken(group: string | undefined | null): PlatformGroupTokenItem | undefined {
  const g = String(group || '').trim();
  if (!g || g === PLATFORM_GROUP_AUTO) return undefined;
  return loadPlatformGroupTokens().find((item) => item.group === g);
}

let pricingCacheKey = '';
let pricingCacheMem: PricingCache | null = null;

export function loadPricingCache(): PricingCache | null {
  try {
    const raw = localStorage.getItem(PLATFORM_PRICING_CACHE_STORAGE_KEY) ?? '';
    if (!raw) {
      pricingCacheKey = '';
      pricingCacheMem = null;
      return null;
    }
    if (pricingCacheMem && raw === pricingCacheKey) return pricingCacheMem;
    const parsed = JSON.parse(raw) as PricingCache;
    if (!parsed || !Array.isArray(parsed.models)) return null;
    if (!Array.isArray(parsed.allGroups)) parsed.allGroups = ['default'];
    if (!Array.isArray(parsed.usableGroups)) parsed.usableGroups = parsed.allGroups;
    if (!parsed.usableGroupLabels) parsed.usableGroupLabels = {};
    if (!parsed.groupRatio || typeof parsed.groupRatio !== 'object') parsed.groupRatio = {};
    pricingCacheKey = raw;
    pricingCacheMem = parsed;
    return parsed;
  } catch {
    return null;
  }
}

/** 当前站才能用这份价格表。Soon 的目录不能拿来筛 Comfy / T8，反过来也不行。 */
export function pricingCacheForActiveSite(
  pricing: PricingCache | null,
  baseUrl?: string | null,
): PricingCache | null {
  if (!pricing) return null;
  const site = sharedEndpointId(
    baseUrl ?? (typeof localStorage !== 'undefined' ? localStorage.getItem('qiaodoumayi_global_base_url') || '' : ''),
  );
  if (pricing.endpointId && site && pricing.endpointId !== site) return null;
  if (site === 'soonstudio') return pricing.source === 'soonstudio' ? pricing : null;
  if (pricing.source === 'soonstudio') return null;
  return pricing;
}

function pricingForLookup(pricing?: PricingCache | null): PricingCache | null {
  if (pricing === undefined) return pricingCacheForActiveSite(loadPricingCache());
  return pricing;
}

export function savePricingCache(cache: PricingCache): void {
  const site = sharedEndpointId(localStorage.getItem('qiaodoumayi_global_base_url') || '');
  const stamped: PricingCache = site ? { ...cache, endpointId: site } : cache;
  const json = JSON.stringify(stamped);
  localStorage.setItem(PLATFORM_PRICING_CACHE_STORAGE_KEY, json);
  pricingCacheKey = json;
  pricingCacheMem = stamped;
  persistPlatformEndpointState();
  window.dispatchEvent(new CustomEvent(PLATFORM_GROUP_TOKENS_CHANGED_EVENT));
}

function getGroupRatioFromCache(cache: PricingCache, group: string): number {
  const ratio = cache.groupRatio?.[group];
  if (typeof ratio === 'number' && Number.isFinite(ratio) && ratio > 0) return ratio;
  return 1;
}

const pricingRefreshes = new Map<string, Promise<PricingCache | null>>();

/** 同步当前平台公开价格；同一状态下的并发刷新共用请求。 */
export function refreshPricingCacheFromPlatform(baseUrl: string, auth?: PlatformAuth): Promise<PricingCache | null> {
  const root = String(baseUrl || '').trim();
  if (!root) return Promise.resolve(null);
  const key = `${root}|${platformAuthSnapshot()}`;
  const existing = pricingRefreshes.get(key);
  if (existing) return existing;
  const request = fetchPricingGroups(auth || { baseUrl: root, systemToken: '', userId: '' })
    .catch(() => null).finally(() => pricingRefreshes.delete(key));
  pricingRefreshes.set(key, request);
  return request;
}

function extractRemoteTokens(payload: unknown): RemoteTokenItem[] {
  if (!payload || typeof payload !== 'object') return [];
  const root = payload as Record<string, unknown>;
  const data = root.data;
  if (Array.isArray(data)) return data as RemoteTokenItem[];
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as RemoteTokenItem[];
    if (Array.isArray(obj.tokens)) return obj.tokens as RemoteTokenItem[];
  }
  return [];
}

function extractRemoteTokensPage(payload: unknown): { items: RemoteTokenItem[]; total: number } {
  const items = extractRemoteTokens(payload);
  let total = items.length;
  if (payload && typeof payload === 'object') {
    const data = (payload as Record<string, unknown>).data;
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const obj = data as Record<string, unknown>;
      if (typeof obj.total === 'number') total = obj.total;
    }
  }
  return { items, total };
}

async function fetchRemoteTokensPage(
  auth: PlatformAuth,
  params: { page: number; pageSize: number; keyword?: string; useComflyPaging: boolean },
  signal?: AbortSignal,
): Promise<{ items: RemoteTokenItem[]; total: number }> {
  const keywordQuery = params.keyword ? `&keyword=${encodeURIComponent(params.keyword)}` : '';
  const path = params.useComflyPaging
    ? `/api/token/?page=${params.page}&page_size=${params.pageSize}${keywordQuery}`
    : `/api/token/?p=${params.page - 1}&size=${params.pageSize}${keywordQuery}`;
  const payload = await platformApiFetch<PlatformApiEnvelope<unknown>>({ auth, path, signal });
  return extractRemoteTokensPage(payload);
}

function extractCreatedTokenKey(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const root = payload as Record<string, unknown>;
  if (typeof root.data === 'string') return normalizePlatformTokenKey(root.data);
  if (root.data && typeof root.data === 'object') {
    const data = root.data as Record<string, unknown>;
    const key = String(data.key || data.token || '').trim();
    if (key) return normalizePlatformTokenKey(key);
  }
  if (typeof root.key === 'string') return normalizePlatformTokenKey(root.key);
  return '';
}

const PLATFORM_KEY_BATCH_CHUNK = 6;
const PLATFORM_KEY_BATCH_DELAY_MS = 1800;
const PLATFORM_KEY_SINGLE_DELAY_MS = 900;
/** 平台未部署 batch/keys 时逐条拉取间隔（避免 429） */
const PLATFORM_KEY_FALLBACK_DELAY_MS = 1800;
const PLATFORM_KEY_RATE_LIMIT_WAIT_MS = 3000;
const PLATFORM_KEY_POST_BATCH_WAIT_MS = 2500;

/** 部分 Comfly 部署尚未上线 POST /api/token/batch/keys，探测后跳过以免 404 风暴 */
const platformBatchKeysAvailable = new Map<string, boolean>();
const platformHasBatchKeys = (auth: PlatformAuth) => platformBatchKeysAvailable.get(normalizePlatformApiBaseUrl(auth.baseUrl));

function sleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

function isPlatformRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|too many|rate.?limit|频率|过于频繁|请求过多/i.test(msg);
}

function isPlatformNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b404\b|not\s*found/i.test(msg);
}

function markPlatformBatchKeysUnavailable(auth: PlatformAuth): void {
  platformBatchKeysAvailable.set(normalizePlatformApiBaseUrl(auth.baseUrl), false);
}

async function resolvePlatformBatchKeysAvailable(
  auth: PlatformAuth,
  signal?: AbortSignal,
): Promise<boolean> {
  const cached = platformHasBatchKeys(auth);
  if (cached !== undefined) return cached;
  let available = false;
  try {
    await platformApiFetch({
      auth,
      path: '/api/token/batch/keys',
      method: 'POST',
      body: { ids: [] },
      signal,
      assertSuccess: false,
      timeoutSecs: 15,
    });
    available = true;
  } catch (e) {
    if (isPlatformNotFoundError(e)) {
      available = false;
    } else {
      // 401/400/429 等说明路由存在，仅鉴权或参数问题
      available = true;
    }
  }
  platformBatchKeysAvailable.set(normalizePlatformApiBaseUrl(auth.baseUrl), available);
  return available;
}

function ingestBatchKeysIntoMap(keys: unknown, map: Map<number, string>): void {
  if (Array.isArray(keys)) {
    for (const row of keys) {
      if (!row || typeof row !== 'object') continue;
      const item = row as Record<string, unknown>;
      const id = Number(item.id ?? item.token_id);
      const key = normalizePlatformTokenKey(String(item.key ?? item.token ?? ''));
      if (id > 0 && isValidStoredTokenKey(key)) map.set(id, key);
    }
    return;
  }
  if (keys && typeof keys === 'object') {
    for (const [idStr, rawKey] of Object.entries(keys as Record<string, unknown>)) {
      const key =
        typeof rawKey === 'string'
          ? normalizePlatformTokenKey(rawKey)
          : normalizePlatformTokenKey(String((rawKey as Record<string, unknown>)?.key ?? ''));
      if (isValidStoredTokenKey(key)) map.set(Number(idStr), key);
    }
  }
}

/** 平台列表接口返回的是打码 key（含 * 或省略号），不可用于调用 */
export function isValidStoredTokenKey(key: string | undefined | null): boolean {
  const k = String(key || '').trim();
  if (!k || k.includes('*') || k.includes('...') || k.includes('…')) return false;
  const body = k.startsWith('sk-') ? k.slice(3) : k;
  return body.length >= 16;
}

/** New-API 数据库存 key 无 sk- 前缀；调用时两种都可，展示统一带 sk- */
export function normalizePlatformTokenKey(raw: string | undefined | null): string {
  const k = String(raw || '').trim();
  if (!k || k.includes('*')) return '';
  if (k.startsWith('sk-')) return k;
  return `sk-${k}`;
}

function extractTokenId(payload: unknown): number | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const root = payload as Record<string, unknown>;
  if (typeof root.id === 'number') return root.id;
  if (root.data && typeof root.data === 'object') {
    const id = (root.data as RemoteTokenItem).id;
    if (typeof id === 'number') return id;
  }
  return undefined;
}

function buildTokenName(group: string): string {
  const raw = `${PLATFORM_TOKEN_NAME_PREFIX}${group}`;
  return raw.length <= 30 ? raw : raw.slice(0, 30);
}

function syncSavedApiKeysFromPlatformGroups(items: PlatformGroupTokenItem[], baseUrl: string): void {
  type SavedRow = SavedApiKeyItem;
  let existing: SavedRow[] = [];
  try {
    const raw = localStorage.getItem(SAVED_API_KEYS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as SavedRow[]) : [];
    if (Array.isArray(parsed)) existing = parsed.filter((x) => x && String(x.key || '').trim());
  } catch {
    existing = [];
  }

  const next: SavedRow[] = existing.filter(
    (row) => !String(row.id || '').startsWith('platform-group-') && !isDeletedApiKeyId(row.id),
  );
  const endpointId = sharedEndpointId(baseUrl);

  for (const item of items) {
    if (isDeletedApiKeyId(`platform-group-${item.group}`)) continue;
    const colors = colorForGroup(item.group);
    const label = item.group;
    const savedId = `platform-group-${item.group}`;
    next.push({
      id: savedId,
      key: item.key,
      label,
      color: colors.color,
      textColor: colors.textColor,
      ...(endpointId ? { endpointId } : {}),
    });
  }

  localStorage.setItem(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify(next));
  persistPlatformEndpointState();
  notifySavedApiKeysChanged();
}

function normalizePricingModelEntry(raw: Record<string, unknown>): PricingModelEntry {
  const enableFromGroups = raw.enable_groups;
  const enableFromGroup = raw.enable_group;
  let enable_groups: string[] | undefined;
  if (Array.isArray(enableFromGroups)) {
    enable_groups = enableFromGroups.map(String).filter(Boolean);
  } else if (Array.isArray(enableFromGroup)) {
    enable_groups = enableFromGroup.map(String).filter(Boolean);
  }
  return {
    model_name: String(raw.model_name || '').trim(),
    enable_groups,
    tags: raw.tags != null ? String(raw.tags) : undefined,
    quota_type: typeof raw.quota_type === 'number' ? raw.quota_type : undefined,
    model_price: typeof raw.model_price === 'number' ? raw.model_price : undefined,
    model_ratio: typeof raw.model_ratio === 'number' ? raw.model_ratio : undefined,
    completion_ratio: typeof raw.completion_ratio === 'number' ? raw.completion_ratio : undefined,
    image_ratio: typeof raw.image_ratio === 'number' ? raw.image_ratio : undefined,
  };
}

function parseGroupRatio(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = typeof v === 'number' ? v : Number(v);
    if (Number.isFinite(n)) out[String(k)] = n;
  }
  return out;
}

export async function fetchPricingGroups(auth: PlatformAuth, signal?: AbortSignal): Promise<PricingCache> {
  const assertCurrent = platformRequestGuard(auth, signal);
  assertCurrent();
  if (sharedEndpointId(auth.baseUrl) === 'soonstudio') {
    const payload = await platformApiFetch({
      auth: { baseUrl: auth.baseUrl, systemToken: '', userId: '' },
      path: '/api/web/catalog-overrides', signal,
    });
    assertCurrent();
    const cache = normalizeSoonStudioPricing(payload);
    savePricingCache(cache);
    return cache;
  }
  const payload = await platformApiFetch<PlatformApiEnvelope<{ data?: PricingModelEntry[] }> | PricingModelEntry[]>(
    { auth, path: '/api/pricing', signal, assertSuccess: false },
  );

  let autoGroups: string[] = [];
  let models: PricingModelEntry[] = [];
  let usableGroupLabels: Record<string, string> = {};
  let groupRatio: Record<string, number> = {};
  if (Array.isArray(payload)) {
    models = payload
      .filter((m) => m && typeof m === 'object')
      .map((m) => normalizePricingModelEntry(m as Record<string, unknown>));
  } else if (payload && typeof payload === 'object') {
    const root = payload as Record<string, unknown>;
    if (Array.isArray(root.auto_groups)) autoGroups = root.auto_groups.map(String);
    groupRatio = parseGroupRatio(root.group_ratio);
    if (root.usable_group && typeof root.usable_group === 'object' && !Array.isArray(root.usable_group)) {
      usableGroupLabels = Object.fromEntries(
        Object.entries(root.usable_group as Record<string, unknown>).map(([k, v]) => [String(k), String(v ?? k)]),
      );
    }
    let rawModels: unknown[] = [];
    if (Array.isArray(root.data)) rawModels = root.data;
    else if (root.data && typeof root.data === 'object' && Array.isArray((root.data as Record<string, unknown>).data)) {
      rawModels = (root.data as { data: unknown[] }).data;
    }
    models = rawModels
      .filter((m) => m && typeof m === 'object')
      .map((m) => normalizePricingModelEntry(m as Record<string, unknown>))
      .filter((m) => m.model_name);
  }

  const groupSet = new Set<string>(autoGroups);
  for (const model of models) {
    for (const g of model.enable_groups || []) {
      if (g) groupSet.add(String(g));
    }
  }
  if (groupSet.size === 0) groupSet.add('default');

  const sortGroups = (groups: string[]) =>
    [...groups].sort((a, b) => {
      const ai = GROUP_PRIORITY.indexOf(a);
      const bi = GROUP_PRIORITY.indexOf(b);
      if (ai >= 0 && bi >= 0) return ai - bi;
      if (ai >= 0) return -1;
      if (bi >= 0) return 1;
      return a.localeCompare(b, 'zh-CN');
    });

  const allGroups = sortGroups(Array.from(groupSet));
  // 没有 usable_group 时不要伪造 ['default']，否则底栏会把一键令牌生成的其它分组全部滤掉
  const usableGroups = sortGroups(
    Object.keys(usableGroupLabels).length > 0 ? Object.keys(usableGroupLabels) : [],
  );

  const cache: PricingCache = {
    fetchedAt: Date.now(),
    autoGroups: autoGroups.length ? autoGroups : ['default'],
    allGroups,
    usableGroups,
    usableGroupLabels,
    groupRatio,
    models,
  };
  assertCurrent();
  savePricingCache(cache);
  return cache;
}

/** 用户账号实际可分配给令牌的分组（与平台编辑令牌下拉一致） */
export async function fetchUserSelfGroups(
  auth: PlatformAuth,
  signal?: AbortSignal,
): Promise<Record<string, string>> {
  const payload = await platformApiFetch<PlatformApiEnvelope<Record<string, unknown>>>({
    auth,
    path: '/api/user/self/groups',
    signal,
  });
  const data = payload?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  return Object.fromEntries(
    Object.entries(data).map(([k, v]) => {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const desc = String((v as Record<string, unknown>).desc ?? k);
        return [String(k), desc];
      }
      return [String(k), String(v ?? k)];
    }),
  );
}

async function fetchComflyAssignableGroups(
  auth: PlatformAuth,
  signal?: AbortSignal,
): Promise<Record<string, string>> {
  const payload = await platformApiFetch<PlatformApiEnvelope<unknown>>({
    auth,
    path: '/api/groups',
    signal,
  });
  const data = payload?.data;
  if (!Array.isArray(data)) return {};
  const map: Record<string, string> = {};
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const key = String(row.key || row.name || '').trim();
    if (!key) continue;
    map[key] = String(row.desc || row.name || key);
  }
  return map;
}

async function fetchUserAssignableGroups(
  auth: PlatformAuth,
  signal?: AbortSignal,
): Promise<Record<string, string>> {
  const selfGroups = await fetchUserSelfGroups(auth, signal).catch(() => ({}));
  if (Object.keys(selfGroups).length > 0) return selfGroups;
  return fetchComflyAssignableGroups(auth, signal).catch(() => ({}));
}

function resolveCanvasSyncGroups(
  pricing: PricingCache,
  userGroups: Record<string, string>,
  canvasModelNames: Set<string>,
): string[] {
  const assignable = resolveSyncGroups(pricing, userGroups);
  if (canvasModelNames.size === 0) return assignable;
  const needed = new Set<string>();
  for (const modelName of canvasModelNames) {
    for (const g of getModelEnableGroups(modelName, pricing)) {
      needed.add(g);
    }
  }
  const filtered = assignable.filter((g) => needed.has(g));
  return filtered.length > 0 ? filtered : assignable;
}

/** 与 App 画布一致的第三方 Comfly/T8Star 模型名集合 */
export function getCanvasThirdPartyModelNames(
  configs: Array<{ id?: string; modelName?: string; url?: string }>,
  globalBaseUrl: string,
  options?: { isModelHidden?: (modelId: string) => boolean; onlyWhenPlatformTokens?: boolean },
): Set<string> {
  let list = configs;
  if (options?.isModelHidden) {
    list = list.filter((c) => !options.isModelHidden!(String(c.id || '')));
  }
  const filtered = filterCanvasThirdPartyApiConfigs(list, globalBaseUrl, {
    onlyWhenPlatformTokens: options?.onlyWhenPlatformTokens ?? false,
  });
  return new Set(
    filtered.map((c) => String(c.modelName || '').trim()).filter(Boolean),
  );
}

export function getCanvasModelsForPlatformGroup(
  group: string,
  canvasModelNames: Set<string>,
): string[] {
  if (canvasModelNames.size === 0) return [];
  return getModelsForPlatformGroup(group).filter((m) => canvasModelNames.has(m));
}

export function buildCanvasPlatformGroupModelsMap(
  canvasModelNames: Set<string>,
  groups?: string[],
): Record<string, string[]> {
  const targetGroups = groups ?? loadPlatformGroupTokens().map((t) => t.group);
  const map: Record<string, string[]> = {};
  for (const group of targetGroups) {
    const models = getCanvasModelsForPlatformGroup(group, canvasModelNames);
    if (models.length > 0) map[group] = models;
  }
  return map;
}

function isPlatformTokenLimitError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    message.includes('最大') ||
    message.includes('令牌数量') ||
    message.includes('令牌上限') ||
    (lower.includes('max') && lower.includes('token'))
  );
}

export function sortPlatformGroups(groups: string[]): string[] {
  return [...groups].sort((a, b) => {
    const ai = GROUP_PRIORITY.indexOf(a);
    const bi = GROUP_PRIORITY.indexOf(b);
    if (ai >= 0 && bi >= 0) return ai - bi;
    if (ai >= 0) return -1;
    if (bi >= 0) return 1;
    return a.localeCompare(b, 'zh-CN');
  });
}

function resolveSyncGroups(pricing: PricingCache, userGroups: Record<string, string>): string[] {
  const userKeys = Object.keys(userGroups);
  const pricingKeys = pricing.usableGroups.length ? pricing.usableGroups : pricing.allGroups;
  const source = userKeys.length > 0 ? userKeys : pricingKeys;
  const allowed = new Set(pricingKeys);
  const filtered = source.filter((g) => allowed.size === 0 || allowed.has(g));
  return sortPlatformGroups(filtered.length > 0 ? filtered : ['default']);
}

/**
 * 汇总当前平台画布需要的分组列表（用于设置页手动录入/维护各分组 API Key）。
 * 合并来源：当前站价格表中的画布分组 + 本地已保存分组 + 额外传入的分组（如上次同步结果）。
 */
export function listExpectedCanvasPlatformGroups(
  baseUrl: string,
  canvasModelNames?: Set<string> | string[],
  extraGroups?: string[],
): string[] {
  const seen = new Set<string>();
  const add = (g: string | undefined | null) => {
    const name = String(g || '').trim();
    if (name && name !== PLATFORM_GROUP_AUTO && name !== PLATFORM_GROUP_MODEL_KEY) {
      seen.add(name);
    }
  };

  const pricing = pricingCacheForActiveSite(loadPricingCache(), baseUrl);
  if (pricing) {
    const isSoon = sharedEndpointId(baseUrl) === 'soonstudio';
    if (isSoon) {
      const soonGroups = pricing.usableGroups.length > 0 ? pricing.usableGroups : pricing.allGroups;
      for (const g of soonGroups) add(g);
    } else {
      const canvasSet = canvasModelNames
        ? new Set(
            (canvasModelNames instanceof Set ? [...canvasModelNames] : canvasModelNames)
              .map((m) => String(m || '').trim())
              .filter(Boolean),
          )
        : new Set<string>();
      const groups =
        canvasSet.size > 0
          ? resolveCanvasSyncGroups(pricing, {}, canvasSet)
          : resolveSyncGroups(pricing, {});
      for (const g of groups) add(g);
    }
  }

  for (const item of loadPlatformGroupTokens()) {
    add(item.group);
  }
  if (extraGroups) {
    for (const g of extraGroups) add(g);
  }
  return sortPlatformGroups([...seen]);
}

async function fetchRemoteTokens(auth: PlatformAuth, signal?: AbortSignal): Promise<RemoteTokenItem[]> {
  const pageSize = 100;
  const mergeUnique = (target: RemoteTokenItem[], batch: RemoteTokenItem[]) => {
    const seen = new Set(target.map((t) => t.id).filter(Boolean));
    for (const token of batch) {
      if (!token.id || seen.has(token.id)) continue;
      seen.add(token.id);
      target.push(token);
    }
  };

  const fetchAllPages = async (useComflyPaging: boolean, keyword?: string) => {
    const collected: RemoteTokenItem[] = [];
    for (let page = 1; page <= 50; page += 1) {
      const { items } = await fetchRemoteTokensPage(
        auth,
        { page, pageSize, keyword, useComflyPaging },
        signal,
      );
      const before = collected.length;
      mergeUnique(collected, items);
      if (items.length === 0) break;
      // 本页无新增说明已到末页或 API 重复返回同一页
      if (collected.length === before) break;
    }
    return collected;
  };

  // 拉取全部令牌后客户端过滤 qdm-*（避免 keyword 分页 total 不准只拿到第一页）
  let collected = await fetchAllPages(true).catch(() => [] as RemoteTokenItem[]);
  if (collected.length === 0) {
    collected = await fetchAllPages(false).catch(() => [] as RemoteTokenItem[]);
  }

  return collected.filter((t) => String(t.name || '').trim().startsWith(PLATFORM_TOKEN_NAME_PREFIX));
}

async function fetchRemoteTokenKeysBatch(
  auth: PlatformAuth,
  ids: number[],
  signal?: AbortSignal,
): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  const uniqueIds = [...new Set(ids.filter((id) => id > 0))];
  if (uniqueIds.length === 0) return map;

  const batchAvailable = await resolvePlatformBatchKeysAvailable(auth, signal);

  const fetchOneIdByKeyEndpoint = async (id: number) => {
    try {
      map.set(id, await fetchRemoteTokenKeyByIdResilient(auth, id, signal));
    } catch {
      // 跳过
    }
  };

  const fetchOneIdWithOptionalBatch = async (id: number) => {
    if (batchAvailable && platformHasBatchKeys(auth) !== false) {
      try {
        const payload = await platformApiFetch<PlatformApiEnvelope<{ keys?: unknown }>>({
          auth,
          path: '/api/token/batch/keys',
          method: 'POST',
          body: { ids: [id] },
          signal,
          timeoutSecs: 25,
        });
        ingestBatchKeysIntoMap(payload?.data?.keys, map);
      } catch (e) {
        if (isPlatformNotFoundError(e)) markPlatformBatchKeysUnavailable(auth);
      }
    }
    if (map.has(id)) return;
    await fetchOneIdByKeyEndpoint(id);
  };

  const fetchAllSequential = async (targetIds: number[], delayMs: number, useBatchFirst: boolean) => {
    for (let j = 0; j < targetIds.length; j += 1) {
      if (j > 0) await sleepMs(delayMs, signal);
      if (useBatchFirst) {
        await fetchOneIdWithOptionalBatch(targetIds[j]!);
      } else {
        await fetchOneIdByKeyEndpoint(targetIds[j]!);
      }
    }
  };

  // 平台未部署 batch/keys：只走 POST /api/token/:id/key，加大间隔避免 429
  if (!batchAvailable) {
    await fetchAllSequential(uniqueIds, PLATFORM_KEY_FALLBACK_DELAY_MS, false);
    return map;
  }

  // 仅补拉少量缺失 id：逐条单批（最快、最稳，不重复拉已有）
  if (uniqueIds.length <= 15) {
    await fetchAllSequential(uniqueIds, PLATFORM_KEY_SINGLE_DELAY_MS, true);
    return map;
  }

  const pullBatchChunks = async (targetIds: number[], chunkSize: number, delayMs: number) => {
    for (let i = 0; i < targetIds.length; i += chunkSize) {
      if (platformHasBatchKeys(auth) === false) return;
      const chunk = targetIds.slice(i, i + chunkSize);
      try {
        const payload = await platformApiFetch<PlatformApiEnvelope<{ keys?: unknown }>>({
          auth,
          path: '/api/token/batch/keys',
          method: 'POST',
          body: { ids: chunk },
          signal,
          timeoutSecs: 30,
          assertSuccess: false,
        });
        if (payload && typeof payload === 'object' && (payload as { success?: boolean }).success === false) {
          const msg = String((payload as { message?: string }).message || '').trim();
          if (msg && isPlatformRateLimitError(new Error(msg))) {
            await sleepMs(PLATFORM_KEY_RATE_LIMIT_WAIT_MS, signal);
            const retryPayload = await platformApiFetch<PlatformApiEnvelope<{ keys?: unknown }>>({
              auth,
              path: '/api/token/batch/keys',
              method: 'POST',
              body: { ids: chunk },
              signal,
              timeoutSecs: 30,
            });
            ingestBatchKeysIntoMap(retryPayload?.data?.keys, map);
          }
        } else {
          ingestBatchKeysIntoMap(payload?.data?.keys, map);
        }
      } catch (e) {
        if (signal?.aborted) throw e;
        if (isPlatformNotFoundError(e)) {
          markPlatformBatchKeysUnavailable(auth);
          return;
        }
        if (isPlatformRateLimitError(e)) {
          await sleepMs(PLATFORM_KEY_RATE_LIMIT_WAIT_MS, signal);
          try {
            const payload = await platformApiFetch<PlatformApiEnvelope<{ keys?: unknown }>>({
              auth,
              path: '/api/token/batch/keys',
              method: 'POST',
              body: { ids: chunk },
              signal,
              timeoutSecs: 30,
            });
            ingestBatchKeysIntoMap(payload?.data?.keys, map);
          } catch (retryErr) {
            if (isPlatformNotFoundError(retryErr)) markPlatformBatchKeysUnavailable(auth);
          }
        }
      }
      if (i + chunkSize < targetIds.length) {
        await sleepMs(delayMs, signal);
      }
    }
  };

  // Comfly 一次传 25 个 id 常只返回 ~13 条 — 必须小批多次 batch
  await pullBatchChunks(uniqueIds, PLATFORM_KEY_BATCH_CHUNK, PLATFORM_KEY_BATCH_DELAY_MS);

  let missing = uniqueIds.filter((id) => !map.has(id));
  if (missing.length > 0 && platformHasBatchKeys(auth) !== false) {
    await sleepMs(PLATFORM_KEY_POST_BATCH_WAIT_MS, signal);
    await pullBatchChunks(missing, 4, 1200);
  }

  missing = uniqueIds.filter((id) => !map.has(id));
  if (missing.length > 0) {
    await sleepMs(PLATFORM_KEY_POST_BATCH_WAIT_MS, signal);
    const delayMs =
      platformHasBatchKeys(auth) === false ? PLATFORM_KEY_FALLBACK_DELAY_MS : PLATFORM_KEY_SINGLE_DELAY_MS;
    await fetchAllSequential(missing, delayMs, platformHasBatchKeys(auth) !== false);
  }
  return map;
}

async function searchRemoteTokenByName(
  auth: PlatformAuth,
  name: string,
  signal?: AbortSignal,
): Promise<RemoteTokenItem | undefined> {
  const payload = await platformApiFetch<PlatformApiEnvelope<unknown>>({
    auth,
    path: `/api/token/search?keyword=${encodeURIComponent(name)}&p=0&size=20`,
    signal,
  });
  const items = extractRemoteTokens(payload);
  return items.find((t) => String(t.name || '').trim() === name.trim());
}

async function fetchRemoteTokenById(
  auth: PlatformAuth,
  tokenId: number,
  signal?: AbortSignal,
): Promise<RemoteTokenItem> {
  const payload = await platformApiFetch<PlatformApiEnvelope<RemoteTokenItem>>({
    auth,
    path: `/api/token/${tokenId}`,
    signal,
  });
  const token = payload?.data;
  if (!token?.id) {
    throw new Error(`无法读取令牌 #${tokenId}`);
  }
  return token;
}

async function fetchRemoteTokenKeyById(
  auth: PlatformAuth,
  tokenId: number,
  signal?: AbortSignal,
): Promise<string> {
  const payload = await platformApiFetch<PlatformApiEnvelope<{ key?: string }> | { key?: string; success?: boolean; message?: string }>({
    auth,
    path: `/api/token/${tokenId}/key`,
    method: 'POST',
    body: {},
    signal,
    timeoutSecs: 25,
    assertSuccess: false,
  });
  if (payload && typeof payload === 'object' && payload.success === false) {
    throw new Error(String(payload.message || `令牌 #${tokenId} Key 拉取失败`));
  }
  const key = extractCreatedTokenKey(payload);
  if (!isValidStoredTokenKey(key)) {
    throw new Error(`无法获取令牌 #${tokenId} 的完整 Key`);
  }
  return key;
}

/** 遇 429 仅重试 1 次，避免同一 id 反复 POST 拖慢同步 */
async function fetchRemoteTokenKeyByIdResilient(
  auth: PlatformAuth,
  tokenId: number,
  signal?: AbortSignal,
): Promise<string> {
  try {
    return await fetchRemoteTokenKeyById(auth, tokenId, signal);
  } catch (e) {
    if (signal?.aborted) throw e;
    if (!isPlatformRateLimitError(e)) throw e;
    await sleepMs(PLATFORM_KEY_RATE_LIMIT_WAIT_MS, signal);
    return fetchRemoteTokenKeyById(auth, tokenId, signal);
  }
}

async function updateRemoteTokenGroup(
  auth: PlatformAuth,
  token: RemoteTokenItem,
  group: string,
  signal?: AbortSignal,
): Promise<RemoteTokenItem> {
  if (!token.id) {
    throw new Error(`令牌缺少 id，无法设置分组「${group}」`);
  }
  const current = token.id ? await fetchRemoteTokenById(auth, token.id, signal).catch(() => token) : token;
  const payload = await platformApiFetch<PlatformApiEnvelope<RemoteTokenItem>>({
    auth,
    path: '/api/token/',
    method: 'PUT',
    body: {
      id: token.id,
      name: current.name || token.name || buildTokenName(group),
      expired_time: current.expired_time ?? token.expired_time ?? -1,
      remain_quota: current.remain_quota ?? token.remain_quota ?? 500000000,
      unlimited_quota: current.unlimited_quota ?? token.unlimited_quota ?? true,
      model_limits_enabled: current.model_limits_enabled ?? token.model_limits_enabled ?? false,
      model_limits: current.model_limits ?? token.model_limits ?? '',
      allow_ips: current.allow_ips ?? token.allow_ips ?? '',
      cross_group_retry: current.cross_group_retry ?? token.cross_group_retry ?? false,
      notice_threshold: current.notice_threshold ?? token.notice_threshold ?? 0,
      status: current.status ?? token.status ?? 1,
      ...buildRemoteTokenGroupPayload(group),
    },
    signal,
  });
  return payload?.data || { ...current, id: token.id, group };
}

async function ensureRemoteTokenGroup(
  auth: PlatformAuth,
  token: RemoteTokenItem,
  group: string,
  signal?: AbortSignal,
): Promise<RemoteTokenItem> {
  if (!token.id) {
    throw new Error(`令牌缺少 id，无法设置分组「${group}」`);
  }
  let current = await fetchRemoteTokenById(auth, token.id, signal);
  if (remoteTokenMatchesGroup(current, group)) return current;

  await updateRemoteTokenGroup(auth, current, group, signal);
  await new Promise((r) => setTimeout(r, 200));
  current = await fetchRemoteTokenById(auth, token.id, signal);
  if (!remoteTokenMatchesGroup(current, group)) {
    const actual = parseRemoteTokenGroups(current).join(',') || '跟随用户';
    throw new Error(
      `平台未接受分组「${group}」（当前为「${actual}」），请在平台确认该分组可分配给令牌`,
    );
  }
  return current;
}

async function createRemoteGroupToken(
  auth: PlatformAuth,
  group: string,
  signal?: AbortSignal,
): Promise<{ key: string; tokenId?: number; name: string }> {
  const name = buildTokenName(group);
  await platformApiFetch<PlatformApiEnvelope<unknown>>({
    auth,
    path: '/api/token/',
    method: 'POST',
    body: {
      name,
      remain_quota: 500000000,
      expired_time: -1,
      unlimited_quota: true,
      model_limits_enabled: false,
      model_limits: '',
      allow_ips: '',
      cross_group_retry: false,
      notice_threshold: 0,
      ...buildRemoteTokenGroupPayload(group),
    },
    signal,
  });

  // 新版 New-API 创建响应不返回 key/id，需搜索后拉取完整 key
  let remote = await searchRemoteTokenByName(auth, name, signal);
  if (!remote?.id) {
    await new Promise((r) => setTimeout(r, 400));
    remote = await searchRemoteTokenByName(auth, name, signal);
  }
  if (!remote?.id) {
    throw new Error(`创建分组「${group}」后未找到令牌记录`);
  }

  remote = await ensureRemoteTokenGroup(auth, remote, group, signal);
  const key = await fetchRemoteTokenKeyById(auth, remote.id!, signal);
  return { key, tokenId: remote.id, name: String(remote.name || name) };
}

async function resolvePlatformGroupTokenKey(
  auth: PlatformAuth,
  group: string,
  remote: RemoteTokenItem,
  existingLocal: PlatformGroupTokenItem | undefined,
  signal?: AbortSignal,
): Promise<string> {
  if (
    existingLocal?.key &&
    isValidStoredTokenKey(existingLocal.key) &&
    (!existingLocal.tokenId || existingLocal.tokenId === remote.id)
  ) {
    return normalizePlatformTokenKey(existingLocal.key);
  }
  if (!remote.id) {
    throw new Error(`分组「${group}」令牌缺少 id`);
  }
  return fetchRemoteTokenKeyById(auth, remote.id, signal);
}

async function importRemotePlatformGroupToken(
  auth: PlatformAuth,
  remote: RemoteTokenItem,
  existingLocal: PlatformGroupTokenItem | undefined,
  signal?: AbortSignal,
): Promise<PlatformGroupTokenItem> {
  const group = remoteTokenGroup(remote) || inferGroupFromPlatformTokenName(remote.name);
  if (!group || !remote.id) {
    throw new Error('无法识别平台令牌分组');
  }
  const key = await resolvePlatformGroupTokenKey(auth, group, remote, existingLocal, signal);
  return {
    group,
    key,
    tokenId: remote.id,
    name: String(remote.name || buildTokenName(group)),
    updatedAt: Date.now(),
  };
}

export type SyncPlatformGroupTokensResult = {
  totalGroups: number;
  /** 账号可分配但未纳入本次画布同步的分组数 */
  skippedOutOfCanvas: number;
  /** 从平台拉取到的 qdm-* 令牌分组（本次新拉到 Key） */
  imported: string[];
  /** 本地已有完整 Key、本次跳过网络拉取的分组 */
  skippedExisting: string[];
  /** 平台列表中 qdm-* 令牌总数（分页拉全量） */
  remoteQdmCount: number;
  /** 按分组去重后的 qdm-* 数量 */
  remoteGroupCount: number;
  /** 画布所需分组中已成功同步的数量 */
  canvasReady: number;
  /** Soon 只返回本次新建总数，不提供逐组新建标记。 */
  createdCount?: number;
  created: string[];
  reused: string[];
  repaired: string[];
  /** needsKey：平台已有该分组密钥但接口不再返回明文，需由用户手动粘贴。 */
  failed: Array<{ group: string; error: string; needsKey?: boolean }>;
  /** 本次画布所需的全部分组名称（有序），供设置页渲染完整分组输入列表 */
  targetGroups?: string[];
  items: PlatformGroupTokenItem[];
};

/**
 * 手动保存单个分组的 API Key（适用于 Comfly / T8Star / Soon 三平台）。
 * 当平台接口不再返回明文密钥时，由用户从平台后台复制完整密钥粘贴进来。
 */
export function saveManualPlatformGroupToken(group: string, rawKey: string, baseUrl: string): PlatformGroupTokenItem {
  const name = String(group || '').trim();
  const key = normalizePlatformTokenKey(rawKey);
  if (!name) throw new Error('缺少分组名');
  const isSoon = sharedEndpointId(baseUrl) === 'soonstudio';
  if (!isValidStoredTokenKey(key) || key.startsWith('sk-soon-integration_') || key.startsWith('sk-soon-query_')) {
    throw new Error(
      isSoon
        ? '请粘贴完整的 sk-soon_ 分组密钥（列表里打码的不能用）'
        : '请粘贴完整的分组 API Key（sk-...，列表里打码的不能用）',
    );
  }
  const savedId = `platform-group-${name}`;
  const deletedIds = loadDeletedApiKeyIds();
  if (deletedIds.includes(savedId)) {
    localStorage.setItem(
      DELETED_API_KEY_IDS_STORAGE_KEY,
      JSON.stringify(deletedIds.filter((id) => id !== savedId)),
    );
  }
  const item: PlatformGroupTokenItem = { group: name, key, name: buildTokenName(name), updatedAt: Date.now() };
  const items = [...loadPlatformGroupTokens().filter(t => t.group !== name), item]
    .sort((a, b) => a.group.localeCompare(b.group, 'zh-CN'));
  savePlatformGroupTokens(items);
  syncSavedApiKeysFromPlatformGroups(items, baseUrl);
  return item;
}

/** 清除单个分组的本地 API Key（不写入删除墓碑，方便随时重新粘贴或同步）。 */
export function removeManualPlatformGroupToken(group: string, baseUrl: string): void {
  const name = String(group || '').trim();
  if (!name) return;
  const items = loadPlatformGroupTokens().filter((t) => t.group !== name);
  savePlatformGroupTokens(items);
  syncSavedApiKeysFromPlatformGroups(items, baseUrl);
}

async function syncSoonStudioGroupTokens(auth: PlatformAuth, signal?: AbortSignal): Promise<SyncPlatformGroupTokensResult> {
  const assertCurrent = platformRequestGuard(auth, signal);
  assertCurrent();
  const payload = await platformApiFetch<{
    ok?: boolean;
    createdCount?: number;
    unavailableCount?: number;
    data?: Array<{
      group?: { id?: string };
      key?: { name?: string; status?: string };
      apiKey?: string | null;
      needsRotation?: boolean;
    }>;
  }>({
    auth,
    path: '/api/integrations/public-group-keys/sync',
    method: 'POST',
    // Soon 只接受空对象。新建的公开分组密钥只返回一次；已有项返回 apiKey: null、needsRotation: true，且不改原密钥。
    body: {},
    signal,
  });
  assertCurrent();
  if (payload?.ok !== true || !Array.isArray(payload.data)) throw new Error('Soon 返回的分组密钥格式异常');
  if (payload.data.length === 0) throw new Error('Soon 当前没有可同步的公开分组密钥，本地令牌已保留');

  const localByGroup = new Map(loadPlatformGroupTokens().map(item => [item.group, item]));
  const nextItems = new Map<string, PlatformGroupTokenItem>();
  const remoteGroups = new Set<string>();
  const failed: SyncPlatformGroupTokensResult['failed'] = [];
  let retainedExisting = 0;
  for (const entry of payload.data) {
    const group = typeof entry?.group?.id === 'string' ? entry.group.id.trim() : '';
    if (!group) throw new Error('Soon 返回的分组密钥格式异常');
    if (isDeletedApiKeyId(`platform-group-${group}`)) continue;
    remoteGroups.add(group);
    const returnedKey = typeof entry.apiKey === 'string' ? normalizePlatformTokenKey(entry.apiKey) : '';
    const returnedKeyUsable = isValidStoredTokenKey(returnedKey) && !returnedKey.startsWith('sk-soon-integration_');
    const status = entry.key?.status;
    if (typeof status === 'string' && status !== 'enabled') {
      failed.push({ group, error: '该分组密钥已停用，请在 Soon 密钥列表检查状态后重试' });
      continue;
    }
    if (returnedKeyUsable) {
      nextItems.set(group, { group, key: returnedKey, name: entry.key?.name || buildTokenName(group), updatedAt: Date.now() });
      continue;
    }
    const local = localByGroup.get(group);
    const localKey = local?.key && isValidStoredTokenKey(local.key) && !local.key.startsWith('sk-soon-integration_') ? local.key : '';
    if (localKey && local) {
      retainedExisting += 1;
      nextItems.set(group, { ...local, key: localKey, name: entry.key?.name || local.name });
      continue;
    }
    failed.push({ group, needsKey: true, error: 'Soon 只在创建时显示一次密钥，同步拿不到。请在 Soon 密钥列表复制该分组的 sk-soon_ 密钥粘贴到下方' });
  }
  if (typeof payload.unavailableCount === 'number' && payload.unavailableCount > failed.length + retainedExisting) {
    failed.push({ group: '公开分组', error: `Soon 有 ${payload.unavailableCount} 个分组密钥暂不可用，请在平台检查后重试` });
  }
  if (nextItems.size === 0 && failed.length > 0) throw new Error('Soon 未返回可用的分组密钥，请在平台检查密钥状态后重试，本地令牌已保留');
  const items = [...nextItems.values()].sort((a, b) => a.group.localeCompare(b.group, 'zh-CN'));
  const skippedExisting = items.filter(item => localByGroup.get(item.group)?.key === item.key).map(item => item.group);
  const imported = items.filter(item => !skippedExisting.includes(item.group)).map(item => item.group);
  const pricing = await refreshPricingCacheFromPlatform(auth.baseUrl, auth);
  assertCurrent();
  if (!pricing) failed.push({ group: '价格', error: 'Soon 价格暂未同步成功，请稍后重试' });
  savePlatformGroupTokens(items);
  syncSavedApiKeysFromPlatformGroups(items, auth.baseUrl);
  return {
    totalGroups: remoteGroups.size, skippedOutOfCanvas: 0, imported, skippedExisting,
    remoteQdmCount: payload.data.length, remoteGroupCount: remoteGroups.size, canvasReady: items.length,
    createdCount: typeof payload.createdCount === 'number' ? payload.createdCount : 0,
    created: [], reused: skippedExisting, repaired: [], failed,
    targetGroups: sortPlatformGroups([...remoteGroups]),
    items,
  };
}

export async function syncPlatformGroupTokens(
  auth: PlatformAuth,
  options?: {
    signal?: AbortSignal;
    /** 为 true 时只拉取已有令牌。Soon 的同步接口不接受该区分，仍提交官方空请求。 */
    syncFromPlatform?: boolean;
    /** @deprecated 使用 syncFromPlatform */
    forceRecreate?: boolean;
    canvasModelNames?: Set<string> | string[];
  },
): Promise<SyncPlatformGroupTokensResult> {
  const signal = options?.signal;
  if (sharedEndpointId(auth.baseUrl) === 'soonstudio') return syncSoonStudioGroupTokens(auth, signal);
  const assertCurrent = platformRequestGuard(auth, signal);
  assertCurrent();
  const syncFromPlatform = options?.syncFromPlatform === true || options?.forceRecreate === true;
  const pricing = await fetchPricingGroups(auth, signal);
  assertCurrent();
  const userGroups = await fetchUserAssignableGroups(auth, signal);
  assertCurrent();
  const canvasNames = options?.canvasModelNames
    ? new Set(
        (options.canvasModelNames instanceof Set
          ? [...options.canvasModelNames]
          : options.canvasModelNames
        )
          .map((m) => String(m || '').trim())
          .filter(Boolean),
      )
    : null;
  const allAssignable = resolveSyncGroups(pricing, userGroups);
  const syncGroups = (
    canvasNames && canvasNames.size > 0
      ? resolveCanvasSyncGroups(pricing, userGroups, canvasNames)
      : allAssignable
  ).filter((group) => !isDeletedApiKeyId(`platform-group-${group}`));
  const skippedOutOfCanvas = canvasNames && canvasNames.size > 0
    ? allAssignable.filter((g) => !syncGroups.includes(g)).length
    : 0;
  const remoteTokens = await fetchRemoteTokens(auth, signal);
  assertCurrent();
  const remoteByGroup = new Map([...collectRemotePlatformTokensByGroup(remoteTokens)]
    .filter(([group]) => !isDeletedApiKeyId(`platform-group-${group}`)));
  const localItems = loadPlatformGroupTokens();
  const localByGroup = new Map(localItems.map((item) => [item.group, item]));

  const imported: string[] = [];
  const skippedExisting: string[] = [];
  const created: string[] = [];
  const reused: string[] = [];
  const repaired: string[] = [];
  const failed: Array<{ group: string; error: string; needsKey?: boolean }> = [];
  const nextItemsMap = new Map<string, PlatformGroupTokenItem>();

  // 阶段 1：本地已有完整 Key 的直接复用，仅对缺失分组向平台拉 Key
  const remoteEntries = [...remoteByGroup.entries()];
  for (const [group, remote] of remoteEntries) {
    if (!remote.id) continue;
    const local = localByGroup.get(group);
    if (
      local?.key &&
      isValidStoredTokenKey(local.key) &&
      (!local.tokenId || local.tokenId === remote.id)
    ) {
      nextItemsMap.set(group, {
        ...local,
        group,
        key: normalizePlatformTokenKey(local.key),
        tokenId: remote.id,
        name: String(remote.name || buildTokenName(group)),
        updatedAt: Date.now(),
      });
      skippedExisting.push(group);
    }
  }

  const entriesNeedingKeys = remoteEntries.filter(([group]) => !nextItemsMap.has(group));
  const idsToFetch = entriesNeedingKeys
    .map(([, remote]) => remote.id!)
    .filter((id) => id > 0);

  const fetchedKeys =
    idsToFetch.length > 0 ? await fetchRemoteTokenKeysBatch(auth, idsToFetch, signal) : new Map<number, string>();
  assertCurrent();

  for (const [group, remote] of entriesNeedingKeys) {
    try {
      if (!remote.id) continue;
      const key = fetchedKeys.get(remote.id);
      if (!key || !isValidStoredTokenKey(key)) {
        throw new Error(`无法获取分组「${group}」的 Key（#${remote.id}）`);
      }
      nextItemsMap.set(group, {
        group,
        key,
        tokenId: remote.id,
        name: String(remote.name || buildTokenName(group)),
        updatedAt: Date.now(),
      });
      imported.push(group);
    } catch (e) {
      failed.push({
        group,
        error: e instanceof Error ? e.message : String(e),
        needsKey: true,
      });
    }
  }

  // 阶段 2：画布所需分组 — 修复分组字段；缺失且非「仅同步」模式时再尝试新建
  for (const group of syncGroups) {
    assertCurrent();
    if (nextItemsMap.has(group)) {
      reused.push(group);
      if (syncFromPlatform) continue;
      try {
        const remote = findRemoteTokenByGroup(remoteTokens, group);
        if (remote?.id && !remoteTokenMatchesGroup(remote, group)) {
          const fixed = await ensureRemoteTokenGroup(auth, remote, group, signal);
          assertCurrent();
          repaired.push(group);
          const key = await fetchRemoteTokenKeyById(auth, fixed.id!, signal);
          assertCurrent();
          const prev = nextItemsMap.get(group)!;
          nextItemsMap.set(group, { ...prev, key, tokenId: fixed.id, updatedAt: Date.now() });
        }
      } catch (e) {
        assertCurrent();
        failed.push({ group, error: e instanceof Error ? e.message : String(e) });
      }
      continue;
    }

    if (syncFromPlatform) {
      continue;
    }

    try {
      const createdToken = await createRemoteGroupToken(auth, group, signal);
      assertCurrent();
      nextItemsMap.set(group, {
        group,
        key: createdToken.key,
        tokenId: createdToken.tokenId,
        name: createdToken.name,
        updatedAt: Date.now(),
      });
      created.push(group);
    } catch (e) {
      assertCurrent();
      const error = e instanceof Error ? e.message : String(e);
      let recovered: PlatformGroupTokenItem | null = null;
      try {
        const latestRemote = findRemoteTokenByGroup(await fetchRemoteTokens(auth, signal), group);
        assertCurrent();
        if (latestRemote?.id) {
          recovered = await importRemotePlatformGroupToken(
            auth,
            latestRemote,
            localByGroup.get(group),
            signal,
          );
        }
      } catch {
        assertCurrent();
        // ignore recovery errors
      }
      if (recovered) {
        nextItemsMap.set(group, recovered);
        if (!imported.includes(group)) imported.push(group);
        reused.push(group);
        continue;
      }
      failed.push({ group, error, needsKey: true });
    }
  }

  assertCurrent();
  const nextItems = [...nextItemsMap.values()].sort((a, b) =>
    a.group.localeCompare(b.group, 'zh-CN'),
  ).filter((item) => !isDeletedApiKeyId(`platform-group-${item.group}`));

  // 同步结果为空时保留本地令牌，避免底栏只剩「模型 Key」
  const persistItems = (nextItems.length > 0 ? nextItems : localItems)
    .filter((item) => !isDeletedApiKeyId(`platform-group-${item.group}`));
  if (nextItems.length > 0 || localItems.length === 0) {
    savePlatformGroupTokens(persistItems);
    syncSavedApiKeysFromPlatformGroups(persistItems, auth.baseUrl);
  }

  return {
    totalGroups: syncGroups.length,
    skippedOutOfCanvas,
    imported,
    skippedExisting,
    remoteQdmCount: remoteTokens.length,
    remoteGroupCount: remoteByGroup.size,
    canvasReady: syncGroups.filter((g) => nextItemsMap.has(g)).length,
    created,
    reused,
    repaired,
    failed,
    targetGroups: syncGroups,
    items: persistItems,
  };
}

export function getModelsForPlatformGroup(group: string): string[] {
  const cache = loadPricingCache();
  if (!cache) return [];
  return cache.models
    .filter((m) => (m.enable_groups || []).includes(group))
    .map((m) => m.model_name)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

export function buildPlatformGroupModelsMap(): Record<string, string[]> {
  const cache = loadPricingCache();
  const tokens = loadPlatformGroupTokens();
  if (!cache) return {};
  const map: Record<string, string[]> = {};
  for (const token of tokens) {
    map[token.group] = getModelsForPlatformGroup(token.group);
  }
  for (const group of cache.usableGroups) {
    if (!map[group]) map[group] = getModelsForPlatformGroup(group);
  }
  return map;
}

export function isThirdPartyGatewayApiConfig(
  config: { url?: string; modelName?: string; id?: string },
  globalBaseUrl: string,
): boolean {
  if (getOfficialImageConfig(config.id) || isGoogleOfficialModel(config.id) || isKlingNativeOfficialModel(config.id)) return false;
  if (isAntigravityModel(config.id) || geminiWebMode(config.id)) return false;
  if (isDeepSeekOfficialChatModel(config.id) || isMimoOfficialChatModel(config.id) || isOpenRouterModel(config.id) || isRunwareModel(config.id) || isRunningHubModel(config.id) || isReplicateModel(config.id) || isOpenRouterUrl(config.url)) return false;
  const url = String(config.url || globalBaseUrl || '').trim();
  if (!url) return false;
  const lower = url.toLowerCase();
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return false;
  if (lower.includes('generativelanguage.googleapis.com')) return false;
  if (/^https?:\/\/api\.openai\.com(?:[/:]|$)/i.test(url)) return false;
  if (lower.includes('grsai')) return false;
  if (lower.includes('ark.cn-beijing.volces.com')) return false;
  if (/^https?:\/\/(?:dashscope(?:-intl|-us)?\.aliyuncs\.com|[a-z0-9.-]+\.maas\.aliyuncs\.com)(?:[/:]|$)/i.test(url)) return false;
  if (lower.includes('api.midjourney.com')) return false;
  if (lower.includes('zlhub.xiaowaiyou.cn')) return false;
  if (lower.includes('token.fun.tv')) return false;
  if (isDeepSeekOfficialUrl(url) || isMimoOfficialUrl(url)) return false;
  try {
    const parsed = new URL(url.startsWith('http') ? url : `https://${url}`);
    const protocol = parsed.protocol.toLowerCase();
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** 底栏 Key / 平台分组选择器：第三方网关，或 OpenRouter 选了 Soon 发送。 */
export function shouldShowGatewayKeyPicker(
  config: { url?: string; modelName?: string; id?: string } | null | undefined,
  globalBaseUrl: string,
): boolean {
  if (!config) return false;
  if (isOpenRouterModel(config.id) && isSoonStudioOpenRouterSend()) return true;
  if (isRunwareModel(config.id)) return getRunwareSendPlatform() === 'soon';
  return isThirdPartyGatewayApiConfig(config, globalBaseUrl);
}

/**
 * 画布第三方网关模型列表过滤。
 *
 * 有平台分组令牌时：仅保留 Comfly/T8Star 等第三方网关配置。
 * **不再**按 `/api/pricing` 的 modelName 锁死可见性——用户在设置里改 MODEL ID
 *（如 `gpt-image-2` → `gpt-image-2-eco`）后，绘画/视频节点下拉仍保留该配置项。
 * 定价表仍用于 GroupPicker / 费用展示（`getModelEnableGroups` 等），与 Chat 列表策略对齐。
 *
 * `options.pricing` 保留以兼容旧调用方，当前不再参与过滤。
 */
export function filterCanvasThirdPartyApiConfigs<T extends { url?: string; modelName?: string; id?: string }>(
  configs: T[],
  globalBaseUrl: string,
  options?: { pricing?: PricingCache | null; onlyWhenPlatformTokens?: boolean },
): T[] {
  const hasPlatformTokens = loadPlatformGroupTokens().length > 0;
  if (options?.onlyWhenPlatformTokens !== false && !hasPlatformTokens) return configs;

  return configs.filter((c) => isThirdPartyGatewayApiConfig(c, globalBaseUrl));
}

/**
 * 绘画/视频节点模型列表：Comfly/T8Star 第三方 + 用户已开启的非第三方模型（即梦等）。
 * 避免 filterCanvasThirdPartyApiConfigs 在已有平台令牌时把独立网关模型整批滤掉。
 * 第三方可见性不再依赖 /api/pricing；自定义 MODEL ID 仍会出现在下拉。
 * 工具专用配置项（如 Topaz 高清放大 Key）仅保留在模型接口配置，不出现在本列表。
 */
export function buildGenNodeApiConfigs<T extends { id: string; url?: string; modelName?: string }>(
  configs: T[],
  globalBaseUrl: string,
  options?: { pricing?: PricingCache | null; onlyWhenPlatformTokens?: boolean },
): T[] {
  const thirdParty = filterCanvasThirdPartyApiConfigs(configs, globalBaseUrl, options);
  const nonThirdParty = configs.filter((c) => !isThirdPartyGatewayApiConfig(c, globalBaseUrl));
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const c of thirdParty) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    merged.push(c);
  }
  for (const c of nonThirdParty) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    merged.push(c);
  }
  return merged.filter((c) => !GEN_NODE_EXCLUDED_TOOL_CONFIG_MODEL_IDS.has(c.id));
}

/** 价格表里这个模型明确写出的渠道。没有这一行时返回 null，不能当成只支持 default。 */
function lookupModelEnableGroups(
  modelName: string | undefined | null,
  pricing?: PricingCache | null,
  configId?: string | null,
): string[] | null {
  const name = String(modelName || '').trim();
  if (!name) return null;
  const cache = pricingForLookup(pricing);
  if (!cache) return null;
  let entry = findPricingModelEntry(cache, name);
  if (!entry) {
    const resolved = resolvePlatformPricingModelName(name, 'Auto', cache, configId);
    if (resolved && resolved !== name) entry = findPricingModelEntry(cache, resolved);
  }
  const groups = (entry?.enable_groups || []).map((group) => String(group || '').trim()).filter(Boolean);
  return entry && groups.length ? groups : null;
}

export function getModelEnableGroups(
  modelName: string | undefined | null,
  pricing?: PricingCache | null,
  configId?: string | null,
): string[] {
  return lookupModelEnableGroups(modelName, pricing, configId) ?? ['default'];
}

/** pricing.usable_group 有真实条目时才当作白名单；缺字段时的 ['default'] 缓存不能拿来滤掉其它令牌 */
export function hasRealUsableGroupAllowlist(pricing?: PricingCache | null): boolean {
  return Object.keys(pricing?.usableGroupLabels || {}).length > 0;
}

/**
 * 底栏可选的平台分组：当前站已同步的 Key，再按这个模型在该站价格表里的渠道收窄。
 * 价格表没写这个模型时，展示本站已同步的 Key，不再额外塞进 default。
 */
export function listSelectablePlatformGroups(
  tokens: PlatformGroupTokenItem[],
  pricing?: PricingCache | null,
  modelName?: string | null,
  configId?: string | null,
): string[] {
  const cache = pricingForLookup(pricing);
  const tokenGroups = [...new Set(
    tokens
      .map((t) => String(t.group || '').trim())
      .filter((g) => g && !isPlatformGroupModelKey(g)),
  )];
  const soonFal = isFalCanvasModelId(configId) && (cache?.source === 'soonstudio' || currentGatewayIsSoon());
  if (soonFal) {
    const falGroups = soonFalChannelTokenGroups(tokenGroups);
    if (falGroups.length) return falGroups;
  }
  const soonOpenRouter = isOpenRouterModel(configId) && (cache?.source === 'soonstudio' || isSoonStudioOpenRouterSend());
  if (soonOpenRouter) {
    const openRouterGroups = soonOpenRouterChannelTokenGroups(tokenGroups);
    if (openRouterGroups.length) return openRouterGroups;
  }
  const soonHappyWan = isHappyWanComflyModel(configId) && (cache?.source === 'soonstudio' || currentGatewayIsSoon());
  if (soonHappyWan) {
    if (String(configId || '').trim() === HAPPY_WAN_COMFLY_MODEL_ID) {
      if (tokenGroups.includes('default')) return ['default'];
    } else {
      const groups = [...soonOpenRouterChannelTokenGroups(tokenGroups)];
      if (tokenGroups.includes('default') && !groups.includes('default')) groups.push('default');
      if (groups.length) return groups;
    }
  }
  const usable = new Set(cache?.usableGroups || []);
  const byUsable = hasRealUsableGroupAllowlist(cache)
    ? tokenGroups.filter((g) => usable.has(g))
    : tokenGroups;
  const source = byUsable.length > 0 ? byUsable : tokenGroups;
  if (!modelName) return source;
  const modelGroups = lookupModelEnableGroups(modelName, cache, configId);
  if (!modelGroups) return tokenGroups;
  return tokenGroups.filter((g) => modelGroups.includes(g));
}

export function resolveAutoPlatformGroup(
  modelName: string | undefined | null,
  opts?: { tokens?: PlatformGroupTokenItem[]; pricing?: PricingCache | null; configId?: string | null },
): string {
  const tokens = opts?.tokens ?? loadPlatformGroupTokens();
  const cache = pricingForLookup(opts?.pricing);
  const tokenGroups = new Set(tokens.map((t) => t.group));
  if (isFalCanvasModelId(opts?.configId) && (cache?.source === 'soonstudio' || currentGatewayIsSoon())) {
    const falGroup = soonFalChannelTokenGroups([...tokenGroups])[0];
    if (falGroup) return falGroup;
  }
  if (isHappyWanComflyModel(opts?.configId) && (cache?.source === 'soonstudio' || currentGatewayIsSoon())) {
    if (String(opts?.configId || '').trim() === HAPPY_WAN_COMFLY_MODEL_ID) {
      if (tokenGroups.has('default')) return 'default';
    } else {
      const openRouterGroup = soonOpenRouterChannelTokenGroups([...tokenGroups])[0];
      if (openRouterGroup) return openRouterGroup;
      if (tokenGroups.has('default')) return 'default';
    }
  }
  if (isOpenRouterModel(opts?.configId) && (cache?.source === 'soonstudio' || isSoonStudioOpenRouterSend())) {
    const openRouterGroup = soonOpenRouterChannelTokenGroups([...tokenGroups])[0];
    if (openRouterGroup) return openRouterGroup;
  }
  const explicit = lookupModelEnableGroups(modelName, cache, opts?.configId);
  const enabled = explicit ?? ['default'];
  const usable = new Set(cache?.usableGroups || []);
  const restrictUsable = hasRealUsableGroupAllowlist(cache) && !explicit;

  const isAllowed = (g: string) =>
    tokenGroups.has(g) && (!restrictUsable || usable.size === 0 || usable.has(g));

  for (const preferred of GROUP_PRIORITY) {
    if (enabled.includes(preferred) && isAllowed(preferred)) return preferred;
  }
  for (const g of enabled) {
    if (isAllowed(g)) return g;
  }
  if (!explicit && isAllowed('default')) return 'default';
  if (!explicit) return tokens[0]?.group || 'default';
  return '';
}

export function isPlatformGroupModelKey(group: string | undefined | null): boolean {
  return String(group || '').trim() === PLATFORM_GROUP_MODEL_KEY;
}

/** 底栏选中的实际渠道分组：自动 → 解析后的组；模型 Key → `__model_key__` */
export function resolveEffectivePlatformGroup(
  platformGroup?: string | null,
  modelName?: string | null,
): string {
  if (savedApiKeyIdFromPlatformGroup(platformGroup)) return PLATFORM_GROUP_MODEL_KEY;
  if (isPlatformGroupModelKey(platformGroup)) return PLATFORM_GROUP_MODEL_KEY;
  const selected = String(platformGroup || '').trim();
  if (!selected || selected === PLATFORM_GROUP_AUTO) {
    return resolveAutoPlatformGroup(modelName);
  }
  return selected;
}

/** 国产异步任务类视频/绘画模型：分组旁不展示按次算力，提示看任务价 */
export function isPlatformAsyncTaskPricingModel(configId?: string | null): boolean {
  const id = String(configId || '').trim().toLowerCase();
  if (!id) return false;
  if (isFalCanvasModelId(id)) return false;

  // 第三方中转站的视频与图片走同步/异步任务计费；仅保留非中转独立网关判断

  return (
    id.includes('kling') ||
    id.includes('vidu') ||
    id.includes('hailuo') ||
    id.includes('minimax-h3') ||
    id.includes('seedance') ||
    id.includes('jimeng') ||
    id.includes('wan26') ||
    id.startsWith('wan-') ||
    id.startsWith('wan2')
  );
}

function isGptImage2PlatformModelId(configId?: string | null): boolean {
  const id = String(configId || '').trim().toLowerCase();
  return id === 'gpt-image-2' || id === 'gpt-image-2-all' || id === 'gpt-image-2.5-sunburst' || id === 'gpt-image-2.5-flare' || id === 'gpt-image-2.6-sunburst' || id === 'gpt-image-2.6-flare';
}

/** GPT Image 2 非 default 分组中需展示异步计价的组（openai官* / origin） */
function isGptImage2AsyncPricingGroup(group: string | undefined | null): boolean {
  const g = String(group || '').trim();
  if (!g || g === 'default') return false;
  if (g === 'origin') return true;
  return g.startsWith('openai官');
}

/** 分组选择器：是否展示「异步任务计价」而非数值价 */
export function shouldShowPlatformAsyncTaskPriceHint(
  configId?: string | null,
  group?: string | null,
): boolean {
  const id = String(configId || '').trim();
  if (!id) return false;
  if (isFalCanvasModelId(id)) return true;
  if (isPlatformAsyncTaskPricingModel(id)) return true;
  if (isGptImage2PlatformModelId(id) && isGptImage2AsyncPricingGroup(group)) return true;
  return false;
}

function buildPlatformAsyncTaskPriceDetail(): {
  label: string;
  isRatio: boolean;
  title: string;
  isAsyncHint: true;
} {
  return {
    label: PLATFORM_ASYNC_TASK_PRICE_HINT_SHORT,
    isRatio: false,
    title: PLATFORM_ASYNC_TASK_PRICE_HINT,
    isAsyncHint: true,
  };
}

function formatPlatformGroupRatio(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '1';
  const rounded = Math.round(value * 1000) / 1000;
  return String(rounded).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

export function resolvePlatformGroupApiKey(
  platformGroup: string | undefined | null,
  modelName?: string | undefined | null,
  configId?: string | null,
): string {
  const selected = String(platformGroup || '').trim();
  if (isPlatformGroupModelKey(selected) || savedApiKeyIdFromPlatformGroup(selected)) return '';
  if (isDeletedApiKeyId(`platform-group-${selected}`)) return '';
  const group =
    !selected || selected === PLATFORM_GROUP_AUTO
      ? resolveAutoPlatformGroup(modelName, { configId })
      : selected;
  return getPlatformGroupToken(group)?.key || '';
}

function compactPricingModelKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function findPricingModelEntry(
  cache: PricingCache,
  modelName: string,
): PricingModelEntry | undefined {
  const name = String(modelName || '').trim();
  if (!name) return undefined;
  const direct = cache.models.find((m) => m.model_name === name);
  if (direct) return direct;
  const lower = name.toLowerCase();
  const insensitive = cache.models.find((m) => m.model_name.toLowerCase() === lower);
  if (insensitive) return insensitive;
  const compact = compactPricingModelKey(name);
  if (compact.length < 4) return undefined;
  const compactMatches = cache.models.filter((m) => compactPricingModelKey(m.model_name) === compact);
  return compactMatches.length === 1 ? compactMatches[0] : undefined;
}

function applyResolutionToPricingBase(
  cache: PricingCache,
  baseName: string,
  uiResolution: string | undefined | null,
): string | undefined {
  const stripped = String(baseName || '').trim().replace(/-(512px|2k|4k|8k)$/i, '');
  if (!stripped) return undefined;

  for (const suffix of pricingResolutionSuffixes(uiResolution)) {
    const withSuffix = `${stripped}${suffix}`;
    if (findPricingModelEntry(cache, withSuffix)) return withSuffix;
  }
  if (findPricingModelEntry(cache, stripped)) return stripped;

  const raw = String(baseName || '').trim();
  if (raw !== stripped && findPricingModelEntry(cache, raw)) return raw;
  return undefined;
}

function tryResolutionPricingName(
  cache: PricingCache,
  baseName: string,
  uiResolution: string | undefined | null,
): string | undefined {
  return applyResolutionToPricingBase(cache, baseName, uiResolution);
}

/** 按节点分辨率解析 pricing 中的 model_name（含 -Fal 渠道映射） */
export function resolvePlatformPricingModelName(
  configuredModelName: string | undefined | null,
  uiResolution: string | undefined | null,
  pricing?: PricingCache | null,
  configId?: string | null,
): string {
  const cache = pricing === undefined ? loadPricingCache() : pricing;
  let raw = String(configuredModelName ?? '').trim();

  const falBase = resolveFalCanvasPricingBaseName(configId, raw);
  if (falBase) {
    raw = falBase;
  } else {
    raw = normalizePricingLookupModelName(raw);
  }

  if (cache && raw) {
    const direct = applyResolutionToPricingBase(cache, raw, uiResolution);
    if (direct) return direct;
  }

  if (falBase) return raw;

  const viaPro = resolveNanoBananaProComflyApiModelName(
    configuredModelName ?? undefined,
    uiResolution ?? undefined,
  );
  if (cache) {
    const fromPro = applyResolutionToPricingBase(cache, viaPro, uiResolution);
    if (fromPro) return fromPro;
  }
  return viaPro;
}

export type PlatformQuotaPriceResult =
  | { kind: 'fixed'; quota: number; wallet: number }
  | { kind: 'ratio'; wallet: number; referenceTokens: number };

/** 按 Token 估算展示用的参考 token 数（与平台预扣量级接近） */
export const PLATFORM_RATIO_REFERENCE_TOKENS = 10_000;

/** 钱包数字：三位小数，不带货币符号 */
export function formatPlatformQuotaNumber(amount: number): string {
  if (!Number.isFinite(amount)) return '';
  return amount.toFixed(3);
}

/** @deprecated 使用 formatPlatformQuotaNumber */
export function formatPlatformWalletQuota(walletAmount: number): string {
  return formatPlatformQuotaNumber(walletAmount);
}

function resolveRatioModelMultiplier(entry: PricingModelEntry): number {
  const modelRatio = entry.model_ratio ?? 0;
  if (Number.isFinite(modelRatio) && modelRatio > 0) return modelRatio;
  const imageRatio = entry.image_ratio ?? 0;
  if (Number.isFinite(imageRatio) && imageRatio > 0) return imageRatio;
  return 0;
}

/** 计算某模型在某分组下的算力展示（钱包额度数字，非原始 quota 整数） */
export function computePlatformGroupQuotaPrice(
  modelName: string,
  group: string,
  pricing?: PricingCache | null,
): PlatformQuotaPriceResult | null {
  const cache = pricing === undefined ? loadPricingCache() : pricing;
  if (!cache) return null;
  const entry = findPricingModelEntry(cache, modelName);
  if (!entry) return null;

  const groupRatio = getGroupRatioFromCache(cache, group);
  const quotaType = entry.quota_type ?? 0;
  const fixedPrice = entry.model_price ?? 0;

  if (quotaType === 1 && Number.isFinite(fixedPrice) && fixedPrice > 0) {
    const wallet = fixedPrice * groupRatio;
    return {
      kind: 'fixed',
      wallet,
      quota: Math.round(wallet * PLATFORM_QUOTA_PER_USD),
    };
  }

  const modelMultiplier = resolveRatioModelMultiplier(entry);
  if (!Number.isFinite(modelMultiplier) || modelMultiplier <= 0) return null;

  const refTokens = PLATFORM_RATIO_REFERENCE_TOKENS;
  const wallet = (refTokens * modelMultiplier * groupRatio) / PLATFORM_QUOTA_PER_USD;
  return { kind: 'ratio', wallet, referenceTokens: refTokens };
}

export function formatPlatformQuotaPrice(result: PlatformQuotaPriceResult | null): string {
  if (!result) return '';
  return formatPlatformQuotaNumber(result.wallet);
}

export function isPlatformRatioQuotaPrice(result: PlatformQuotaPriceResult | null): boolean {
  return result?.kind === 'ratio';
}

export function getPlatformGroupQuotaPriceLabel(
  configuredModelName: string | undefined | null,
  group: string,
  options?: {
    uiResolution?: string | null;
    pricing?: PricingCache | null;
    configId?: string | null;
  },
): string {
  const pricingModel = resolvePlatformPricingModelName(
    configuredModelName,
    options?.uiResolution,
    options?.pricing,
    options?.configId,
  );
  return formatPlatformQuotaPrice(
    computePlatformGroupQuotaPrice(pricingModel, group, options?.pricing),
  );
}

export function getPlatformGroupQuotaPriceDetail(
  configuredModelName: string | undefined | null,
  group: string,
  options?: {
    uiResolution?: string | null;
    pricing?: PricingCache | null;
    configId?: string | null;
  },
): { label: string; isRatio: boolean; title?: string; isAsyncHint?: boolean } {
  if (isPlatformGroupModelKey(group)) {
    return {
      label: '设置页 Key',
      isRatio: false,
      title: '使用模型配置中的 API KEY（设置页该模型 Key 字段）',
    };
  }

  const cache = options?.pricing === undefined ? loadPricingCache() : options.pricing;
  if (cache?.source === 'soonstudio') {
    const model = resolvePlatformPricingModelName(configuredModelName, options?.uiResolution, cache, options?.configId);
    return soonStudioGroupPriceDetail(cache, model, group);
  }
  if (options?.configId && shouldShowPlatformAsyncTaskPriceHint(options.configId, group)) {
    return buildPlatformAsyncTaskPriceDetail();
  }

  const pricingModel = resolvePlatformPricingModelName(
    configuredModelName,
    options?.uiResolution,
    cache,
    options?.configId,
  );
  const entry = cache ? findPricingModelEntry(cache, pricingModel) : undefined;
  const groupRatio = cache ? getGroupRatioFromCache(cache, group) : 1;

  if (entry && (entry.quota_type ?? 0) === 0) {
    const modelMultiplier = resolveRatioModelMultiplier(entry);
    if (Number.isFinite(modelMultiplier) && modelMultiplier > 0) {
      const refWan = PLATFORM_RATIO_REFERENCE_TOKENS / 10_000;
      return {
        label: `${refWan}万token×${formatPlatformGroupRatio(groupRatio)}倍`,
        isRatio: true,
        title: `参考 ${PLATFORM_RATIO_REFERENCE_TOKENS.toLocaleString()} token；模型倍率 ${formatPlatformGroupRatio(modelMultiplier)}；分组倍率 ${formatPlatformGroupRatio(groupRatio)}（非 default 分组按平台 group_ratio 折算）`,
      };
    }
  }

  const result = computePlatformGroupQuotaPrice(pricingModel, group, cache);
  if (result?.kind === 'ratio') {
    const refWan = PLATFORM_RATIO_REFERENCE_TOKENS / 10_000;
    return {
      label: `${refWan}万token×${formatPlatformGroupRatio(groupRatio)}倍`,
      isRatio: true,
      title: `参考 ${PLATFORM_RATIO_REFERENCE_TOKENS.toLocaleString()} token；分组倍率 ${formatPlatformGroupRatio(groupRatio)}`,
    };
  }

  return {
    label: formatPlatformQuotaPrice(result),
    isRatio: false,
    title: '按次算力（model_price × 分组倍率）',
  };
}
