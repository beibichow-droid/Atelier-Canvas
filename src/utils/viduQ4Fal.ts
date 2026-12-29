/** Vidu Q4 - Fal（Comfly /fal → fal-ai/vidu/q4/{reference,image}-to-video） */

import { isLikelyAudioReferenceUrl } from './connectedReferenceStripUtils';
import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const VIDU_Q4_FAL_MODEL_ID = 'vidu-q4-fal';
export const VIDU_Q4_FAL_R2V_PATH = 'fal-ai/vidu/q4/reference-to-video';
export const VIDU_Q4_FAL_I2V_PATH = 'fal-ai/vidu/q4/image-to-video';

export const VIDU_Q4_FAL_MAX_REFERENCE_IMAGES = 12;
export const VIDU_Q4_FAL_MAX_REFERENCE_AUDIOS = 3;
export const VIDU_Q4_FAL_AUDIO_KEY = 'viduQ4FalAudio';

export const VIDU_Q4_FAL_DURATIONS = [
    '3s',
    '4s',
    '5s',
    '6s',
    '7s',
    '8s',
    '9s',
    '10s',
    '11s',
    '12s',
    '13s',
    '14s',
    '15s',
    '16s',
] as const;

export const VIDU_Q4_FAL_RATIOS = ['16:9', '9:16', '4:3', '3:4', '1:1'] as const;
export const VIDU_Q4_FAL_RESOLUTIONS = ['540p', '720p', '1080p', '2K', '4K'] as const;

export type ViduQ4FalMode = 'r2v' | 'i2v';
export type ViduQ4FalResolution = (typeof VIDU_Q4_FAL_RESOLUTIONS)[number];
export type ViduQ4FalRef = { type: 'image' | 'audio'; url: string };

export function isViduQ4FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === VIDU_Q4_FAL_MODEL_ID;
}

/** 画布首尾帧 → 图生；否则参考生。没有单独的模式列表。 */
export function resolveViduQ4FalMode(framesMode: boolean): ViduQ4FalMode {
    return framesMode ? 'i2v' : 'r2v';
}

export function apiPathForViduQ4Fal(mode: ViduQ4FalMode): string {
    return mode === 'i2v' ? VIDU_Q4_FAL_I2V_PATH : VIDU_Q4_FAL_R2V_PATH;
}

export function normalizeViduQ4FalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || '16:9').trim();
    if (!(VIDU_Q4_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = '16:9';
    }
    settings.resolution = resolveViduQ4FalResolution(String(settings.resolution || '720p'));
    const sec = parseInt(String(settings.duration || '5s').replace(/\D/g, ''), 10);
    if (!Number.isFinite(sec) || sec < 3 || sec > 16) settings.duration = '5s';
    else settings.duration = `${sec}s`;
    if (settings[VIDU_Q4_FAL_AUDIO_KEY] == null) settings[VIDU_Q4_FAL_AUDIO_KEY] = false;
}

/** UI 时长 → Fal duration（3–16，默认 5） */
export function resolveViduQ4FalDuration(durationUi: string | undefined): number {
    const m = String(durationUi ?? '5s').trim().match(/^(\d+)\s*s?$/i);
    if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n >= 3 && n <= 16) return n;
    }
    return 5;
}

/** UI 分辨率 → Fal 540p / 720p / 1080p / 2K / 4K */
export function resolveViduQ4FalResolution(res?: string): ViduQ4FalResolution {
    const r = String(res || '720p').trim().toLowerCase().replace(/\s+/g, '');
    if (r === '540p' || r === '540') return '540p';
    if (r === '1080p' || r === '1080') return '1080p';
    if (r === '2k') return '2K';
    if (r === '4k') return '4K';
    return '720p';
}

/** UI 比例 → Fal aspect_ratio（仅参考生；16:9 / 9:16 / 4:3 / 3:4 / 1:1） */
export function resolveViduQ4FalAspectRatio(ratio: string | undefined): string {
    const raw = String(ratio ?? '16:9').trim();
    if ((VIDU_Q4_FAL_RATIOS as readonly string[]).includes(raw as (typeof VIDU_Q4_FAL_RATIOS)[number])) {
        return raw;
    }
    return '16:9';
}

