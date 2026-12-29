/**
 * 云端备份统一存储：根据「设置 → 画布功能 → 图床」所选图床（阿里云 OSS / Cloudinary）
 * 为 Chat、生成历史、项目管理、素材库、提示词库等提供 put/get/list/delete。
 */

import { invoke } from '@tauri-apps/api/core';
import { tUi } from '../i18n/uiLanguage';
import {
    buildMediaHostingOssPublicUrl,
    buildQiniuPublicUrl,
    formatCloudinaryUploadErrorMessage,
    getMediaHostingProvider,
    getMediaHostingProviderDisplayName,
    isMediaHostingConfigured,
    loadMediaHostingOssConfig,
    normalizeQiniuDomain,
    normalizeQiniuRegion,
    type MediaHostingOssConfig,
} from './mediaHostingOss';
import { fetchRemoteImageAsBlob } from './tauriBinaryIpc';
import { isTauriEnvironment } from './tauriProxy';

export function assertMediaHostingBackupReady(): MediaHostingOssConfig {
    const cfg = loadMediaHostingOssConfig();
    const provider = getMediaHostingProvider(cfg);
    const providerName = getMediaHostingProviderDisplayName(provider);
    if (!isMediaHostingConfigured(cfg)) {
        throw new Error(
            provider === 'cloudinary'
                ? `请先在「设置 → 画布功能 → 图床」中配置 Cloudinary（Cloud Name、API Key、API Secret）`
                : provider === 'qiniu'
                  ? `请先在「设置 → 画布功能 → 图床」中配置七牛云（Bucket、区域、外链域名、Access Key）`
                  : provider === 'pos'
                    ? `请先在「设置 → 画布功能 → 图床」中配置 POS（Bucket、Endpoint、Access Key、Secret）`
                    : `请先在「设置 → 画布功能 → 图床」中配置阿里云 OSS（Bucket、Endpoint、AccessKey）`,
        );
    }
    if (!isTauriEnvironment()) {
        throw new Error(`${providerName} 云端备份需在桌面端运行（Tauri 或 Electron 打包版）`);
    }
    return cfg;
}

export function formatMediaHostingInvokeError(e: unknown): string {
    if (typeof e === 'string' && e.trim()) return e;
    if (e && typeof e === 'object') {
        const msg = (e as { message?: string }).message;
        if (msg && String(msg).trim()) return String(msg);
    }
    return String(e ?? '').trim() || '云端操作失败';
}

export function isMediaHostingNotFoundError(e: unknown): boolean {
    const msg = formatMediaHostingInvokeError(e);
    return /404|NoSuchKey|not found|不存在|Resource not found/i.test(msg);
}

function bytesToBase64(bytes: Uint8Array): string {
    let binary = '';
    const chunk = 8192;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
}

function guessCloudinaryResourceType(mime: string, objectKey: string): 'raw' | 'image' | 'video' {
    const m = String(mime || '').toLowerCase();
    const key = String(objectKey || '').toLowerCase();
    if (m.includes('json') || /\.json$/i.test(key)) return 'raw';
    if (m.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|svg)$/i.test(key)) return 'image';
    if (m.startsWith('video/') || m.startsWith('audio/') || /\.(mp4|mov|webm|mkv|mp3|wav|m4a)$/i.test(key)) {
        return 'video';
    }
    return 'raw';
}

function objectKeyToCloudinaryPublicId(objectKey: string, resourceType: 'raw' | 'image' | 'video'): string {
    let id = String(objectKey || '')
        .trim()
        .replace(/^\/+/, '')
        .replace(/\\/g, '/');
    if (resourceType === 'raw' && /\.[^./]+$/.test(id)) {
        id = id.replace(/\.[^./]+$/, '');
    }
    return id;
}

function encodeCloudinaryDeliveryPath(publicId: string): string {
    return publicId
        .split('/')
        .filter(Boolean)
        .map((seg) => encodeURIComponent(seg))
        .join('/');
}

function cloudinaryDeliveryPublicId(
    objectKey: string,
    resourceType: 'raw' | 'image' | 'video',
): string {
    const base = objectKeyToCloudinaryPublicId(objectKey, resourceType);
    if (resourceType !== 'raw') return base;
    const m = String(objectKey || '').toLowerCase();
    if (m.endsWith('.json')) return `${base}.json`;
    if (m.endsWith('.txt')) return `${base}.txt`;
    if (m.endsWith('.xml')) return `${base}.xml`;
    if (m.endsWith('.pdf')) return `${base}.pdf`;
    return base;
}

