import { useSyncExternalStore } from 'react';
import { apiConfigManager } from '../config';
import {
    loadEndpointConnections,
    normalizeEndpointKey,
    sharedEndpointId,
    type SharedEndpointId,
} from '../config/endpointConnections';
import { readPlatformEndpointState, PLATFORM_AUTH_CHANGED_EVENT } from './platformEndpointState';
import { getOpenRouterSendPlatform, OPENROUTER_SEND_PLATFORM_CHANGED_EVENT } from './openRouterSoon';
import { getRunwareSendPlatform } from './runwareSoon';
import { readSharedRunningHubKey } from './runningHubApi';
import { getJimengCanvasAccountSnapshot, JIMENG_CANVAS_ACCOUNT_CHANGED } from './jimengCanvasAccount';
import { resolveAudioModelChannel, resolveChatModelChannel, resolveGenModelChannel } from './genModelChannel';
import { isTauriEnvironment } from './tauriProxy';

export type ModelChannelGroupId = 'gateway' | 'thirdParty' | 'officialLocal';

export interface ModelChannelCatalogEntry {
    /** 与 GenModelChannelBar 选项 value 一致，例如 platform:soonstudio / fal / metaso */
    value: string;
    label: string;
    group: ModelChannelGroupId;
    desktopOnly?: boolean;
}

export const MODEL_CHANNEL_GROUP_LABELS: Record<ModelChannelGroupId, string> = {
    gateway: '中转聚合网关',
    thirdParty: '第三方模型平台',
    officialLocal: '官方与本地工具',
};

export const MODEL_CHANNEL_CATALOG: readonly ModelChannelCatalogEntry[] = [
    // 中转聚合网关
    { value: 'platform:soonstudio', label: 'Soon', group: 'gateway' },
    { value: 'platform:t8star', label: 'T8Star', group: 'gateway' },
    { value: 'platform:comfly', label: 'Comfly', group: 'gateway' },
    // 第三方模型平台
    { value: 'fal', label: 'Fal', group: 'thirdParty' },
    { value: 'metaso', label: '秘塔', group: 'thirdParty' },
    { value: 'openrouter', label: 'OpenRouter', group: 'thirdParty' },
    { value: 'runware', label: 'Runware', group: 'thirdParty' },
    { value: 'runninghub', label: 'RunningHub', group: 'thirdParty' },
    { value: 'replicate', label: 'Replicate', group: 'thirdParty' },
    // 官方与本地工具
    { value: 'openai', label: 'OpenAI', group: 'officialLocal' },
    { value: 'google', label: 'Google', group: 'officialLocal' },
    { value: 'official', label: '官渠', group: 'officialLocal' },
    { value: 'jimengCli', label: '即梦CLI', group: 'officialLocal', desktopOnly: true },
    { value: 'flow-web', label: 'Flow', group: 'officialLocal', desktopOnly: true },
    { value: 'gemini-web', label: 'Gemini', group: 'officialLocal', desktopOnly: true },
    { value: 'codex', label: 'Codex', group: 'officialLocal', desktopOnly: true },
    { value: 'antigravity', label: 'Antigravity', group: 'officialLocal', desktopOnly: true },
    { value: 'custom', label: '自定义', group: 'officialLocal' },
];

export interface ModelChannelVisibilitySettings {
    /** 自动隐藏未配置密钥或未登录的自带渠道 */
    autoHideUnconfigured: boolean;
    /** 自动隐藏当前节点类型下无可用模型的空渠道 */
    hideEmptyChannels: boolean;
    /** 用户手动隐藏的渠道 value 列表 */
    hiddenChannels: string[];
    /** 星标置顶的常用模型 ID 列表 */
    favoriteModelIds: string[];
}

export const DEFAULT_MODEL_CHANNEL_VISIBILITY: ModelChannelVisibilitySettings = {
    autoHideUnconfigured: false,
    hideEmptyChannels: false,
    hiddenChannels: [],
    favoriteModelIds: [],
};

