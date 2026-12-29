/** Seedance 2.5 - Fal（Comfly /fal → bytedance/seedance-2.5/*） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';
import { SEEDANCE25_MEDIA_LIMITS, assertSeedance25WorkflowInputs } from './seedance25Workflow';

export const SEEDANCE_25_FAL_MODEL_ID = 'seedance-2.5-fal';
/** 草稿：文生/参考生带 draft=true（固定 480p），再用 draft_id 完成到 1080p */
export const SEEDANCE_25_FAL_DRAFT_MODEL_ID = 'seedance-2.5-fal-draft';

export const SEEDANCE_25_FAL_T2V_PATH = 'bytedance/seedance-2.5/text-to-video';
export const SEEDANCE_25_FAL_R2V_PATH = 'bytedance/seedance-2.5/reference-to-video';
export const SEEDANCE_25_FAL_DRAFT_COMPLETE_PATH = 'bytedance/seedance-2.5/draft/complete';

export const SEEDANCE_25_FAL_DRAFT_ID_KEY = 'seedance25FalDraftId';

export const SEEDANCE_25_FAL_MAX_IMAGE_URLS = SEEDANCE25_MEDIA_LIMITS.images;
export const SEEDANCE_25_FAL_MAX_VIDEO_URLS = SEEDANCE25_MEDIA_LIMITS.videos;
export const SEEDANCE_25_FAL_MAX_AUDIO_URLS = SEEDANCE25_MEDIA_LIMITS.audios;
export const SEEDANCE_25_FAL_MAX_TOTAL_FILES = SEEDANCE25_MEDIA_LIMITS.total;

export const SEEDANCE_25_FAL_DURATIONS: string[] = [
    '自适应',
    ...Array.from({ length: 27 }, (_, i) => `${i + 4}s`),
];

export const SEEDANCE_25_FAL_RATIOS = ['Auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;
export const SEEDANCE_25_FAL_RESOLUTIONS = ['480p', '720p', '1080p'] as const;
/** 草稿模型：480p 发送草稿，1080p 用 draft_id 完成 */
export const SEEDANCE_25_FAL_DRAFT_RESOLUTIONS = ['480p', '1080p'] as const;
export const SEEDANCE_25_FAL_BITRATE_MODES = ['standard', 'high'] as const;

export const SEEDANCE_25_FAL_BITRATE_KEY = 'seedanceBitrateMode';

export type Seedance25FalMode = 't2v' | 'r2v';
export type Seedance25FalTask = 'auto' | 'reference' | 'editing' | 'extension';
export type Seedance25FalRefType = 'image' | 'video' | 'audio';
export type Seedance25FalResolution = '480p' | '720p' | '1080p';
export type Seedance25FalBitrateMode = 'standard' | 'high';
export type Seedance25FalDuration = 'auto' | `${number}`;

const CONCRETE_ASPECT_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;

export function isSeedance25FalDraftModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SEEDANCE_25_FAL_DRAFT_MODEL_ID;
}

export function isSeedance25FalModel(modelId: string | undefined | null): boolean {
    const id = String(modelId || '').trim();
    return id === SEEDANCE_25_FAL_MODEL_ID || id === SEEDANCE_25_FAL_DRAFT_MODEL_ID;
}

export function resolveSeedance25FalBitrateMode(
    settings: Record<string, unknown> | undefined | null,
): Seedance25FalBitrateMode {
    const raw = String(settings?.[SEEDANCE_25_FAL_BITRATE_KEY] ?? 'standard')
        .trim()
        .toLowerCase();
    return raw === 'high' ? 'high' : 'standard';
}

export function normalizeSeedance25FalNodeSettings(
    settings: Record<string, unknown>,
    options?: { draft?: boolean },
): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (
        !ratio ||
        ratio === 'Auto' ||
        ratio.toLowerCase() === 'auto' ||
        ratio === 'adaptive' ||
        ratio === '自适应'
    ) {
        settings.ratio = 'Auto';
    } else if (!(CONCRETE_ASPECT_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    const res = String(settings.resolution || (options?.draft ? '480p' : '720p'))
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '');
    if (options?.draft) {
        settings.resolution = res === '1080p' || res === '1080' ? '1080p' : '480p';
    } else if (res === '480p' || res === '480') settings.resolution = '480p';
    else if (res === '1080p' || res === '1080') settings.resolution = '1080p';
    else settings.resolution = '720p';
    const durRaw = String(settings.duration || '8s').trim();
    if (durRaw === '自适应' || durRaw === '-1' || durRaw.toLowerCase() === 'auto') {
        settings.duration = '自适应';
    } else {
        const sec = parseInt(durRaw.replace(/\D/g, ''), 10);
        if (!Number.isFinite(sec) || sec < 4 || sec > 30) settings.duration = '8s';
        else settings.duration = `${sec}s`;
    }
    if (settings.seedanceGenerateAudio == null) settings.seedanceGenerateAudio = true;
    const bitrate = resolveSeedance25FalBitrateMode(settings);
    settings[SEEDANCE_25_FAL_BITRATE_KEY] = bitrate;
}