/** 拼公网 URL（OSS 或 Cloudinary） */
export function buildMediaHostingPublicUrl(
    cfg: MediaHostingOssConfig,
    objectKey: string,
    mime?: string,
): string {
    if (getMediaHostingProvider(cfg) === 'cloudinary') {
        const rt = guessCloudinaryResourceType(mime || '', objectKey);
        const publicId = cloudinaryDeliveryPublicId(objectKey, rt);
        const cloud = String(cfg.cloudinaryCloudName || '').trim();
        return `https://res.cloudinary.com/${cloud}/${rt}/upload/${encodeCloudinaryDeliveryPath(publicId)}`;
    }
    if (getMediaHostingProvider(cfg) === 'qiniu') {
        return buildQiniuPublicUrl(cfg, objectKey);
    }
    return buildMediaHostingOssPublicUrl(cfg, objectKey);
}

function posArgs(cfg: MediaHostingOssConfig, objectKey: string, extra?: Record<string, unknown>) {
    return {
        endpoint: cfg.endpoint,
        bucket: cfg.bucket.trim(),
        object_key: objectKey,
        access_key_id: cfg.accessKeyId.trim(),
        access_key_secret: cfg.accessKeySecret.trim(),
        region: 'auto',
        ...extra,
    };
}

async function qiniuPutBytes(
    cfg: MediaHostingOssConfig,
    objectKey: string,
    bytes: Uint8Array,
    mime: string,
): Promise<void> {
    const isJsonBackup = mime.includes('json') || objectKey.endsWith('.json');
    await invoke<string>('qiniu_put_object', {
        args: {
            region: normalizeQiniuRegion(cfg.endpoint),
            bucket: cfg.bucket.trim(),
            object_key: objectKey,
            access_key_id: cfg.accessKeyId.trim(),
            access_key_secret: cfg.accessKeySecret.trim(),
            domain: normalizeQiniuDomain(cfg.qiniuDomain),
            content_type: mime,
            body_base64: bytesToBase64(bytes),
            ...(isJsonBackup ? { cache_control: 'no-cache, no-store, must-revalidate' } : {}),
        },
    });
}

async function qiniuGetBytes(cfg: MediaHostingOssConfig, objectKey: string): Promise<Uint8Array> {
    const domain = normalizeQiniuDomain(cfg.qiniuDomain);
    const key = objectKey.trim().replace(/^\/+/, '');
    const bucket = cfg.bucket?.trim();
    const region = normalizeQiniuRegion(cfg.endpoint);
    if (cfg.accessKeyId?.trim() && cfg.accessKeySecret?.trim() && bucket) {
        try {
            const res = await invoke<{ body_base64: string }>('qiniu_get_object_bucket', {
                args: {
                    region,
                    bucket,
                    object_key: key,
                    access_key_id: cfg.accessKeyId.trim(),
                    access_key_secret: cfg.accessKeySecret.trim(),
                },
            });
            return base64ToBytes(String(res?.body_base64 || ''));
        } catch (e) {
            if (isMediaHostingNotFoundError(e)) throw e;
            console.warn('[mediaHostingBackupStorage] qiniu bucket get failed, fallback CDN:', e);
        }
    }
    if (cfg.accessKeyId?.trim() && cfg.accessKeySecret?.trim() && domain) {
        try {
            const res = await invoke<{ body_base64: string }>('qiniu_get_object_auth', {
                args: {
                    domain,
                    object_key: key,
                    access_key_id: cfg.accessKeyId.trim(),
                    access_key_secret: cfg.accessKeySecret.trim(),
                },
            });
            return base64ToBytes(String(res?.body_base64 || ''));
        } catch (e) {
            // 404 = 对象不存在，CDN 公网链也会 404，无需重复请求或刷警告
            if (isMediaHostingNotFoundError(e)) throw e;
            console.warn('[mediaHostingBackupStorage] qiniu auth get failed, fallback CDN:', e);
        }
    }
    const res = await invoke<{ body_base64: string }>('qiniu_get_object', {
        args: {
            domain,
            object_key: key,
        },
    });
    return base64ToBytes(String(res?.body_base64 || ''));
}

async function qiniuDeleteObject(cfg: MediaHostingOssConfig, objectKey: string): Promise<void> {
    await invoke<void>('qiniu_delete_object', {
        args: {
            region: normalizeQiniuRegion(cfg.endpoint),
            bucket: cfg.bucket.trim(),
            object_key: objectKey,
            access_key_id: cfg.accessKeyId.trim(),
            access_key_secret: cfg.accessKeySecret.trim(),
        },
    });
}

