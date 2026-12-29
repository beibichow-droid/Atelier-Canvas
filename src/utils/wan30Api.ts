/**
 * 第三方 Wan 3.0（gpt-best POST /v1/videos）：
 * 文生 / 图生（首帧、首尾帧）/ 参考生视频。
 * 用 API 扁平参数；快速版由 settings.wan30Prime → model=wan3.0-video-prime。
 */

import {
    resolveWan30ApiModelName,
    WAN30_API_MODEL_NAME,
    WAN30_RATIOS,
    WAN30_RESOLUTIONS,
} from '../config/api.constants';
import { isWan30OfficialModel, WAN30_OFFICIAL_RATIOS, assertWan30OfficialReferenceCounts } from './aliyunVideoOfficial';

function normalizeWan30Duration(durationUi: string | undefined): string {
    const raw = String(durationUi || '').trim();
    if (!raw || raw === '自适应' || raw.toLowerCase() === 'auto') return '-1';
    const n = parseInt(raw.replace(/[^\d-]/g, ''), 10);
    if (!Number.isFinite(n)) return '5';
    if (n === -1) return '-1';
    return String(Math.min(30, Math.max(2, n)));
}

function mapWan30AspectRatioToApi(ratioUi: string | undefined): string {
    const raw = String(ratioUi || '').trim();
    if (!raw || raw === 'Auto' || raw.toLowerCase() === 'auto' || raw === '自适应') return 'adaptive';
    return (WAN30_RATIOS as readonly string[]).includes(raw) ? raw : 'adaptive';
}

function mapWan30ResolutionToApi(resolutionUi: string | undefined): string {
    const raw = String(resolutionUi || '')
        .trim()
        .replace(/[（(]极速版[）)]/g, '')
        .replace(/-prime$/i, '')
        .trim()
        .toUpperCase();
    const matched = (WAN30_RESOLUTIONS as readonly string[]).find((r) => r.toUpperCase() === raw);
    return matched || '1080P';
}

export function mapWan30ApiDuration(durationUi: string | undefined): number {
    const n = Number(normalizeWan30Duration(durationUi));
    return Number.isFinite(n) ? n : 5;
}

export function buildWan30ApiPayload(opts: {
    modelId: string;
    modelName?: string | null;
    /** settings.wan30Prime：快速版 */
    prime?: boolean;
    framesMode: boolean;
    prompt: string;
    durationUi: string;
    resolutionUi: string;
    ratioUi: string;
    audio?: boolean;
    promptExtend?: boolean;
    watermark?: boolean;
    seed?: number | null;
    imageUrls?: string[];
    videoUrls?: string[];
    audioUrls?: string[];
    startImage?: string;
    endImage?: string;
}): Record<string, unknown> {
    if (isWan30OfficialModel(opts.modelId) && !opts.framesMode) {
        assertWan30OfficialReferenceCounts(opts.imageUrls?.length || 0, opts.videoUrls?.length || 0, opts.audioUrls?.length || 0);
    }
    const prompt = String(opts.prompt || '').trim() || '生成视频';
    const images = (opts.imageUrls || []).map((u) => String(u || '').trim()).filter(Boolean).slice(0, 10);
    const videos = (opts.videoUrls || []).map((u) => String(u || '').trim()).filter(Boolean).slice(0, 5);
    const audios = (opts.audioUrls || []).map((u) => String(u || '').trim()).filter(Boolean).slice(0, 5);
    const start = String(opts.startImage || '').trim();
    const end = String(opts.endImage || '').trim();

    if (isWan30OfficialModel(opts.modelId)) {
        if (opts.framesMode && !start) throw new Error('Wan 3.0 首尾帧模式需要首帧图片');
        const media = opts.framesMode
            ? [{ type: 'first_frame', url: start }, ...(end ? [{ type: 'last_frame', url: end }] : [])]
            : [
                ...images.map(url => ({ type: 'reference_image', url })),
                ...videos.map(url => ({ type: 'reference_video', url })),
                ...audios.map(url => ({ type: 'reference_audio', url })),
            ];
        return {
            model: resolveWan30ApiModelName(opts),
            input: { prompt, ...(media.length ? { media } : {}) },
            parameters: {
                resolution: mapWan30ResolutionToApi(opts.resolutionUi).replace(/-prime$/i, '').toUpperCase(),
                ratio: opts.framesMode || !WAN30_OFFICIAL_RATIOS.includes(opts.ratioUi) || opts.ratioUi === 'Auto' ? 'adaptive' : opts.ratioUi,
                duration: mapWan30ApiDuration(opts.durationUi),
                audio: opts.audio !== false,
                prompt_extend: opts.promptExtend !== false,
                watermark: Boolean(opts.watermark),
                ...(opts.seed != null && Number.isInteger(opts.seed) && opts.seed >= -1 && opts.seed <= 2147483647 ? { seed: opts.seed } : {}),
            },
        };
    }

    const payload: Record<string, unknown> = {
        model:
            resolveWan30ApiModelName({
                modelId: opts.modelId,
                modelName: opts.modelName,
                prime: opts.prime,
            }) || WAN30_API_MODEL_NAME,
        prompt,
        resolution: mapWan30ResolutionToApi(opts.resolutionUi).replace(/-prime$/i, ''),
        duration: mapWan30ApiDuration(opts.durationUi),
        audio: opts.audio !== false,
        prompt_extend: Boolean(opts.promptExtend),
        watermark: Boolean(opts.watermark),
    };

    if (opts.seed != null && Number.isFinite(Number(opts.seed))) {
        payload.seed = Number(opts.seed);
    }

    if (opts.framesMode) {
        if (!start) throw new Error('Wan 3.0 首尾帧模式需要首帧图片');
        payload.mode = 'image-to-video';
        payload.aspect_ratio = 'adaptive';
        payload.image_urls = end ? [start, end] : [start];
        return payload;
    }

    const hasMedia = images.length > 0 || videos.length > 0 || audios.length > 0;
    if (hasMedia) {
        // 1～2 张图默认会被推断成首尾帧，全能参考必须显式 mode
        payload.mode = 'reference-to-video';
        if (images.length) payload.image_urls = images;
        if (videos.length) payload.video_urls = videos;
        if (audios.length) payload.audio_urls = audios;
    }
    payload.aspect_ratio = mapWan30AspectRatioToApi(opts.ratioUi);
    return payload;
}
