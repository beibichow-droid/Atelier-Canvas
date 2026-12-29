import type { CanvasNode } from '../types';
import { resolveCanvasLocalModeDisplayUrl } from './canvasStorageMode';
import {
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    getInputImageDisplayUrl,
    isOssPublicHttpUrl,
    resolveGlobalOssThumbnailToOriginalUrl,
} from './globalOssMaterial';
import { resolveImageUrlForDisplay } from './helpers';
import {
    resolveAssetIdToDataUrl,
    resolveLocalCacheMediaBeforeProjectSave,
    tryResolveAssetUrlForProjectOpen,
} from './projectLocalAssetResolve';

export type MediaStorage = 'local' | 'oss' | 'project' | 'inline' | 'session';
export type MediaVariantName = 'original' | 'preview' | 'thumb';

export interface MediaLocation {
    storage: MediaStorage;
    uri: string;
    assetId?: string;
    mimeType?: string;
}

/**
 * 新媒体稳定引用。三个变体的语义固定：original 用于下载/API，
 * preview 用于画布预览，thumb 用于列表和轻量渲染。
 */
export interface MediaRef {
    version: 1;
    original?: MediaLocation;
    preview?: MediaLocation;
    thumb?: MediaLocation;
}

export const NODE_MEDIA_REF_SETTING_KEY = '_mediaRef';

type NodeLike = CanvasNode & {
    settings?: Record<string, unknown>;
};

