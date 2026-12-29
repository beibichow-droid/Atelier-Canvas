import { isSeedanceSdolsUnifiedModel, isSeedance25SdolsModel, isSeedance26SdolsModel, isSeedance25ArkOfficialModel } from '../../config/api.constants';
import { stripSeedancePromptReferenceTags } from '../../utils/referenceStripAtTag';

export function normalizeVideoUrlKey(url: string): string {
    const trimmed = String(url || '').trim();
    if (!trimmed) return '';
    return trimmed.split(/[?#]/)[0] || trimmed;
}

export type SeedanceRefVideoDurationSource = {
    url: string;
    label?: string;
    knownDurationSec?: number;
    width?: number;
    height?: number;
    fileSize?: number;
    fps?: number;
    mimeType?: string;
};

export type SeedanceRefAudioSource = {
    url: string;
    label?: string;
    knownDurationSec?: number;
    fileSize?: number;
    mimeType?: string;
};

export async function assertSeedance25ReferenceAudioLimits(
    sources: SeedanceRefAudioSource[],
): Promise<void> {
    let totalSec = 0;
    for (const src of sources || []) {
        const url = String(src?.url || '').trim();
        const pathPart = url.split(/[?#]/)[0].toLowerCase();
        const mime = String(src?.mimeType || '').toLowerCase();
        const hasExt = /\.[a-z0-9]{2,5}$/.test(pathPart);
        const okExt = /\.(mp3|wav)$/.test(pathPart);
        const okMime = /audio\/(mpeg|mp3|wav|x-wav|wave)/.test(mime);
        if ((mime && !okMime) || (hasExt && !okExt && !mime)) {
            throw new Error('参考音频仅支持 MP3 或 WAV 格式');
        }
        if (typeof src?.fileSize === 'number' && src.fileSize > 15 * 1024 * 1024) {
            throw new Error('参考音频文件大小不能超过 15 MB');
        }
        const dur = Number(src?.knownDurationSec);
        if (Number.isFinite(dur) && dur > 0) {
            if (dur < 2 || dur > 30) {
                throw new Error('参考音频时长需在 2–30 秒内');
            }
            totalSec += dur;
        }
    }
    if (totalSec > 30) {
        throw new Error('参考音频总时长不能超过 30 秒');
    }
}

export async function assertSeedanceReferenceVideoDurationLimits(params: {
    variant: '2.0' | '2.5';
    mode?: string;
    sources: SeedanceRefVideoDurationSource[];
    resolvedUrls?: string[];
    brandLabel?: string;
    maxTotalDurationSec?: number;
    minPixels?: number;
}): Promise<void> {
    const { variant, mode, sources = [], brandLabel, maxTotalDurationSec, minPixels } = params;
    const prefix = brandLabel ? `${brandLabel} ` : '';
    const minSec = variant === '2.5' && mode === 'edit' ? 4 : 2;
    const maxSingleSec = variant === '2.5' ? (mode === 'edit' ? 30 : 15) : 15;
    const maxTotalSec = maxTotalDurationSec ?? (variant === '2.5' ? 30 : 15);
    const seen = new Set<string>();
    let totalSec = 0;

    for (const src of sources) {
        const key = normalizeVideoUrlKey(src?.url || '');
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);

        const mime = String(src?.mimeType || '').toLowerCase();
        const pathPart = String(src?.url || '').split(/[?#]/)[0].toLowerCase();
        if (mime && !/video\/(mp4|quicktime)/.test(mime)) {
            throw new Error(`${prefix}仅支持 MP4 或 MOV 格式`);
        }
        if (!mime && /\.(webm|avi|mkv|flv|wmv)$/.test(pathPart)) {
            throw new Error(`${prefix}仅支持 MP4 或 MOV 格式`);
        }

        const w = Number(src?.width);
        const h = Number(src?.height);
        if (minPixels && Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 && w * h < minPixels) {
            throw new Error(`${prefix}参考视频总像素低于最小要求`);
        }

        const dur = Number(src?.knownDurationSec);
        if (Number.isFinite(dur) && dur > 0) {
            if (dur < minSec || dur > maxSingleSec) {
                throw new Error(`${prefix}参考视频时长需在 ${minSec}-${maxSingleSec} 秒内`);
            }
            totalSec += dur;
        }
    }
    if (totalSec > maxTotalSec) {
        throw new Error(`${prefix}参考视频总时长不能超过 ${maxTotalSec} 秒`);
    }
}

export const SEEDANCE_SDOLS_MAX_INLINE_IMAGE_BYTES = 28 * 1024 * 1024;

export type SeedanceMaterialLike = {
    type: 'image' | 'video' | 'audio';
    url: string;
    assetUrl?: string;
};

export type SeedanceFrameContentPlan =
    | { kind: 'none' }
    | { kind: 'first-last'; startUrl: string; endUrl: string }
    | { kind: 'first-only'; imgUrl: string; role?: 'first_frame' | 'reference_image' };

/** 本地缓存更狠：Base64 只会进 JS 堆；1536 JPEG 通常数百 KB～1MB 级 */
export function getSeedanceSdolsInlineImageProfile(useOssForApi: boolean): {
    maxBytes: number;
    maxDim: number;
    jpegQuality: number;
} {
    return {
        maxBytes: SEEDANCE_SDOLS_MAX_INLINE_IMAGE_BYTES,
        maxDim: useOssForApi ? 2048 : 1536,
        jpegQuality: useOssForApi ? 0.88 : 0.85,
    };
}

export function normalizeVolcArkImageDataUrl(dataUrl: string): string {
    const comma = dataUrl.indexOf(',');
    const head = comma >= 0 ? dataUrl.slice(0, comma) : dataUrl;
    const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
    const m = /^data:image\/([^;]+);base64$/i.exec(head);
    if (!m) return dataUrl;
    let sub = m[1].toLowerCase();
    if (sub === 'jpg' || sub === 'jpe') sub = 'jpeg';
    return `data:image/${sub};base64,${b64}`;
}

export function buildSeedanceOpeningTextContent(
    prompt: string,
    isMultiMaterial: boolean,
): { type: 'text'; text: string } {
    if (!isMultiMaterial) return { type: 'text', text: prompt };
    const arkPrompt = stripSeedancePromptReferenceTags(prompt || '');
    return { type: 'text', text: arkPrompt || prompt };
}

/** comfly sdols 中转机不认 asset://，必须用 m.url 解析像素再上传 */
export function pickSeedanceMaterialSubmitUrl(
    material: SeedanceMaterialLike,
    isSdols: boolean,
): string {
    return material.type === 'image' && isSdols
        ? material.url
        : material.type === 'image' && material.assetUrl
          ? material.assetUrl
          : material.url;
}

export function seedanceImageLooksLikeVideo(type: string, submitUrl: string): boolean {
    const lowerUrl = String(submitUrl || '').toLowerCase();
    return (
        type === 'image' &&
        (lowerUrl.startsWith('data:video/') ||
            lowerUrl.includes('.mp4') ||
            lowerUrl.includes('.mov') ||
            lowerUrl.includes('.webm') ||
            lowerUrl.includes('/doc_video/') ||
            lowerUrl.includes('/video/'))
    );
}

export function assertSdolsMaterialReadableUrl(material: SeedanceMaterialLike, isSdols: boolean): void {
    if (material.type === 'image' && isSdols && !String(material.url || '').trim()) {
        throw new Error(
            'sdols 多素材图生需要每条素材带有可读取的 url（本地/blob/公网）；仅有 Asset:// 时中转机无法代传，请重新添加图片或从本地上传。',
        );
    }
}

/**
 * 已解析 URL 后的 content 项。不写节点、不走 generate()。
 * 参考图的 sdols Base64 仍由装配层 ensure 后再传入 finalImageUrl。
 */
export function buildSeedanceMaterialContentItem(params: {
    type: 'image' | 'video' | 'audio';
    submitUrl: string;
    resolvedUrl: string;
    finalImageUrl?: string;
    isSeedance20MultiMaterial: boolean;
    seenVideoKeys: Set<string>;
}): { item: Record<string, unknown> } | { skip: true } {
    const looksVideo = seedanceImageLooksLikeVideo(params.type, params.submitUrl);
    if (params.type === 'image' && !looksVideo) {
        return {
            item: {
                type: 'image_url',
                image_url: { url: params.finalImageUrl ?? params.resolvedUrl.replace(/^Asset:\/\//, 'asset://') },
                role: 'reference_image',
            },
        };
    }
    if (params.type === 'video' || looksVideo) {
        // 参考视频仅支持公网 URL 或 asset://，不支持 data:video base64
        if (params.isSeedance20MultiMaterial && String(params.resolvedUrl || '').startsWith('data:video/')) {
            throw new Error('Seedance 2.0 参考视频不支持 Base64（data:video）。请改用公网 mp4/mov URL 或 asset:// 视频素材。');
        }
        const videoKey = normalizeVideoUrlKey(String(params.resolvedUrl || params.submitUrl || ''));
        if (videoKey && params.seenVideoKeys.has(videoKey)) return { skip: true };
        if (videoKey) params.seenVideoKeys.add(videoKey);
        return {
            item: {
                type: 'video_url',
                video_url: { url: params.resolvedUrl },
                role: 'reference_video',
            },
        };
    }
    return {
        item: {
            type: 'audio_url',
            audio_url: { url: params.resolvedUrl },
            role: 'reference_audio',
        },
    };
}

/** ComfyUI `Comfly_Doubao_Seedance2_0`：仅一张首帧/参考图时，官方多素材非 sdols 才设 role。 */
export function planSeedanceFrameContent(params: {
    isLiteT2v: boolean;
    supportsFrames: boolean;
    isFramesMode: boolean;
    startUrl?: string | null;
    endUrl?: string | null;
    hasReferenceImage: boolean;
    firstRefImage?: string;
    isSeedance20MultiMaterial: boolean;
    currentModel: string;
}): SeedanceFrameContentPlan {
    if (params.isLiteT2v) return { kind: 'none' };
    if (params.supportsFrames && params.isFramesMode && params.startUrl && params.endUrl) {
        return { kind: 'first-last', startUrl: params.startUrl, endUrl: params.endUrl };
    }
    if ((params.isFramesMode && params.startUrl) || params.hasReferenceImage) {
        const imgUrl = params.isFramesMode && params.startUrl ? params.startUrl : String(params.firstRefImage || '');
        return {
            kind: 'first-only',
            imgUrl,
            role:
                params.isFramesMode && (isSeedance25SdolsModel(params.currentModel) || isSeedance26SdolsModel(params.currentModel) || isSeedance25ArkOfficialModel(params.currentModel))
                    ? 'first_frame'
                    : isSeedance25SdolsModel(params.currentModel) || isSeedance26SdolsModel(params.currentModel) || isSeedance25ArkOfficialModel(params.currentModel)
                      ? 'reference_image'
                : params.isSeedance20MultiMaterial && !isSeedanceSdolsUnifiedModel(params.currentModel)
                    ? 'first_frame'
                    : undefined,
        };
    }
    return { kind: 'none' };
}
