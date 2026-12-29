/** Seedance 2.0 Flash - Fal（Comfly /fal → bytedance/seedance-2.0/fast/*） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const SEEDANCE_20_FAST_FAL_MODEL_ID = 'seedance-2.0-fast-fal';

export const SEEDANCE_20_FAST_FAL_T2V_PATH = 'bytedance/seedance-2.0/fast/text-to-video';
export const SEEDANCE_20_FAST_FAL_I2V_PATH = 'bytedance/seedance-2.0/fast/image-to-video';
export const SEEDANCE_20_FAST_FAL_R2V_PATH = 'bytedance/seedance-2.0/fast/reference-to-video';

/** Fal Fast 全能参考：最多 9 图 / 3 视频 / 3 音频，合计 12 */
export const SEEDANCE_20_FAST_FAL_MAX_IMAGE_URLS = 9;
export const SEEDANCE_20_FAST_FAL_MAX_VIDEO_URLS = 3;
export const SEEDANCE_20_FAST_FAL_MAX_AUDIO_URLS = 3;
export const SEEDANCE_20_FAST_FAL_MAX_TOTAL_FILES = 12;

export const SEEDANCE_20_FAST_FAL_DURATIONS: string[] = [
    '自适应',
    ...Array.from({ length: 12 }, (_, i) => `${i + 4}s`),
];

export const SEEDANCE_20_FAST_FAL_RATIOS = ['Auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;
export const SEEDANCE_20_FAST_FAL_RESOLUTIONS = ['480p', '720p'] as const;
export const SEEDANCE_20_FAST_FAL_BITRATE_MODES = ['standard', 'high'] as const;

export const SEEDANCE_20_FAST_FAL_BITRATE_KEY = 'seedanceBitrateMode';

export type Seedance20FastFalMode = 't2v' | 'i2v' | 'r2v';
export type Seedance20FastFalRefType = 'image' | 'video' | 'audio';
export type Seedance20FastFalResolution = '480p' | '720p';
export type Seedance20FastFalBitrateMode = 'standard' | 'high';
export type Seedance20FastFalDuration = 'auto' | `${number}`;

const CONCRETE_ASPECT_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;

export function isSeedance20FastFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SEEDANCE_20_FAST_FAL_MODEL_ID;
}

export function resolveSeedance20FastFalBitrateMode(
    settings: Record<string, unknown> | undefined | null,
): Seedance20FastFalBitrateMode {
    const raw = String(settings?.[SEEDANCE_20_FAST_FAL_BITRATE_KEY] ?? 'standard')
        .trim()
        .toLowerCase();
    return raw === 'high' ? 'high' : 'standard';
}

export function normalizeSeedance20FastFalNodeSettings(settings: Record<string, unknown>): void {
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
    const res = String(settings.resolution || '720p').trim().toLowerCase().replace(/\s+/g, '');
    if (res === '480p' || res === '480') settings.resolution = '480p';
    else settings.resolution = '720p';
    const durRaw = String(settings.duration || '自适应').trim();
    if (durRaw === '自适应' || durRaw === '-1' || durRaw.toLowerCase() === 'auto') {
        settings.duration = '自适应';
    } else {
        const sec = parseInt(durRaw.replace(/\D/g, ''), 10);
        if (!Number.isFinite(sec) || sec < 4 || sec > 15) settings.duration = '自适应';
        else settings.duration = `${sec}s`;
    }
    if (settings.seedanceGenerateAudio == null) settings.seedanceGenerateAudio = true;
    settings[SEEDANCE_20_FAST_FAL_BITRATE_KEY] = resolveSeedance20FastFalBitrateMode(settings);
}

export function resolveSeedance20FastFalMode(params: {
    framesMode: boolean;
    hasStart: boolean;
    imageCount: number;
    videoCount: number;
    audioCount: number;
}): Seedance20FastFalMode {
    if (params.framesMode) return 'i2v';
    if (params.imageCount + params.videoCount + params.audioCount > 0) return 'r2v';
    return 't2v';
}

export function apiPathForSeedance20FastFal(mode: Seedance20FastFalMode): string {
    if (mode === 'i2v') return SEEDANCE_20_FAST_FAL_I2V_PATH;
    if (mode === 'r2v') return SEEDANCE_20_FAST_FAL_R2V_PATH;
    return SEEDANCE_20_FAST_FAL_T2V_PATH;
}

