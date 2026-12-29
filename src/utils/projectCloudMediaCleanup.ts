/**
 * 删除本地画布时，按用户主动勾选安全清理该画布在「当前本人图床（OSS）」中的专属媒体对象。
 *
 * 安全边界：
 * 1. 默认不执行，必须由用户在删除确认框中显式勾选。
 * 2. 严格校验域名与 Bucket 归属，绝不删除他人分享链接或第三方 CDN 上的对象。
 * 3. 仅允许删除媒体文件，严格排除 shared-canvases/（公开分享）、project management/、
 *    projects/、history/、chat/、conversations/ 等受保护目录。
 * 4. 删除前扫描其余全部本地画布（payload.json + autosave-patch.json）；
 *    只要其他画布仍在引用该对象，自动跳过保留。若读取其他画布异常，保守中止云端删除。
 */

import {
    getMediaHostingProvider,
    isMediaHostingConfigured,
    loadMediaHostingOssConfig,
    normalizeQiniuDomain,
    repairQiniuPublicUrl,
    type MediaHostingOssConfig,
} from './mediaHostingOss';
import {
    isMediaHostingNotFoundError,
    mediaHostingDeleteObject,
} from './mediaHostingBackupStorage';
import { isPosHostedHttpUrl, posObjectKeyFromPublicUrl } from './posS3';
import {
    getProjectAutosavePatchFromFilesystem,
    getProjectPayloadFromFilesystem,
    listProjectsFromFilesystem,
} from './projectFileStore';
import { isTauriEnvironment } from './tauriProxy';

const MEDIA_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|avif|tiff?|ico|mp4|webm|mov|m4v|mkv|ogv|mp3|wav|ogg|m4a|aac|flac|opus|wma)$/i;

const PROTECTED_SEGMENTS = new Set([
    'shared-canvases',
    'project management',
    'projects',
    'history',
    'chat',
    'conversations',
    'local-skill',
    'local',
    '',
    '.',
    '..',
]);

function normalizeHost(raw: string | undefined | null): string {
    return String(raw || '')
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/\/.*$/, '')
        .toLowerCase();
}

function decodeKeySafe(raw: string): string | null {
    const decoded = raw
        .split('/')
        .map((seg) => {
            try {
                return decodeURIComponent(seg);
            } catch {
                return seg;
            }
        })
        .join('/')
        .replace(/^\/+/, '');
    if (!decoded || decoded.includes('\\')) return null;
    return decoded;
}

function isDeletableMediaObjectKey(key: string): boolean {
    if (!key || key.startsWith('/') || key.includes('\\')) return false;
    if (!MEDIA_EXT_RE.test(key)) return false;
    const segments = key.split('/');
    // 至少保留一层目录，避免删除桶根目录文件或经 URL 归一化后的越界路径
    if (segments.length < 2) return false;
    for (const part of segments) {
        if (PROTECTED_SEGMENTS.has(part.toLowerCase())) return false;
    }
    return true;
}

