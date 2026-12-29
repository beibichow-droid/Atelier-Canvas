/**
 * Local Skill 对话缩略图：对齐画布 / Chat 附件。
 * OSS 模式优先挂公网 thumbnails；本机文件再愈合进缓存 preview。
 * 工作区原路径不走 convertFileSrc，避免 asset.localhost 500。
 */

import { pickTrustedChatDisplayUrl } from './chatLocalMedia';
import { canonicalWorkspaceRoot } from './conversationBinding';
import { isOssPublicHttpUrl } from './globalOssMaterial';
import {
    globLocalSkillFiles,
    isAbsoluteLocalPath,
    isLocalSkillImageFile,
    localSkillPathExists,
    resolveInsideLocalSkillRoot,
} from './localSkillWorkspace';

const displayUrlByKey = new Map<string, string>();
const displayInflight = new Map<string, Promise<string | null>>();

function displayCacheKey(absPath: string, preferOriginal: boolean, maxDim: number): string {
    const n = String(absPath || '').replace(/\\/g, '/').toLowerCase();
    return preferOriginal ? `${n}::orig` : `${n}::d${maxDim}`;
}

export type LocalSkillImageDisplayHint = {
    name?: string;
    path?: string;
    preview?: string;
    url?: string;
    _ossRemoteUrl?: string;
    assetId?: string;
};

function matchingImageHints(path: string, hints: LocalSkillImageDisplayHint[] = [], rootPath = '') {
    const absolute = (value: string) => canonicalWorkspaceRoot(rootPath && !isAbsoluteLocalPath(value) ? joinAbs(rootPath, value) : value);
    const target = absolute(path);
    const exact = hints.filter(hint => hint.path && absolute(hint.path) === target);
    if (exact.length) return exact;
    const root = canonicalWorkspaceRoot(rootPath);
    const relative = root && target.startsWith(`${root}/`) ? target.slice(root.length + 1) : target;
    if (root && relative.includes('/')) return [];
    const name = fileBasename(relative).toLowerCase();
    return hints.filter(hint => !hint.path && fileBasename(hint.name || '').toLowerCase() === name);
}