async function qiniuListObjectKeys(
    cfg: MediaHostingOssConfig,
    prefix: string,
    options?: MediaHostingListOptions,
): Promise<{ keys: string[]; prefixes: string[] }> {
    const res = await invoke<{ keys: string[]; prefixes: string[] }>('qiniu_list_objects', {
        args: {
            region: normalizeQiniuRegion(cfg.endpoint),
            bucket: cfg.bucket.trim(),
            prefix,
            access_key_id: cfg.accessKeyId.trim(),
            access_key_secret: cfg.accessKeySecret.trim(),
            max_keys: 1000,
            delimiter: options?.delimiter || '',
        },
    });
    return { keys: res?.keys ?? [], prefixes: res?.prefixes ?? [] };
}

async function ossPutBytes(
    cfg: MediaHostingOssConfig,
    objectKey: string,
    bytes: Uint8Array,
    mime: string,
): Promise<void> {
    const meta = {
        endpoint: cfg.endpoint,
        bucket: cfg.bucket,
        object_key: objectKey,
        access_key_id: cfg.accessKeyId.trim(),
        access_key_secret: cfg.accessKeySecret.trim(),
        content_type: mime,
    };
    try {
        // 优先原生二进制 IPC，避免在 JS 主线程对数 MB~数十 MB 备份文件做 bytesToBase64
        const buf: ArrayBuffer =
            bytes.buffer instanceof ArrayBuffer &&
            bytes.byteOffset === 0 &&
            bytes.byteLength === bytes.buffer.byteLength
                ? bytes.buffer
                : bytes.slice().buffer;
        await invoke<string>('oss_put_object_bytes', buf, {
            headers: { 'x-oss-args': encodeURIComponent(JSON.stringify(meta)) },
        });
        return;
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e ?? '');
        if (!/not found|not allowed|unknown command|command .* not|期望二进制请求体|未实现的原生命令/i.test(msg)) {
            throw e;
        }
    }
    await invoke<string>('oss_put_object', {
        args: {
            ...meta,
            body_base64: bytesToBase64(bytes),
        },
    });
}

async function ossGetBytes(cfg: MediaHostingOssConfig, objectKey: string): Promise<Uint8Array> {
    const res = await invoke<{ body_base64: string }>('oss_get_object', {
        args: {
            endpoint: cfg.endpoint,
            bucket: cfg.bucket,
            object_key: objectKey,
            access_key_id: cfg.accessKeyId.trim(),
            access_key_secret: cfg.accessKeySecret.trim(),
        },
    });
    return base64ToBytes(String(res?.body_base64 || ''));
}

async function ossDeleteObject(cfg: MediaHostingOssConfig, objectKey: string): Promise<void> {
    await invoke<void>('oss_delete_object', {
        args: {
            endpoint: cfg.endpoint,
            bucket: cfg.bucket,
            object_key: objectKey,
            access_key_id: cfg.accessKeyId.trim(),
            access_key_secret: cfg.accessKeySecret.trim(),
        },
    });
}

async function ossListObjectKeys(
    cfg: MediaHostingOssConfig,
    prefix: string,
    options?: MediaHostingListOptions,
): Promise<{ keys: string[]; prefixes: string[] }> {
    const res = await invoke<{ keys: string[]; prefixes: string[] }>('oss_list_objects', {
        args: {
            endpoint: cfg.endpoint,
            bucket: cfg.bucket,
            prefix,
            access_key_id: cfg.accessKeyId.trim(),
            access_key_secret: cfg.accessKeySecret.trim(),
            max_keys: 1000,
            delimiter: options?.delimiter || '',
        },
    });
    return { keys: res?.keys ?? [], prefixes: res?.prefixes ?? [] };
}

async function cloudinaryPutBytes(
    cfg: MediaHostingOssConfig,
    objectKey: string,
    bytes: Uint8Array,
    mime: string,
): Promise<void> {
    const resourceType = guessCloudinaryResourceType(mime, objectKey);
    const publicId = objectKeyToCloudinaryPublicId(objectKey, resourceType);
    try {
        await invoke<string>('cloudinary_upload', {
            args: {
                cloud_name: cfg.cloudinaryCloudName!.trim(),
                api_key: cfg.cloudinaryApiKey!.trim(),
                api_secret: cfg.cloudinaryApiSecret!.trim(),
                content_type: mime,
                body_base64: bytesToBase64(bytes),
                resource_type: resourceType,
                public_id: publicId,
                overwrite: true,
            },
        });
    } catch (e) {
        throw new Error(formatCloudinaryUploadErrorMessage(formatMediaHostingInvokeError(e)));
    }
}