/** UI 时长 → Fal duration 字符串；自适应 / Auto → auto */
export function resolveSeedance20FastFalDuration(durationUi: string | undefined): Seedance20FastFalDuration {
    const raw = String(durationUi ?? '自适应').trim();
    if (!raw || raw === '自适应' || raw === '-1' || raw.toLowerCase() === 'auto') return 'auto';
    const m = raw.match(/^(\d+)\s*s?$/i);
    if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n >= 4 && n <= 15) return String(n) as Seedance20FastFalDuration;
    }
    return 'auto';
}

/** UI 分辨率 → Fal 480p / 720p */
export function resolveSeedance20FastFalResolution(res?: string): Seedance20FastFalResolution {
    const r = String(res || '720p').trim().toLowerCase().replace(/\s+/g, '');
    if (r === '480p' || r === '480') return '480p';
    return '720p';
}

/** UI 比例 → Fal aspect_ratio（Auto → auto） */
export function resolveSeedance20FastFalAspectRatio(ratio: string | undefined): string {
    const raw = String(ratio ?? 'Auto').trim();
    if (!raw || raw === 'Auto' || raw.toLowerCase() === 'auto' || raw === 'adaptive' || raw === '自适应') {
        return 'auto';
    }
    if ((CONCRETE_ASPECT_RATIOS as readonly string[]).includes(raw as (typeof CONCRETE_ASPECT_RATIOS)[number])) {
        return raw;
    }
    return 'auto';
}

function falReferenceLabel(type: Seedance20FastFalRefType, zeroBased: number): string {
    const n = zeroBased + 1;
    if (type === 'video') return `@Video${n}`;
    if (type === 'audio') return `@Audio${n}`;
    return `@Image${n}`;
}

/**
 * 画布 @1 / @图片1 / @视频2 / 图片1 → Fal「@Image1 / @Video1 / @Audio1」。
 * @N 使用参考条槽位；带类型的标签使用该类型内的序号。
 */
export function convertSeedance20FastFalPromptTags(
    prompt: string,
    strip: Array<{ type: Seedance20FastFalRefType }>,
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

export function buildSeedance20FastFalDefaultReferencePrompt(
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

export function seedance20FastFalPromptHasReferenceLabels(prompt: string): boolean {
    return /@(?:Image|Video|Audio)\d+\b/i.test(String(prompt || ''));
}

export type Seedance20FastFalMaterial = {
    type?: string;
    url?: string;
    assetUrl?: string;
    _cacheAssetId?: string;
};

export function collectSeedance20FastFalMaterials(
    materials: Seedance20FastFalMaterial[] | undefined | null,
): {
    images: string[];
    videos: string[];
    audios: string[];
    strip: Array<{ type: Seedance20FastFalRefType; url: string; assetId?: string }>;
} {
    const strip: Array<{ type: Seedance20FastFalRefType; url: string; assetId?: string }> = [];
    const images: string[] = [];
    const videos: string[] = [];
    const audios: string[] = [];
    for (const raw of Array.isArray(materials) ? materials : []) {
        const typeRaw = String(raw?.type || 'image').toLowerCase();
        const type: Seedance20FastFalRefType =
            typeRaw === 'video' ? 'video' : typeRaw === 'audio' ? 'audio' : 'image';
        const url = String(raw?.assetUrl || raw?.url || '').trim();
        if (!url) continue;
        if (type === 'image' && images.length >= SEEDANCE_20_FAST_FAL_MAX_IMAGE_URLS) continue;
        if (type === 'video' && videos.length >= SEEDANCE_20_FAST_FAL_MAX_VIDEO_URLS) continue;
        if (type === 'audio' && audios.length >= SEEDANCE_20_FAST_FAL_MAX_AUDIO_URLS) continue;
        if (images.length + videos.length + audios.length >= SEEDANCE_20_FAST_FAL_MAX_TOTAL_FILES) break;
        const item = { type, url, assetId: raw?._cacheAssetId };
        strip.push(item);
        if (type === 'video') videos.push(url);
        else if (type === 'audio') audios.push(url);
        else images.push(url);
    }
    return { images, videos, audios, strip };
}

export async function resolveSeedance20FastFalImageUrls(refImages: string[]): Promise<string[]> {
    return resolveGptImage2FalImageUrls(refImages);
}

export async function resolveSeedance20FastFalMediaUrls(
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