const STORAGE_KEY = 'qiaodoumayi_model_channel_visibility_v1';
const CHANGED_EVENT = 'qiaodoumayi_model_channel_visibility_changed';
const listeners = new Set<() => void>();

let cachedRaw: string | null | undefined;
let cachedSnapshot: ModelChannelVisibilitySettings = DEFAULT_MODEL_CHANNEL_VISIBILITY;

function normalizeStringList(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of raw) {
        if (typeof item !== 'string') continue;
        const trimmed = item.trim();
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        out.push(trimmed);
    }
    return out;
}

export function parseModelChannelVisibility(raw: unknown): ModelChannelVisibilitySettings {
    if (!raw || typeof raw !== 'object') return DEFAULT_MODEL_CHANNEL_VISIBILITY;
    const obj = raw as Record<string, unknown>;
    return {
        autoHideUnconfigured: obj.autoHideUnconfigured === true,
        hideEmptyChannels: obj.hideEmptyChannels === true,
        hiddenChannels: normalizeStringList(obj.hiddenChannels),
        favoriteModelIds: normalizeStringList(obj.favoriteModelIds),
    };
}

export function getModelChannelVisibility(): ModelChannelVisibilitySettings {
    if (typeof window === 'undefined') return DEFAULT_MODEL_CHANNEL_VISIBILITY;
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw === cachedRaw) return cachedSnapshot;
        cachedRaw = raw;
        cachedSnapshot = raw
            ? parseModelChannelVisibility(JSON.parse(raw))
            : DEFAULT_MODEL_CHANNEL_VISIBILITY;
        return cachedSnapshot;
    } catch {
        return DEFAULT_MODEL_CHANNEL_VISIBILITY;
    }
}

export function setModelChannelVisibility(next: ModelChannelVisibilitySettings): void {
    const normalized = parseModelChannelVisibility(next);
    const serialized = JSON.stringify(normalized);
    cachedRaw = serialized;
    cachedSnapshot = normalized;
    if (typeof window !== 'undefined') {
        try {
            window.localStorage.setItem(STORAGE_KEY, serialized);
        } catch {
            // 忽略隐私模式或配额异常
        }
        window.dispatchEvent(new Event(CHANGED_EVENT));
    }
    listeners.forEach((listener) => listener());
}

export function patchModelChannelVisibility(
    patch: Partial<ModelChannelVisibilitySettings>,
): ModelChannelVisibilitySettings {
    const current = getModelChannelVisibility();
    const next: ModelChannelVisibilitySettings = {
        ...current,
        ...patch,
    };
    setModelChannelVisibility(next);
    return next;
}

export function resetModelChannelVisibility(): void {
    const current = getModelChannelVisibility();
    setModelChannelVisibility({
        ...DEFAULT_MODEL_CHANNEL_VISIBILITY,
        favoriteModelIds: current.favoriteModelIds,
    });
}

export function toggleChannelHidden(channelValue: string, configuredMap?: Record<string, boolean>): void {
    const current = getModelChannelVisibility();
    const hiddenSet = new Set(current.hiddenChannels);
    const isAutoHidden = current.autoHideUnconfigured && configuredMap && !configuredMap[channelValue];

    if (hiddenSet.has(channelValue) || isAutoHidden) {
        // 用户明确要显示此渠道：如果之前是因自动隐藏未配置而被隐藏，则关闭自动隐藏并把其它未配置渠道转入手动隐藏
        if (isAutoHidden && configuredMap) {
            for (const entry of MODEL_CHANNEL_CATALOG) {
                if (!configuredMap[entry.value] && entry.value !== channelValue) {
                    hiddenSet.add(entry.value);
                }
            }
            hiddenSet.delete(channelValue);
            setModelChannelVisibility({
                ...current,
                autoHideUnconfigured: false,
                hiddenChannels: Array.from(hiddenSet),
            });
            return;
        }
        hiddenSet.delete(channelValue);
    } else {
        hiddenSet.add(channelValue);
    }
    setModelChannelVisibility({
        ...current,
        hiddenChannels: Array.from(hiddenSet),
    });
}

