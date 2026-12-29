import { isKlingV26Model, isKlingV3Model } from '../../config/api.constants';
import type { CanvasNode } from '../../types';
import { getGenNodeOssOriginalUrl } from '../../utils/globalOssMaterial';
import {
    classifyIdV2vConnectedSource,
    isIdV2vPlayableVideoUrl,
    isIdV2vPosterOrImageUrl,
    pickIdV2vImageUrl,
    pickIdV2vPlayableVideoUrl,
    pickIdV2vVideoPreviewUrl,
} from '../../utils/idV2vFal';

export const KLING_MOTION_MISSING_PROMPT_ERROR = '缺少提示词';
export const KLING_MOTION_MISSING_IMAGE_ERROR = '缺少参考图';
export const KLING_MOTION_MISSING_VIDEO_ERROR = '缺少参考视频';

export const KLING_MOTION_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const KLING_MOTION_VIDEO_MAX_BYTES = 20 * 1024 * 1024;

export type KlingMotionConnNode = {
    id: string;
    type?: string;
    previewType?: string;
    content?: unknown;
    videoPosterUrl?: unknown;
    settings?: Record<string, unknown>;
};

export type KlingMotionConnectedMedia = {
    imageUrl: string;
    videoUrl: string;
    videoPreviewUrl: string;
};

export type KlingMotionConn = { from: string; to: string };

export function isKlingOfficialMotionControlModel(modelId: string | undefined): boolean {
    return isKlingV26Model(modelId) || isKlingV3Model(modelId);
}

/** 官方 Comfly `/kling/v1/videos/motion-control`。不写节点、不走 generate()。 */
export function planKlingOfficialMotionControlRequest(baseUrl: string): { endpoint: string } {
    return { endpoint: `${baseUrl}/kling/v1/videos/motion-control` };
}

export function isKlingMotionLikelyVideoContent(v: string): boolean {
    if (!v) return false;
    const s = v.toLowerCase();
    if (s.startsWith('data:video')) return true;
    if (/\.(mp4|webm|mov|m4v|ogg)(\?|$)/i.test(s)) return true;
    if (s.includes('force_video_display=true')) return true;
    // 兜底：包含 video 且不是 preview
    return s.includes('video') && !s.includes('preview');
}

export function isKlingMotionLikelyImageContent(v: string): boolean {
    if (!v) return false;
    const s = v.toLowerCase();
    if (s.startsWith('data:image')) return true;
    if (/\.(png|jpe?g|webp|gif|bmp)(\?|$)/i.test(s)) return true;
    return true; // 兜底：只要不是明显视频，就当作图片
}

export function collectKlingMotionConnectedMedia(
    nodes: KlingMotionConnNode[] | undefined,
    connections: KlingMotionConn[] | undefined,
    targetNodeId: string,
): KlingMotionConnectedMedia {
    const empty: KlingMotionConnectedMedia = { imageUrl: '', videoUrl: '', videoPreviewUrl: '' };
    if (!nodes || !connections) return empty;
    const incoming = connections.filter((c) => c.to === targetNodeId);
    let imageUrl = '';
    let videoUrl = '';
    let videoPreviewUrl = '';
    for (const c of incoming) {
        const fromNode = nodes.find((n) => n.id === c.from);
        if (!fromNode) continue;
        const kind = classifyIdV2vConnectedSource(fromNode);
        if (kind === 'image' && !imageUrl) {
            imageUrl = pickIdV2vImageUrl(fromNode);
            continue;
        }
        if (kind === 'video' && !videoUrl) {
            // OSS 开着时优先原片 videos/，不要把封面图当动作视频
            videoUrl =
                String(getGenNodeOssOriginalUrl(fromNode as CanvasNode) || '').trim() ||
                pickIdV2vPlayableVideoUrl(fromNode);
            const content = String(fromNode.content || '').trim();
            if (!videoUrl && content.startsWith('blob:')) videoUrl = content;
            if (!videoUrl && content && !isIdV2vPosterOrImageUrl(content)) videoUrl = content;
            videoPreviewUrl = pickIdV2vVideoPreviewUrl(fromNode) || videoUrl;
        }
    }
    return { imageUrl, videoUrl, videoPreviewUrl };
}

export function pickKlingMotionConnectedImageUrl(
    nodes: KlingMotionConnNode[] | undefined,
    connections: KlingMotionConn[] | undefined,
    targetNodeId: string,
): string | undefined {
    return collectKlingMotionConnectedMedia(nodes, connections, targetNodeId).imageUrl || undefined;
}

export function pickKlingMotionConnectedVideoUrl(
    nodes: KlingMotionConnNode[] | undefined,
    connections: KlingMotionConn[] | undefined,
    targetNodeId: string,
): string | undefined {
    return collectKlingMotionConnectedMedia(nodes, connections, targetNodeId).videoUrl || undefined;
}

export function isKlingMotionPlayableVideoUrl(url: string | undefined | null): boolean {
    return isIdV2vPlayableVideoUrl(url);
}

export function resolveKlingMotionImageSource(params: {
    settingsUrl?: string;
    refImage?: string;
    connectedUrl?: string;
}): string | undefined {
    return params.settingsUrl || params.refImage || params.connectedUrl;
}