async function cloudinaryGetBytes(cfg: MediaHostingOssConfig, objectKey: string): Promise<Uint8Array> {
    const mime = objectKey.endsWith('.json') ? 'application/json' : 'application/octet-stream';
    const url = buildMediaHostingPublicUrl(cfg, objectKey, mime);
    try {
        const blob = await fetchRemoteImageAsBlob(url);
        const buf = await blob.arrayBuffer();
        return new Uint8Array(buf);
    } catch (e) {
        throw new Error(formatCloudinaryUploadErrorMessage(formatMediaHostingInvokeError(e)));
    }
}

async function cloudinaryAdminRequest(
    cfg: MediaHostingOssConfig,
    method: 'GET' | 'DELETE',
    resourcePath: string,
): Promise<string> {
    return invoke<string>('cloudinary_admin_request', {
        args: {
            cloud_name: cfg.cloudinaryCloudName!.trim(),
            api_key: cfg.cloudinaryApiKey!.trim(),
            api_secret: cfg.cloudinaryApiSecret!.trim(),
            method,
            resource_path: resourcePath,
        },
    });
}

async function cloudinaryDeleteObject(cfg: MediaHostingOssConfig, objectKey: string): Promise<void> {
    const mime = objectKey.endsWith('.json') ? 'application/json' : 'application/octet-stream';
    const resourceType = guessCloudinaryResourceType(mime, objectKey);
    const publicId = objectKeyToCloudinaryPublicId(objectKey, resourceType);
    const path = `resources/${resourceType}/upload?public_id=${encodeURIComponent(publicId)}`;
    await cloudinaryAdminRequest(cfg, 'DELETE', path);
}

async function cloudinaryListObjectKeys(
    cfg: MediaHostingOssConfig,
    prefix: string,
): Promise<{ keys: string[]; prefixes: string[] }> {
    const normPrefix = String(prefix || '')
        .replace(/^\/+/, '')
        .replace(/\\/g, '/');
    const keys = new Set<string>();
    const prefixes = new Set<string>();

    for (const resourceType of ['raw', 'image', 'video'] as const) {
        const path = `resources/${resourceType}?type=upload&prefix=${encodeURIComponent(normPrefix)}&max_results=500`;
        const bodyText = await cloudinaryAdminRequest(cfg, 'GET', path);
        let parsed: { resources?: Array<{ public_id?: string; format?: string }> };
        try {
            parsed = JSON.parse(bodyText) as { resources?: Array<{ public_id?: string; format?: string }> };
        } catch {
            continue;
        }
        for (const r of parsed.resources || []) {
            const pid = String(r.public_id || '').trim();
            if (!pid || !pid.startsWith(normPrefix.replace(/\/$/, ''))) continue;
            let key = pid;
            if (resourceType === 'raw' && r.format && !key.endsWith(`.${r.format}`)) {
                key = `${pid}.${r.format}`;
            }
            keys.add(key);
            const parts = key.split('/');
            if (parts.length > 1) {
                for (let i = 1; i < parts.length; i++) {
                    prefixes.add(`${parts.slice(0, i).join('/')}/`);
                }
            }
        }
    }

    return { keys: [...keys], prefixes: [...prefixes] };
}

function resolveCfg(cfg?: MediaHostingOssConfig): MediaHostingOssConfig {
    return cfg ?? assertMediaHostingBackupReady();
}

export async function mediaHostingPutBytes(
    objectKey: string,
    bytes: Uint8Array,
    mime: string,
    cfg?: MediaHostingOssConfig,
): Promise<void> {
    const c = resolveCfg(cfg);
    if (getMediaHostingProvider(c) === 'cloudinary') {
        await cloudinaryPutBytes(c, objectKey, bytes, mime);
        return;
    }
    if (getMediaHostingProvider(c) === 'qiniu') {
        await qiniuPutBytes(c, objectKey, bytes, mime);
        return;
    }
    if (getMediaHostingProvider(c) === 'pos') {
        const meta = posArgs(c, objectKey, { content_type: mime });
        try {
            const buf: ArrayBuffer =
                bytes.buffer instanceof ArrayBuffer &&
                bytes.byteOffset === 0 &&
                bytes.byteLength === bytes.buffer.byteLength
                    ? bytes.buffer
                    : bytes.slice().buffer;
            await invoke<string>('s3_put_object_bytes', buf, {
                headers: { 'x-s3-args': encodeURIComponent(JSON.stringify(meta)) },
            });
            return;
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e ?? '');
            if (!/not found|not allowed|unknown command|command .* not|期望二进制请求体|未实现的原生命令/i.test(msg)) {
                throw e;
            }
        }
        await invoke<string>('s3_put_object', {
            args: { ...meta, body_base64: bytesToBase64(bytes) },
        });
        return;
    }
    await ossPutBytes(c, objectKey, bytes, mime);
}