export function setAllChannelsVisible(): void {
    patchModelChannelVisibility({
        autoHideUnconfigured: false,
        hiddenChannels: [],
    });
}

export function keepOnlyConfiguredChannels(): void {
    patchModelChannelVisibility({
        autoHideUnconfigured: true,
        hiddenChannels: [],
    });
}

export function toggleFavoriteModelId(modelId: string): void {
    const id = String(modelId || '').trim();
    if (!id) return;
    const current = getModelChannelVisibility();
    const next = new Set(current.favoriteModelIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    patchModelChannelVisibility({ favoriteModelIds: Array.from(next) });
}

function subscribeVisibility(listener: () => void): () => void {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
        if (event.key === STORAGE_KEY) {
            cachedRaw = undefined;
            listener();
        }
    };
    const onCustom = () => listener();
    if (typeof window !== 'undefined') {
        window.addEventListener('storage', onStorage);
        window.addEventListener(CHANGED_EVENT, onCustom);
    }
    return () => {
        listeners.delete(listener);
        if (typeof window !== 'undefined') {
            window.removeEventListener('storage', onStorage);
            window.removeEventListener(CHANGED_EVENT, onCustom);
        }
    };
}

export function useModelChannelVisibility(): ModelChannelVisibilitySettings {
    return useSyncExternalStore(
        subscribeVisibility,
        getModelChannelVisibility,
        () => DEFAULT_MODEL_CHANNEL_VISIBILITY,
    );
}

function hasSharedGatewayConfig(endpointId: SharedEndpointId): boolean {
    if (typeof window === 'undefined') return false;
    try {
        const connections = loadEndpointConnections();
        const conn = connections[endpointId];
        if (conn) {
            if (normalizeEndpointKey(conn.globalApiKey)) return true;
            if (conn.platform?.systemToken?.trim()) return true;
            if (conn.platform?.groupTokens?.some((item) => normalizeEndpointKey(item.key))) return true;
            if (Object.values(conn.modelKeys || {}).some((item) => normalizeEndpointKey(item?.key))) return true;
        }
        const activeBase = apiConfigManager.getGlobalBaseUrl();
        if (sharedEndpointId(activeBase) === endpointId) {
            if (normalizeEndpointKey(apiConfigManager.getGlobalApiKey())) return true;
            const platformState = readPlatformEndpointState(activeBase);
            if (platformState.systemToken.trim()) return true;
            if (platformState.groupTokens.some((item) => normalizeEndpointKey(item.key))) return true;
        }
    } catch {
        // 忽略测试环境无 localStorage 异常
    }
    return false;
}

/** 探测各渠道当前是否已配置密钥 / 已就绪，供「自动隐藏未配置渠道」及设置页状态点使用。 */
export function getConfiguredChannelMap(): Record<string, boolean> {
    const map: Record<string, boolean> = {};
    const soonReady = hasSharedGatewayConfig('soonstudio');
    const t8Ready = hasSharedGatewayConfig('t8star');
    const comflyReady = hasSharedGatewayConfig('comfly');
    const anyGatewayReady = soonReady || t8Ready || comflyReady;

    map['platform:soonstudio'] = soonReady;
    map['platform:t8star'] = t8Ready;
    map['platform:comfly'] = comflyReady;

    const configs = (() => {
        try {
            return apiConfigManager.getConfigs();
        } catch {
            return [];
        }
    })();

    const hasModelKeyForChannel = (channelId: string) =>
        configs.some((cfg) => {
            if (!normalizeEndpointKey(cfg.key)) return false;
            return (
                resolveGenModelChannel(cfg) === channelId ||
                resolveChatModelChannel(cfg) === channelId ||
                resolveAudioModelChannel(cfg) === channelId
            );
        });

    map['fal'] = anyGatewayReady || hasModelKeyForChannel('fal');
    map['metaso'] = hasModelKeyForChannel('metaso');
    map['openrouter'] =
        hasModelKeyForChannel('openrouter') ||
        (getOpenRouterSendPlatform() === 'soon' && soonReady);
    map['runware'] =
        hasModelKeyForChannel('runware') ||
        (getRunwareSendPlatform() === 'soon' && soonReady);
    map['runninghub'] = Boolean(readSharedRunningHubKey()) || hasModelKeyForChannel('runninghub');
    map['replicate'] = hasModelKeyForChannel('replicate');
    map['openai'] = hasModelKeyForChannel('openai');
    map['google'] = hasModelKeyForChannel('google');
    map['official'] = hasModelKeyForChannel('official');
    map['custom'] = configs.some((cfg) => cfg.isCustom || cfg.id?.startsWith('custom-'));

    const jimengAccount = getJimengCanvasAccountSnapshot();
    map['jimengCli'] = Boolean(
        jimengAccount?.userId || jimengAccount?.loggedIn || jimengAccount?.state?.loggedIn,
    );

    // 桌面内置网页/桥接工具：检测本地已有会话或登录标记，默认视桌面端用户手动管理
    const desktop = isTauriEnvironment();
    let codexReady = false;
    try {
        codexReady = Boolean(
            typeof window !== 'undefined' &&
            (window.localStorage.getItem('qiaodoumayi_codex_connected') === 'true' ||
                window.localStorage.getItem('qiaodoumayi_codex_bridge_url')),
        );
    } catch {
        codexReady = false;
    }
    map['codex'] = codexReady;
    map['flow-web'] = desktop && false;
    map['gemini-web'] = desktop && false;
    map['antigravity'] = desktop && false;

    return map;
}