export function resolveKlingMotionVideoSource(params: {
    settingsUrl?: string;
    connectedUrl?: string;
}): string | undefined {
    return params.settingsUrl || params.connectedUrl;
}

export function getKlingMotionBaseOrigin(baseUrl: string): string {
    try {
        return new URL(baseUrl).origin;
    } catch {
        return baseUrl;
    }
}

export function shouldReuseKlingMotionHttpUrl(url: string, baseOrigin: string): boolean {
    const trimmed = String(url || '').trim();
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return false;
    try {
        return new URL(trimmed).origin === baseOrigin;
    } catch {
        return false;
    }
}

export function isKlingMotionDirectVideoUrl(u: string): boolean {
    const path = u.split('?')[0].toLowerCase();
    const normalized = path.endsWith('/') ? path.slice(0, -1) : path;
    return /\.(mp4|webm|mov|m4v|ogg)$/.test(normalized);
}

/**
 * 关键：motion-control 的 video_url 应尽量使用可直接播放/下载的媒体链接（通常是 mp4）。
 * 不要无论 image/video 都强制改成 `/content`。
 */
export function resolveKlingMotionUploadedFileUrl(params: {
    data: Record<string, unknown> | null | undefined;
    fileKind: 'image' | 'video';
    baseUrl: string;
}): string {
    const data = params.data;
    const nested = data?.data && typeof data.data === 'object'
        ? (data.data as Record<string, unknown>)
        : null;
    const pick = (...vals: unknown[]) =>
        vals.find((x) => typeof x === 'string' && String(x).trim()) as string | undefined;
    let uploadedUrl = pick(
        data?.url,
        data?.file_url,
        data?.download_url,
        nested?.url,
        nested?.file_url,
        nested?.download_url,
    );
    const fileId = data?.id;
    if (params.fileKind === 'image') {
        if (!uploadedUrl && fileId) uploadedUrl = `${params.baseUrl}/v1/files/${fileId}/content`;
    } else if (!uploadedUrl || !isKlingMotionDirectVideoUrl(uploadedUrl)) {
        if (fileId) uploadedUrl = `${params.baseUrl}/v1/files/${fileId}/content`;
    }
    if (!uploadedUrl) return '';
    const final = String(uploadedUrl).trim();
    if (final.startsWith('/')) return `${params.baseUrl}${final}`;
    return final;
}

export function guessKlingMotionUploadExt(mime: string | undefined, fileKind: 'image' | 'video'): string {
    const lower = String(mime || '').toLowerCase();
    if (lower.includes('mp4')) return '.mp4';
    if (lower.includes('webm')) return '.webm';
    if (lower.includes('mov')) return '.mov';
    if (lower.includes('ogg')) return '.ogg';
    if (lower.includes('jpeg') || lower.includes('jpg')) return '.jpg';
    if (lower.includes('png')) return '.png';
    if (lower.includes('webp')) return '.webp';
    return fileKind === 'video' ? '.mp4' : '.png';
}

export function klingMotionMaxBytes(fileKind: 'image' | 'video'): number {
    return fileKind === 'video' ? KLING_MOTION_VIDEO_MAX_BYTES : KLING_MOTION_IMAGE_MAX_BYTES;
}

export function klingMotionFileTooLargeError(fileKind: 'image' | 'video'): string {
    const maxSize = klingMotionMaxBytes(fileKind);
    return `[MotionControl] ${fileKind} 文件过大（>${Math.round(maxSize / 1024 / 1024)}MB），请先用节点上传面板或裁剪/压缩后再生成`;
}

export function shouldOfferKlingMotionVideoUrlFallback(e: unknown): boolean {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('文件过大') || msg.includes('过大')) return false;
    return true;
}

export function isKlingMotionPureBase64(s: string): boolean {
    if (!s) return false;
    if (s.length < 50) return false;
    return /^[A-Za-z0-9+/]+={0,2}$/.test(s);
}

export function resolveKlingOfficialMotionMode(raw?: string): 'std' | 'pro' | '4k' {
    return raw === 'pro' || raw === '4k' ? raw : 'std';
}

export function isKlingMotionPublicHttpUrl(url: string): boolean {
    return url.startsWith('http://') || url.startsWith('https://');
}

/** 对齐中转站校验：必须带 mode（std/pro/4k）。不接收画布 setter。 */
export function buildKlingOfficialMotionControlPayload(params: {
    modelName: string;
    prompt: string;
    imageBase64: string;
    videoUrl: string;
    characterOrientation?: 'image' | 'video';
    mode?: 'std' | 'pro' | '4k';
    keepOriginalSound?: 'yes' | 'no';
    watermarkEnabled?: boolean;
}): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        model_name: params.modelName,
        prompt: params.prompt,
        image_url: params.imageBase64,
        video_url: params.videoUrl,
        character_orientation: params.characterOrientation || 'image',
        mode: params.mode || 'std',
        keep_original_sound: params.keepOriginalSound || 'yes',
    };
    if (params.watermarkEnabled) {
        payload.watermark_info = { enabled: true };
    }
    return payload;
}
