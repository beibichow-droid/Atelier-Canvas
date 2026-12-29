/**
 * 图床与公网媒体托管配置（阿里云 OSS / Cloudinary / 七牛云 / POS S3 兼容）。
 * 本地/blob 素材先上传到用户自建的阿里云 OSS（公共读 Bucket），再填入 parameters.images / video / audio。
 * 配置默认留空，由用户在「设置 → 画布功能 → 图床 → 阿里云 OSS」填写；并镜像到资源缓存 `Alibaba Cloud OSS/`。
 */

import { invoke } from '@tauri-apps/api/core';
import { isTauriEnvironment } from './tauriProxy';
import { withAsyncSemaphore } from './asyncSemaphore';
import { isPosHostedHttpUrl, presignPosGetUrl } from './posS3';

export const MEDIA_HOSTING_OSS_STORAGE_KEY = 'atelier_media_hosting_oss';
export const MEDIA_HOSTING_DOMAIN_HIDDEN_KEY = 'qiaodoumayi_media_hosting_domain_hidden';
export const MEDIA_HOSTING_BUCKET_HIDDEN_KEY = 'qiaodoumayi_media_hosting_bucket_hidden';
export const MEDIA_HOSTING_DOMAIN_HIDDEN_EVENT = 'qiaodoumayi-media-hosting-domain-hidden';

/** 资源缓存根目录下的子文件夹名 */
export const ALIBABA_CLOUD_OSS_CACHE_DIR = 'Alibaba Cloud OSS';
export const ALIBABA_CLOUD_OSS_CONFIG_FILE = 'alibaba-cloud-oss-config.json';

export const MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT = 'atelier-media-hosting-oss-config-changed';

/** 设置里隐藏外链域名时，灯箱底部公网地址一并隐藏 */
export function isMediaHostingDomainHidden(): boolean {
    try {
        return localStorage.getItem(MEDIA_HOSTING_DOMAIN_HIDDEN_KEY) === '1';
    } catch {
        return false;
    }
}

export function setMediaHostingDomainHidden(hidden: boolean): void {
    writeMediaHostingHiddenFlag(MEDIA_HOSTING_DOMAIN_HIDDEN_KEY, hidden);
}

export function isMediaHostingBucketHidden(): boolean {
    try {
        return localStorage.getItem(MEDIA_HOSTING_BUCKET_HIDDEN_KEY) === '1';
    } catch {
        return false;
    }
}

export function setMediaHostingBucketHidden(hidden: boolean): void {
    writeMediaHostingHiddenFlag(MEDIA_HOSTING_BUCKET_HIDDEN_KEY, hidden);
}

/** 外链域名或 Bucket 任一隐藏时，灯箱底部公网地址一并隐藏 */
export function isMediaHostingPublicUrlHidden(): boolean {
    return isMediaHostingDomainHidden() || isMediaHostingBucketHidden();
}

function writeMediaHostingHiddenFlag(key: string, hidden: boolean): void {
    try {
        localStorage.setItem(key, hidden ? '1' : '0');
    } catch {
        /* ignore quota / private mode */
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(MEDIA_HOSTING_DOMAIN_HIDDEN_EVENT));
    }
}

/** 图床提供商：阿里云 OSS、Cloudinary、七牛云、POS（S3 兼容） */
export type MediaHostingProvider = 'aliyun-oss' | 'cloudinary' | 'qiniu' | 'pos';

export type MediaHostingOssConfig = {
    /** 图床提供商，默认阿里云 OSS */
    provider?: MediaHostingProvider;
    /** 如 my-bucket */
    bucket: string;
    /** 如 oss-cn-beijing.aliyuncs.com（阿里云）；七牛云存区域码 z0/z1/z2 等 */
    endpoint: string;
    accessKeyId: string;
    accessKeySecret: string;
    /** 对象前缀，可为空（上传到 Bucket 根路径）；图生视频 / Agent 等 API 上传用 */
    prefix?: string;
    /** 画布素材（含拖入）自动上传图床；默认开启，可在设置中关闭 */
    globalUploadEnabled?: boolean;
    /** 画布素材 OSS 子目录前缀（与上方 API 前缀独立，如 canvas-materials/） */
    materialPrefix?: string;
    /** Cloudinary 云名称（Dashboard → Product environment credentials） */
    cloudinaryCloudName?: string;
    cloudinaryApiKey?: string;
    cloudinaryApiSecret?: string;
    /** Cloudinary 根文件夹，如 canvas-materials（对应 OSS 素材前缀） */
    cloudinaryFolder?: string;
    /** 七牛云外链域名（控制台 → 空间 → 域名管理，如 https://cdn.example.com） */
    qiniuDomain?: string;
};

export type AlibabaCloudOssConfigFileV1 = {
    version: 1;
    updatedAt?: string;
} & MediaHostingOssConfig;

/** 阿里云 OSS 独立凭证（与七牛云 bucket/endpoint 分离存储） */
export type AliyunOssProviderProfile = {
    bucket: string;
    endpoint: string;
    accessKeyId: string;
    accessKeySecret: string;
    prefix: string;
    materialPrefix: string;
};

/** Cloudinary 独立凭证 */
export type CloudinaryProviderProfile = {
    cloudinaryCloudName: string;
    cloudinaryApiKey: string;
    cloudinaryApiSecret: string;
    cloudinaryFolder: string;
    prefix: string;
    materialPrefix: string;
};

/** POS 独立凭证。endpoint 存 S3 主机（含端口），Region 固定 auto，路径式寻址。 */
export type PosProviderProfile = AliyunOssProviderProfile;

/** 七牛云独立凭证（endpoint 存区域码 z0/z1/z2） */
export type QiniuProviderProfile = {
    bucket: string;
    endpoint: string;
    accessKeyId: string;
    accessKeySecret: string;
    qiniuDomain: string;
    prefix: string;
    materialPrefix: string;
};

/** 各图床凭证分 profile 存储，避免切换提供商时互相覆盖 */
export type MediaHostingStorageV2 = {
    version: 2;
    updatedAt?: string;
    provider: MediaHostingProvider;
    globalUploadEnabled: boolean;
    /** 用户在设置中主动关闭「全局素材上传」后为 true，避免默认策略再次自动开启 */
    globalUploadUserOptOut?: boolean;
    /** 一次性迁移：旧版默认 false 的已配置用户升级为 OSS 默认 */
    globalUploadDefaultOssMigrated?: boolean;
    profiles: {
        'aliyun-oss': AliyunOssProviderProfile;
        cloudinary: CloudinaryProviderProfile;
        qiniu: QiniuProviderProfile;
        pos: PosProviderProfile;
    };
};

export const DEFAULT_MEDIA_HOSTING_API_PREFIX = 'seedance';
export const DEFAULT_MEDIA_HOSTING_MATERIAL_PREFIX = 'canvas-materials/';
const DEFAULT_MEDIA_HOSTING_CLOUDINARY_FOLDER = 'canvas-materials';

export function getDefaultAliyunOssProviderProfile(): AliyunOssProviderProfile {
    return {
        bucket: '',
        endpoint: '',
        accessKeyId: '',
        accessKeySecret: '',
        prefix: DEFAULT_MEDIA_HOSTING_API_PREFIX,
        materialPrefix: DEFAULT_MEDIA_HOSTING_MATERIAL_PREFIX,
    };
}

export function getDefaultCloudinaryProviderProfile(): CloudinaryProviderProfile {
    return {
        cloudinaryCloudName: '',
        cloudinaryApiKey: '',
        cloudinaryApiSecret: '',
        cloudinaryFolder: DEFAULT_MEDIA_HOSTING_CLOUDINARY_FOLDER,
        prefix: DEFAULT_MEDIA_HOSTING_API_PREFIX,
        materialPrefix: DEFAULT_MEDIA_HOSTING_MATERIAL_PREFIX,
    };
}

export function getDefaultPosProviderProfile(): PosProviderProfile {
    return {
        bucket: '',
        endpoint: '',
        accessKeyId: '',
        accessKeySecret: '',
        prefix: DEFAULT_MEDIA_HOSTING_API_PREFIX,
        materialPrefix: DEFAULT_MEDIA_HOSTING_MATERIAL_PREFIX,
    };
}

/** 清掉先前写进默认配置的接入信息。用户自己填过 Secret 的配置保留。 */
function normalizePosProfile(raw: Partial<PosProviderProfile> | null | undefined): PosProviderProfile {
    const profile = normalizeAliyunOssProfile(raw);
    const endpoint = profile.endpoint.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const injected =
        !profile.accessKeySecret.trim() &&
        profile.bucket.trim() === 'pos-1204ab895f93ef0c' &&
        endpoint === 's3.piflow.xyz:9443' &&
        profile.accessKeyId.trim() === 'GK216b9bfba1b1b1e3177ddebe30';
    if (!injected) return profile;
    return { ...profile, bucket: '', endpoint: '', accessKeyId: '', accessKeySecret: '' };
}

export function getDefaultQiniuProviderProfile(): QiniuProviderProfile {
    return {
        bucket: '',
        endpoint: 'z2',
        accessKeyId: '',
        accessKeySecret: '',
        qiniuDomain: '',
        prefix: DEFAULT_MEDIA_HOSTING_API_PREFIX,
        materialPrefix: DEFAULT_MEDIA_HOSTING_MATERIAL_PREFIX,
    };
}

export function getDefaultMediaHostingStorage(): MediaHostingStorageV2 {
    return {
        version: 2,
        provider: 'aliyun-oss',
        globalUploadEnabled: true,
        profiles: {
            'aliyun-oss': getDefaultAliyunOssProviderProfile(),
            cloudinary: getDefaultCloudinaryProviderProfile(),
            qiniu: getDefaultQiniuProviderProfile(),
            pos: getDefaultPosProviderProfile(),
        },
    };
}

export function getDefaultMediaHostingOssConfig(): MediaHostingOssConfig {
    return {
        provider: 'aliyun-oss',
        bucket: '',
        endpoint: '',
        accessKeyId: '',
        accessKeySecret: '',
        prefix: DEFAULT_MEDIA_HOSTING_API_PREFIX,
        globalUploadEnabled: true,
        materialPrefix: DEFAULT_MEDIA_HOSTING_MATERIAL_PREFIX,
        cloudinaryCloudName: '',
        cloudinaryApiKey: '',
        cloudinaryApiSecret: '',
        cloudinaryFolder: DEFAULT_MEDIA_HOSTING_CLOUDINARY_FOLDER,
        qiniuDomain: '',
    };
}

function normalizeMediaHostingProvider(raw: unknown): MediaHostingProvider {
    if (raw === 'cloudinary') return 'cloudinary';
    if (raw === 'qiniu') return 'qiniu';
    if (raw === 'pos') return 'pos';
    return 'aliyun-oss';
}