let configRev = 0;
const configListeners = new Set<() => void>();
let configUnsubApi: (() => void) | null = null;
let configEventsAttached = false;

function bumpConfigRev() {
    configRev += 1;
    configListeners.forEach((listener) => listener());
}

function subscribeConfiguredChannels(listener: () => void): () => void {
    configListeners.add(listener);
    if (!configUnsubApi) {
        try {
            configUnsubApi = apiConfigManager.subscribe(bumpConfigRev);
        } catch {
            configUnsubApi = null;
        }
    }
    if (!configEventsAttached && typeof window !== 'undefined') {
        configEventsAttached = true;
        window.addEventListener(PLATFORM_AUTH_CHANGED_EVENT, bumpConfigRev);
        window.addEventListener(OPENROUTER_SEND_PLATFORM_CHANGED_EVENT, bumpConfigRev);
        window.addEventListener(JIMENG_CANVAS_ACCOUNT_CHANGED, bumpConfigRev);
        window.addEventListener('storage', bumpConfigRev);
    }
    return () => {
        configListeners.delete(listener);
    };
}

let lastConfiguredRev = -1;
let lastConfiguredSnapshot: Record<string, boolean> = {};

function getConfiguredChannelMapSnapshot(): Record<string, boolean> {
    if (lastConfiguredRev === configRev && Object.keys(lastConfiguredSnapshot).length > 0) {
        return lastConfiguredSnapshot;
    }
    lastConfiguredRev = configRev;
    lastConfiguredSnapshot = getConfiguredChannelMap();
    return lastConfiguredSnapshot;
}

export function useConfiguredChannelMap(): Record<string, boolean> {
    return useSyncExternalStore(
        subscribeConfiguredChannels,
        getConfiguredChannelMapSnapshot,
        getConfiguredChannelMapSnapshot,
    );
}

/** 判定某个渠道是否处于可见状态（不含当前选中保底） */
export function isChannelEnabledBySettings(
    channelValue: string,
    settings: ModelChannelVisibilitySettings,
    configuredMap: Record<string, boolean>,
): boolean {
    if (settings.hiddenChannels.includes(channelValue)) return false;
    if (settings.autoHideUnconfigured && !configuredMap[channelValue]) return false;
    return true;
}

export interface ChannelOptionItem {
    value: string;
    label: string;
}

export const MODEL_CHANNEL_GATEWAY_VALUES = [
    'platform:soonstudio',
    'platform:t8star',
    'platform:comfly',
] as const;

const SHARED_PLATFORM_VALUES = [
    ...MODEL_CHANNEL_GATEWAY_VALUES,
    'platform:current',
] as const;

