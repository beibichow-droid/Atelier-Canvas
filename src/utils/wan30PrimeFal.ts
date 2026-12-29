/** Wan 3.0 Prime - Fal（Comfly /fal → alibaba/wan-3.0-prime/*） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const WAN30_PRIME_FAL_MODEL_ID = 'wan-3.0-fal';

export const WAN30_PRIME_FAL_T2V_PATH = 'alibaba/wan-3.0-prime/text-to-video';
export const WAN30_PRIME_FAL_R2V_PATH = 'alibaba/wan-3.0-prime/reference-to-video';

export const WAN30_PRIME_FAL_MAX_IMAGE_URLS = 10;
export const WAN30_PRIME_FAL_MAX_VIDEO_URLS = 5;
export const WAN30_PRIME_FAL_MAX_AUDIO_URLS = 5;

export const WAN30_PRIME_FAL_THINKING_KEY = 'enableThinking';

export type Wan30PrimeFalMode = 't2v' | 'r2v';
export type Wan30PrimeFalRefType = 'image' | 'video' | 'audio';
export type Wan30PrimeFalResolution = '480p' | '720p' | '1080p';

const CONCRETE_ASPECT_RATIOS = ['16:9', '4:3', '1:1', '3:4', '9:16'] as const;

export function isWan30PrimeFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === WAN30_PRIME_FAL_MODEL_ID;
}

export function isWan30PrimeFalThinkingEnabled(
    settings: Record<string, unknown> | undefined | null,
): boolean {
    return Boolean(settings?.[WAN30_PRIME_FAL_THINKING_KEY]);
}

export function normalizeWan30PrimeFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || '16:9').trim();
    if (
        !ratio ||
        ratio === 'Auto' ||
        ratio.toLowerCase() === 'auto' ||
        ratio === 'adaptive' ||
        ratio === '自适应'
    ) {
        settings.ratio = 'Auto';
    } else if (!(CONCRETE_ASPECT_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = '16:9';
    }
    const res = String(settings.resolution || '1080P').trim().toUpperCase().replace(/\s+/g, '');
    if (res === '480P' || res === '480') settings.resolution = '480P';
    else if (res === '720P' || res === '720') settings.resolution = '720P';
    else settings.resolution = '1080P';
    const durRaw = String(settings.duration || '5s').trim();
    if (durRaw === '自适应' || durRaw === '-1' || durRaw.toLowerCase() === 'auto') {
        settings.duration = '自适应';
    } else {
        const sec = parseInt(durRaw.replace(/\D/g, ''), 10);
        if (!Number.isFinite(sec) || sec < 2 || sec > 30) settings.duration = '5s';
        else settings.duration = `${sec}s`;
    }
    if (settings.wanAudio == null) settings.wanAudio = true;
    if (settings.promptExtend == null) settings.promptExtend = false;
    if (settings[WAN30_PRIME_FAL_THINKING_KEY] == null) {
        settings[WAN30_PRIME_FAL_THINKING_KEY] = false;
    }
}

export function resolveWan30PrimeFalMode(params: {
    imageCount: number;
    videoCount: number;
    audioCount: number;
}): Wan30PrimeFalMode {
    return params.imageCount + params.videoCount + params.audioCount > 0 ? 'r2v' : 't2v';
}

export function apiPathForWan30PrimeFal(mode: Wan30PrimeFalMode): string {
    return mode === 'r2v' ? WAN30_PRIME_FAL_R2V_PATH : WAN30_PRIME_FAL_T2V_PATH;
}

/** UI 时长 → Fal duration；自适应 / Auto → null（smart duration） */
export function resolveWan30PrimeFalDuration(durationUi: string | undefined): number | null {
    const raw = String(durationUi ?? '5s').trim();
    if (!raw || raw === '自适应' || raw === '-1' || raw.toLowerCase() === 'auto') return null;
    const m = raw.match(/^(\d+)\s*s?$/i);
    if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n >= 2 && n <= 30) return n;
    }
    return 5;
}

/** UI 分辨率 → Fal 480p / 720p / 1080p */
export function resolveWan30PrimeFalResolution(res?: string): Wan30PrimeFalResolution {
    const r = String(res || '1080P').trim().toLowerCase().replace(/\s+/g, '');
    if (r === '480p' || r === '480') return '480p';
    if (r === '720p' || r === '720') return '720p';
    return '1080p';
}

/** UI 比例 → Fal aspect_ratio（Auto → adaptive） */
export function resolveWan30PrimeFalAspectRatio(ratio: string | undefined): string {
    const raw = String(ratio ?? '16:9').trim();
    if (!raw || raw === 'Auto' || raw.toLowerCase() === 'auto' || raw === 'adaptive' || raw === '自适应') {
        return 'adaptive';
    }
    if ((CONCRETE_ASPECT_RATIOS as readonly string[]).includes(raw as (typeof CONCRETE_ASPECT_RATIOS)[number])) {
        return raw;
    }
    return '16:9';
}

function falReferenceLabel(type: Wan30PrimeFalRefType, zeroBased: number): string {
    const n = zeroBased + 1;
    if (type === 'video') return `Video ${n}`;
    if (type === 'audio') return `Audio ${n}`;
    return `Image ${n}`;
}

/**
 * 画布 @1 / @图片1 / @视频2 / 图片1 → Fal「Image 1 / Video 1 / Audio 1」。
 * 序号按参考条槽位，再按图片/视频/音频各自从 1 起编号。
 */
export function convertWan30PrimeFalPromptTags(
    prompt: string,
    strip: Array<{ type: Wan30PrimeFalRefType }>,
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
        .replace(/@(?:图片|视频|音频|img)?(\d+)/gi, fromSlot)
        .replace(/(?:图片|视频|音频)(\d+)/g, fromSlot);
}

export function buildWan30PrimeFalDefaultReferencePrompt(
    imageCount: number,
    videoCount: number,
    audioCount: number,
): string {
    const tags: string[] = [];
    for (let i = 0; i < imageCount; i++) tags.push(`Image ${i + 1}`);
    for (let i = 0; i < videoCount; i++) tags.push(`Video ${i + 1}`);
    for (let i = 0; i < audioCount; i++) tags.push(`Audio ${i + 1}`);
    return tags.length > 0 ? `${tags.join('. ')}. ` : '';
}

export function wan30PrimeFalPromptHasReferenceLabels(prompt: string): boolean {
    return /\b(?:Image|Video|Audio)\s+\d+\b/i.test(String(prompt || ''));
}

export async function resolveWan30PrimeFalImageUrls(refImages: string[]): Promise<string[]> {
    return resolveGptImage2FalImageUrls(refImages);
}

export async function resolveWan30PrimeFalMediaUrls(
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
