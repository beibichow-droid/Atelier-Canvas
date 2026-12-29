import { invoke } from '@tauri-apps/api/core';
import { exists, mkdir, remove } from '@tauri-apps/plugin-fs';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { isProjectAssetRef } from '../../utils/projectAssetManifest';
import {
    applyProjectAutosavePatch,
    parseProjectAutosavePatch,
    type ProjectSnapshotLike,
} from '../../utils/projectAutosavePatch';
import {
    PROJECT_MANAGEMENT_DIR_NAME,
    usesPathBasedProjectFs,
    writeProjectRelativeFileFromBytes,
} from '../../utils/projectFileStore';
import { LOCAL_PREVIEW_ASSET_SETTING_KEY } from '../../utils/projectLocalRefPersist';
import {
    getProjectAsset,
    getProjectAutosavePatch,
    getProjectPayload,
} from '../../utils/projectStore';
import {
    isLocalPathUnderCurrentCacheRoot,
    isTauriAssetProtocolUrl,
    isTauriAssetUrlUnderCurrentCacheRoot,
} from '../../utils/canvasStorageMode';

export const STUDIO_PROJECT_COVER_REL = '.thumbnails/cover.jpg';
const COVER_NODE_TYPES = new Set([
    'gen-image',
    'input-image',
    'preview',
    'gen-video',
    'image-tile',
    'image-compare',
]);
const IMAGE_EXT = /\.(avif|bmp|gif|jpe?g|png|webp)(\?|#|$)/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v)(\?|#|$)/i;
const AUDIO_EXT = /\.(mp3|wav|m4a|aac|flac)(\?|#|$)/i;
const COVER_MAX_COPY_BYTES = 80 * 1024;
const COVER_SIZE_PX = 256;

export type StudioProjectCoverSource = {
    kind: 'url' | 'assetId' | 'projectAsset' | 'localPath';
    value: string;
    isVideo?: boolean;
};

export type StudioProjectCoverHit = {
    url: string;
    isVideo?: boolean;
};

function joinPath(base: string, ...parts: string[]): string {
    const normalized = base.replace(/\\/g, '/').replace(/\/+$/, '');
    return [normalized, ...parts].join('/').replace(/\/+/g, '/');
}

function isRemoteCoverUrl(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    const url = value.trim();
    if (!url || url.startsWith('blob:') || url.startsWith('data:')) return false;
    if (VIDEO_EXT.test(url) || AUDIO_EXT.test(url)) return false;
    if (isTauriAssetProtocolUrl(url)) return isTauriAssetUrlUnderCurrentCacheRoot(url);
    return /^https?:\/\//i.test(url);
}

function asAssetId(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('local-asset://')) {
        const id = trimmed.slice('local-asset://'.length).trim();
        return id || null;
    }
    return null;
}

function asProjectAssetKey(value: unknown): string | null {
    if (isProjectAssetRef(value) && value.key.trim()) return value.key.trim();
    return null;
}

function firstGenerated(record: Record<string, unknown>): Record<string, unknown> | null {
    const settings = record.settings && typeof record.settings === 'object'
        ? record.settings as Record<string, unknown>
        : null;
    const generated = Array.isArray(settings?.generatedImages) ? settings.generatedImages : [];
    const first = generated.find((item): item is Record<string, unknown> => !!item && typeof item === 'object');
    return first ?? null;
}

function pickFromRecord(record: Record<string, unknown>): StudioProjectCoverSource | null {
    const settings = record.settings && typeof record.settings === 'object'
        ? record.settings as Record<string, unknown>
        : null;
    const generated = firstGenerated(record);
    const type = String(record.type || '');
    const isVideo = type === 'gen-video';

    const urlCandidates = [
        record._ossThumbnailUrl,
        settings?._ossThumbnailUrl,
        generated?.thumbUrl,
        generated?.fullUrl,
        record.thumbnailUrl,
        record.videoPosterUrl,
        record._ossRemoteUrl,
        record.content,
        generated?.url,
    ];
    for (const candidate of urlCandidates) {
        const projectAsset = asProjectAssetKey(candidate);
        if (projectAsset) return { kind: 'projectAsset', value: projectAsset, isVideo };
        const localAsset = asAssetId(candidate);
        if (localAsset) return { kind: 'assetId', value: localAsset, isVideo };
        if (isRemoteCoverUrl(candidate)) return { kind: 'url', value: candidate.trim(), isVideo };
    }

    const assetIds = [
        settings?.[LOCAL_PREVIEW_ASSET_SETTING_KEY],
        settings?._localCacheAssetId,
        settings?._contentAssetId,
        settings?._assetId,
        record._contentAssetId,
        record._selectedImageAssetId,
        settings?._selectedImageAssetId,
        type === 'gen-image' || type === 'gen-video' || type === 'input-image' ? record.id : null,
    ];
    for (const id of assetIds) {
        if (typeof id === 'string' && id.trim()) {
            return { kind: 'assetId', value: id.trim(), isVideo };
        }
    }
    return null;
}

export function pickStudioProjectCoverSources(payload: {
    nodes?: unknown;
    assetIdToLocalPath?: Record<string, string>;
} | null | undefined): StudioProjectCoverSource[] {
    if (!payload || !Array.isArray(payload.nodes)) return [];
    const preferred: StudioProjectCoverSource[] = [];
    const fallback: StudioProjectCoverSource[] = [];
    for (const node of payload.nodes) {
        if (!node || typeof node !== 'object') continue;
        const record = node as Record<string, unknown>;
        const source = pickFromRecord(record);
        if (!source) continue;
        if (COVER_NODE_TYPES.has(String(record.type || ''))) preferred.push(source);
        else fallback.push(source);
    }
    return [...preferred, ...fallback].map((hit) => {
        if (hit.kind === 'assetId') {
            const mapped = payload.assetIdToLocalPath?.[hit.value];
            if (mapped && IMAGE_EXT.test(mapped) && isLocalPathUnderCurrentCacheRoot(mapped)) {
                return { kind: 'localPath', value: mapped, isVideo: hit.isVideo };
            }
        }
        return hit;
    });
}

export function pickStudioProjectCoverSource(payload: {
    nodes?: unknown;
    assetIdToLocalPath?: Record<string, string>;
} | null | undefined): StudioProjectCoverSource | null {
    return pickStudioProjectCoverSources(payload)[0] ?? null;
}

export function pickStudioProjectCoverSourceFromPayload(raw: string): StudioProjectCoverSource | null {
    try {
        return pickStudioProjectCoverSource(JSON.parse(raw) as { nodes?: unknown });
    } catch {
        return null;
    }
}

export function pickStudioProjectCoverFromPayload(raw: string): string | null {
    const source = pickStudioProjectCoverSourceFromPayload(raw);
    return source?.kind === 'url' ? source.value : null;
}

const coverCache = new Map<string, StudioProjectCoverHit | null>();
const inflightCovers = new Map<string, Promise<StudioProjectCoverHit | null>>();

function cacheKey(id: string, updatedAt: number): string {
    return `${id}:${updatedAt}`;
}

function remember(key: string, hit: StudioProjectCoverHit | null): StudioProjectCoverHit | null {
    const existing = coverCache.get(key);
    if (existing?.url && existing.url !== hit?.url && existing.url.startsWith('blob:')) {
        try { URL.revokeObjectURL(existing.url); } catch { /* ignore */ }
    }
    coverCache.set(key, hit);
    if (coverCache.size > 200) {
        const oldest = coverCache.keys().next().value;
        if (oldest) {
            const evicted = coverCache.get(oldest);
            coverCache.delete(oldest);
            if (evicted?.url && evicted.url.startsWith('blob:')) {
                try { URL.revokeObjectURL(evicted.url); } catch { /* ignore */ }
            }
        }
    }
    return hit;
}

async function projectCoverAbsPath(projectId: string): Promise<string | null> {
    if (!usesPathBasedProjectFs()) return null;
    const root = localCacheManager.getDirectoryPathTauri();
    if (!root) return null;
    return joinPath(root, PROJECT_MANAGEMENT_DIR_NAME, projectId, STUDIO_PROJECT_COVER_REL);
}

async function readDiskCoverUrl(projectId: string, bust = 0): Promise<string | null> {
    if (usesPathBasedProjectFs()) {
        const abs = await projectCoverAbsPath(projectId);
        if (!abs) return null;
        try {
            if (!(await exists(abs))) return null;
        } catch {
            return null;
        }
        await localCacheManager.registerAssetProtocolScope();
        const src = await localCacheManager.convertAbsolutePathToSrc(abs);
        if (!src) return null;
        return bust ? `${src}${src.includes('?') ? '&' : '?'}t=${bust}` : src;
    }
    const handle = localCacheManager.getDirectoryHandle();
    if (!handle) return null;
    try {
        const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
        const projDir = await pmRoot.getDirectoryHandle(projectId, { create: false });
        const thumbs = await projDir.getDirectoryHandle('.thumbnails', { create: false });
        const file = await (await thumbs.getFileHandle('cover.jpg', { create: false })).getFile();
        return URL.createObjectURL(file);
    } catch {
        return null;
    }
}

async function convertIfImage(assetId: string): Promise<string | null> {
    try {
        const src = await localCacheManager.getConvertFileSrcForAsset(assetId);
        if (src && !VIDEO_EXT.test(src) && !AUDIO_EXT.test(src)) return src;
    } catch {
        /* missing */
    }
    return null;
}

async function resolveAssetIdUrl(assetId: string, allowOriginal = false): Promise<string | null> {
    for (const id of [`thumb_${assetId}`, `preview_${assetId}`]) {
        const src = await convertIfImage(id);
        if (src) return src;
    }
    try {
        const thumb = await localCacheManager.readThumbnail(assetId, 'thumb');
        if (thumb && !VIDEO_EXT.test(thumb) && !AUDIO_EXT.test(thumb)) return thumb;
    } catch {
        /* try preview */
    }
    try {
        const preview = await localCacheManager.readThumbnail(assetId, 'preview');
        if (preview && !VIDEO_EXT.test(preview) && !AUDIO_EXT.test(preview)) return preview;
    } catch {
        /* fall through */
    }
    return allowOriginal ? convertIfImage(assetId) : null;
}

async function resolveAssetIdPath(assetId: string, thumbsOnly = true): Promise<string | null> {
    const root = localCacheManager.getDirectoryPathTauri();
    const manifest = localCacheManager.getManifest();
    if (!root || !manifest) return null;
    const ids = thumbsOnly ? [`thumb_${assetId}`, `preview_${assetId}`] : [`thumb_${assetId}`, `preview_${assetId}`, assetId];
    for (const id of ids) {
        const fileName = manifest.assets[id]?.fileName;
        if (!fileName) continue;
        const abs = joinPath(root, fileName);
        if (!IMAGE_EXT.test(abs)) continue;
        try {
            if (await exists(abs)) return abs;
        } catch {
            /* try next */
        }
    }
    return null;
}

async function resolveCoverSource(
    projectId: string,
    source: StudioProjectCoverSource,
): Promise<string | null> {
    if (source.kind === 'url') {
        if (isTauriAssetProtocolUrl(source.value) && !isTauriAssetUrlUnderCurrentCacheRoot(source.value)) return null;
        return source.value;
    }
    if (source.kind === 'projectAsset') return getProjectAsset(projectId, source.value);
    if (source.kind === 'localPath') {
        if (!isLocalPathUnderCurrentCacheRoot(source.value)) return null;
        await localCacheManager.registerAssetProtocolScope();
        return localCacheManager.convertAbsolutePathToSrc(source.value);
    }
    const fromCache = await resolveAssetIdUrl(source.value);
    if (fromCache) return fromCache;
    const mappedPath = await resolveAssetIdPath(source.value);
    if (mappedPath) {
        await localCacheManager.registerAssetProtocolScope();
        return localCacheManager.convertAbsolutePathToSrc(mappedPath);
    }
    return getProjectAsset(projectId, source.value);
}

async function copyCoverFromPath(projectId: string, src: string): Promise<boolean> {
    if (!usesPathBasedProjectFs()) return false;
    const dest = await projectCoverAbsPath(projectId);
    if (!dest) return false;
    try {
        const dir = dest.replace(/[/\\][^/\\]+$/, '');
        await mkdir(dir, { recursive: true });
        const copied = await invoke<{ succeeded: number }>('copy_local_files_batch', {
            items: [{ src, dest }],
        });
        return copied.succeeded === 1;
    } catch {
        return false;
    }
}

async function writeCoverFromUrl(projectId: string, url: string): Promise<boolean> {
    if (/^https?:\/\//i.test(url) && !/asset\.localhost|asset:\/\//i.test(url)) return false;
    if (isTauriAssetProtocolUrl(url) && !isTauriAssetUrlUnderCurrentCacheRoot(url)) return false;
    try {
        const response = await fetch(url);
        if (!response.ok) return false;
        const blob = await response.blob();
        if (!blob.size || !String(blob.type || '').startsWith('image/')) return false;
        let bytes: Uint8Array;
        if (blob.size > COVER_MAX_COPY_BYTES) {
            const { thumbnailStore } = await import('../../utils/thumbnailStore');
            const objectUrl = URL.createObjectURL(blob);
            try {
                const dataUrl = await thumbnailStore.generateThumbnail(objectUrl, COVER_SIZE_PX, 0.55);
                const comma = dataUrl.indexOf(',');
                if (comma < 0) return false;
                const binary = atob(dataUrl.slice(comma + 1));
                bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            } finally {
                URL.revokeObjectURL(objectUrl);
            }
        } else {
            bytes = new Uint8Array(await blob.arrayBuffer());
        }
        await writeProjectRelativeFileFromBytes(projectId, STUDIO_PROJECT_COVER_REL, bytes);
        return true;
    } catch {
        return false;
    }
}

async function materializeCover(
    projectId: string,
    source: StudioProjectCoverSource,
    url: string,
): Promise<void> {
    if (source.kind === 'url' && /^https?:\/\//i.test(source.value) && !/asset\.localhost/i.test(source.value)) {
        return;
    }
    if (source.kind === 'localPath' && await copyCoverFromPath(projectId, source.value)) return;
    if (source.kind === 'assetId') {
        const abs = await resolveAssetIdPath(source.value);
        if (abs && await copyCoverFromPath(projectId, abs)) return;
    }
    await writeCoverFromUrl(projectId, url);
}

async function payloadForCover(projectId: string, rawPayload?: string): Promise<unknown | null> {
    const raw = rawPayload ?? await getProjectPayload(projectId);
    if (!raw) return null;
    try {
        const payload = JSON.parse(raw) as Partial<ProjectSnapshotLike>;
        if (rawPayload) return payload;
        const patchRaw = await getProjectAutosavePatch(projectId);
        return applyProjectAutosavePatch(payload, parseProjectAutosavePatch(patchRaw));
    } catch {
        return null;
    }
}

const COVER_PROBE_TIMEOUT_MS = 8000;
const MAX_COVER_CANDIDATES = 8;

/** Resolves false when the URL cannot be decoded as an image (broken/half-written file). */
function canDecodeCoverImage(url: string): Promise<boolean> {
    if (typeof Image === 'undefined') return Promise.resolve(true);
    return new Promise((resolve) => {
        const img = new Image();
        let settled = false;
        const done = (ok: boolean) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            img.onload = null;
            img.onerror = null;
            resolve(ok);
        };
        // A slow load is not a broken image; keep it rather than discarding a valid cover.
        const timer = setTimeout(() => done(true), COVER_PROBE_TIMEOUT_MS);
        img.onload = () => done(img.naturalWidth > 0 && img.naturalHeight > 0);
        img.onerror = () => done(false);
        img.src = url;
    });
}

async function removeDiskCover(projectId: string): Promise<void> {
    if (!usesPathBasedProjectFs()) return;
    const abs = await projectCoverAbsPath(projectId);
    if (!abs) return;
    try { await remove(abs); } catch { /* rebuild anyway */ }
}

async function resolveVerifiedCover(
    projectId: string,
    source: StudioProjectCoverSource,
    payload: { assetIdToLocalPath?: Record<string, string> } | null,
    updatedAt?: number,
): Promise<StudioProjectCoverHit | null> {
    let url = await resolveCoverSource(projectId, source);
    if (url && !(await canDecodeCoverImage(url))) url = null;
    if (!url && source.kind === 'assetId') {
        const mapped = payload?.assetIdToLocalPath?.[source.value];
        if (mapped && IMAGE_EXT.test(mapped) && await copyCoverFromPath(projectId, mapped)) {
            const disk = await readDiskCoverUrl(projectId, updatedAt);
            if (disk && await canDecodeCoverImage(disk)) return { url: disk, isVideo: source.isVideo };
            await removeDiskCover(projectId);
        }
        url = await resolveAssetIdUrl(source.value, true);
        if (url && !(await canDecodeCoverImage(url))) url = null;
        if (url) {
            await writeCoverFromUrl(projectId, url);
            const disk = await readDiskCoverUrl(projectId, Date.now());
            if (disk && await canDecodeCoverImage(disk)) return { url: disk, isVideo: source.isVideo };
            await removeDiskCover(projectId);
        }
    }
    if (!url) return null;
    if (isTauriAssetProtocolUrl(url) && !isTauriAssetUrlUnderCurrentCacheRoot(url)) return null;
    void materializeCover(projectId, source, url);
    return { url, isVideo: source.isVideo };
}

async function loadCoverUncached(
    projectId: string,
    options?: { force?: boolean; rawPayload?: string; updatedAt?: number },
): Promise<StudioProjectCoverHit | null> {
    if (!options?.force) {
        const disk = await readDiskCoverUrl(projectId, options?.updatedAt);
        if (disk) {
            if (await canDecodeCoverImage(disk)) return { url: disk };
            // The saved cover.jpg is corrupt: drop it and rebuild from the canvas nodes.
            await removeDiskCover(projectId);
        }
    } else {
        await removeDiskCover(projectId);
    }

    const payload = await payloadForCover(projectId, options?.rawPayload) as {
        nodes?: unknown;
        assetIdToLocalPath?: Record<string, string>;
    } | null;
    const sources = pickStudioProjectCoverSources(payload).slice(0, MAX_COVER_CANDIDATES);
    for (const source of sources) {
        try {
            const hit = await resolveVerifiedCover(projectId, source, payload, options?.updatedAt);
            if (hit) return hit;
        } catch {
            /* try the next node */
        }
    }
    return null;
}

export async function loadStudioProjectCover(
    id: string,
    updatedAt = 0,
    options?: { force?: boolean },
): Promise<string | null> {
    const hit = await loadStudioProjectCoverHit(id, updatedAt, options);
    return hit?.url ?? null;
}

export async function loadStudioProjectCoverHit(
    id: string,
    updatedAt = 0,
    options?: { force?: boolean; rawPayload?: string },
): Promise<StudioProjectCoverHit | null> {
    const key = cacheKey(id, updatedAt);
    if (!options?.force && !options?.rawPayload && coverCache.has(key)) {
        return coverCache.get(key) ?? null;
    }
    const inflightKey = options?.force ? `${key}:force` : key;
    const pending = inflightCovers.get(inflightKey);
    if (pending) return pending;
    const job = loadCoverUncached(id, { ...options, updatedAt })
        .then((hit) => remember(key, hit))
        .catch(() => remember(key, null))
        .finally(() => inflightCovers.delete(inflightKey));
    inflightCovers.set(inflightKey, job);
    return job;
}

export async function refreshStudioProjectCoverFromPayload(projectId: string, rawPayload: string): Promise<void> {
    if (!localCacheManager.isAvailable()) return;
    await loadStudioProjectCoverHit(projectId, Date.now(), { force: true, rawPayload });
}