export function resolveSeedance25FalMode(params: {
    imageCount: number;
    videoCount: number;
    audioCount: number;
}): Seedance25FalMode {
    return params.imageCount + params.videoCount + params.audioCount > 0 ? 'r2v' : 't2v';
}

export function apiPathForSeedance25Fal(mode: Seedance25FalMode): string {
    return mode === 'r2v' ? SEEDANCE_25_FAL_R2V_PATH : SEEDANCE_25_FAL_T2V_PATH;
}

/** UI 时长 → Fal duration 字符串；自适应 / Auto → auto */
export function resolveSeedance25FalDuration(durationUi: string | undefined): Seedance25FalDuration {
    const raw = String(durationUi ?? '8s').trim();
    if (!raw || raw === '自适应' || raw === '-1' || raw.toLowerCase() === 'auto') return 'auto';
    const m = raw.match(/^(\d+)\s*s?$/i);
    if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n >= 4 && n <= 30) return String(n) as Seedance25FalDuration;
    }
    return '8';
}

/** UI 分辨率 → Fal 480p / 720p / 1080p */
export function resolveSeedance25FalResolution(res?: string): Seedance25FalResolution {
    const r = String(res || '720p').trim().toLowerCase().replace(/\s+/g, '');
    if (r === '480p' || r === '480') return '480p';
    if (r === '1080p' || r === '1080') return '1080p';
    return '720p';
}

/** UI 比例 → Fal aspect_ratio（Auto → auto） */
export function resolveSeedance25FalAspectRatio(ratio: string | undefined): string {
    const raw = String(ratio ?? 'Auto').trim();
    if (!raw || raw === 'Auto' || raw.toLowerCase() === 'auto' || raw === 'adaptive' || raw === '自适应') {
        return 'auto';
    }
    if ((CONCRETE_ASPECT_RATIOS as readonly string[]).includes(raw as (typeof CONCRETE_ASPECT_RATIOS)[number])) {
        return raw;
    }
    return 'auto';
}

function falReferenceLabel(type: Seedance25FalRefType, zeroBased: number): string {
    const n = zeroBased + 1;
    if (type === 'video') return `@Video${n}`;
    if (type === 'audio') return `@Audio${n}`;
    return `@Image${n}`;
}

/**
 * 画布 @1 / @图片1 / @视频2 / 图片1 → Fal「@Image1 / @Video1 / @Audio1」。
 * @N 使用参考条槽位；带类型的标签使用该类型内的序号。
 */
export function convertSeedance25FalPromptTags(
    prompt: string,
    strip: Array<{ type: Seedance25FalRefType }>,
): string {
    const imageIndexBySlot: number[] = [];
    const videoIndexBySlot: number[] = [];
    const audioIndexBySlot: number[] = [];
    let imgN = 0;
    let vidN = 0;
    let audN = 0;
    for (let i = 0; i < strip.length; i++) {
        if (strip[i].type === 'video') {
            videoIndexBySlot[i] = vidN;
            vidN += 1;
        } else if (strip[i].type === 'audio') {
            audioIndexBySlot[i] = audN;
            audN += 1;
        } else {
            imageIndexBySlot[i] = imgN;
            imgN += 1;
        }
    }

    const fromSlot = (full: string, numStr: string): string => {
        const slot = parseInt(numStr, 10);
        if (!Number.isFinite(slot) || slot < 1) return full;
        const kind = full.match(/^@?(图片|视频|音频|image|video|audio)\d+$/i)?.[1];
        if (kind) {
            const type = /视频|video/i.test(kind) ? 'video' : /音频|audio/i.test(kind) ? 'audio' : 'image';
            return !strip.length || strip.filter(ref => ref.type === type).length >= slot
                ? falReferenceLabel(type, slot - 1) : full;
        }
        const idx = slot - 1;
        if (strip.length === 0) {
            const zero = Math.max(0, slot - 1);
            if (/视频|video/i.test(full)) return falReferenceLabel('video', zero);
            if (/音频|audio/i.test(full)) return falReferenceLabel('audio', zero);
            return falReferenceLabel('image', zero);
        }
        if (idx >= strip.length) return full;
        const type = strip[idx].type;
        const zero =
            type === 'video'
                ? videoIndexBySlot[idx]
                : type === 'audio'
                  ? audioIndexBySlot[idx]
                  : imageIndexBySlot[idx];
        return falReferenceLabel(type, zero);
    };

    return String(prompt || '')
        .replace(/@(?:图片|视频|音频|img|image|video|audio)?(\d+)/gi, fromSlot)
        .replace(/(?:图片|视频|音频)(\d+)/g, fromSlot);
}

