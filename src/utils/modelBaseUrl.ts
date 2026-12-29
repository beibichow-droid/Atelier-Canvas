import type { ApiConfig } from '../config/api.types';
import { OPENROUTER_BASE_URL } from '../config/openRouterModels';
import { RUNWARE_BASE_URL } from './runwareSoon';

export const GLOBAL_BASE_URL_OPTIONS_STORAGE_KEY = 'qiaodoumayi_global_base_url_options';
export const GLOBAL_BASE_URL_OPTIONS_CHANGED_EVENT = 'qiaodoumayi_global_base_url_options_changed';
export const DEFAULT_GLOBAL_BASE_URL_OPTIONS = [
    'https://ai.comfly.chat/',
    'https://shop.comfly.chat/',
    'https://ai.t8star.cn/',
    OPENROUTER_BASE_URL,
    RUNWARE_BASE_URL,
];
const OPENROUTER_URL_DEFAULT_MIGRATED = `${GLOBAL_BASE_URL_OPTIONS_STORAGE_KEY}_openrouter_v1`;

/** 仅用于显示：保留域名前两位，不暴露其余地址、路径或查询参数。 */
export function maskBaseUrl(url: string): string {
    const value = url.trim();
    if (!value) return '';
    try {
        const hostname = new URL(`https://${value.replace(/^(?:[a-z][a-z\d+.-]*:)?\/\//i, '')}`).hostname;
        return `••••••//${hostname.slice(0, 2)}••••••••`;
    } catch {
        return '••••••••';
    }
}

function readStringList(raw: string | null, fallback: string[]): string[] {
    if (raw == null) return [...fallback];
    try {
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [...fallback];
        return Array.from(new Set(parsed.map((item) => String(item || '').trim()).filter(Boolean)));
    } catch {
        return [...fallback];
    }
}

/** 与设置页的全局地址列表共用来源，已保存的空列表也不补回默认地址。 */
export function listGlobalBaseUrlOptions(): string[] {
    let options = [...DEFAULT_GLOBAL_BASE_URL_OPTIONS];
    try {
        const raw = localStorage.getItem(GLOBAL_BASE_URL_OPTIONS_STORAGE_KEY);
        options = readStringList(raw, DEFAULT_GLOBAL_BASE_URL_OPTIONS);
        // 为已有非空列表补一次新默认项；之后仍尊重用户的删除和空列表。
        if (raw?.trim().startsWith('[') && localStorage.getItem(OPENROUTER_URL_DEFAULT_MIGRATED) !== '1') {
            const hasOpenRouter = options.some(url => url.replace(/\/+$/, '').replace(/\/v1$/i, '') === OPENROUTER_BASE_URL);
            if (options.length && !hasOpenRouter) {
                options.push(OPENROUTER_BASE_URL);
                localStorage.setItem(GLOBAL_BASE_URL_OPTIONS_STORAGE_KEY, JSON.stringify(options));
            }
            localStorage.setItem(OPENROUTER_URL_DEFAULT_MIGRATED, '1');
        }
    } catch { /* 不能写入缓存时仍返回已读取的列表。 */ }
    return options;
}

/** 模型接口配置：是否沿用全局 BASE URL（与 apiConfigManager.modelFollowsGlobalBaseUrl 配合） */
export function isModelConfigUsingGlobalBaseUrl(
    config: Pick<ApiConfig, 'followGlobalBaseUrl'> | undefined | null,
    modelFollowsGlobalBaseUrl: boolean,
): boolean {
    if (config?.followGlobalBaseUrl === false) return false;
    if (config?.followGlobalBaseUrl === true) return modelFollowsGlobalBaseUrl;
    return modelFollowsGlobalBaseUrl;
}

export function resolveModelConfigBaseUrl(
    config: Pick<ApiConfig, 'url' | 'followGlobalBaseUrl'> | undefined | null,
    globalBaseUrl: string | undefined | null,
    effectiveUrl: string,
): string {
    if (isModelConfigUsingGlobalBaseUrl(config, true)) {
        return String(globalBaseUrl || '').trim() || effectiveUrl;
    }
    return String(config?.url || '').trim() || effectiveUrl;
}

