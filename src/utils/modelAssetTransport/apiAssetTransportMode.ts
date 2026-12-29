/**
 * API 素材传输模式（与 CanvasStorageMode 解耦）。
 * 兼容：未配置时为 auto；存储仍由 isGlobalOssUploadEnabled → getCanvasStorageMode 决定。
 */

import { getCanvasStorageMode } from '../canvasStorageMode';
import type { ApiAssetTransportMode, ModelAssetCapability } from './types';

export const API_ASSET_TRANSPORT_MODE_STORAGE_KEY = 'qiaodoumayi_api_asset_transport_mode';

export const API_ASSET_TRANSPORT_MODE_CHANGED_EVENT = 'qiaodoumayi-api-asset-transport-mode-changed';

const VALID_MODES = new Set<ApiAssetTransportMode>([
    'auto',
    'direct-file',
    'temporary-oss',
    'base64',
]);

export function isApiAssetTransportMode(v: unknown): v is ApiAssetTransportMode {
    return typeof v === 'string' && VALID_MODES.has(v as ApiAssetTransportMode);
}

/** 读取用户偏好；缺省 / 非法 → auto（兼容旧用户） */
export function getApiAssetTransportMode(): ApiAssetTransportMode {
    try {
        const raw = localStorage.getItem(API_ASSET_TRANSPORT_MODE_STORAGE_KEY);
        if (isApiAssetTransportMode(raw)) return raw;
    } catch {
        /* ignore */
    }
    return 'auto';
}

export function setApiAssetTransportMode(mode: ApiAssetTransportMode): void {
    const next = isApiAssetTransportMode(mode) ? mode : 'auto';
    try {
        localStorage.setItem(API_ASSET_TRANSPORT_MODE_STORAGE_KEY, next);
    } catch {
        /* ignore */
    }
    try {
        window.dispatchEvent(
            new CustomEvent(API_ASSET_TRANSPORT_MODE_CHANGED_EVENT, { detail: { mode: next } }),
        );
    } catch {
        /* ignore */
    }
}

/**
 * 将 auto / 显式模式解析为本次实际走的传输。
 * - OSS 存储：已有公网素材时倾向 temporary-oss 语义下的「直链 URL」（不强制再传）
 * - 本地存储：multipart → direct-file；requiresPublicUrl → temporary-oss；base64 → base64
 */
export function resolveEffectiveApiAssetTransportMode(
    requested: ApiAssetTransportMode | undefined,
    capability: Pick<ModelAssetCapability, 'inputType' | 'requiresPublicUrl'> | null | undefined,
): Exclude<ApiAssetTransportMode, 'auto'> {
    const pref = requested && requested !== 'auto' ? requested : getApiAssetTransportMode();
    if (pref !== 'auto') {
        return pref;
    }

    const inputType = capability?.inputType;
    const needsPublic = capability?.requiresPublicUrl === true;

    if (needsPublic || inputType === 'url') {
        return 'temporary-oss';
    }
    if (inputType === 'multipart') {
        return 'direct-file';
    }
    if (inputType === 'base64') {
        return 'base64';
    }
    if (inputType === 'file-id') {
        // file-id 通常仍要先上传；本阶段用 temporary-oss 占位语义
        return 'temporary-oss';
    }

    // unknown：按存储模式给保守默认
    return getCanvasStorageMode() === 'oss' ? 'temporary-oss' : 'direct-file';
}
