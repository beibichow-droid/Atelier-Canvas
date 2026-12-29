import type { CanvasNode } from '../types';
import { isVideoUrl } from './image';
import { getGenImageVideoOutputUrlAndAssetId } from './genNodeOutputUrl';
import { isSeedAudioModel } from '../config/api.constants';
import { isSeedAudio15FalModel } from './seedAudio15Fal';
import { isSeedAudioSoonModel } from './seedAudioSoon';
import { isSeedAudioVideoTranslationFalModel } from './seedAudioVideoTranslationFal';
import { hasSamePortConnection } from './connectionDuplicate';
import {
    getCanvasNodeOssOriginalUrl,
    getGenNodeOssDisplayUrl,
    getGenNodeOssOriginalUrl,
    getInputImageDisplayUrl,
    getInputImageOssRemoteUrl,
    isGlobalOssUploadEnabled,
    isOssPublicHttpUrl,
    normalizeOssPublicHttpUrl,
    ossImagesPathFromUrl,
    pickPreviewOssRemoteUrl,
    repairPollutedInputImageOssRemoteUrl,
    resolveInputImageUrlForDownstream,
} from './globalOssMaterial';

/**
 * 精简生图「从画布选择参考图」：判断节点是否可作为图源（与绘画节点连线取图逻辑对齐）
 */
export function getCompactRefCanvasPickPrimaryUrl(
    n: CanvasNode,
    excludeNodeId?: string
): string | null {
    if (excludeNodeId && n.id === excludeNodeId) return null;
    if (n.type === 'camera-movement' || n.type === 'professional-camera') return null;
    if (n.type === 'gen-music') return null;
    if (n.type === 'preview') {
        if (n.previewType === 'video') return null;
        if (n.selectedPreviewImage) return String(n.selectedPreviewImage);
        const mj = n.previewMjImages as string[] | undefined;
        if (mj?.length) return mj[0];
        if (n.content) return String(n.content);
        return null;
    }
    if (n.type === 'canvas-node') {
        if (n.content) return String(n.content);
        if ((n.settings as Record<string, unknown>)?.canvasData) return `canvas-node:${n.id}`;
        return null;
    }
    if (n.type === 'rh-app') {
        const gen = n.settings?.generatedImages as Array<{ fullUrl?: string }> | undefined;
        if (gen?.length && gen[0].fullUrl) return gen[0].fullUrl;
        if (n.content) return String(n.content);
        return null;
    }
    if (n.type === 'video-input') return null;
    if (n.type === 'inpaint-crop' || n.type === 'inpaint-stitch') {
        if (n.content) return String(n.content);
        return null;
    }
    if (n.content && typeof n.content === 'string') {
        const mediaType = n.settings?.mediaType as string | undefined;
        if (mediaType === 'video' || mediaType === 'audio') return null;
        return n.content;
    }
    return null;
}

export function isValidCompactRefCanvasPickSource(n: CanvasNode, excludeNodeId?: string): boolean {
    const url = getCompactRefCanvasPickPrimaryUrl(n, excludeNodeId);
    if (!url) return false;
    if (isVideoUrl(url)) return false;
    if (url.startsWith('data:video') || url.startsWith('data:audio')) return false;
    return true;
}

export type CanvasReferencePickSourceKind = 'image' | 'video' | 'audio' | 'text' | 'agent';