/** 仅提取严格属于当前本人已配置图床（Bucket/域名）的可删除媒体对象键 */
export function extractOwnedOssObjectKey(
    rawUrl: string,
    cfg: MediaHostingOssConfig,
): string | null {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const trimmed = repairQiniuPublicUrl(rawUrl.trim());
    if (!/^https?:\/\//i.test(trimmed)) return null;
    // 在 new URL() 自动归一化 ../ 之前拦截路径穿越
    const rawPathPart = trimmed.split(/[?#]/, 1)[0] || '';
    if (/(?:^|\/)(?:\.\.|%2e%2e)(?:\/|$)/i.test(rawPathPart)) return null;

    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return null;
    }

    const host = parsed.host.toLowerCase();
    const hostname = parsed.hostname.toLowerCase();
    const provider = getMediaHostingProvider(cfg);
    let key: string | null = null;

    if (provider === 'qiniu') {
        const domain = normalizeQiniuDomain(cfg.qiniuDomain);
        if (!domain) return null;
        const expected = domain.toLowerCase();
        if (hostname !== expected && host !== expected) return null;
        key = decodeKeySafe(parsed.pathname);
    } else if (provider === 'aliyun-oss') {
        const bucket = String(cfg.bucket || '').trim().toLowerCase();
        const endpointHost = normalizeHost(cfg.endpoint);
        if (!bucket || !endpointHost) return null;
        if (host !== `${bucket}.${endpointHost}` && hostname !== `${bucket}.${endpointHost}`) return null;
        key = decodeKeySafe(parsed.pathname);
    } else if (provider === 'pos') {
        const bucket = String(cfg.bucket || '').trim();
        const endpointHost = normalizeHost(cfg.endpoint);
        if (!bucket || !endpointHost) return null;
        if (!isPosHostedHttpUrl(trimmed)) return null;
        if (host !== endpointHost && hostname !== endpointHost) return null;
        const parsedKey = posObjectKeyFromPublicUrl(trimmed, bucket);
        // posObjectKeyFromPublicUrl 在未命中 /bucket/ 前缀时会回退 pathname，这里必须显式验证路径前缀
        const expectedPrefix = `/${encodeURIComponent(bucket)}/`;
        if (!parsed.pathname.startsWith(expectedPrefix) && !parsed.pathname.startsWith(`/${bucket}/`)) {
            return null;
        }
        key = parsedKey ? decodeKeySafe(parsedKey) : null;
    } else if (provider === 'cloudinary') {
        const cloudName = String(cfg.cloudinaryCloudName || '').trim().toLowerCase();
        if (!cloudName || hostname !== 'res.cloudinary.com') return null;
        const m = parsed.pathname.match(/^\/([^/]+)\/(?:image|video|raw)\/upload\/(?:v\d+\/)?(.+)$/i);
        if (!m || m[1].toLowerCase() !== cloudName) return null;
        key = decodeKeySafe(m[2]);
    }

    if (!key || !isDeletableMediaObjectKey(key)) return null;
    return key;
}

/** 递归收集 JSON 文档里全部属于本人图床的媒体对象键 */
export function collectOwnedOssKeysFromValue(
    value: unknown,
    cfg: MediaHostingOssConfig,
    out: Set<string> = new Set(),
    depth = 0,
): Set<string> {
    if (depth > 24 || value == null) return out;
    if (typeof value === 'string') {
        if (/^https?:\/\//i.test(value.trim())) {
            const key = extractOwnedOssObjectKey(value, cfg);
            if (key) out.add(key);
        }
        return out;
    }
    if (Array.isArray(value)) {
        for (const item of value) collectOwnedOssKeysFromValue(item, cfg, out, depth + 1);
        return out;
    }
    if (typeof value === 'object') {
        for (const v of Object.values(value as Record<string, unknown>)) {
            collectOwnedOssKeysFromValue(v, cfg, out, depth + 1);
        }
    }
    return out;
}

async function readProjectOwnedOssKeys(
    projectId: string,
    cfg: MediaHostingOssConfig,
): Promise<Set<string>> {
    const keys = new Set<string>();
    const [rawPayload, rawPatch] = await Promise.all([
        getProjectPayloadFromFilesystem(projectId),
        getProjectAutosavePatchFromFilesystem(projectId),
    ]);
    for (const raw of [rawPayload, rawPatch]) {
        if (!raw) continue;
        const parsed = JSON.parse(raw) as unknown;
        collectOwnedOssKeysFromValue(parsed, cfg, keys);
    }
    return keys;
}

export type ProjectDeleteProgress = {
    phase: 'scanning' | 'deleting-local' | 'deleting-cloud';
    current: number;
    total: number;
    message: string;
};

export type CloudMediaCleanupPlan = {
    keysToDelete: string[];
    skippedSharedCount: number;
    totalFound: number;
};

export type CloudMediaCleanupResult = {
    deletedCount: number;
    notFoundCount: number;
    failedCount: number;
};

export function canOfferCloudMediaCleanup(): boolean {
    if (!isTauriEnvironment()) return false;
    try {
        return isMediaHostingConfigured(loadMediaHostingOssConfig());
    } catch {
        return false;
    }
}

/**
 * 在删除本地画布之前规划待删除的本人 OSS 对象键。
 * 只要其他任何本地画布仍在引用某个键，就自动保留不删。
 */
export async function planOwnedOssMediaDeletionForProject(
    projectId: string,
    cfg?: MediaHostingOssConfig,
    onProgress?: (p: ProjectDeleteProgress) => void,
): Promise<CloudMediaCleanupPlan> {
    const resolved = cfg ?? loadMediaHostingOssConfig();
    if (!isMediaHostingConfigured(resolved)) {
        return { keysToDelete: [], skippedSharedCount: 0, totalFound: 0 };
    }

    onProgress?.({ phase: 'scanning', current: 0, total: 0, message: '正在扫描当前画布素材…' });
    let targetKeys: Set<string>;
    try {
        targetKeys = await readProjectOwnedOssKeys(projectId, resolved);
    } catch {
        throw new Error('读取当前画布内容失败，已中止云端素材删除');
    }

    if (targetKeys.size === 0) {
        return { keysToDelete: [], skippedSharedCount: 0, totalFound: 0 };
    }

    const otherKeys = new Set<string>();
    const otherProjects = (await listProjectsFromFilesystem()).filter(
        (meta) => Boolean(meta?.id && meta.id !== projectId),
    );
    const totalOthers = otherProjects.length;
    if (totalOthers > 0) {
        onProgress?.({
            phase: 'scanning',
            current: 0,
            total: totalOthers,
            message: `正在核对其他画布引用 0/${totalOthers}`,
        });
    }
    for (let i = 0; i < totalOthers; i += 1) {
        const meta = otherProjects[i];
        try {
            const keys = await readProjectOwnedOssKeys(meta.id, resolved);
            keys.forEach((k) => otherKeys.add(k));
        } catch {
            throw new Error('无法完整核对其他画布的云端引用，已中止云端素材删除，避免误删共用文件');
        }
        const step = i + 1;
        if (step === 1 || step === totalOthers || step % 3 === 0) {
            onProgress?.({
                phase: 'scanning',
                current: step,
                total: totalOthers,
                message: `正在核对其他画布引用 ${step}/${totalOthers}`,
            });
        }
    }

    const keysToDelete: string[] = [];
    let skippedSharedCount = 0;
    for (const key of targetKeys) {
        if (otherKeys.has(key)) skippedSharedCount += 1;
        else keysToDelete.push(key);
    }

    return {
        keysToDelete,
        skippedSharedCount,
        totalFound: targetKeys.size,
    };
}

/**
 * 核对一组云端对象键是否仍被任意本地画布（payload.json / autosave-patch.json）引用。
 * 用于删历史记录时防止连带误删画布仍在使用的云端图片/视频/封面。
 * 保守原则（fail-closed）：非 Tauri 环境或任意画布读取/解析异常均抛错，由调用方中止云端删除。
 */
export async function collectReferencedOwnedOssKeysAcrossProjects(
    targetKeys: Iterable<string>,
    cfg?: MediaHostingOssConfig,
): Promise<Set<string>> {
    const wanted = new Set<string>();
    const needles = new Set<string>();
    for (const rawKey of targetKeys) {
        const key = String(rawKey || '').trim().replace(/^\/+/, '');
        if (!key) continue;
        wanted.add(key);
        const baseName = key.split('/').pop() || key;
        if (baseName) {
            needles.add(baseName);
            try {
                needles.add(encodeURIComponent(baseName));
            } catch {
                /* ignore */
            }
        }
    }
    const referenced = new Set<string>();
    if (wanted.size === 0) return referenced;
    if (!isTauriEnvironment()) {
        throw new Error('非桌面端环境无法核对本地画布引用，已中止全局云端删除');
    }

    const needleList = [...needles];
    const projects = await listProjectsFromFilesystem();
    const resolved = cfg ?? loadMediaHostingOssConfig();
    for (const meta of projects) {
        if (!meta?.id) continue;
        const [rawPayload, rawPatch] = await Promise.all([
            getProjectPayloadFromFilesystem(meta.id),
            getProjectAutosavePatchFromFilesystem(meta.id),
        ]);
        for (const raw of [rawPayload, rawPatch]) {
            if (!raw) continue;
            if (!needleList.some((needle) => raw.includes(needle))) continue;
            const parsed = JSON.parse(raw) as unknown;
            const projectKeys = collectOwnedOssKeysFromValue(parsed, resolved);
            for (const key of wanted) {
                if (projectKeys.has(key)) referenced.add(key);
            }
            if (referenced.size >= wanted.size) return referenced;
        }
    }
    return referenced;
}

/** 按受控并发删除规划好的云端媒体对象（忽略 404/已不存在） */
export async function deletePlannedOwnedOssKeys(
    keys: string[],
    cfg?: MediaHostingOssConfig,
    concurrency = 4,
    onProgress?: (p: ProjectDeleteProgress) => void,
): Promise<CloudMediaCleanupResult> {
    const resolved = cfg ?? loadMediaHostingOssConfig();
    let deletedCount = 0;
    let notFoundCount = 0;
    let failedCount = 0;
    const total = keys.length;
    if (total === 0) {
        return { deletedCount, notFoundCount, failedCount };
    }

    onProgress?.({
        phase: 'deleting-cloud',
        current: 0,
        total,
        message: `正在清理云端素材 0/${total}`,
    });

    let cursor = 0;
    let completed = 0;
    const workerCount = Math.max(1, Math.min(concurrency, total));
    const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < total) {
            const idx = cursor;
            cursor += 1;
            const key = keys[idx];
            try {
                await mediaHostingDeleteObject(key, resolved);
                deletedCount += 1;
            } catch (err) {
                if (isMediaHostingNotFoundError(err)) {
                    notFoundCount += 1;
                } else {
                    failedCount += 1;
                    console.warn('[projectCloudMediaCleanup] 删除云端素材失败:', key, err);
                }
            } finally {
                completed += 1;
                onProgress?.({
                    phase: 'deleting-cloud',
                    current: completed,
                    total,
                    message: `正在清理云端素材 ${completed}/${total}`,
                });
            }
        }
    });
    await Promise.all(workers);
    return { deletedCount, notFoundCount, failedCount };
}