const MODEL_CONNECTION_BEFORE_CUSTOM_KEY = 'qiaodoumayi_model_url_before_custom_key';

/** null = 切走前这个字段本来就没有（随全局 / 未单独绑 Key） */
export type ModelConnectionSnapshot = {
    url: string;
    followGlobalBaseUrl: boolean | null;
    key: string;
    savedApiKeyId: string | null;
    /** false：地址是兜底推出来的，Key 仍是自定义 Key，切回时不要清掉 */
    restoreKey?: boolean;
};

function readConnectionSnapshots(): Record<string, ModelConnectionSnapshot> {
    try {
        const parsed = JSON.parse(localStorage.getItem(MODEL_CONNECTION_BEFORE_CUSTOM_KEY) || '{}') as unknown;
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? parsed as Record<string, ModelConnectionSnapshot>
            : {};
    } catch {
        return {};
    }
}

function writeConnectionSnapshots(all: Record<string, ModelConnectionSnapshot>): void {
    try {
        localStorage.setItem(MODEL_CONNECTION_BEFORE_CUSTOM_KEY, JSON.stringify(all));
    } catch {
        // 写不进去就只能当次会话内切不回，不阻断选 Key
    }
}

/** 第一次把模型接到自定义 Key 前记住原地址和原 Key。已经记过则保留，避免 A→B 把原地址盖掉。 */
export function rememberModelConnectionBeforeCustomKey(configId: string, current: ModelConnectionSnapshot): void {
    const id = configId.trim();
    if (!id) return;
    const all = readConnectionSnapshots();
    if (all[id]) return;
    all[id] = {
        url: String(current.url || ''),
        followGlobalBaseUrl: current.followGlobalBaseUrl,
        key: String(current.key || ''),
        savedApiKeyId: current.savedApiKeyId || null,
        restoreKey: current.restoreKey !== false,
    };
    writeConnectionSnapshots(all);
}

/** 取回并清掉快照。没有快照表示这次切回没有可还原的记录。 */
export function takeModelConnectionBeforeCustomKey(configId: string): ModelConnectionSnapshot | null {
    const id = configId.trim();
    if (!id) return null;
    const all = readConnectionSnapshots();
    const snap = all[id];
    if (!snap) return null;
    delete all[id];
    writeConnectionSnapshots(all);
    return snap;
}

/**
 * 离开自定义 Key、回到平台分组时要写回的连接。
 * 地址和 Key 一起回到切走之前；没有记住原 Key 时清掉自定义 Key，让当前选中的分组自己的 Key 生效。
 * ponytail: 无快照时回不到「不在默认清单里、又被自定义 Key 盖掉」的手改地址，Key 也只能清空而不是猜回设置页那把。
 */
export function releaseCustomKeyConnection(
    snapshot: ModelConnectionSnapshot | null,
    current: { url?: string; followGlobalBaseUrl?: boolean; isCustom?: boolean },
    fallback: { url: string; followGlobalBaseUrl: boolean },
): Partial<Pick<ApiConfig, 'url' | 'followGlobalBaseUrl' | 'key' | 'savedApiKeyId'>> | null {
    if (snapshot) {
        return {
            url: snapshot.url,
            followGlobalBaseUrl: snapshot.followGlobalBaseUrl === null ? undefined : snapshot.followGlobalBaseUrl,
            key: snapshot.restoreKey === false ? '' : snapshot.key,
            savedApiKeyId: snapshot.restoreKey === false ? undefined : (snapshot.savedApiKeyId || undefined),
        };
    }
    if (current.isCustom) return null;
    const patch: Partial<Pick<ApiConfig, 'url' | 'followGlobalBaseUrl' | 'key' | 'savedApiKeyId'>> = {
        key: '',
        savedApiKeyId: undefined,
    };
    if (current.followGlobalBaseUrl === false) {
        const norm = (value: string) => value.trim().replace(/\/+$/, '');
        const sameIndependentDefault = norm(current.url || '') === norm(fallback.url) && fallback.followGlobalBaseUrl === false;
        if (!sameIndependentDefault) {
            patch.url = fallback.url;
            patch.followGlobalBaseUrl = fallback.followGlobalBaseUrl;
        }
    }
    return patch;
}