export function getMediaHostingProvider(cfg?: MediaHostingOssConfig): MediaHostingProvider {
    if (cfg) return normalizeMediaHostingProvider(cfg.provider);
    try {
        const raw = localStorage.getItem(MEDIA_HOSTING_OSS_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as { provider?: unknown; version?: number };
            if (parsed.version === 2) {
                return normalizeMediaHostingProvider(parsed.provider);
            }
            if (parsed.provider === 'cloudinary') return 'cloudinary';
            if (parsed.provider === 'qiniu') return 'qiniu';
            if (parsed.provider === 'pos') return 'pos';
            if (parsed.provider === 'aliyun-oss') return 'aliyun-oss';
        }
    } catch {
        /* ignore */
    }
    return normalizeMediaHostingProvider(loadMediaHostingOssConfig().provider);
}

/** 七牛云存储区域码（与控制台「存储区域」对应） */
export function normalizeQiniuRegion(raw: unknown): string {
    const v = String(raw ?? '').trim().toLowerCase();
    if (!v) return 'z0';
    if (/^z[0-2]$/.test(v) || v === 'na0' || v === 'as0' || v === 'cn-east-2') return v;
    if (v.includes('华南') || v.includes('广东') || v.includes('cn-south')) return 'z2';
    if (v.includes('华北') || v.includes('cn-north')) return 'z1';
    if (v.includes('华东') || v.includes('浙江') || v.includes('cn-east')) return 'z0';
    return v;
}

