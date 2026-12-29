/**
 * 将 API 相关本地缓存同步到用户文档目录下的「API settings storage」文件夹（Tauri 桌面版）。
 * 浏览器环境无直接写文件夹权限，仅跳过写盘（数据仍保存在 localStorage）。
 */

import { isTauriApp } from './environment';
import { loadEndpointConnections, type EndpointConnections } from '../config/endpointConnections';

export const API_SETTINGS_STORAGE_FOLDER = 'API settings storage';
export const API_SETTINGS_CACHE_FILENAME = 'api-settings-cache.json';

const LS_KEYS = {
    API_CONFIGS: 'qiaodoumayi_api_configs',
    API_PROVIDERS: 'qiaodoumayi_api_providers_v1',
    GLOBAL_KEY: 'qiaodoumayi_global_key',
    GLOBAL_BASE_URL: 'qiaodoumayi_global_base_url',
    GLOBAL_BASE_URL_OPTIONS: 'qiaodoumayi_global_base_url_options',
    SAVED_API_KEYS: 'qiaodoumayi_saved_api_keys',
    CUSTOM_KEY_TAG_PRESETS: 'qiaodoumayi_custom_key_tag_presets',
    MODEL_FIELD_HISTORY: 'qiaodoumayi_model_field_history_v1',
} as const;

export type ApiSettingsDiskSnapshotV1 = {
    version: 1;
    updatedAt: string;
    globalBaseUrl: string;
    globalApiKey: string;
    endpointConnections?: EndpointConnections;
    globalBaseUrlOptions: string[];
    savedApiKeys: unknown[];
    customKeyTagPresets: unknown[];
    modelFieldHistory: unknown;
    apiProviders: unknown[];
    models: Array<{
        id: string;
        provider: string;
        type?: string;
        modelName: string;
        url: string;
    }>;
};

function safeJsonParse<T>(raw: string | null, fallback: T): T {
    if (!raw) return fallback;
    try {
        return JSON.parse(raw) as T;
    } catch {
        return fallback;
    }
}

function collectSnapshot(): ApiSettingsDiskSnapshotV1 {
    const configsRaw = localStorage.getItem(LS_KEYS.API_CONFIGS);
    const models = safeJsonParse<unknown[]>(configsRaw, []);
    const list = Array.isArray(models)
        ? models
              .filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
              .map((c) => ({
                  id: String(c.id ?? ''),
                  provider: String(c.provider ?? ''),
                  type: typeof c.type === 'string' ? c.type : undefined,
                  modelName: String(c.modelName ?? ''),
                  url: String(c.url ?? ''),
              }))
              .filter((m) => m.id)
        : [];

    return {
        version: 1,
        updatedAt: new Date().toISOString(),
        globalBaseUrl: localStorage.getItem(LS_KEYS.GLOBAL_BASE_URL) || '',
        globalApiKey: localStorage.getItem(LS_KEYS.GLOBAL_KEY) || '',
        endpointConnections: loadEndpointConnections(),
        globalBaseUrlOptions: safeJsonParse<string[]>(localStorage.getItem(LS_KEYS.GLOBAL_BASE_URL_OPTIONS), []),
        savedApiKeys: safeJsonParse<unknown[]>(localStorage.getItem(LS_KEYS.SAVED_API_KEYS), []),
        customKeyTagPresets: safeJsonParse<unknown[]>(localStorage.getItem(LS_KEYS.CUSTOM_KEY_TAG_PRESETS), []),
        modelFieldHistory: safeJsonParse<unknown>(localStorage.getItem(LS_KEYS.MODEL_FIELD_HISTORY), {}),
        apiProviders: safeJsonParse<unknown[]>(localStorage.getItem(LS_KEYS.API_PROVIDERS), []),
        models: list,
    };
}

let lastWritePromise: Promise<void> = Promise.resolve();

/**
 * 从当前 localStorage 聚合一份快照并写入「文档/API settings storage/api-settings-cache.json」。
 */
export function scheduleApiSettingsDiskSync(): void {
    if (!isTauriApp()) return;

    lastWritePromise = lastWritePromise
        .then(async () => {
            const snapshot = collectSnapshot();
            const { mkdir, writeTextFile, BaseDirectory } = await import('@tauri-apps/plugin-fs');

            const dir = API_SETTINGS_STORAGE_FOLDER;
            const relPath = `${dir}/${API_SETTINGS_CACHE_FILENAME}`;

            await mkdir(dir, { baseDir: BaseDirectory.Document, recursive: true });
            await writeTextFile(relPath, JSON.stringify(snapshot, null, 2), {
                baseDir: BaseDirectory.Document,
            });
        })
        .catch((e) => {
            console.warn('[apiSettingsDiskCache] 写入 API settings storage 失败:', e);
        });
}
