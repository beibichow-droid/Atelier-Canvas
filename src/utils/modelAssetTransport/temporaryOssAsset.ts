/**
 * 临时 OSS 上传结果：不得混入节点 remoteUrl / 长期展示 / 离线恢复主路径。
 */

import type { ManifestTemporaryOssRestore, TemporaryOssUploadResult } from './types';

/** 默认临时 URL 视为 24h 内有效（网关 /file/upload 无明确 TTL 时的保守值） */
export const DEFAULT_TEMPORARY_OSS_TTL_MS = 24 * 60 * 60 * 1000;

export function isTemporaryOssUploadResult(v: unknown): v is TemporaryOssUploadResult {
    if (!v || typeof v !== 'object') return false;
    const o = v as Record<string, unknown>;
    return o.temporary === true && typeof o.url === 'string' && /^https?:\/\//i.test(String(o.url));
}

export function createTemporaryOssUploadResult(
    url: string,
    opts?: { objectKey?: string; expiresAt?: number; cleanupToken?: string; ttlMs?: number },
): TemporaryOssUploadResult {
    const u = String(url || '').trim();
    if (!/^https?:\/\//i.test(u)) {
        throw new Error('临时 OSS 结果必须是 http(s) URL');
    }
    const expiresAt =
        opts?.expiresAt ??
        Date.now() + (typeof opts?.ttlMs === 'number' ? opts.ttlMs : DEFAULT_TEMPORARY_OSS_TTL_MS);
    let cleanupToken: string | undefined;
    if (opts && Object.prototype.hasOwnProperty.call(opts, 'cleanupToken')) {
        cleanupToken = opts.cleanupToken || undefined;
    } else if (opts?.objectKey) {
        cleanupToken = String(opts.objectKey);
    } else {
        cleanupToken = u;
    }
    return {
        url: u,
        temporary: true,
        objectKey: opts?.objectKey ? String(opts.objectKey) : undefined,
        expiresAt,
        cleanupToken,
    };
}

export function isTemporaryOssExpired(meta: Pick<TemporaryOssUploadResult, 'expiresAt'> | null | undefined): boolean {
    const exp = meta?.expiresAt;
    if (typeof exp !== 'number' || !Number.isFinite(exp)) return false;
    return Date.now() >= exp;
}

/**
 * 禁止把过期/临时 URL 用于：本地节点展示、项目离线恢复、长期历史预览。
 * 调用方在选展示 URL 前应调用本函数。
 */
export function shouldRejectTemporaryOssForDisplay(
    meta: TemporaryOssUploadResult | ManifestTemporaryOssRestore | null | undefined,
): boolean {
    if (!meta || meta.temporary !== true) return false;
    if (isTemporaryOssExpired(meta)) return true;
    // 即使未过期：临时 URL 也不得作为节点主展示地址
    return true;
}

/** 仅当未过期时可用于「当次 API 发参」；展示链路一律拒绝 */
export function canUseTemporaryOssForApiSubmit(
    meta: TemporaryOssUploadResult | ManifestTemporaryOssRestore | null | undefined,
): boolean {
    if (!isTemporaryOssUploadResult(meta)) return false;
    return !isTemporaryOssExpired(meta);
}

/**
 * 从 manifest 条目读取临时恢复元数据（若有）。
 * 不写入普通 remoteUrl 字段。
 */
export function readManifestTemporaryOssRestore(
    entry: { temporaryOssRestore?: ManifestTemporaryOssRestore; remoteUrl?: string } | null | undefined,
): ManifestTemporaryOssRestore | null {
    const t = entry?.temporaryOssRestore;
    if (isTemporaryOssUploadResult(t) && typeof (t as ManifestTemporaryOssRestore).recordedAt === 'number') {
        return t as ManifestTemporaryOssRestore;
    }
    return null;
}

export function toManifestTemporaryOssRestore(
    result: TemporaryOssUploadResult,
): ManifestTemporaryOssRestore {
    return {
        ...result,
        temporary: true,
        recordedAt: Date.now(),
    };
}

/**
 * 清理钩子：当前网关上传多数无删除 API。
 * cleanupToken 保留供后续 OSS 对象删除；本阶段仅记日志。
 */
export async function cleanupTemporaryOssUpload(
    meta: TemporaryOssUploadResult | null | undefined,
): Promise<void> {
    if (!meta?.cleanupToken) return;
    if (import.meta.env.DEV) {
        console.debug('[temporaryOss] cleanup noop (no delete API yet):', String(meta.cleanupToken).slice(0, 96));
    }
}