export async function mediaHostingGetBytes(
    objectKey: string,
    cfg?: MediaHostingOssConfig,
): Promise<Uint8Array> {
    const c = resolveCfg(cfg);
    if (getMediaHostingProvider(c) === 'cloudinary') {
        return cloudinaryGetBytes(c, objectKey);
    }
    if (getMediaHostingProvider(c) === 'qiniu') {
        return qiniuGetBytes(c, objectKey);
    }
    if (getMediaHostingProvider(c) === 'pos') {
        const res = await invoke<{ body_base64: string }>('s3_get_object', { args: posArgs(c, objectKey) });
        return base64ToBytes(String(res?.body_base64 || ''));
    }
    return ossGetBytes(c, objectKey);
}

export async function mediaHostingDeleteObject(
    objectKey: string,
    cfg?: MediaHostingOssConfig,
): Promise<void> {
    const c = resolveCfg(cfg);
    if (getMediaHostingProvider(c) === 'cloudinary') {
        await cloudinaryDeleteObject(c, objectKey);
        return;
    }
    if (getMediaHostingProvider(c) === 'qiniu') {
        await qiniuDeleteObject(c, objectKey);
        return;
    }
    if (getMediaHostingProvider(c) === 'pos') {
        await invoke<void>('s3_delete_object', { args: posArgs(c, objectKey) });
        return;
    }
    await ossDeleteObject(c, objectKey);
}

export type MediaHostingListOptions = {
    /** 只列当前这一层目录。项目扫描传 `/`，避免把每个素材文件都拉回来。 */
    delimiter?: string;
};

export async function mediaHostingListObjectKeys(
    prefix: string,
    cfg?: MediaHostingOssConfig,
    options?: MediaHostingListOptions,
): Promise<{ keys: string[]; prefixes: string[] }> {
    const c = resolveCfg(cfg);
    if (getMediaHostingProvider(c) === 'cloudinary') {
        return cloudinaryListObjectKeys(c, prefix);
    }
    if (getMediaHostingProvider(c) === 'qiniu') {
        return qiniuListObjectKeys(c, prefix, options);
    }
    if (getMediaHostingProvider(c) === 'pos') {
        const res = await invoke<{ keys: string[]; prefixes: string[] }>('s3_list_objects', {
            args: posArgs(c, '', {
                prefix,
                max_keys: 1000,
                delimiter: options?.delimiter || '',
            }),
        });
        return { keys: res?.keys ?? [], prefixes: res?.prefixes ?? [] };
    }
    return ossListObjectKeys(c, prefix, options);
}

/** 当前图床凭证是否可用于各模块云端备份 */
export function isMediaHostingBackupConfigured(): boolean {
    try {
        assertMediaHostingBackupReady();
        return true;
    } catch {
        return false;
    }
}

/** 设置面板勾选文案：如「启用 Chat 云端备份（Cloudinary）」 */
export function getMediaHostingBackupEnableLabel(areaLabel: string): string {
    const name = tUi(getMediaHostingProviderDisplayName(getMediaHostingProvider()));
    return areaLabel.trim()
        ? tUi('启用 {0} 云端备份（{1}）', tUi(areaLabel.trim()), name)
        : tUi('启用云端备份（{0}）', name);
}

/** 未配置图床时的提示文案 */
export function getMediaHostingBackupConfigHint(): string {
    const provider = getMediaHostingProvider();
    const name = tUi(getMediaHostingProviderDisplayName(provider));
    if (provider === 'cloudinary') {
        return tUi('仅限桌面端。请先在「设置 → 画布功能 → 图床」中配置 Cloudinary（Cloud Name、API Key、API Secret）。当前上传通道：{0}', name);
    }
    if (provider === 'qiniu') {
        return tUi('仅限桌面端。请先在「设置 → 画布功能 → 图床」中配置七牛云（Bucket、区域、外链域名、Access Key）。当前上传通道：{0}', name);
    }
    if (provider === 'pos') {
        return tUi('仅限桌面端。请先在「设置 → 画布功能 → 图床」中配置 POS（Bucket、Endpoint、Access Key、Secret）。当前上传通道：{0}', name);
    }
    return tUi('仅限桌面端。请先在「设置 → 画布功能 → 图床」中配置阿里云 OSS（Bucket、Endpoint、AccessKey）。当前上传通道：{0}', name);
}