function isVideoRefUrl(url: string): boolean {
    const u = String(url || '').toLowerCase();
    return u.startsWith('data:video/') || /\.(mp4|webm|ogg|mov)(\?|$)/i.test(u);
}

/** 参考条顺序：音频口在前，其余按连线。视频不进 Q4。 */
export function collectViduQ4FalReferenceStrip(params: {
    refImages: string[];
    refMetaByRawUrl?: Map<string, { type?: string }>;
    audioPortRef?: string | null;
}): ViduQ4FalRef[] {
    const out: ViduQ4FalRef[] = [];
    const seen = new Set<string>();
    const push = (url: string, type: 'image' | 'audio') => {
        const t = String(url || '').trim();
        if (!t || seen.has(t)) return;
        seen.add(t);
        out.push({ type, url: t });
    };
    const classify = (url: string): 'image' | 'audio' | 'video' => {
        const meta = params.refMetaByRawUrl?.get(url)?.type;
        if (meta === 'video' || isVideoRefUrl(url)) return 'video';
        if (meta === 'audio' || isLikelyAudioReferenceUrl(url)) return 'audio';
        return 'image';
    };
    if (params.audioPortRef && classify(params.audioPortRef) === 'audio') {
        push(params.audioPortRef, 'audio');
    }
    for (const url of params.refImages) {
        const kind = classify(url);
        if (kind === 'video') continue;
        push(url, kind);
    }
    return out;
}

export function sliceViduQ4FalRefs(strip: ViduQ4FalRef[]): {
    images: string[];
    audios: string[];
} {
    const images: string[] = [];
    const audios: string[] = [];
    for (const item of strip) {
        if (item.type === 'image' && images.length < VIDU_Q4_FAL_MAX_REFERENCE_IMAGES) images.push(item.url);
        else if (item.type === 'audio' && audios.length < VIDU_Q4_FAL_MAX_REFERENCE_AUDIOS) audios.push(item.url);
    }
    return { images, audios };
}

function sentTypeIndex(strip: Array<{ type: 'image' | 'audio' }>, slotIndex: number): number | null {
    const type = strip[slotIndex]?.type;
    if (!type) return null;
    const max = type === 'image' ? VIDU_Q4_FAL_MAX_REFERENCE_IMAGES : VIDU_Q4_FAL_MAX_REFERENCE_AUDIOS;
    let count = 0;
    for (let i = 0; i < strip.length; i++) {
        if (strip[i].type !== type) continue;
        if (count >= max) return null;
        if (i === slotIndex) return count + 1;
        count += 1;
    }
    return null;
}

function q4Tag(type: 'image' | 'audio', oneBased: number): string {
    return type === 'audio' ? `[reference_audio_${oneBased}]` : `[@reference_image_${oneBased}]`;
}

/**
 * 画布 @1 / @图片1 / @音频2 → Fal [@reference_image_N] / [reference_audio_N]。
 * 序号按参考条槽位，再按即将发送的图片/音频各自从 1 起。
 */
export function convertViduQ4FalPromptTags(
    prompt: string,
    strip: Array<{ type: 'image' | 'audio' }>,
): string {
    return String(prompt || '').replace(
        /@(?:图片|视频|音频|img|image|video|audio)?(\d+)/gi,
        (full, numStr: string) => {
            const slot = parseInt(numStr, 10);
            if (!Number.isFinite(slot) || slot < 1) return full;
            if (strip.length === 0) {
                if (/音频|audio/i.test(full)) return q4Tag('audio', slot);
                if (/视频|video/i.test(full)) return full;
                return q4Tag('image', slot);
            }
            const idx = slot - 1;
            if (idx >= strip.length) return full;
            const n = sentTypeIndex(strip, idx);
            if (n == null) return full;
            return q4Tag(strip[idx].type, n);
        },
    );
}

export async function resolveViduQ4FalImageUrls(refImages: string[]): Promise<string[]> {
    return resolveGptImage2FalImageUrls(refImages);
}

export async function resolveViduQ4FalAudioUrls(
    urls: string[],
    opts: {
        apiKey: string;
        baseUrl: string;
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
            mediaType: 'audio',
        });
        if (hosted) out.push(hosted);
    }
    return out;
}