function cleanString(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function inferStorage(uri: string, assetId?: string): MediaStorage {
    if (assetId?.startsWith('pm_') || uri.startsWith('project-asset://')) return 'project';
    if (assetId || uri.startsWith('local-asset://') || uri.startsWith('content_ref:')) return 'local';
    if (isOssPublicHttpUrl(uri)) return 'oss';
    if (uri.startsWith('blob:')) return 'session';
    if (uri.startsWith('data:')) return 'inline';
    return /^https?:\/\//i.test(uri) ? 'oss' : 'inline';
}

function location(uri: unknown, assetId?: unknown, forcedStorage?: MediaStorage): MediaLocation | undefined {
    const value = cleanString(uri);
    const id = cleanString(assetId);
    if (!value && !id) return undefined;
    return {
        storage: forcedStorage || inferStorage(value, id || undefined),
        uri: value || (id.startsWith('pm_') ? `project-asset://${id}` : `local-asset://${id}`),
        ...(id ? { assetId: id } : {}),
    };
}

function isMediaLocation(value: unknown): value is MediaLocation {
    if (!value || typeof value !== 'object') return false;
    const candidate = value as Partial<MediaLocation>;
    return (
        ['local', 'oss', 'project', 'inline', 'session'].includes(String(candidate.storage)) &&
        typeof candidate.uri === 'string'
    );
}

export function isMediaRef(value: unknown): value is MediaRef {
    if (!value || typeof value !== 'object') return false;
    const candidate = value as Partial<MediaRef>;
    return (
        candidate.version === 1 &&
        (!candidate.original || isMediaLocation(candidate.original)) &&
        (!candidate.preview || isMediaLocation(candidate.preview)) &&
        (!candidate.thumb || isMediaLocation(candidate.thumb))
    );
}

function firstGeneratedImage(settings: Record<string, unknown>): Record<string, unknown> | undefined {
    const generated = settings.generatedImages;
    if (!Array.isArray(generated)) return undefined;
    const first = generated.find((item) => item && typeof item === 'object');
    return first as Record<string, unknown> | undefined;
}

/**
 * 将新 `_mediaRef` 或历史 content / OSS / assetId 字段归一为稳定 MediaRef。
 * 本函数只读，不修改节点，适合在渐进迁移阶段供旧调用方并行使用。
 */
export function normalizeNodeMediaRefs(node: CanvasNode): MediaRef {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const stored = settings[NODE_MEDIA_REF_SETTING_KEY];
    if (isMediaRef(stored)) return stored;

    const generated = firstGeneratedImage(settings);
    const assetId =
        cleanString(settings._localCacheAssetId) ||
        cleanString(settings._contentAssetId) ||
        cleanString(settings._assetId) ||
        cleanString(node._contentAssetId) ||
        cleanString(generated?.assetId) ||
        cleanString(generated?.id);
    const remote =
        cleanString(settings[OSS_REMOTE_URL_SETTING_KEY]) ||
        cleanString(settings.previewOssRemoteUrl) ||
        cleanString(generated?.fullUrl) ||
        cleanString(generated?.url);
    const content = cleanString(node.content);
    const preview =
        cleanString(node.selectedPreviewImage) ||
        cleanString(settings._canvasDisplayPreviewUrl) ||
        cleanString(generated?.thumbUrl) ||
        getInputImageDisplayUrl(node);
    const thumb =
        cleanString(settings[OSS_THUMBNAIL_URL_SETTING_KEY]) ||
        cleanString(node.thumbnailUrl) ||
        cleanString(generated?.thumbUrl);

    const original =
        location(remote, undefined, isOssPublicHttpUrl(remote) ? 'oss' : undefined) ||
        location(content, assetId) ||
        location('', assetId);
    return {
        version: 1,
        ...(original ? { original } : {}),
        ...(location(preview, assetId) ? { preview: location(preview, assetId) } : {}),
        ...(location(thumb, assetId) ? { thumb: location(thumb, assetId) } : {}),
    };
}

export function normalizeMediaRef(input: MediaRef | CanvasNode | string): MediaRef {
    if (isMediaRef(input)) return input;
    if (typeof input === 'string') {
        const original = location(input);
        return { version: 1, ...(original ? { original } : {}) };
    }
    return normalizeNodeMediaRefs(input);
}

async function resolveLocationForDisplay(value: MediaLocation | undefined): Promise<string | null> {
    if (!value) return null;
    if (value.storage === 'local') {
        return (
            (await resolveCanvasLocalModeDisplayUrl(value.uri, [value.assetId])) ||
            (value.assetId ? await tryResolveAssetUrlForProjectOpen(value.assetId) : null)
        );
    }
    if (value.storage === 'project') {
        return value.assetId ? tryResolveAssetUrlForProjectOpen(value.assetId) : null;
    }
    return (await resolveImageUrlForDisplay(value.uri)) || null;
}

/** 解析画布/列表展示地址，优先 thumb → preview → original。 */
export async function resolveDisplay(input: MediaRef | CanvasNode | string): Promise<string | null> {
    const ref = normalizeMediaRef(input);
    for (const candidate of [ref.thumb, ref.preview, ref.original]) {
        const resolved = await resolveLocationForDisplay(candidate);
        if (resolved) return resolved;
    }
    return null;
}

/** 解析原始媒体地址，内部复用 OSS 原图映射和现有本地资产解析链。 */
export async function resolveOriginal(input: MediaRef | CanvasNode | string): Promise<string | null> {
    const ref = normalizeMediaRef(input);
    const candidates = [ref.original, ref.preview, ref.thumb];
    for (const candidate of candidates) {
        if (!candidate) continue;
        if (candidate.storage === 'oss') {
            const original = resolveGlobalOssThumbnailToOriginalUrl(candidate.uri);
            if (original) return original;
        }
        if (candidate.storage === 'local' && candidate.assetId) {
            const { readLocalOriginalAssetAsUrl } = await import('./historyLocalAssetResolve');
            const local = await readLocalOriginalAssetAsUrl(candidate.assetId);
            if (local) return local;
        }
        const resolved = await resolveLocationForDisplay(candidate);
        if (resolved) return resolved;
    }
    return null;
}

export interface PersistMediaOptions {
    /** inline 会把有 assetId 的本地引用复用现有保存解析链转为 data URL。 */
    target?: 'keep' | 'inline';
}

/** 将会话引用收敛为可持久化引用；默认保留 local/oss/project 的稳定定位。 */
export async function persist(
    input: MediaRef | CanvasNode | string,
    options: PersistMediaOptions = {},
): Promise<MediaRef> {
    let ref: MediaRef;
    if (typeof input === 'object' && !isMediaRef(input)) {
        // 复用当前项目保存落地链，但只处理浅克隆，避免门面调用意外修改调用方节点。
        const copy: CanvasNode = {
            ...input,
            settings: { ...(input.settings || {}) },
        };
        await resolveLocalCacheMediaBeforeProjectSave({ nodes: [copy] });
        ref = normalizeNodeMediaRefs(copy);
    } else {
        ref = normalizeMediaRef(input);
    }
    if (options.target !== 'inline') return ref;
    const original = ref.original;
    if (!original?.assetId) return ref;
    const dataUrl = await resolveAssetIdToDataUrl(original.assetId);
    if (!dataUrl) return ref;
    return {
        ...ref,
        original: { storage: 'inline', uri: dataUrl, mimeType: original.mimeType },
    };
}

export interface MediaApiPayload {
    url: string;
    mediaRef: MediaRef;
}

/** 生成 API 边界载荷；API URL 始终优先使用 original。 */
export async function toApiPayload(
    input: MediaRef | CanvasNode | string,
): Promise<MediaApiPayload | null> {
    const mediaRef = normalizeMediaRef(input);
    const url = await resolveOriginal(mediaRef);
    return url ? { url, mediaRef } : null;
}

export interface MediaRefPatchOptions {
    dualWrite?: boolean;
}

/**
 * 新旧字段双写补丁。默认同时写 `_mediaRef` 与 content / OSS / assetId 历史字段，
 * 老调用方无需立即迁移。
 */
export function buildMediaRefPatch(
    input: MediaRef,
    options: MediaRefPatchOptions = {},
): Partial<CanvasNode> {
    const dualWrite = options.dualWrite !== false;
    const original = input.original;
    const display = input.preview || input.thumb || original;
    const settings: Record<string, unknown> = { [NODE_MEDIA_REF_SETTING_KEY]: input };
    const patch: Partial<CanvasNode> = { settings: settings as CanvasNode['settings'] };
    if (!dualWrite) return patch;

    if (display?.uri) patch.content = display.uri;
    if (input.thumb?.uri) {
        settings[OSS_THUMBNAIL_URL_SETTING_KEY] = input.thumb.uri;
        patch.thumbnailUrl = input.thumb.uri;
    }
    if (original?.storage === 'oss') settings[OSS_REMOTE_URL_SETTING_KEY] = original.uri;
    if ((original?.storage === 'local' || original?.storage === 'project') && original.assetId) {
        settings._localCacheAssetId = original.assetId;
        settings._assetId = original.assetId;
        settings._contentAssetId = original.assetId;
        patch._contentAssetId = original.assetId;
    }
    return patch;
}

/** 将双写补丁安全合并到节点，不覆盖现有 settings。 */
export function applyMediaRefPatch(
    node: CanvasNode,
    input: MediaRef,
    options?: MediaRefPatchOptions,
): CanvasNode {
    const patch = buildMediaRefPatch(input, options);
    return {
        ...node,
        ...patch,
        settings: {
            ...(node.settings || {}),
            ...((patch.settings || {}) as Record<string, unknown>),
        },
    };
}