/** 规范化七牛外链域名（去掉 http(s)://、协议、路径，仅保留 host） */
export function normalizeQiniuDomain(raw: unknown): string {
    let v = String(raw ?? '').trim();
    if (!v) return '';
    // 七牛控制台 S3 外链常复制为 http(s)://host，需先剥掉
    v = v.replace(/^https?\(s\):\/\//i, '');
    v = v.replace(/^https?:\/\//i, '');
    v = v.replace(/^\/+/, '');
    const host = v.split(/[/?#]/)[0]?.trim() ?? '';
    return host.replace(/\/+$/, '');
}

/** 是否为七牛 S3 协议接口域名（仅 API 上传/管理，浏览器匿名 GET 会 400） */
export function isQiniuS3ApiDomain(raw: unknown): boolean {
    const host = normalizeQiniuDomain(raw).toLowerCase();
    if (!host) return false;
    return /\.s3\./i.test(host) || host.includes('qiniucs.com');
}

/** 七牛外链域名配置说明（S3 接口域名校验） */
export function getQiniuDomainConfigWarning(raw: unknown): string | null {
    if (!isQiniuS3ApiDomain(raw)) return null;
    return '当前填的是 S3 协议接口域名，浏览器无法匿名访问图片。请到「域名管理」复制 CDN 测试域名（如 xxx.hn-bkt.clouddn.com）或绑定自定义 CDN 域名。';
}

/** 七牛 CDN 测试域名 HTTPS 证书常不匹配，需用 http；自定义绑定域名用 https */
export function getQiniuPublicUrlScheme(host: string): 'http' | 'https' {
    const h = String(host || '').trim().toLowerCase();
    if (!h) return 'https';
    if (h.endsWith('.clouddn.com') || h.endsWith('.qiniucdn.com')) return 'http';
    return 'https';
}

const GLOBAL_OSS_UPLOAD_DEDUP_STORAGE_KEY = 'qiaodoumayi_global_oss_upload_dedup_v1';

/** 七牛内置 CDN 域名（测试域 / 官方 CDN 后缀） */
export function isQiniuBuiltinCdnHost(host: string | undefined | null): boolean {
    const h = String(host || '').trim().toLowerCase();
    if (!h) return false;
    return h.endsWith('.clouddn.com') || h.endsWith('.qiniucdn.com');
}

function collectQiniuCdnHostFromUrl(raw: unknown, hosts: Set<string>): void {
    const u = repairQiniuPublicUrl(String(raw || '').trim());
    if (!/^https?:\/\//i.test(u)) return;
    try {
        const host = new URL(u).hostname.toLowerCase();
        if (!host || isQiniuS3ApiDomain(host)) return;
        if (isQiniuBuiltinCdnHost(host) || !host.includes('qiniucs.com')) {
            hosts.add(host);
        }
    } catch {
        /* ignore */
    }
}

let knownQiniuCdnHostsCache: { cacheKey: string; hosts: Set<string> } | null = null;

/** 收集当前配置与去重索引中的七牛 CDN 外链 host（含用户自定义海外域名） */
export function getKnownQiniuCdnDomainHosts(): string[] {
    return [...getKnownQiniuCdnDomainHostsSet()];
}

function getKnownQiniuCdnDomainHostsSet(): Set<string> {
    const cfg = loadMediaHostingOssConfig();
    const domain = normalizeQiniuDomain(cfg.qiniuDomain).toLowerCase();
    const bucket = String(cfg.bucket || '').trim();
    // 【性能】热路径（isQiniuPublicHttpUrl 在生成结果规范化里对每个 URL 调用）先查缓存：
    // bucket/domain 未变且缓存已建立时直接复用，避免每次调用都同步读 localStorage
    //（旧实现每调一次都 localStorage.getItem 算 dedupSig，多任务运行时数千次同步读）。
    if (
        knownQiniuCdnHostsCache &&
        knownQiniuCdnHostsCache.cacheKey.startsWith(`${bucket}|${domain}|`)
    ) {
        return knownQiniuCdnHostsCache.hosts;
    }
    let dedupSig = '0';
    try {
        const raw = localStorage.getItem(GLOBAL_OSS_UPLOAD_DEDUP_STORAGE_KEY);
        dedupSig = raw ? String(raw.length) : '0';
    } catch {
        dedupSig = '0';
    }
    const cacheKey = `${bucket}|${domain}|${dedupSig}`;
    if (knownQiniuCdnHostsCache?.cacheKey === cacheKey) {
        return knownQiniuCdnHostsCache.hosts;
    }

    const hosts = new Set<string>();
    const addConfigured = (raw: unknown) => {
        const host = normalizeQiniuDomain(raw).toLowerCase();
        if (host && !isQiniuS3ApiDomain(host)) hosts.add(host);
    };

    addConfigured(cfg.qiniuDomain);
    try {
        const storage = loadMediaHostingStorage();
        addConfigured(storage.profiles.qiniu.qiniuDomain);
    } catch {
        /* ignore */
    }

    try {
        const raw = localStorage.getItem(GLOBAL_OSS_UPLOAD_DEDUP_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as { entries?: Record<string, Record<string, unknown>> };
            for (const entry of Object.values(parsed?.entries || {})) {
                collectQiniuCdnHostFromUrl(entry?.remoteUrl, hosts);
                collectQiniuCdnHostFromUrl(entry?.thumbnailUrl, hosts);
                collectQiniuCdnHostFromUrl(entry?.displayUrl, hosts);
            }
        }
    } catch {
        /* ignore */
    }

    knownQiniuCdnHostsCache = { cacheKey, hosts };
    return hosts;
}

export function invalidateKnownQiniuCdnDomainHostsCache(): void {
    knownQiniuCdnHostsCache = null;
}

/** 是否为已配置的七牛 CDN host（内置测试域 + 设置里的自定义外链域名） */
export function isConfiguredQiniuCdnHost(host: string | undefined | null): boolean {
    const h = String(host || '').trim().toLowerCase();
    if (!h || isQiniuS3ApiDomain(h)) return false;
    if (isQiniuBuiltinCdnHost(h)) return true;
    return getKnownQiniuCdnDomainHostsSet().has(h);
}

/** 浏览器可读的七牛公网 URL（内置 CDN + 用户自定义外链域名；不含 S3 API 域） */
export function isQiniuPublicHttpUrl(url: string | undefined | null): boolean {
    const u = repairQiniuPublicUrl(String(url || '').trim());
    if (!/^https?:\/\//i.test(u)) return false;
    if (/qiniucs\.com/i.test(u)) return false;
    if (/qiniucdn\.com/i.test(u) || /clouddn\.com/i.test(u)) return true;
    try {
        return isConfiguredQiniuCdnHost(new URL(u).hostname);
    } catch {
        return false;
    }
}

function normalizeCloudinaryCloudName(raw: unknown): string {
    let v = String(raw ?? '').trim();
    if (!v) return '';
    const fromRes = v.match(/res\.cloudinary\.com\/([^/?#]+)/i);
    if (fromRes?.[1]) return fromRes[1].trim();
    const fromApi = v.match(/\/v1_1\/([^/?#]+)/i);
    if (fromApi?.[1]) return fromApi[1].trim();
    return v.replace(/^\/+|\/+$/g, '');
}

function normalizeCloudinaryFolderPath(raw: unknown): string {
    return String(raw ?? '')
        .trim()
        .replace(/^\/+|\/+$/g, '');
}

/** 将 Cloudinary API 原始错误转为可操作的中文说明 */
export function formatCloudinaryUploadErrorMessage(raw: string): string {
    const text = String(raw || '').trim();
    if (!text) return 'Cloudinary 上传失败';
    let apiMessage = text;
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
        try {
            const parsed = JSON.parse(jsonMatch[0]) as { error?: { message?: string } };
            if (parsed?.error?.message) apiMessage = parsed.error.message;
        } catch {
            /* keep raw */
        }
    }
    const invalidCloud = apiMessage.match(/Invalid cloud_name\s+(\S+)/i);
    if (invalidCloud) {
        return `Cloud Name「${invalidCloud[1]}」在 Cloudinary 不存在。请填控制台左上角环境名（Dashboard → Product environment credentials 里的 Cloud name），不要填 Upload Presets 的预设名`;
    }
    if (/invalid signature/i.test(apiMessage)) {
        return 'API Secret 错误或与当前 Cloud Name / API Key 不匹配，请从控制台重新复制 API Secret';
    }
    if (/resources with extension bin are not allowed/i.test(apiMessage)) {
        return 'Cloudinary 不允许上传 .bin 扩展名文件；JSON/文本备份请使用 raw 类型（应用已自动修正，请重试备份）';
    }
    if (/invalid api key/i.test(apiMessage)) {
        return 'API Key 无效，请从控制台 Product environment credentials 重新复制';
    }
    if (/401|unauthorized/i.test(text) && !invalidCloud) {
        return `鉴权失败：${apiMessage}。请核对 Cloud name、API Key、API Secret 是否来自同一环境`;
    }
    return apiMessage;
}

function normalizeAliyunOssProfile(raw: Partial<AliyunOssProviderProfile> | null | undefined): AliyunOssProviderProfile {
    return {
        bucket: String(raw?.bucket ?? ''),
        endpoint: String(raw?.endpoint ?? ''),
        accessKeyId: String(raw?.accessKeyId ?? ''),
        accessKeySecret: String(raw?.accessKeySecret ?? ''),
        prefix: String(raw?.prefix ?? '').trim() || DEFAULT_MEDIA_HOSTING_API_PREFIX,
        materialPrefix: normalizeMaterialPrefixSlash(raw?.materialPrefix) || DEFAULT_MEDIA_HOSTING_MATERIAL_PREFIX,
    };
}

function normalizeCloudinaryProfile(raw: Partial<CloudinaryProviderProfile> | null | undefined): CloudinaryProviderProfile {
    const folder = normalizeMaterialFolderName(raw?.cloudinaryFolder);
    const materialRaw = String(raw?.materialPrefix ?? '').trim();
    const syncedFolder = folder || normalizeMaterialFolderName(materialRaw) || DEFAULT_MEDIA_HOSTING_CLOUDINARY_FOLDER;
    const syncedPrefix =
        materialRaw && materialRaw.endsWith('/')
            ? materialRaw.replace(/^\/+/, '')
            : materialRaw
              ? normalizeMaterialPrefixSlash(materialRaw)
              : normalizeMaterialPrefixSlash(syncedFolder);
    return {
        cloudinaryCloudName: normalizeCloudinaryCloudName(raw?.cloudinaryCloudName),
        cloudinaryApiKey: String(raw?.cloudinaryApiKey ?? '').trim(),
        cloudinaryApiSecret: String(raw?.cloudinaryApiSecret ?? '').trim(),
        cloudinaryFolder: syncedFolder,
        prefix: String(raw?.prefix ?? '').trim() || DEFAULT_MEDIA_HOSTING_API_PREFIX,
        materialPrefix: syncedPrefix || DEFAULT_MEDIA_HOSTING_MATERIAL_PREFIX,
    };
}

function normalizeQiniuProfile(raw: Partial<QiniuProviderProfile> | null | undefined): QiniuProviderProfile {
    return {
        bucket: String(raw?.bucket ?? ''),
        endpoint: normalizeQiniuRegion(raw?.endpoint),
        accessKeyId: String(raw?.accessKeyId ?? ''),
        accessKeySecret: String(raw?.accessKeySecret ?? ''),
        qiniuDomain: normalizeQiniuDomain(raw?.qiniuDomain),
        prefix: String(raw?.prefix ?? '').trim() || DEFAULT_MEDIA_HOSTING_API_PREFIX,
        materialPrefix: normalizeMaterialPrefixSlash(raw?.materialPrefix) || DEFAULT_MEDIA_HOSTING_MATERIAL_PREFIX,
    };
}

function flattenMediaHostingStorage(storage: MediaHostingStorageV2): MediaHostingOssConfig {
    const provider = normalizeMediaHostingProvider(storage.provider);
    const base = getDefaultMediaHostingOssConfig();
    if (provider === 'cloudinary') {
        const p = storage.profiles.cloudinary;
        return {
            ...base,
            provider,
            globalUploadEnabled: storage.globalUploadEnabled,
            prefix: p.prefix,
            materialPrefix: p.materialPrefix,
            cloudinaryCloudName: p.cloudinaryCloudName,
            cloudinaryApiKey: p.cloudinaryApiKey,
            cloudinaryApiSecret: p.cloudinaryApiSecret,
            cloudinaryFolder: p.cloudinaryFolder,
        };
    }
    if (provider === 'qiniu') {
        const p = storage.profiles.qiniu;
        return {
            ...base,
            provider,
            globalUploadEnabled: storage.globalUploadEnabled,
            bucket: p.bucket,
            endpoint: p.endpoint,
            accessKeyId: p.accessKeyId,
            accessKeySecret: p.accessKeySecret,
            prefix: p.prefix,
            materialPrefix: p.materialPrefix,
            qiniuDomain: p.qiniuDomain,
        };
    }
    if (provider === 'pos') {
        const p = storage.profiles.pos;
        return {
            ...base,
            provider,
            globalUploadEnabled: storage.globalUploadEnabled,
            bucket: p.bucket,
            endpoint: p.endpoint,
            accessKeyId: p.accessKeyId,
            accessKeySecret: p.accessKeySecret,
            prefix: p.prefix,
            materialPrefix: p.materialPrefix,
        };
    }
    const p = storage.profiles['aliyun-oss'];
    return {
        ...base,
        provider,
        globalUploadEnabled: storage.globalUploadEnabled,
        bucket: p.bucket,
        endpoint: p.endpoint,
        accessKeyId: p.accessKeyId,
        accessKeySecret: p.accessKeySecret,
        prefix: p.prefix,
        materialPrefix: p.materialPrefix,
    };
}

function profileFromFlatConfig(cfg: MediaHostingOssConfig): Partial<MediaHostingStorageV2['profiles']> {
    const normalized = normalizeOssConfig(cfg);
    const provider = getMediaHostingProvider(normalized);
    if (provider === 'cloudinary') {
        return {
            cloudinary: {
                cloudinaryCloudName: normalized.cloudinaryCloudName ?? '',
                cloudinaryApiKey: normalized.cloudinaryApiKey ?? '',
                cloudinaryApiSecret: normalized.cloudinaryApiSecret ?? '',
                cloudinaryFolder: normalized.cloudinaryFolder ?? '',
                prefix: normalized.prefix ?? '',
                materialPrefix: normalized.materialPrefix ?? '',
            },
        };
    }
    if (provider === 'qiniu') {
        return {
            qiniu: {
                bucket: normalized.bucket,
                endpoint: normalizeQiniuRegion(normalized.endpoint),
                accessKeyId: normalized.accessKeyId,
                accessKeySecret: normalized.accessKeySecret,
                qiniuDomain: normalized.qiniuDomain ?? '',
                prefix: normalized.prefix ?? '',
                materialPrefix: normalized.materialPrefix ?? '',
            },
        };
    }
    if (provider === 'pos') {
        return {
            pos: {
                bucket: normalized.bucket,
                endpoint: normalized.endpoint,
                accessKeyId: normalized.accessKeyId,
                accessKeySecret: normalized.accessKeySecret,
                prefix: normalized.prefix ?? '',
                materialPrefix: normalized.materialPrefix ?? '',
            },
        };
    }
    return {
        'aliyun-oss': {
            bucket: normalized.bucket,
            endpoint: normalized.endpoint,
            accessKeyId: normalized.accessKeyId,
            accessKeySecret: normalized.accessKeySecret,
            prefix: normalized.prefix ?? '',
            materialPrefix: normalized.materialPrefix ?? '',
        },
    };
}

function mergeProviderProfiles(
    ...layers: Array<Partial<MediaHostingStorageV2['profiles']> | null | undefined>
): MediaHostingStorageV2['profiles'] {
    const defaults = getDefaultMediaHostingStorage().profiles;
    const merged = {
        'aliyun-oss': { ...defaults['aliyun-oss'] },
        cloudinary: { ...defaults.cloudinary },
        qiniu: { ...defaults.qiniu },
        pos: { ...defaults.pos },
    };
    for (const layer of layers) {
        if (!layer) continue;
        if (layer['aliyun-oss']) {
            merged['aliyun-oss'] = normalizeAliyunOssProfile({ ...merged['aliyun-oss'], ...layer['aliyun-oss'] });
        }
        if (layer.cloudinary) {
            merged.cloudinary = normalizeCloudinaryProfile({ ...merged.cloudinary, ...layer.cloudinary });
        }
        if (layer.qiniu) {
            merged.qiniu = normalizeQiniuProfile({ ...merged.qiniu, ...layer.qiniu });
        }
        if (layer.pos) {
            merged.pos = normalizePosProfile({ ...merged.pos, ...layer.pos });
        }
    }
    return merged;
}

function migrateLegacyFlatConfig(parsed: Partial<MediaHostingOssConfig>): MediaHostingStorageV2 {
    const flat = normalizeOssConfig(parsed);
    const provider = getMediaHostingProvider(flat);
    const storage = getDefaultMediaHostingStorage();
    storage.provider = provider;
    storage.globalUploadEnabled = flat.globalUploadEnabled !== false;
    const patch = profileFromFlatConfig(flat);
    storage.profiles = mergeProviderProfiles(storage.profiles, patch);
    return storage;
}

/** 图床已配置时默认开启全局 OSS 上传；尊重用户主动关闭（opt-out） */
function applyGlobalOssUploadDefaults(storage: MediaHostingStorageV2): MediaHostingStorageV2 {
    const flat = flattenMediaHostingStorage(storage);
    const configured = isMediaHostingConfigured(flat);
    let next: MediaHostingStorageV2 = { ...storage };
    let dirty = false;

    if (!next.globalUploadDefaultOssMigrated) {
        if (configured && !next.globalUploadEnabled && !next.globalUploadUserOptOut) {
            next.globalUploadEnabled = true;
            dirty = true;
        }
        next.globalUploadDefaultOssMigrated = true;
        dirty = true;
    }

    if (configured && !next.globalUploadUserOptOut && !next.globalUploadEnabled) {
        next.globalUploadEnabled = true;
        dirty = true;
    }

    return dirty ? next : storage;
}

export function normalizeMediaHostingStorage(raw: unknown): MediaHostingStorageV2 | null {
    if (!raw || typeof raw !== 'object') return null;
    const parsed = raw as Record<string, unknown>;
    if (parsed.version === 2 && parsed.profiles && typeof parsed.profiles === 'object') {
        const profiles = parsed.profiles as Record<string, unknown>;
        return {
            version: 2,
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
            provider: normalizeMediaHostingProvider(parsed.provider),
            globalUploadEnabled: parsed.globalUploadEnabled !== false,
            globalUploadUserOptOut: Boolean(parsed.globalUploadUserOptOut),
            globalUploadDefaultOssMigrated: Boolean(parsed.globalUploadDefaultOssMigrated),
            profiles: {
                'aliyun-oss': normalizeAliyunOssProfile(
                    (profiles['aliyun-oss'] as Partial<AliyunOssProviderProfile>) ?? {},
                ),
                cloudinary: normalizeCloudinaryProfile(
                    (profiles.cloudinary as Partial<CloudinaryProviderProfile>) ?? {},
                ),
                qiniu: normalizeQiniuProfile((profiles.qiniu as Partial<QiniuProviderProfile>) ?? {}),
                pos: normalizePosProfile((profiles.pos as Partial<PosProviderProfile>) ?? {}),
            },
        };
    }
    return migrateLegacyFlatConfig(parsed as Partial<MediaHostingOssConfig>);
}

/**
 * 【性能】配置模块级缓存（P1）：热路径（节点渲染 / 视口分区 / 历史过滤 / 生成完成）
 * 每次调用 isGlobalOssUploadEnabled → loadMediaHostingOssConfig 都会同步
 * localStorage.getItem + JSON.parse + 重建 profile 对象。这里缓存存储与扁平配置，
 * 任何写入路径（save / switch）统一失效。
 */
let cachedMediaHostingStorage: MediaHostingStorageV2 | null = null;
let cachedOssConfig: MediaHostingOssConfig | null = null;

/** 图床配置版本号：配置缓存每失效一次 +1，供按节点缓存的 URL 解析结果判断是否过期。 */
let ossConfigEpoch = 0;

export function getOssConfigEpoch(): number {
    return ossConfigEpoch;
}

function invalidateOssConfigCache(): void {
    cachedMediaHostingStorage = null;
    cachedOssConfig = null;
    ossConfigEpoch += 1;
}

/** 外部直接写 localStorage 后（如 alibabaCloudOssCacheSync）需调用以保缓存一致 */
export function invalidateOssConfigCacheExternal(): void {
    invalidateOssConfigCache();
}

export function loadMediaHostingStorage(): MediaHostingStorageV2 {
    if (cachedMediaHostingStorage) {
        // 防御性浅拷贝：个别调用方（saveMediaHostingOssConfig / switchMediaHostingProviderConfig）
        // 会就地替换 storage.profiles / provider 后再 save，避免污染缓存对象。
        return {
            ...cachedMediaHostingStorage,
            profiles: { ...cachedMediaHostingStorage.profiles },
        };
    }
    try {
        const raw = localStorage.getItem(MEDIA_HOSTING_OSS_STORAGE_KEY);
        if (!raw) {
            cachedMediaHostingStorage = getDefaultMediaHostingStorage();
            return { ...cachedMediaHostingStorage, profiles: { ...cachedMediaHostingStorage.profiles } };
        }
        const normalized = normalizeMediaHostingStorage(JSON.parse(raw)) ?? getDefaultMediaHostingStorage();
        const resolved = applyGlobalOssUploadDefaults(normalized);
        if (resolved !== normalized) {
            saveMediaHostingStorage(resolved);
        }
        cachedMediaHostingStorage = resolved;
        return {
            ...cachedMediaHostingStorage,
            profiles: { ...cachedMediaHostingStorage.profiles },
        };
    } catch {
        cachedMediaHostingStorage = getDefaultMediaHostingStorage();
        return { ...cachedMediaHostingStorage, profiles: { ...cachedMediaHostingStorage.profiles } };
    }
}

export function saveMediaHostingStorage(storage: MediaHostingStorageV2): void {
    const next: MediaHostingStorageV2 = {
        ...normalizeMediaHostingStorage(storage)!,
        updatedAt: new Date().toISOString(),
    };
    invalidateOssConfigCache();
    invalidateKnownQiniuCdnDomainHostsCache();
    localStorage.setItem(MEDIA_HOSTING_OSS_STORAGE_KEY, JSON.stringify(next));
    queueMicrotask(() => {
        window.dispatchEvent(new CustomEvent(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT));
    });
    void import('../hooks/alibabaCloudOssCacheSync')
        .then((m) => (m as { pushMediaHostingOssToCacheDirectory?: (cfg: MediaHostingStorageV2) => Promise<void> }).pushMediaHostingOssToCacheDirectory?.(next))
        .catch(() => {});
}

/** 切换图床提供商：先保存当前 profile，再加载目标 profile */
export function switchMediaHostingProviderConfig(
    current: MediaHostingOssConfig,
    nextProvider: MediaHostingProvider,
): MediaHostingOssConfig {
    const storage = loadMediaHostingStorage();
    const activeProvider = getMediaHostingProvider(current);
    const activePatch = profileFromFlatConfig({ ...current, provider: activeProvider });
    storage.profiles = mergeProviderProfiles(storage.profiles, activePatch);
    storage.globalUploadEnabled = Boolean(current.globalUploadEnabled);
    storage.provider = nextProvider;
    saveMediaHostingStorage(storage);
    return flattenMediaHostingStorage(storage);
}

export function mergeMediaHostingStorageLayers(
    ...layers: Array<Partial<MediaHostingStorageV2> | MediaHostingStorageV2 | null | undefined>
): MediaHostingStorageV2 {
    const base = getDefaultMediaHostingStorage();
    let provider = base.provider;
    let globalUploadEnabled = base.globalUploadEnabled;
    let globalUploadUserOptOut = Boolean(base.globalUploadUserOptOut);
    let globalUploadDefaultOssMigrated = Boolean(base.globalUploadDefaultOssMigrated);
    const profileLayers: Array<Partial<MediaHostingStorageV2['profiles']>> = [];
    for (const layer of layers) {
        if (!layer) continue;
        if (layer.provider === 'cloudinary' || layer.provider === 'aliyun-oss' || layer.provider === 'qiniu' || layer.provider === 'pos') {
            provider = layer.provider;
        }
        if (typeof layer.globalUploadEnabled === 'boolean') {
            globalUploadEnabled = layer.globalUploadEnabled;
        }
        if (typeof layer.globalUploadUserOptOut === 'boolean') {
            globalUploadUserOptOut = layer.globalUploadUserOptOut;
        }
        if (typeof layer.globalUploadDefaultOssMigrated === 'boolean') {
            globalUploadDefaultOssMigrated = layer.globalUploadDefaultOssMigrated;
        }
        if (layer.profiles) profileLayers.push(layer.profiles);
    }
    return applyGlobalOssUploadDefaults({
        version: 2,
        provider,
        globalUploadEnabled,
        globalUploadUserOptOut,
        globalUploadDefaultOssMigrated,
        profiles: mergeProviderProfiles(base.profiles, ...profileLayers),
    });
}

export function hasMeaningfulMediaHostingStorage(storage: MediaHostingStorageV2 | null | undefined): boolean {
    if (!storage) return false;
    const { profiles } = storage;
    return Boolean(
        profiles['aliyun-oss'].bucket?.trim() ||
            profiles['aliyun-oss'].endpoint?.trim() ||
            profiles['aliyun-oss'].accessKeyId?.trim() ||
            profiles['aliyun-oss'].accessKeySecret?.trim() ||
            profiles.cloudinary.cloudinaryCloudName?.trim() ||
            profiles.cloudinary.cloudinaryApiKey?.trim() ||
            profiles.cloudinary.cloudinaryApiSecret?.trim() ||
            profiles.qiniu.bucket?.trim() ||
            profiles.qiniu.accessKeyId?.trim() ||
            profiles.qiniu.accessKeySecret?.trim() ||
            profiles.qiniu.qiniuDomain?.trim() ||
            profiles.pos.bucket?.trim() ||
            profiles.pos.endpoint?.trim() ||
            profiles.pos.accessKeyId?.trim() ||
            profiles.pos.accessKeySecret?.trim() ||
            storage.provider === 'cloudinary' ||
            storage.provider === 'qiniu' ||
            storage.provider === 'pos',
    );
}

function normalizeOssConfig(parsed: Partial<MediaHostingOssConfig> | null | undefined): MediaHostingOssConfig {
    const folder = normalizeMaterialFolderName(parsed?.cloudinaryFolder);
    const materialRaw = String(parsed?.materialPrefix ?? '').trim();
    const syncedFolder = folder || normalizeMaterialFolderName(materialRaw);
    const syncedPrefix =
        materialRaw && materialRaw.endsWith('/')
            ? materialRaw.replace(/^\/+/, '')
            : materialRaw
              ? normalizeMaterialPrefixSlash(materialRaw)
              : normalizeMaterialPrefixSlash(syncedFolder);
    return {
        provider: normalizeMediaHostingProvider(parsed?.provider),
        bucket: String(parsed?.bucket ?? ''),
        endpoint: String(parsed?.endpoint ?? ''),
        accessKeyId: String(parsed?.accessKeyId ?? ''),
        accessKeySecret: String(parsed?.accessKeySecret ?? ''),
        prefix: String(parsed?.prefix ?? ''),
        globalUploadEnabled: parsed?.globalUploadEnabled !== false,
        materialPrefix: syncedPrefix,
        cloudinaryCloudName: normalizeCloudinaryCloudName(parsed?.cloudinaryCloudName),
        cloudinaryApiKey: String(parsed?.cloudinaryApiKey ?? '').trim(),
        cloudinaryApiSecret: String(parsed?.cloudinaryApiSecret ?? '').trim(),
        cloudinaryFolder: syncedFolder,
        qiniuDomain: normalizeQiniuDomain(parsed?.qiniuDomain),
    };
}

function isQiniuMediaHostingConfigured(cfg: MediaHostingOssConfig): boolean {
    return Boolean(
        cfg.bucket?.trim() &&
            normalizeQiniuRegion(cfg.endpoint) &&
            cfg.accessKeyId?.trim() &&
            cfg.accessKeySecret?.trim() &&
            cfg.qiniuDomain?.trim(),
    );
}

function isCloudinaryMediaHostingConfigured(cfg: MediaHostingOssConfig): boolean {
    return Boolean(
        cfg.cloudinaryCloudName?.trim() &&
            cfg.cloudinaryApiKey?.trim() &&
            cfg.cloudinaryApiSecret?.trim(),
    );
}

function isPosMediaHostingConfigured(cfg: MediaHostingOssConfig): boolean {
    return isAliyunOssMediaHostingConfigured(cfg);
}

function isAliyunOssMediaHostingConfigured(cfg: MediaHostingOssConfig): boolean {
    return Boolean(
        cfg.bucket?.trim() &&
            cfg.endpoint?.trim() &&
            cfg.accessKeyId?.trim() &&
            cfg.accessKeySecret?.trim(),
    );
}

/** 是否已开启「全局素材上传」且当前所选图床已配置 */
export function isGlobalOssUploadEnabled(): boolean {
    const cfg = loadMediaHostingOssConfig();
    return Boolean(cfg.globalUploadEnabled && isMediaHostingConfigured(cfg));
}

/** 当前图床提供商凭证已填写，节点级「上传图床」勾选才可用 */
export function isMediaHostingOssConfigured(): boolean {
    return isMediaHostingConfigured();
}

/** 当前所选图床（OSS 或 Cloudinary）是否已配置完成 */
export function isMediaHostingConfigured(cfg?: MediaHostingOssConfig): boolean {
    const c = cfg ?? loadMediaHostingOssConfig();
    const provider = getMediaHostingProvider(c);
    if (provider === 'cloudinary') return isCloudinaryMediaHostingConfigured(c);
    if (provider === 'qiniu') return isQiniuMediaHostingConfigured(c);
    if (provider === 'pos') return isPosMediaHostingConfigured(c);
    return isAliyunOssMediaHostingConfigured(c);
}

/** 节点勾选图床 / 参考图上传前：按当前 provider 校验凭证（Cloudinary 不要求 OSS AccessKey） */
export function assertMediaHostingUploadReady(cfg?: MediaHostingOssConfig): void {
    const c = cfg ?? loadMediaHostingOssConfig();
    const provider = getMediaHostingProvider(c);
    const providerName = getMediaHostingProviderDisplayName(provider);
    if (!isMediaHostingConfigured(c)) {
        throw new Error(
            provider === 'cloudinary'
                ? '请先在「设置 → 画布功能 → 图床」中配置 Cloudinary（Cloud Name、API Key、API Secret）'
                : provider === 'qiniu'
                  ? '请先在「设置 → 画布功能 → 图床」中配置七牛云（Bucket、区域、外链域名、Access Key）'
                  : provider === 'pos'
                    ? '请先在「设置 → 画布功能 → 图床」中配置 POS（Bucket、Endpoint、Access Key、Secret）'
                    : '请先在「设置 → 画布功能 → 图床」中配置阿里云 OSS（Bucket、Endpoint、AccessKey）',
        );
    }
    if (provider === 'qiniu') {
        const domainWarn = getQiniuDomainConfigWarning(c.qiniuDomain);
        if (domainWarn) throw new Error(domainWarn);
    }
    if (!isTauriEnvironment()) {
        throw new Error(`${providerName} 上传需在桌面端运行（Tauri 或 Electron 打包版）`);
    }
}

export function loadMediaHostingOssConfig(): MediaHostingOssConfig {
    if (cachedOssConfig) return { ...cachedOssConfig };
    cachedOssConfig = flattenMediaHostingStorage(loadMediaHostingStorage());
    return { ...cachedOssConfig };
}

export function saveMediaHostingOssConfig(cfg: MediaHostingOssConfig): void {
    const normalized = normalizeOssConfig(cfg);
    const storage = loadMediaHostingStorage();
    const activeProvider = getMediaHostingProvider(normalized);
    const activePatch = profileFromFlatConfig({ ...normalized, provider: activeProvider });
    storage.profiles = mergeProviderProfiles(storage.profiles, activePatch);
    storage.provider = activeProvider;

    if (normalized.globalUploadEnabled) {
        storage.globalUploadEnabled = true;
        storage.globalUploadUserOptOut = false;
    } else {
        storage.globalUploadEnabled = false;
        storage.globalUploadUserOptOut = true;
    }

    if (isMediaHostingConfigured(normalized) && !storage.globalUploadUserOptOut) {
        storage.globalUploadEnabled = true;
    }

    saveMediaHostingStorage(applyGlobalOssUploadDefaults(storage));
}

/** 公网 GET 用：对 objectKey 各段做 encodeURIComponent，避免空格/中文路径裂图 */
export function encodeOssObjectKeyPath(objectKey: string): string {
    const key = String(objectKey || '').replace(/^\/+/, '').replace(/\/+$/, '');
    if (!key) return '';
    return key
        .split('/')
        .map((seg) => {
            if (!seg) return '';
            try {
                return encodeURIComponent(decodeURIComponent(seg));
            } catch {
                return encodeURIComponent(seg);
            }
        })
        .join('/');
}

export function buildMediaHostingOssPublicUrl(cfg: MediaHostingOssConfig, objectKey: string): string {
    if (getMediaHostingProvider(cfg) === 'qiniu') {
        return buildQiniuPublicUrl(cfg, objectKey);
    }
    if (getMediaHostingProvider(cfg) === 'pos') {
        return presignPosGetUrl({
            endpoint: cfg.endpoint,
            bucket: cfg.bucket,
            objectKey,
            accessKeyId: cfg.accessKeyId,
            accessKeySecret: cfg.accessKeySecret,
        });
    }
    const endpoint = String(cfg.endpoint || '')
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/\/+$/, '');
    const bucket = String(cfg.bucket || '').trim();
    const encodedKey = encodeOssObjectKeyPath(objectKey);
    return `https://${bucket}.${endpoint}/${encodedKey}`;
}

/** 修复误含 http(s):// 前缀、以及测试域名误用 https 的公网 URL */
export function repairQiniuPublicUrl(url: string): string {
    let u = String(url || '').trim();
    if (!u) return u;
    u = u.replace(/^https?:\/\/http\(s\)\//i, 'https://');
    try {
        const parsed = new URL(u);
        if (parsed.protocol === 'https:' && getQiniuPublicUrlScheme(parsed.hostname) === 'http') {
            parsed.protocol = 'http:';
            return parsed.toString();
        }
    } catch {
        /* keep raw */
    }
    return u;
}

export function buildQiniuPublicUrl(cfg: MediaHostingOssConfig, objectKey: string): string {
    const host = normalizeQiniuDomain(cfg.qiniuDomain);
    if (!host) return '';
    const scheme = getQiniuPublicUrlScheme(host);
    const encodedKey = encodeOssObjectKeyPath(objectKey);
    return `${scheme}://${host}/${encodedKey}`;
}

function getQiniuRegion(cfg?: MediaHostingOssConfig): string {
    const c = cfg ?? loadMediaHostingOssConfig();
    return normalizeQiniuRegion(c.endpoint);
}

async function uploadFileToQiniu(
    file: File,
    objectKey: string,
    cacheControl?: string,
): Promise<string> {
    const cfg = loadMediaHostingOssConfig();
    if (!isQiniuMediaHostingConfigured(cfg)) {
        throw new Error('请先在「设置 → 画布功能 → 图床」中配置七牛云（Bucket、区域、外链域名、Access Key）');
    }
    if (!isTauriEnvironment()) {
        throw new Error('七牛云上传需在桌面端运行（Tauri 或 Electron 打包版）');
    }
    const mime = file.type || 'application/octet-stream';
    const bodyBase64 = await blobToBase64(file);
    const key = objectKey.trim().replace(/^\/+/, '');
    const publicUrl = await invoke<string>('qiniu_put_object', {
        args: {
            region: getQiniuRegion(cfg),
            bucket: cfg.bucket.trim(),
            object_key: key,
            access_key_id: cfg.accessKeyId.trim(),
            access_key_secret: cfg.accessKeySecret.trim(),
            domain: normalizeQiniuDomain(cfg.qiniuDomain),
            content_type: mime,
            body_base64: bodyBase64,
            ...(cacheControl ? { cache_control: cacheControl } : {}),
        },
    });
    const url = String(publicUrl || '').trim();
    if (!/^https?:\/\//i.test(url)) {
        return buildQiniuPublicUrl(cfg, key);
    }
    return url;
}

function blobToBase64(blob: Blob): Promise<string> {
    // 【性能】readAsDataURL 会把整文件转成巨型 base64 字符串（4K 图可达 20-40MB V8 字符串），
    // 多个来源（拖入节点、素材库、存储模式迁移、视频封面、多任务发送）并发时会叠加多份巨型
    // 字符串，造成 JS 堆尖峰 + 主线程饱和（掉帧）。统一走全局叶子级信号量（与模型传输
    // base64 共用同一闸），全应用同一时刻最多 1 份巨型 base64 在途；叶子函数，无死锁风险。
    return withAsyncSemaphore(() =>
        new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const dataUrl = reader.result as string;
                const comma = dataUrl.indexOf(',');
                resolve(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
            };
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        })
    );
}

export type ParsedBase64DataUrl = {
    mimeType: string;
    bodyBase64: string;
};

/** 只拆分 data URL，不解码/复制原图字节，供回图直接上传使用。 */
export function parseBase64DataUrlForUpload(dataUrl: string): ParsedBase64DataUrl | null {
    const raw = String(dataUrl || '');
    const comma = raw.indexOf(',');
    if (comma <= 5) return null;
    const header = raw.slice(0, comma);
    if (!/^data:/i.test(header) || !/;base64(?:;|$)/i.test(header)) return null;
    const mimeType = header.slice(5).split(';', 1)[0]?.trim().toLowerCase() || '';
    const bodyBase64 = raw.slice(comma + 1);
    if (!mimeType || !bodyBase64) return null;
    return { mimeType, bodyBase64 };
}

function guessExtFromMime(mime: string, fallback = 'bin'): string {
    const m = (mime || '').toLowerCase();
    if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
    if (m.includes('png')) return 'png';
    if (m.includes('webp')) return 'webp';
    if (m.includes('gif')) return 'gif';
    if (m.includes('mp4')) return 'mp4';
    if (m.includes('quicktime') || m.includes('mov')) return 'mov';
    if (m.includes('webm')) return 'webm';
    if (m.includes('wav')) return 'wav';
    if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
    if (m.includes('m4a')) return 'm4a';
    return fallback;
}

function buildObjectKeyWithPrefix(prefix: string, file: File): string {
    const rawPrefix = String(prefix ?? '').trim().replace(/^\/+/, '');
    const prefixNorm =
        rawPrefix === '' ? '' : rawPrefix.endsWith('/') ? rawPrefix : `${rawPrefix}/`;
    const ext = guessExtFromMime(file.type, file.name.split('.').pop() || 'bin');
    const safeName = (file.name || `media.${ext}`).replace(/[^\w.\-]+/g, '_').slice(0, 80);
    return `${prefixNorm}${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${safeName}`;
}

function buildObjectKey(cfg: MediaHostingOssConfig, file: File): string {
    return buildObjectKeyWithPrefix(String(cfg.prefix ?? ''), file);
}

/** 规范化素材根目录名（无首尾斜杠，Cloudinary folder 用） */
export function normalizeMaterialFolderName(raw: unknown): string {
    return String(raw ?? '')
        .trim()
        .replace(/^\/+|\/+$/g, '');
}

/** 规范化素材前缀（带尾部 /，OSS object key 用） */
export function normalizeMaterialPrefixSlash(raw: unknown): string {
    const name = normalizeMaterialFolderName(raw);
    return name ? `${name}/` : '';
}

function getCloudinaryRootFolder(cfg?: MediaHostingOssConfig): string {
    const c = cfg ?? loadMediaHostingOssConfig();
    const folder = normalizeMaterialFolderName(c.cloudinaryFolder);
    const material = normalizeMaterialFolderName(c.materialPrefix);
    return folder || material;
}

function buildCloudinaryFolder(subfolder: MaterialOssSubfolder, cfg?: MediaHostingOssConfig): string {
    const root = getCloudinaryRootFolder(cfg);
    return root ? `${root}/${subfolder}` : subfolder;
}

function buildCloudinaryApiFolder(cfg?: MediaHostingOssConfig): string {
    const c = cfg ?? loadMediaHostingOssConfig();
    return normalizeCloudinaryFolderPath(c.prefix);
}

async function uploadFileToCloudinary(
    file: File,
    folder: string,
    resourceType?: 'image' | 'video' | 'auto',
): Promise<string> {
    const cfg = loadMediaHostingOssConfig();
    if (!isCloudinaryMediaHostingConfigured(cfg)) {
        throw new Error('请先在「设置 → 画布功能 → 图床」中配置 Cloudinary（Cloud Name、API Key、API Secret）');
    }
    if (!isTauriEnvironment()) {
        throw new Error('Cloudinary 上传需在桌面端运行（Tauri 或 Electron 打包版）');
    }

    const mime = file.type || 'application/octet-stream';
    const bodyBase64 = await blobToBase64(file);
    const normalizedFolder = normalizeCloudinaryFolderPath(folder);
    const resolvedResourceType =
        resourceType ||
        (mime.startsWith('video/') ? 'video' : 'auto');
    try {
        const publicUrl = await invoke<string>('cloudinary_upload', {
            args: {
                cloud_name: cfg.cloudinaryCloudName!.trim(),
                api_key: cfg.cloudinaryApiKey!.trim(),
                api_secret: cfg.cloudinaryApiSecret!.trim(),
                folder: normalizedFolder || undefined,
                content_type: mime,
                body_base64: bodyBase64,
                resource_type: resolvedResourceType,
            },
        });

        const url = String(publicUrl || '').trim();
        if (!/^https?:\/\//i.test(url)) {
            throw new Error('Cloudinary 上传未返回有效 HTTPS URL');
        }
        return url;
    } catch (e) {
        throwCloudinaryUploadError(e);
    }
}

function throwCloudinaryUploadError(e: unknown): never {
    const raw = e instanceof Error ? e.message : String(e);
    throw new Error(formatCloudinaryUploadErrorMessage(raw));
}

async function uploadFileToMaterialHostingSubfolder(
    file: File,
    subfolder: MaterialOssSubfolder
): Promise<string> {
    const provider = getMediaHostingProvider();
    if (provider === 'cloudinary') {
        return uploadFileToCloudinary(file, buildCloudinaryFolder(subfolder));
    }
    if (provider === 'qiniu') {
        const cfg = loadMediaHostingOssConfig();
        const objectKey = buildMaterialObjectKey(cfg, file, subfolder);
        const cacheControl = 'public, max-age=31536000, immutable';
        return uploadFileToQiniu(file, objectKey, cacheControl);
    }
    if (provider === 'pos') {
        return uploadFileToPosSubfolder(file, subfolder);
    }
    return uploadFileToMaterialOssSubfolder(file, subfolder);
}

/** 全局素材 OSS 子目录（相对素材前缀） */
export type MaterialOssSubfolder = 'images' | 'thumbnails' | 'videos' | 'Music';

/** 规范化素材根前缀，如 `canvas-materials/`（OSS / Cloudinary 全局拖入素材共用） */
export function getMaterialRootPrefix(cfg?: MediaHostingOssConfig): string {
    const c = cfg ?? loadMediaHostingOssConfig();
    if (getMediaHostingProvider(c) === 'cloudinary') {
        const root = getCloudinaryRootFolder(c);
        return root ? `${root}/` : '';
    }
    const material = String(c.materialPrefix ?? '').trim();
    const base = material || String(c.prefix ?? '').trim();
    if (!base) return '';
    const norm = base.replace(/^\/+/, '');
    return norm.endsWith('/') ? norm : `${norm}/`;
}

export function buildMaterialObjectKey(
    cfg: MediaHostingOssConfig,
    file: File,
    subfolder: MaterialOssSubfolder
): string {
    const root = getMaterialRootPrefix(cfg);
    const folderPath = root ? `${root}${subfolder}/` : `${subfolder}/`;
    return buildObjectKeyWithPrefix(folderPath, file);
}

export type RemoteTransferWithThumbResult = {
    remoteUrl: string;
    displayUrl?: string;
    /** 原生端已用原图字节尝试缩略图；失败后勿再整图下载/上传重试。 */
    thumbnailAttempted?: boolean;
    imageWidth?: number;
    imageHeight?: number;
};

export function parseQiniuPutFromUrlResult(raw: unknown): RemoteTransferWithThumbResult | null {
    if (typeof raw === 'string') {
        const url = raw.trim();
        return /^https?:\/\//i.test(url) ? { remoteUrl: url } : null;
    }
    if (!raw || typeof raw !== 'object') return null;
    const rec = raw as Record<string, unknown>;
    const remoteUrl = String(rec.publicUrl || rec.public_url || '').trim();
    if (!/^https?:\/\//i.test(remoteUrl)) return null;
    const displayUrl = String(rec.thumbnailUrl || rec.thumbnail_url || '').trim();
    const width = Number(rec.imageWidth ?? rec.image_width);
    const height = Number(rec.imageHeight ?? rec.image_height);
    return {
        remoteUrl,
        ...(rec.thumbnailAttempted === true ? { thumbnailAttempted: true } : {}),
        ...( /^https?:\/\//i.test(displayUrl) ? { displayUrl } : {}),
        ...(Number.isFinite(width) && width > 0 ? { imageWidth: width } : {}),
        ...(Number.isFinite(height) && height > 0 ? { imageHeight: height } : {}),
    };
}

/**
 * 将公网 API 结果由 Rust 后端直接转存七牛。
 * 原图字节不会经过 WebView IPC / FileReader / Base64，专用于大图生成结果。
 * 非七牛提供商返回 null，由调用方走原有 File 上传兼容链。
 */
export async function transferRemoteUrlToGlobalMaterialQiniu(
    sourceUrl: string,
    fileName: string,
    mime: string,
    subfolder: MaterialOssSubfolder
): Promise<string | null> {
    const transferred = await transferRemoteUrlToGlobalMaterialQiniuDetailed(
        sourceUrl,
        fileName,
        mime,
        subfolder,
    );
    return transferred?.remoteUrl || null;
}

/** 图片转存：Rust 用同一份原图字节生成并上传 512px thumbnails/，避免前端再拉 4K。 */
export type QiniuTransferThumbReady = { displayUrl: string; imageWidth: number; imageHeight: number };

export async function transferRemoteImageUrlToGlobalMaterialQiniuWithThumb(
    sourceUrl: string,
    fileName: string,
    mime: string,
    /** 512px 缩略图已上传（原图仍在上传）时回调，供画布提前上屏 */
    onThumbnailReady?: (ready: QiniuTransferThumbReady) => void,
): Promise<RemoteTransferWithThumbResult | null> {
    return transferRemoteUrlToGlobalMaterialQiniuDetailed(
        sourceUrl,
        fileName,
        mime,
        'images',
        { withThumbnail: true, onThumbnailReady },
    );
}

async function transferRemoteUrlToGlobalMaterialQiniuDetailed(
    sourceUrl: string,
    fileName: string,
    mime: string,
    subfolder: MaterialOssSubfolder,
    options?: { withThumbnail?: boolean; onThumbnailReady?: (ready: QiniuTransferThumbReady) => void },
): Promise<RemoteTransferWithThumbResult | null> {
    const cfg = loadMediaHostingOssConfig();
    if (getMediaHostingProvider(cfg) !== 'qiniu') return null;
    if (!isQiniuMediaHostingConfigured(cfg) || !isTauriEnvironment()) return null;
    const source = String(sourceUrl || '').trim();
    if (!/^https?:\/\//i.test(source)) return null;

    const safeMime = String(mime || '').trim() || 'application/octet-stream';
    const keyFile = new File([], fileName || `remote-result.${guessExtFromMime(safeMime)}`, {
        type: safeMime,
    });
    const objectKey = buildMaterialObjectKey(cfg, keyFile, subfolder);
    const wantThumb = Boolean(options?.withThumbnail) && subfolder === 'images';
    const thumbFile = wantThumb
        ? new File([], `${(fileName || 'remote-result').replace(/\.[^.]+$/, '')}-list.jpg`, {
              type: 'image/jpeg',
          })
        : null;
    const thumbnailObjectKey = thumbFile
        ? buildMaterialObjectKey(cfg, thumbFile, 'thumbnails')
        : undefined;
    let unlistenThumb: (() => void) | undefined;
    if (thumbnailObjectKey && options?.onThumbnailReady) {
        try {
            const { listen } = await import('@tauri-apps/api/event');
            const onReady = options.onThumbnailReady;
            unlistenThumb = await listen<{
                objectKey?: string; thumbnailUrl?: string; imageWidth?: number; imageHeight?: number;
            }>('qiniu-transfer-thumb-ready', ({ payload }) => {
                // 事件全局广播，只认本次原图 object key
                if (payload?.objectKey !== objectKey) return;
                const displayUrl = repairQiniuPublicUrl(String(payload.thumbnailUrl || '').trim());
                if (!/^https?:\/\//i.test(displayUrl)) return;
                try {
                    onReady({
                        displayUrl,
                        imageWidth: Number(payload.imageWidth) || 0,
                        imageHeight: Number(payload.imageHeight) || 0,
                    });
                } catch {
                    /* 上屏回调失败不影响转存 */
                }
            });
        } catch {
            unlistenThumb = undefined; // 非 Tauri / 事件不可用：退回等待命令返回
        }
    }
    let raw: unknown;
    try {
        raw = await invoke<unknown>('qiniu_put_object_from_url', {
            args: {
                region: getQiniuRegion(cfg),
                bucket: cfg.bucket.trim(),
                object_key: objectKey,
                access_key_id: cfg.accessKeyId.trim(),
                access_key_secret: cfg.accessKeySecret.trim(),
                domain: normalizeQiniuDomain(cfg.qiniuDomain),
                source_url: source,
                // 与阿里云一致：声明目标 MIME，供 Rust 按 videos/ 走视频 Accept + 魔数闸门
                content_type: safeMime,
                ...(thumbnailObjectKey ? { thumbnail_object_key: thumbnailObjectKey } : {}),
            },
        });
    } finally {
        unlistenThumb?.();
    }
    const parsed = parseQiniuPutFromUrlResult(raw);
    if (!parsed) {
        const fallback = buildQiniuPublicUrl(cfg, objectKey);
        return /^https?:\/\//i.test(fallback) ? { remoteUrl: repairQiniuPublicUrl(fallback) } : null;
    }
    return {
        remoteUrl: repairQiniuPublicUrl(parsed.remoteUrl),
        ...(parsed.thumbnailAttempted ? { thumbnailAttempted: true } : {}),
        ...(parsed.displayUrl
            ? { displayUrl: repairQiniuPublicUrl(parsed.displayUrl) }
            : {}),
        imageWidth: parsed.imageWidth,
        imageHeight: parsed.imageHeight,
    };
}

/**
 * 公网 API 回图由 Rust 直接转存当前图床，避免原图字节进入 WebView。
 * 七牛、阿里云 OSS 已支持；Cloudinary 暂时返回 null 走兼容链。
 */
export async function transferRemoteUrlToGlobalMaterialHosting(
    sourceUrl: string,
    fileName: string,
    mime: string,
    subfolder: MaterialOssSubfolder
): Promise<string | null> {
    const cfg = loadMediaHostingOssConfig();
    const provider = getMediaHostingProvider(cfg);
    if (provider === 'qiniu') {
        return transferRemoteUrlToGlobalMaterialQiniu(sourceUrl, fileName, mime, subfolder);
    }
    if (provider === 'pos') {
        return transferRemoteUrlToPos(sourceUrl, fileName, mime, subfolder);
    }
    if (provider !== 'aliyun-oss') return null;
    if (!isAliyunOssMediaHostingConfigured(cfg) || !isTauriEnvironment()) return null;
    const source = String(sourceUrl || '').trim();
    if (!/^https?:\/\//i.test(source)) return null;

    const safeMime = String(mime || '').trim() || 'application/octet-stream';
    const keyFile = new File([], fileName || `remote-result.${guessExtFromMime(safeMime)}`, {
        type: safeMime,
    });
    const objectKey = buildMaterialObjectKey(cfg, keyFile, subfolder);
    const cacheControl = 'public, max-age=31536000, immutable';
    const publicUrl = await invoke<string>('oss_put_object_from_url', {
        args: {
            endpoint: cfg.endpoint,
            bucket: cfg.bucket,
            object_key: objectKey,
            access_key_id: cfg.accessKeyId.trim(),
            access_key_secret: cfg.accessKeySecret.trim(),
            source_url: source,
            content_type: safeMime,
            ...(cacheControl ? { cache_control: cacheControl } : {}),
        },
    });
    const url = String(publicUrl || '').trim();
    return /^https?:\/\//i.test(url) ? url : buildMediaHostingOssPublicUrl(cfg, objectKey);
}

/**
 * 将 API 已返回的 Base64 原文直接交给原生上传命令。
 * 不再执行 data URL → Blob → FileReader → 第二份 Base64。
 */
export async function uploadBase64DataUrlToGlobalMaterialHosting(
    dataUrl: string,
    fileName: string,
    subfolder: MaterialOssSubfolder = 'images'
): Promise<string | null> {
    const parsed = parseBase64DataUrlForUpload(dataUrl);
    if (!parsed || !isTauriEnvironment()) return null;

    const cfg = loadMediaHostingOssConfig();
    const provider = getMediaHostingProvider(cfg);
    const extension = guessExtFromMime(parsed.mimeType);
    const normalizedName = (fileName || 'inline-result').replace(/\.[^.]+$/, '');
    const keyFile = new File([], `${normalizedName}.${extension}`, {
        type: parsed.mimeType,
    });
    const cacheControl = 'public, max-age=31536000, immutable';

    if (provider === 'qiniu') {
        if (!isQiniuMediaHostingConfigured(cfg)) return null;
        const objectKey = buildMaterialObjectKey(cfg, keyFile, subfolder);
        const publicUrl = await invoke<string>('qiniu_put_object', {
            args: {
                region: getQiniuRegion(cfg),
                bucket: cfg.bucket.trim(),
                object_key: objectKey,
                access_key_id: cfg.accessKeyId.trim(),
                access_key_secret: cfg.accessKeySecret.trim(),
                domain: normalizeQiniuDomain(cfg.qiniuDomain),
                content_type: parsed.mimeType,
                body_base64: parsed.bodyBase64,
                ...(cacheControl ? { cache_control: cacheControl } : {}),
            },
        });
        const url = String(publicUrl || '').trim();
        return /^https?:\/\//i.test(url) ? repairQiniuPublicUrl(url) : buildQiniuPublicUrl(cfg, objectKey);
    }

    if (provider === 'pos') {
        if (!isPosMediaHostingConfigured(cfg)) return null;
        const objectKey = buildMaterialObjectKey(cfg, keyFile, subfolder);
        const publicUrl = await invoke<string>('s3_put_object', {
            args: posPutArgs(cfg, objectKey, parsed.mimeType, cacheControl, parsed.bodyBase64),
        });
        return signedPosUrl(cfg, objectKey, publicUrl);
    }

    if (provider === 'cloudinary') {
        if (!isCloudinaryMediaHostingConfigured(cfg)) return null;
        const publicUrl = await invoke<string>('cloudinary_upload', {
            args: {
                cloud_name: cfg.cloudinaryCloudName!.trim(),
                api_key: cfg.cloudinaryApiKey!.trim(),
                api_secret: cfg.cloudinaryApiSecret!.trim(),
                folder: buildCloudinaryFolder(subfolder) || undefined,
                content_type: parsed.mimeType,
                body_base64: parsed.bodyBase64,
                resource_type: parsed.mimeType.startsWith('video/') ? 'video' : 'image',
            },
        });
        const url = String(publicUrl || '').trim();
        return /^https?:\/\//i.test(url) ? url : null;
    }

    if (!isAliyunOssMediaHostingConfigured(cfg)) return null;
    const objectKey = buildMaterialObjectKey(cfg, keyFile, subfolder);
    const publicUrl = await invoke<string>('oss_put_object', {
        args: {
            endpoint: cfg.endpoint,
            bucket: cfg.bucket,
            object_key: objectKey,
            access_key_id: cfg.accessKeyId.trim(),
            access_key_secret: cfg.accessKeySecret.trim(),
            content_type: parsed.mimeType,
            body_base64: parsed.bodyBase64,
            ...(cacheControl ? { cache_control: cacheControl } : {}),
        },
    });
    const url = String(publicUrl || '').trim();
    return /^https?:\/\//i.test(url) ? url : buildMediaHostingOssPublicUrl(cfg, objectKey);
}

/** Snapshot the current image host for native OpenAI response transfer; no image bytes cross IPC. */
export function buildNativeOpenAiImageHostingPlan() {
    const cfg = loadMediaHostingOssConfig();
    if (!isGlobalOssUploadEnabled() || !isMediaHostingConfigured(cfg)) return null;
    const provider = getMediaHostingProvider(cfg);
    const objectKey = buildMaterialObjectKey(cfg, new File([], 'openai-result.png'), 'images');
    const common = { bucket: cfg.bucket.trim(), object_key: objectKey, access_key_id: cfg.accessKeyId.trim(),
        access_key_secret: cfg.accessKeySecret.trim(), content_type: 'image/png' };
    if (provider === 'cloudinary') return { command: 'cloudinary_upload', args: {
        cloud_name: cfg.cloudinaryCloudName!.trim(), api_key: cfg.cloudinaryApiKey!.trim(),
        api_secret: cfg.cloudinaryApiSecret!.trim(), folder: buildCloudinaryFolder('images') || undefined,
        content_type: 'image/png', resource_type: 'image',
    } };
    if (provider === 'qiniu') return { command: 'qiniu_put_object', args: { ...common,
        region: getQiniuRegion(cfg), domain: normalizeQiniuDomain(cfg.qiniuDomain),
    } };
    if (provider === 'pos') return { command: 's3_put_object', args: posPutArgs(cfg, objectKey, 'image/png') };
    return { command: 'oss_put_object', args: { ...common, endpoint: cfg.endpoint } };
}

/**
 * 阿里云 OSS PUT：优先二进制 IPC（oss_put_object_bytes，请求体是原始字节），
 * 避免 4K 图在 JS 堆生成 20–40MB base64 字符串再 JSON 序列化过 IPC。
 * 旧版 Rust 端没有该命令时回退 base64 的 oss_put_object，行为与原来一致。
 */
async function putBlobToAliyunOss(
    blob: Blob,
    meta: {
        endpoint: string;
        bucket: string;
        object_key: string;
        access_key_id: string;
        access_key_secret: string;
        content_type: string;
        cache_control?: string;
    },
): Promise<string> {
    try {
        // Tauri 2：第 2 参传 ArrayBuffer 才会被识别为 InvokeBody::Raw
        const buf = await blob.arrayBuffer();
        return await invoke<string>('oss_put_object_bytes', buf, {
            headers: { 'x-oss-args': encodeURIComponent(JSON.stringify(meta)) },
        });
    } catch (error) {
        if (!isMissingTauriCommandError(error)) throw error;
    }
    const bodyBase64 = await blobToBase64(blob);
    return invoke<string>('oss_put_object', { args: { ...meta, body_base64: bodyBase64 } });
}

/** 只有「命令不存在 / 未授权」才回退旧命令；网络或 OSS 报错直接抛，避免重复上传 */
function isMissingTauriCommandError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error ?? '');
    return /not found|not allowed|unknown command|command .* not|期望二进制请求体|未实现的原生命令/i.test(message);
}

function posPutArgs(
    cfg: MediaHostingOssConfig,
    objectKey: string,
    contentType: string,
    cacheControl?: string,
    bodyBase64?: string,
) {
    return {
        endpoint: cfg.endpoint,
        bucket: cfg.bucket.trim(),
        object_key: objectKey,
        access_key_id: cfg.accessKeyId.trim(),
        access_key_secret: cfg.accessKeySecret.trim(),
        region: 'auto',
        content_type: contentType,
        ...(cacheControl ? { cache_control: cacheControl } : {}),
        ...(bodyBase64 ? { body_base64: bodyBase64 } : {}),
    };
}

function signedPosUrl(cfg: MediaHostingOssConfig, objectKey: string, raw: string): string {
    const url = String(raw || '').trim();
    if (/X-Amz-Signature=/i.test(url)) return url;
    return buildMediaHostingOssPublicUrl(cfg, objectKey);
}

async function putBlobToPos(
    blob: Blob,
    meta: {
        endpoint: string;
        bucket: string;
        object_key: string;
        access_key_id: string;
        access_key_secret: string;
        region: string;
        content_type: string;
        cache_control?: string;
    },
): Promise<string> {
    try {
        const buf = await blob.arrayBuffer();
        return await invoke<string>('s3_put_object_bytes', buf, {
            headers: { 'x-s3-args': encodeURIComponent(JSON.stringify(meta)) },
        });
    } catch (error) {
        if (!isMissingTauriCommandError(error)) throw error;
    }
    const bodyBase64 = await blobToBase64(blob);
    return invoke<string>('s3_put_object', { args: { ...meta, body_base64: bodyBase64 } });
}

function assertPosReady(cfg: MediaHostingOssConfig): void {
    if (!isPosMediaHostingConfigured(cfg)) {
        throw new Error('请先在「设置 → 画布功能 → 图床」中配置 POS（Bucket、Endpoint、Access Key、Secret）');
    }
    if (!isTauriEnvironment()) {
        throw new Error('POS 上传需在桌面端运行（Tauri 或 Electron 打包版）');
    }
}

async function uploadFileToPosObject(file: File, objectKey: string, cacheControl?: string): Promise<string> {
    const cfg = loadMediaHostingOssConfig();
    assertPosReady(cfg);
    const publicUrl = await putBlobToPos(file, posPutArgs(cfg, objectKey, file.type || 'application/octet-stream', cacheControl));
    return signedPosUrl(cfg, objectKey, publicUrl);
}

async function uploadFileToPosSubfolder(file: File, subfolder: MaterialOssSubfolder): Promise<string> {
    const cfg = loadMediaHostingOssConfig();
    const objectKey = buildMaterialObjectKey(cfg, file, subfolder);
    const cacheControl = 'public, max-age=31536000, immutable';
    return uploadFileToPosObject(file, objectKey, cacheControl);
}

async function transferRemoteUrlToPos(
    sourceUrl: string,
    fileName: string,
    mime: string,
    subfolder: MaterialOssSubfolder,
): Promise<string | null> {
    const cfg = loadMediaHostingOssConfig();
    if (!isPosMediaHostingConfigured(cfg) || !isTauriEnvironment()) return null;
    const source = String(sourceUrl || '').trim();
    if (!/^https?:\/\//i.test(source)) return null;
    const safeMime = String(mime || '').trim() || 'application/octet-stream';
    const keyFile = new File([], fileName || `remote-result.${guessExtFromMime(safeMime)}`, { type: safeMime });
    const objectKey = buildMaterialObjectKey(cfg, keyFile, subfolder);
    const cacheControl = 'public, max-age=31536000, immutable';
    const publicUrl = await invoke<string>('s3_put_object_from_url', {
        args: { ...posPutArgs(cfg, objectKey, safeMime, cacheControl), source_url: source },
    });
    const url = signedPosUrl(cfg, objectKey, publicUrl);
    return /^https?:\/\//i.test(url) ? url : null;
}

async function uploadFileToMaterialOssSubfolder(
    file: File,
    subfolder: MaterialOssSubfolder
): Promise<string> {
    const cfg = loadMediaHostingOssConfig();
    if (!cfg.bucket?.trim() || !cfg.endpoint?.trim()) {
        throw new Error('请先在「设置 → 画布功能 → 图床」中配置阿里云 OSS（Bucket、Endpoint）');
    }
    if (!cfg.accessKeyId?.trim() || !cfg.accessKeySecret?.trim()) {
        throw new Error('请先在「设置 → 画布功能 → 图床」中填写 OSS AccessKey ID 与 AccessKey Secret');
    }
    if (!isTauriEnvironment()) {
        throw new Error('全局 OSS 上传需在桌面端运行（Tauri 或 Electron 打包版）');
    }

    const objectKey = buildMaterialObjectKey(cfg, file, subfolder);
    const mime = file.type || 'application/octet-stream';

    const thumbCacheControl = 'public, max-age=31536000, immutable';

    const publicUrl = await putBlobToAliyunOss(file, {
        endpoint: cfg.endpoint,
        bucket: cfg.bucket,
        object_key: objectKey,
        access_key_id: cfg.accessKeyId.trim(),
        access_key_secret: cfg.accessKeySecret.trim(),
        content_type: mime,
        ...(thumbCacheControl ? { cache_control: thumbCacheControl } : {}),
    });

    const url = String(publicUrl || '').trim();
    if (!/^https?:\/\//i.test(url)) {
        return buildMediaHostingOssPublicUrl(cfg, objectKey);
    }
    return url;
}

/** 是否已是上游视频接口可直接拉取的公网 URL */
export function isVolcAccessiblePublicUrl(u: string): boolean {
    const t = repairQiniuPublicUrl(String(u || '').trim());
    if (!/^https?:\/\//i.test(t)) return false;
    try {
        const url = new URL(t);
        // 火山侧常连不上用户自定义 CDN（如 qiaodoumayijiang.online），仅认稳定公网源
        if (/aliyuncs\.com$/i.test(url.hostname) || /\.aliyuncs\.com$/i.test(url.hostname)) {
            return true;
        }
        if (/res\.cloudinary\.com$/i.test(url.hostname) || /\.res\.cloudinary\.com$/i.test(url.hostname)) {
            return true;
        }
        if (isQiniuBuiltinCdnHost(url.hostname)) {
            return true;
        }
        if (isPosHostedHttpUrl(t)) return true;
        return false;
    } catch {
        return false;
    }
}

/**
 * 将 File 上传到用户 OSS，返回公网 HTTPS URL（供 Seedance image2video 使用）。
 */
export async function uploadFileToMediaHostingOss(file: File): Promise<string> {
    const provider = getMediaHostingProvider();
    if (provider === 'cloudinary') {
        return uploadFileToCloudinary(file, buildCloudinaryApiFolder());
    }
    if (provider === 'qiniu') {
        const cfg = loadMediaHostingOssConfig();
        const objectKey = buildObjectKey(cfg, file);
        return uploadFileToQiniu(file, objectKey);
    }
    if (provider === 'pos') {
        const cfg = loadMediaHostingOssConfig();
        return uploadFileToPosObject(file, buildObjectKey(cfg, file));
    }

    const cfg = loadMediaHostingOssConfig();
    if (!cfg.bucket?.trim() || !cfg.endpoint?.trim()) {
        throw new Error('请先在「设置 → 画布功能 → 图床」中配置阿里云 OSS（Bucket、Endpoint）');
    }
    if (!cfg.accessKeyId?.trim() || !cfg.accessKeySecret?.trim()) {
        throw new Error('请先在「设置 → 画布功能 → 图床」中填写 OSS AccessKey ID 与 AccessKey Secret');
    }
    if (!isTauriEnvironment()) {
        throw new Error('OSS 上传需在桌面端运行（Tauri 或 Electron 打包版）');
    }

    const objectKey = buildObjectKey(cfg, file);
    const mime = file.type || 'application/octet-stream';

    const publicUrl = await putBlobToAliyunOss(file, {
        endpoint: cfg.endpoint,
        bucket: cfg.bucket,
        object_key: objectKey,
        access_key_id: cfg.accessKeyId.trim(),
        access_key_secret: cfg.accessKeySecret.trim(),
        content_type: mime,
    });

    const url = String(publicUrl || '').trim();
    if (!/^https?:\/\//i.test(url)) {
        return buildMediaHostingOssPublicUrl(cfg, objectKey);
    }
    return url;
}

/** 绘画/放大等 API 参考视频：Cloudinary 强制 video 资源类型 */
export async function uploadGenApiVideoToMediaHosting(file: File): Promise<string> {
    if (getMediaHostingProvider() === 'cloudinary') {
        return uploadFileToCloudinary(file, buildCloudinaryApiFolder(), 'video');
    }
    if (getMediaHostingProvider() === 'qiniu') {
        const cfg = loadMediaHostingOssConfig();
        const objectKey = buildObjectKey(cfg, file);
        return uploadFileToQiniu(file, objectKey);
    }
    if (getMediaHostingProvider() === 'pos') {
        const cfg = loadMediaHostingOssConfig();
        return uploadFileToPosObject(file, buildObjectKey(cfg, file));
    }
    return uploadFileToMediaHostingOss(file);
}

/**
 * 全局画布素材：上传到 materialPrefix（未填则回退 prefix），返回公网 HTTPS URL。
 */
export async function uploadFileToGlobalMaterialAliyunOss(file: File): Promise<string> {
    if (getMediaHostingProvider() === 'cloudinary') {
        return uploadFileToCloudinary(file, buildCloudinaryFolder('images'));
    }
    if (getMediaHostingProvider() === 'qiniu') {
        const cfg = loadMediaHostingOssConfig();
        const objectKey = buildMaterialObjectKey(cfg, file, 'images');
        return uploadFileToQiniu(file, objectKey);
    }
    if (getMediaHostingProvider() === 'pos') {
        return uploadFileToPosSubfolder(file, 'images');
    }

    const cfg = loadMediaHostingOssConfig();
    if (!cfg.bucket?.trim() || !cfg.endpoint?.trim()) {
        throw new Error('请先在「设置 → 画布功能 → 图床」中配置阿里云 OSS（Bucket、Endpoint）');
    }
    if (!cfg.accessKeyId?.trim() || !cfg.accessKeySecret?.trim()) {
        throw new Error('请先在「设置 → 画布功能 → 图床」中填写 OSS AccessKey ID 与 AccessKey Secret');
    }
    if (!isTauriEnvironment()) {
        throw new Error('全局 OSS 上传需在桌面端运行（Tauri 或 Electron 打包版）');
    }

    return uploadFileToMaterialOssSubfolder(file, 'images');
}

/** 上传到 images/ */
export async function uploadFileToGlobalMaterialImagesOss(file: File): Promise<string> {
    return uploadFileToMaterialHostingSubfolder(file, 'images');
}

/** 上传到 thumbnails/ */
export async function uploadFileToGlobalMaterialThumbnailsOss(file: File): Promise<string> {
    return uploadFileToMaterialHostingSubfolder(file, 'thumbnails');
}

/** 上传到 videos/ */
export async function uploadFileToGlobalMaterialVideosOss(file: File): Promise<string> {
    return uploadFileToMaterialHostingSubfolder(file, 'videos');
}

/** 上传到 Music/（生成音乐、语音合成等音频） */
export async function uploadFileToGlobalMaterialMusicOss(file: File): Promise<string> {
    return uploadFileToMaterialHostingSubfolder(file, 'Music');
}

const MEDIA_HOSTING_TEST_PNG_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** 图床提供商显示名（设置页、提示文案） */
export function getMediaHostingProviderDisplayName(provider?: MediaHostingProvider): string {
    if (provider === 'cloudinary') return 'Cloudinary';
    if (provider === 'qiniu') return '七牛云';
    if (provider === 'pos') return 'POS';
    return '阿里云 OSS';
}

/** 节点底栏勾选按钮短标签 */
export function getMediaHostingNodeToggleLabel(provider?: MediaHostingProvider): string {
    if (provider === 'cloudinary') return 'Cloudinary';
    if (provider === 'qiniu') return '七牛云';
    if (provider === 'pos') return 'POS';
    return 'OSS';
}

/** 节点底栏勾选按钮 tooltip */
export function getMediaHostingNodeToggleTitle(provider?: MediaHostingProvider): string {
    const name = getMediaHostingProviderDisplayName(provider);
    return `勾选后：引用图片/视频先上传至「设置 → 画布功能 → 图床」中的${name}，以公网 URL 调用模型；不勾选使用画布默认方式`;
}

export type MediaHostingTestResult = {
    success: boolean;
    url?: string;
    message: string;
};

/** 上传 1×1 测试图，验证当前所选图床凭证是否可用 */
export async function testMediaHostingUpload(cfg?: MediaHostingOssConfig): Promise<MediaHostingTestResult> {
    const c = cfg ?? loadMediaHostingOssConfig();
    const provider = getMediaHostingProvider(c);
    const providerName = getMediaHostingProviderDisplayName(provider);
    if (!isMediaHostingConfigured(c)) {
        return { success: false, message: `请先填写${providerName}凭证` };
    }
    if (!isTauriEnvironment()) {
        return { success: false, message: '测试上传需在桌面端运行（Tauri 或 Electron 打包版）' };
    }
    if (provider === 'qiniu') {
        const domainWarn = getQiniuDomainConfigWarning(c.qiniuDomain);
        if (domainWarn) {
            return { success: false, message: domainWarn };
        }
    }
    try {
        const bytes = Uint8Array.from(atob(MEDIA_HOSTING_TEST_PNG_BASE64), (ch) => ch.charCodeAt(0));
        const file = new File([bytes], `media-hosting-test-${Date.now()}.png`, { type: 'image/png' });
        const url = await uploadFileToMediaHostingOss(file);
        return {
            success: true,
            url,
            message: `${providerName} 测试上传成功`,
        };
    } catch (e) {
        const raw = e instanceof Error ? e.message : String(e);
        const message =
            provider === 'cloudinary'
                ? formatCloudinaryUploadErrorMessage(raw)
                : raw;
        return {
            success: false,
            message: `${providerName} 测试上传失败：${message}`,
        };
    }
}