export function buildSeedance25FalDefaultReferencePrompt(
    imageCount: number,
    videoCount: number,
    audioCount: number,
): string {
    const tags: string[] = [];
    for (let i = 0; i < imageCount; i++) tags.push(`@Image${i + 1}`);
    for (let i = 0; i < videoCount; i++) tags.push(`@Video${i + 1}`);
    for (let i = 0; i < audioCount; i++) tags.push(`@Audio${i + 1}`);
    return tags.length > 0 ? `${tags.join(' ')} ` : '';
}

export function seedance25FalPromptHasReferenceLabels(prompt: string): boolean {
    return /@(?:Image|Video|Audio)\d+\b/i.test(String(prompt || ''));
}

export type Seedance25FalMaterial = {
    type?: string;
    url?: string;
    assetUrl?: string;
    _cacheAssetId?: string;
};

export function collectSeedance25FalMaterials(
    materials: Seedance25FalMaterial[] | undefined | null,
): {
    images: string[];
    videos: string[];
    audios: string[];
    strip: Array<{ type: Seedance25FalRefType; url: string; assetId?: string }>;
} {
    const strip: Array<{ type: Seedance25FalRefType; url: string; assetId?: string }> = [];
    const images: string[] = [];
    const videos: string[] = [];
    const audios: string[] = [];
    for (const raw of Array.isArray(materials) ? materials : []) {
        const typeRaw = String(raw?.type || 'image').toLowerCase();
        const type: Seedance25FalRefType =
            typeRaw === 'video' ? 'video' : typeRaw === 'audio' ? 'audio' : 'image';
        const url = String(raw?.assetUrl || raw?.url || '').trim();
        if (!url) continue;
        const item = { type, url, assetId: raw?._cacheAssetId };
        strip.push(item);
        if (type === 'video') videos.push(url);
        else if (type === 'audio') audios.push(url);
        else images.push(url);
    }
    assertSeedance25WorkflowInputs('reference', { images: images.length, videos: videos.length, audios: audios.length });
    return { images, videos, audios, strip };
}

/** 1080p 完成请求才走 draft/complete；480p 仍走文生/参考生并带 draft=true */
export function isSeedance25FalDraftCompleteResolution(resolutionUi: string | undefined): boolean {
    return resolveSeedance25FalResolution(resolutionUi) === '1080p';
}

export function readSeedance25FalDraftId(
    settings: Record<string, unknown> | undefined | null,
): string {
    return String(settings?.[SEEDANCE_25_FAL_DRAFT_ID_KEY] || '').trim();
}

export function pickSeedance25FalDraftId(obj: Record<string, unknown> | null | undefined): string {
    if (!obj || typeof obj !== 'object') return '';
    const direct = obj.draft_id;
    if (typeof direct === 'string' && direct.trim() && direct.trim() !== 'null') return direct.trim();
    if (obj.output && typeof obj.output === 'object' && !Array.isArray(obj.output)) {
        const nested = pickSeedance25FalDraftId(obj.output as Record<string, unknown>);
        if (nested) return nested;
    }
    if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
        return pickSeedance25FalDraftId(obj.data as Record<string, unknown>);
    }
    return '';
}

export async function resolveSeedance25FalImageUrls(refImages: string[]): Promise<string[]> {
    return resolveGptImage2FalImageUrls(refImages);
}

export async function resolveSeedance25FalMediaUrls(
    urls: string[],
    opts: {
        apiKey: string;
        baseUrl: string;
        mediaType: 'video' | 'audio';
        assetIdByUrl?: Map<string, string | undefined>;
    },
): Promise<string[]> {
    if (urls.length === 0) return [];
    const { resolveFalMediaUrl } = await import('./agentAliyunOssMedia');
    const out: string[] = [];
    for (const raw of urls) {
        const url = String(raw || '').trim();
        if (!url) continue;
        const hosted = await resolveFalMediaUrl(url, {
            apiKey: opts.apiKey,
            baseUrl: opts.baseUrl,
            assetId: opts.assetIdByUrl?.get(url),
            mediaType: opts.mediaType,
        });
        if (hosted) out.push(hosted);
    }
    return out;
}