/** 判定某个渠道 value 是否被用户在「自定义显示渠道」中手动隐藏。 */
export function isChannelManuallyHidden(
    channelValue: string,
    settings: ModelChannelVisibilitySettings,
): boolean {
    return settings.hiddenChannels.includes(channelValue);
}

/** 判定某个内部渠道 ID（如 'platform' / 'fal'）是否被用户手动隐藏。 */
export function isModelChannelManuallyHidden(
    channelId: string,
    activeGatewayValue: string,
    settings: ModelChannelVisibilitySettings,
): boolean {
    const optionValue = channelId === 'platform' ? activeGatewayValue : channelId;
    return settings.hiddenChannels.includes(optionValue);
}

/**
 * 按用户显隐设置过滤渠道选项。
 * 优先级：
 * 1. 用户手动隐藏（hiddenChannels）与空渠道隐藏（hideEmptyChannels）优先于当前选中态，
 *    避免节点里继续出现已隐藏的渠道。
 * 2. 自动隐藏未配置渠道（autoHideUnconfigured）仍保留当前选中项，与设置页说明一致。
 * 3. 若全部选项都被过滤，保底返回 1 项以防 UI 失焦或空白。
 */
export function filterVisibleChannelOptions<T extends ChannelOptionItem>(
    options: readonly T[],
    settings: ModelChannelVisibilitySettings,
    configuredMap: Record<string, boolean>,
    opts?: {
        activeValue?: string;
        nonEmptyChannelValues?: ReadonlySet<string> | null;
    },
): { visible: T[]; hiddenCount: number } {
    if (options.length === 0) return { visible: [], hiddenCount: 0 };
    const hiddenSet = new Set(settings.hiddenChannels);
    const activeValue = opts?.activeValue;
    const nonEmpty = opts?.nonEmptyChannelValues;

    const filtered = options.filter((opt) => {
        if (hiddenSet.has(opt.value)) return false;
        if (settings.hideEmptyChannels && nonEmpty && !nonEmpty.has(opt.value)) return false;
        if (opt.value === activeValue) return true;
        if (settings.autoHideUnconfigured && !configuredMap[opt.value]) return false;
        return true;
    });

    const visible = filtered.length > 0
        ? filtered
        : [options.find((opt) => opt.value === activeValue) ?? options[0]];

    return {
        visible,
        hiddenCount: Math.max(0, options.length - visible.length),
    };
}

/**
 * 计算节点菜单实际应当展示的渠道，避免已隐藏的选中渠道或当前网关继续泄露出模型列表。
 * 不修改全局网关或节点已保存的 model；仅在菜单展示层回退到可见渠道。
 */