export function localSkillViewAssetId(absPath: string): string {
    const key = String(absPath || '')
        .replace(/\\/g, '/')
        .replace(/\/+$/, '')
        .toLowerCase();
    let h = 2166136261;
    for (let i = 0; i < key.length; i += 1) {
        h ^= key.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return `lsview_${(h >>> 0).toString(36)}`;
}

function fileBasename(path: string): string {
    return String(path || '')
        .replace(/\\/g, '/')
        .split('/')
        .filter(Boolean)
        .pop() || '';
}

/** 缓存 preview、OSS 封面或 local/lsview_ 拷贝；拒绝工作区原路径的 asset.localhost。 */
export function isSafeLocalSkillChatDisplayUrl(src: string | undefined | null): boolean {
    const raw = String(src || '').trim();
    if (!raw) return false;
    if (raw.startsWith('blob:') || raw.startsWith('data:image/')) return true;
    if (isOssPublicHttpUrl(raw)) return true;
    let decoded = raw;
    try {
        decoded = decodeURIComponent(raw);
    } catch {
        /* keep */
    }
    const n = decoded.replace(/\\/g, '/').toLowerCase();
    return (
        n.includes('/thumbnails/') ||
        n.includes('preview_') ||
        n.includes('/local/lsview_')
    );
}

export function pickLocalSkillOssDisplayUrl(
    path: string,
    hints?: LocalSkillImageDisplayHint[],
    rootPath?: string,
): string | undefined {
    const raw = String(path || '').trim();
    if (isOssPublicHttpUrl(raw)) {
        return pickTrustedChatDisplayUrl({ preview: raw, url: raw }) || raw;
    }
    if (!raw) return undefined;
    for (const hint of matchingImageHints(raw, hints, rootPath)) {
        const display = pickTrustedChatDisplayUrl({
            preview: hint.preview,
            url: hint.url,
            _ossRemoteUrl: hint._ossRemoteUrl,
            _assetId: hint.assetId,
        });
        if (display) return display;
        const preview = String(hint.preview || '').trim();
        if (preview.startsWith('blob:') || preview.startsWith('data:image/')) return preview;
        if (isOssPublicHttpUrl(hint.preview)) return String(hint.preview).trim();
        if (isOssPublicHttpUrl(hint.url)) return String(hint.url).trim();
        if (isOssPublicHttpUrl(hint._ossRemoteUrl)) return String(hint._ossRemoteUrl).trim();
    }
    return undefined;
}

function toWindowsPath(p: string): string {
    if (/^[a-zA-Z]:\//.test(p)) return p.replace(/\//g, '\\');
    return p;
}

function joinAbs(root: string, rel: string): string {
    const r = String(root || '').replace(/\\/g, '/').replace(/\/+$/, '');
    const rest = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
    return rest ? `${r}/${rest}` : r;
}

function extOf(name: string): string {
    const base = String(name || '').replace(/\\/g, '/').split('/').pop() || '';
    const i = base.lastIndexOf('.');
    return i >= 0 ? base.slice(i).toLowerCase() : '.png';
}

function mimeFromExt(ext: string): string {
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.webp') return 'image/webp';
    if (ext === '.gif') return 'image/gif';
    if (ext === '.bmp') return 'image/bmp';
    if (ext === '.svg') return 'image/svg+xml';
    return 'image/png';
}

async function candidateAbsPaths(
    rootPath: string,
    relPath: string,
    extraAbsPaths?: string[],
): Promise<string[]> {
    const root = String(rootPath || '').trim();
    const rel = String(relPath || '').trim();
    if (!rel || isOssPublicHttpUrl(rel)) return [];
    if (!isLocalSkillImageFile(rel) && !isAbsoluteLocalPath(rel)) return [];
    const out: string[] = [];
    const push = (value: string | null | undefined) => {
        const abs = String(value || '').replace(/\\/g, '/').trim();
        if (!abs || out.includes(abs)) return;
        out.push(abs);
    };
    if (isAbsoluteLocalPath(rel)) push(rel);
    if (root) {
        try {
            push(resolveInsideLocalSkillRoot(root, rel, isAbsoluteLocalPath(rel) ? 'full' : 'workspace'));
        } catch {
            try {
                push(resolveInsideLocalSkillRoot(root, rel, 'full'));
            } catch {
                /* ignore */
            }
        }
        const base = fileBasename(rel);
        if (base && !rel.includes('/') && !rel.includes('\\')) {
            for (const extra of extraAbsPaths || []) {
                if (isAbsoluteLocalPath(extra) && fileBasename(extra).toLowerCase() === base.toLowerCase()) push(extra);
            }
            try {
                const hits = (await globLocalSkillFiles(root, `**/${base}`, 80, { coding: true }))
                    .filter(hit => fileBasename(hit).toLowerCase() === base.toLowerCase());
                if (hits.length === 1) {
                    const [hit] = hits;
                    try {
                        push(resolveInsideLocalSkillRoot(root, hit, 'workspace'));
                    } catch {
                        push(joinAbs(root, hit));
                    }
                }
            } catch {
                /* ignore */
            }
        }
    }
    return out;
}

export async function findLocalSkillImagePath(
    rootPath: string,
    relPath: string,
    extraAbsPaths?: string[],
): Promise<string | null> {
    for (const abs of await candidateAbsPaths(rootPath, relPath, extraAbsPaths)) {
        try {
            if (await localSkillPathExists(toWindowsPath(abs))) return abs;
        } catch {
            /* try next */
        }
    }
    return null;
}

async function healIntoCachePreview(
    absPath: string,
    maxDim: number,
    preferOriginal = false,
): Promise<string | null> {
    const { localCacheManager, ensureCacheRootReadyForWrite } = await import('../hooks/useCacheDirectory');
    await ensureCacheRootReadyForWrite();
    await localCacheManager.ensureRestored();
    if (!localCacheManager.isAvailable()) return null;

    const assetId = localSkillViewAssetId(absPath);
    if (!preferOriginal) {
        const previewId = `preview_${assetId}`;
        const existing =
            (await localCacheManager.getConvertFileSrcForAsset(previewId)) ||
            (await localCacheManager.getConvertFileSrcForAsset(`thumb_${assetId}`));
        if (existing && isSafeLocalSkillChatDisplayUrl(existing)) return existing;
    }

    if (!(await localSkillPathExists(toWindowsPath(absPath)))) return null;

    const cacheRoot = String(localCacheManager.getDirectoryPathTauri() || '').trim();
    if (!cacheRoot) return null;

    const ext = extOf(absPath);
    const relativePath = `local/${assetId}${ext}`;
    const destAbs = joinAbs(cacheRoot, relativePath);
    const { copyFile, mkdir, exists, stat } = await import('@tauri-apps/plugin-fs');
    const destDir = destAbs.replace(/\\/g, '/').replace(/\/[^/]+$/, '');
    try {
        await mkdir(toWindowsPath(destDir), { recursive: true });
    } catch {
        /* exists */
    }
    if (!(await exists(toWindowsPath(destAbs)).catch(() => false))) {
        await copyFile(toWindowsPath(absPath), toWindowsPath(destAbs));
    }
    const size = await stat(toWindowsPath(destAbs))
        .then((info) => Number(info.size) || 0)
        .catch(() => 0);
    if (!size) return null;
    await localCacheManager.registerExistingAsset({
        assetId,
        relativePath,
        mimeType: mimeFromExt(ext),
        size,
        absolutePath: destAbs,
    });

    if (preferOriginal) {
        const copied = await localCacheManager.getConvertFileSrcForAsset(assetId);
        return copied && isSafeLocalSkillChatDisplayUrl(copied) ? copied : null;
    }

    const { ensureLocalPreviewDisplayUrl } = await import('./historyLocalAssetResolve');
    const preview = await ensureLocalPreviewDisplayUrl(assetId, {
        maxDim,
        allowVideoOriginal: false,
    });
    if (preview && isSafeLocalSkillChatDisplayUrl(preview)) return preview;

    const copied = await localCacheManager.getConvertFileSrcForAsset(assetId);
    return copied && isSafeLocalSkillChatDisplayUrl(copied) ? copied : null;
}

/**
 * 旧消息 / 当前对话里的「已查看图像」缩略图地址。
 * OSS 公网封面优先；本机存在时再愈合进缓存。找不到文件时保持静默。
 */
export async function resolveLocalSkillImageDisplaySrc(
    rootPath: string,
    relPath: string,
    options?: {
        maxDim?: number;
        hints?: LocalSkillImageDisplayHint[];
        extraAbsPaths?: string[];
        preferOriginal?: boolean;
    },
): Promise<string | null> {
    const rel = String(relPath || '').trim();
    if (!rel) return null;
    const preferOriginal = Boolean(options?.preferOriginal);
    if (!preferOriginal) {
        const oss = pickLocalSkillOssDisplayUrl(rel, options?.hints, rootPath);
        if (oss && isSafeLocalSkillChatDisplayUrl(oss)) return oss;
    }

    const matchedHint = matchingImageHints(rel, options?.hints, rootPath)[0];
    const matchedAssetId = String(matchedHint?.assetId || '').trim();
    if (matchedAssetId && !preferOriginal) {
        try {
            const { resolveChatMediaListDisplayUrl } = await import('./chatLocalMedia');
            const fromAsset = await resolveChatMediaListDisplayUrl(matchedAssetId);
            if (fromAsset && isSafeLocalSkillChatDisplayUrl(fromAsset)) return fromAsset;
        } catch {
            /* fall through to disk heal */
        }
    }

    const abs = await findLocalSkillImagePath(rootPath, rel, options?.extraAbsPaths);
    if (!abs) return null;
    const maxDim = Math.max(64, Math.min(2048, Math.round(options?.maxDim || (preferOriginal ? 2048 : 256))));
    const key = displayCacheKey(abs, preferOriginal, maxDim);
    const cached = displayUrlByKey.get(key);
    if (cached) return cached;
    const pending = displayInflight.get(key);
    if (pending) return pending;

    const task = healIntoCachePreview(abs, maxDim, preferOriginal)
        .then((url) => {
            if (url) displayUrlByKey.set(key, url);
            return url;
        })
        .catch(() => null)
        .finally(() => {
            if (displayInflight.get(key) === task) displayInflight.delete(key);
        });
    displayInflight.set(key, task);
    return task;
}