const AUDIO_URL_RE = /\.(mp3|wav|ogg|m4a|aac|flac)(\?|#|$)/i;

function nonEmptyContent(node: CanvasNode): string {
    return typeof node.content === 'string' ? node.content.trim() : '';
}

/** Classifies actual, currently available node output for qiaodomayi-style picking. */
export function getCanvasReferencePickSourceKind(node: CanvasNode): CanvasReferencePickSourceKind | null {
    if (node.type === 'text-node' || node.type === 'novel-input') return 'text';
    if (node.type === 'custom-agent') return 'agent';

    const settings = (node.settings || {}) as Record<string, unknown>;
    const content = nonEmptyContent(node);
    const audioUrl = typeof settings.audioUrl === 'string' ? settings.audioUrl.trim() : '';
    const mediaType = String(settings.mediaType || node.previewType || '').toLowerCase();

    if (node.type === 'gen-music' || node.type === 'gen-speech') {
        return audioUrl || content ? 'audio' : null;
    }
    if (node.type === 'gen-image') {
        return getGenImageVideoOutputUrlAndAssetId(node)?.url || content ? 'image' : null;
    }
    if (node.type === 'gen-video' || node.type === 'video-input') {
        const output = getGenImageVideoOutputUrlAndAssetId(node)?.url || content;
        return output ? 'video' : null;
    }
    if (node.type === 'preview') {
        if (mediaType === 'audio') return content ? 'audio' : null;
        if (mediaType === 'video') {
            return node.selectedPreviewVideo || node.previewMjVideos?.[0] || content ? 'video' : null;
        }
        return node.selectedPreviewImage || node.previewMjImages?.[0] || content ? 'image' : null;
    }
    if (node.type === 'input-image') {
        if (mediaType === 'audio' || audioUrl || AUDIO_URL_RE.test(content)) return audioUrl || content ? 'audio' : null;
        if (mediaType === 'video' || isVideoUrl(content) || content.startsWith('data:video')) return content ? 'video' : null;
        const imageUrl = typeof settings.imageUrl === 'string' ? settings.imageUrl.trim() : '';
        return content || imageUrl ? 'image' : null;
    }

    if (!content) return null;
    if (mediaType === 'audio' || content.startsWith('data:audio') || AUDIO_URL_RE.test(content)) return 'audio';
    if (mediaType === 'video' || content.startsWith('data:video') || isVideoUrl(content)) return 'video';
    return 'image';
}

export type CanvasReferencePickEligibilityOptions = {
    connections?: Array<{ from: string; to: string; inputType?: string | null }>;
    inputType?: string | null;
};

/**
 * Compatibility rules mirror what each prompt panel consumes today. This keeps
 * the whole node card clickable without creating edges the target would ignore.
 * Already-connected same-port sources are blocked, matching wire-link duplicates.
 */
export function isValidCanvasReferencePickSource(
    source: CanvasNode,
    target?: CanvasNode | null,
    options?: CanvasReferencePickEligibilityOptions,
): boolean {
    if (!target || source.id === target.id) return false;
    if (
        options?.connections &&
        hasSamePortConnection(options.connections, source.id, target.id, options.inputType)
    ) {
        return false;
    }
    const kind = getCanvasReferencePickSourceKind(source);
    if (!kind) return false;

    switch (target.type) {
        case 'gen-image':
            return kind === 'image' || kind === 'text' || kind === 'agent';
        case 'gen-video':
            return kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'text' || kind === 'agent';
        case 'text-node':
            return true;
        case 'input-image':
            return kind === 'image';
        case 'gen-music':
            return kind === 'audio';
        case 'gen-speech': {
            const model = String(target.settings?.model || '');
            if (isSeedAudio15FalModel(model) || isSeedAudioSoonModel(model)) {
                return kind === 'image' || kind === 'audio' || kind === 'video' || kind === 'text' || kind === 'agent';
            }
            if (isSeedAudioVideoTranslationFalModel(model)) {
                return kind === 'video' || kind === 'text' || kind === 'agent';
            }
            if (isSeedAudioModel(model)) {
                return kind === 'image' || kind === 'audio' || kind === 'text' || kind === 'agent';
            }
            return kind === 'text' || kind === 'agent';
        }
        case 'gen-3d':
        case 'world-3d':
            return kind === 'image' || kind === 'text';
        default:
            return kind === 'image';
    }
}

/**
 * 分镜表「从画布上选择」：仅允许图片输入节点、AI 绘画节点作为图源（取当前主图/生成图 URL）
 */
/**
 * 分镜「从画布上选择」写入镜头的原图 URL：
 * - 全局 OSS 开启：优先 images/ 公网 HTTPS，供生成 API 直链
 * - 未开启：blob / content_ref / 本地 content，走本地模式由生成链路解析
 */
export function getStoryboardCanvasPickImageUrl(n: CanvasNode): string | null {
    if (n.type === 'input-image') {
        if (isGlobalOssUploadEnabled()) {
            const remote = getInputImageOssRemoteUrl(n);
            if (remote) {
                const norm = normalizeOssPublicHttpUrl(remote) || remote;
                return ossImagesPathFromUrl(norm);
            }
            const downstream = resolveInputImageUrlForDownstream(n);
            if (downstream && isOssPublicHttpUrl(downstream)) {
                return ossImagesPathFromUrl(normalizeOssPublicHttpUrl(downstream) || downstream);
            }
        }
        const st = (n.settings as Record<string, unknown> | undefined);
        const localBlob = typeof st?._blobUrl === 'string' ? st._blobUrl.trim() : '';
        if (localBlob) return localBlob;
        const c = typeof n.content === 'string' ? n.content.trim() : '';
        if (c) return c;
        const u = st?.imageUrl;
        return typeof u === 'string' && u.trim() ? u.trim() : null;
    }
    if (n.type === 'gen-image') {
        if (isGlobalOssUploadEnabled()) {
            const oss = getGenNodeOssOriginalUrl(n);
            if (oss) return oss;
        }
        const out = getGenImageVideoOutputUrlAndAssetId(n);
        if (!out?.url?.trim()) return null;
        const url = out.url.trim();
        if (isGlobalOssUploadEnabled() && isOssPublicHttpUrl(url)) {
            return ossImagesPathFromUrl(url);
        }
        return url;
    }
    return null;
}

/** 分镜拾取：画布展示用缩略图（OSS 须用节点 _ossThumbnailUrl，不能从 images/ 路径推导） */
export function getStoryboardCanvasPickImageDisplayUrl(n: CanvasNode): string | null {
    if (n.type === 'input-image') {
        if (isGlobalOssUploadEnabled()) {
            const thumb = getInputImageDisplayUrl(n);
            if (thumb?.trim()) return thumb.trim();
        }
        const c = typeof n.content === 'string' ? n.content.trim() : '';
        if (c) return c;
        const u = (n.settings as Record<string, unknown> | undefined)?.imageUrl;
        return typeof u === 'string' && u.trim() ? u.trim() : null;
    }
    if (n.type === 'gen-image') {
        if (isGlobalOssUploadEnabled()) {
            const thumb = getGenNodeOssDisplayUrl(n);
            if (thumb) return thumb;
        }
        return getStoryboardCanvasPickImageUrl(n);
    }
    return null;
}

export function isValidStoryboardCanvasPickSource(n: CanvasNode): boolean {
    const url = getStoryboardCanvasPickImageUrl(n);
    if (!url) return false;
    if (isVideoUrl(url)) return false;
    if (url.startsWith('data:video') || url.startsWith('data:audio')) return false;
    return true;
}

/** 全局视角全景贴图：优先 OSS images/ 原图，避免 preview_{id} 本地缩略图覆盖 */
export function resolveGlobalPerspectivePanoramaUrl(sourceNode: CanvasNode): string | null {
    if (sourceNode.type === 'input-image') {
        const st = (sourceNode.settings || {}) as Record<string, unknown>;
        const localBlob = typeof st._blobUrl === 'string' ? st._blobUrl.trim() : '';
        if (localBlob.startsWith('blob:') || localBlob.startsWith('data:')) return localBlob;

        const repaired = repairPollutedInputImageOssRemoteUrl(sourceNode);
        if (repaired) return repaired;

        const remote = getInputImageOssRemoteUrl(sourceNode);
        if (remote && !/\/thumbnails\//i.test(remote)) {
            const norm = normalizeOssPublicHttpUrl(remote) || remote;
            if (isGlobalOssUploadEnabled() && isOssPublicHttpUrl(norm)) {
                return ossImagesPathFromUrl(norm);
            }
            return norm;
        }

        const downstream = resolveInputImageUrlForDownstream(sourceNode).trim();
        if (downstream) {
            if (isGlobalOssUploadEnabled() && isOssPublicHttpUrl(downstream)) {
                return ossImagesPathFromUrl(normalizeOssPublicHttpUrl(downstream) || downstream);
            }
            return downstream;
        }

        const content = typeof sourceNode.content === 'string' ? sourceNode.content.trim() : '';
        return content || null;
    }

    if (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video') {
        const oss = getGenNodeOssOriginalUrl(sourceNode);
        if (oss) return oss;
        const out = getGenImageVideoOutputUrlAndAssetId(sourceNode);
        return out?.url?.trim() || null;
    }

    if (sourceNode.type === 'preview') {
        const display = typeof sourceNode.content === 'string' ? sourceNode.content.trim() : '';
        const oss = pickPreviewOssRemoteUrl(sourceNode, 0, display);
        if (oss) return oss;
        return display || null;
    }

    const oss = getCanvasNodeOssOriginalUrl(sourceNode);
    if (oss) return oss;
    return getCompactRefCanvasPickPrimaryUrl(sourceNode);
}