export function resolveEffectiveModelChannel<C extends string>(params: {
    selectedChannel: C;
    candidateChannels: readonly C[];
    activeGatewayValue: string;
    gatewayValues?: readonly string[];
    settings: ModelChannelVisibilitySettings;
    configuredMap: Record<string, boolean>;
    nonEmptyChannelValues?: ReadonlySet<string> | null;
}): {
    effectiveChannel: C;
    activeGatewayHidden: boolean;
    hiddenSelectedFallback: boolean;
} {
    const {
        selectedChannel,
        candidateChannels,
        activeGatewayValue,
        settings,
        configuredMap,
        nonEmptyChannelValues,
    } = params;
    const hiddenSet = new Set(settings.hiddenChannels);
    const gatewayValues = params.gatewayValues ?? (
        activeGatewayValue === 'platform:current'
            ? SHARED_PLATFORM_VALUES
            : MODEL_CHANNEL_GATEWAY_VALUES
    );

    const isGatewayManuallyHidden = (val: string) => hiddenSet.has(val);
    const isGatewayEmpty = (val: string) =>
        Boolean(settings.hideEmptyChannels && nonEmptyChannelValues && !nonEmptyChannelValues.has(val));
    const isGatewayStrictlyVisible = (val: string) =>
        !isGatewayManuallyHidden(val)
        && !isGatewayEmpty(val)
        && !(settings.autoHideUnconfigured && !configuredMap[val]);

    const activeGatewayBlocked = isGatewayManuallyHidden(activeGatewayValue) || isGatewayEmpty(activeGatewayValue);
    const hasNonEmptyFor = (ch: C) => {
        if (!nonEmptyChannelValues) return true;
        return ch === 'platform'
            ? nonEmptyChannelValues.has(activeGatewayValue)
            : nonEmptyChannelValues.has(ch);
    };

    const isCandidateAllowed = (ch: C, strictConfigured: boolean) => {
        if (ch === 'platform') {
            return strictConfigured
                ? isGatewayStrictlyVisible(activeGatewayValue)
                : !activeGatewayBlocked;
        }
        if (hiddenSet.has(ch)) return false;
        if (settings.hideEmptyChannels && nonEmptyChannelValues && !nonEmptyChannelValues.has(ch)) return false;
        if (strictConfigured && settings.autoHideUnconfigured && !configuredMap[ch]) return false;
        return true;
    };

    const inCandidates = candidateChannels.length === 0 || candidateChannels.includes(selectedChannel);
    if (inCandidates && isCandidateAllowed(selectedChannel, false)) {
        return {
            effectiveChannel: selectedChannel,
            activeGatewayHidden: false,
            hiddenSelectedFallback: false,
        };
    }

    const pool = candidateChannels.length > 0 ? candidateChannels : [selectedChannel];
    const strictVisible = pool.filter((ch) => isCandidateAllowed(ch, true));
    const looseVisible = strictVisible.length > 0
        ? strictVisible
        : pool.filter((ch) => isCandidateAllowed(ch, false));
    const picked = looseVisible.find(hasNonEmptyFor) ?? looseVisible[0];

    if (picked !== undefined) {
        return {
            effectiveChannel: picked,
            activeGatewayHidden: false,
            hiddenSelectedFallback: true,
        };
    }

    const hasOtherVisibleGateway = pool.includes('platform' as C)
        && gatewayValues.some((val) => val !== activeGatewayValue && !isGatewayManuallyHidden(val) && !isGatewayEmpty(val));
    if (hasOtherVisibleGateway) {
        return {
            effectiveChannel: 'platform' as C,
            activeGatewayHidden: isGatewayManuallyHidden(activeGatewayValue),
            hiddenSelectedFallback: true,
        };
    }

    return {
        effectiveChannel: selectedChannel,
        activeGatewayHidden: selectedChannel === 'platform' && isGatewayManuallyHidden(activeGatewayValue),
        hiddenSelectedFallback: true,
    };
}

/** 根据当前节点的全部模型集合，收集存在至少 1 个模型的渠道 value 集合（供「隐藏空渠道」使用）。 */
export function collectNonEmptyChannelValues<T>(
    models: readonly T[],
    resolveChannel: (model: T) => string,
): Set<string> {
    const result = new Set<string>();
    for (const model of models) {
        const ch = resolveChannel(model);
        if (!ch) continue;
        if (ch === 'platform') {
            for (const val of SHARED_PLATFORM_VALUES) result.add(val);
        } else {
            result.add(ch);
        }
    }
    return result;
}

/** 将内部渠道 ID 映射为简短可读的渠道标签（用于方案 C「全部」跨渠道列表行尾微标）。 */
export function resolveChannelBadgeLabel(channelId: string, activeGatewayLabel?: string): string {
    if (channelId === 'platform') return activeGatewayLabel || 'API';
    const found = MODEL_CHANNEL_CATALOG.find((entry) => entry.value === channelId);
    return found ? found.label : channelId;
}

/** 判定内部渠道 ID（如 'platform' / 'fal'）在当前显隐配置下是否允许出现在方案 C「全部」聚合列表中。 */
export function isModelChannelEnabledForAllView(
    channelId: string,
    activeGatewayValue: string,
    settings: ModelChannelVisibilitySettings,
    configuredMap: Record<string, boolean>,
): boolean {
    const optionValue = channelId === 'platform' ? activeGatewayValue : channelId;
    return isChannelEnabledBySettings(optionValue, settings, configuredMap);
}

