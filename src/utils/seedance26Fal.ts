/** Seedance 2.6 - Fal（Comfly /fal → bytedance/seedance-2.6/*） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';
import { SEEDANCE25_MEDIA_LIMITS, assertSeedance25WorkflowInputs } from './seedance25Workflow';
import {
    SEEDANCE_COMPLIANCE_MAX_EDGE,
    SEEDANCE_COMPLIANCE_MAX_FILE_BYTES,
    SEEDANCE_COMPLIANCE_MAX_FPS,
    SEEDANCE_COMPLIANCE_MAX_RATIO,
    SEEDANCE_COMPLIANCE_MIN_EDGE,
    SEEDANCE_COMPLIANCE_MIN_FPS,
    SEEDANCE_COMPLIANCE_MIN_RATIO,
    isSeedanceAllowedVideoFormat,
    parseSeedanceComplianceNumber,
} from './seedanceCompliance';

export const SEEDANCE_26_FAL_MODEL_ID = 'seedance-2.6-fal';

export const SEEDANCE_26_FAL_T2V_PATH = 'bytedance/seedance-2.6/text-to-video';
export const SEEDANCE_26_FAL_I2V_PATH = 'bytedance/seedance-2.6/image-to-video';
export const SEEDANCE_26_FAL_R2V_PATH = 'bytedance/seedance-2.6/reference-to-video';

/** Fal 2.6 参考生：最多 30 图 / 10 视频 / 10 音频，合计不超过 50 个文件 */
export const SEEDANCE_26_FAL_MAX_IMAGE_URLS = SEEDANCE25_MEDIA_LIMITS.images;
export const SEEDANCE_26_FAL_MAX_VIDEO_URLS = SEEDANCE25_MEDIA_LIMITS.videos;
export const SEEDANCE_26_FAL_MAX_AUDIO_URLS = SEEDANCE25_MEDIA_LIMITS.audios;
export const SEEDANCE_26_FAL_MAX_TOTAL_FILES = SEEDANCE25_MEDIA_LIMITS.total;

/** 2.6 官方文档：单条视频/音频 1.8~30.2s，合计 <=30.2s；单视频延长支持最长 120s（仅发送末尾 30.2s） */
export const SEEDANCE_26_FAL_MIN_MEDIA_DURATION_SEC = 1.8;
export const SEEDANCE_26_FAL_MAX_MEDIA_DURATION_SEC = 30.2;
export const SEEDANCE_26_FAL_MAX_EXTEND_SINGLE_VIDEO_SEC = 120;
export const SEEDANCE_26_FAL_MAX_AUDIO_FILE_BYTES = 15 * 1024 * 1024;

export const SEEDANCE_26_FAL_DURATIONS: string[] = [
    '自适应',
    ...Array.from({ length: 27 }, (_, i) => `${i + 4}s`),
];

export const SEEDANCE_26_FAL_RATIOS = ['Auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;
export const SEEDANCE_26_FAL_RESOLUTIONS = ['720p', '1080p', '4k'] as const;
export const SEEDANCE_26_FAL_BITRATE_MODES = ['standard', 'high'] as const;
export const SEEDANCE_26_FAL_CODECS = ['auto', 'H264', 'H265'] as const;
export const SEEDANCE_26_FAL_OUTPUT_FORMATS = ['mp4', 'mov'] as const;

export const SEEDANCE_26_FAL_BITRATE_KEY = 'seedanceBitrateMode';
export const SEEDANCE_26_FAL_CODEC_KEY = 'seedanceCodec';
export const SEEDANCE_26_FAL_OUTPUT_FORMAT_KEY = 'seedanceOutputFormat';
export const SEEDANCE_26_FAL_RETURN_LAST_FRAME_KEY = 'seedanceReturnLastFrame';
export const SEEDANCE_26_FAL_END_USER_ID_KEY = 'seedanceEndUserId';

export type Seedance26FalMode = 't2v' | 'i2v' | 'r2v';
export type Seedance26FalTask = 'auto' | 'reference' | 'editing' | 'extension';
export type Seedance26FalRefType = 'image' | 'video' | 'audio';
export type Seedance26FalResolution = '720p' | '1080p' | '4k';
export type Seedance26FalBitrateMode = 'standard' | 'high';
export type Seedance26FalCodec = 'auto' | 'H264' | 'H265';
export type Seedance26FalOutputFormat = 'mp4' | 'mov';
export type Seedance26FalDuration = 'auto' | `${number}`;

const CONCRETE_ASPECT_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;

export function isSeedance26FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SEEDANCE_26_FAL_MODEL_ID;
}

export function resolveSeedance26FalBitrateMode(
    settings: Record<string, unknown> | undefined | null,
): Seedance26FalBitrateMode {
    const raw = String(settings?.[SEEDANCE_26_FAL_BITRATE_KEY] ?? 'standard')
        .trim()
        .toLowerCase();
    return raw === 'high' ? 'high' : 'standard';
}

export function resolveSeedance26FalCodec(
    settings: Record<string, unknown> | undefined | null,
): Seedance26FalCodec | undefined {
    const raw = String(settings?.[SEEDANCE_26_FAL_CODEC_KEY] ?? '').trim().toUpperCase();
    if (raw === 'H264') return 'H264';
    if (raw === 'H265') return 'H265';
    if (raw === 'AUTO') return 'auto';
    return undefined;
}

export function resolveSeedance26FalOutputFormat(
    settings: Record<string, unknown> | undefined | null,
): Seedance26FalOutputFormat | undefined {
    const raw = String(settings?.[SEEDANCE_26_FAL_OUTPUT_FORMAT_KEY] ?? '').trim().toLowerCase();
    if (raw === 'mp4') return 'mp4';
    if (raw === 'mov') return 'mov';
    return undefined;
}

export function normalizeSeedance26FalNodeSettings(settings: Record<string, unknown>): void {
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
    if (res === '1080p' || res === '1080') settings.resolution = '1080p';
    else if (res === '4k' || res === '2160p' || res === '2160') settings.resolution = '4k';
    else settings.resolution = '720p';
    const durRaw = String(settings.duration || '自适应').trim();
    if (durRaw === '自适应' || durRaw === '-1' || durRaw.toLowerCase() === 'auto') {
        settings.duration = '自适应';
    } else {
        const sec = parseInt(durRaw.replace(/\D/g, ''), 10);
        if (!Number.isFinite(sec) || sec < 4 || sec > 30) settings.duration = '自适应';
        else settings.duration = `${sec}s`;
    }
    if (settings.seedanceGenerateAudio == null) settings.seedanceGenerateAudio = true;
    settings[SEEDANCE_26_FAL_BITRATE_KEY] = resolveSeedance26FalBitrateMode(settings);
}

export function resolveSeedance26FalMode(params: {
    framesMode: boolean;
    imageCount: number;
    videoCount: number;
    audioCount: number;
}): Seedance26FalMode {
    if (params.framesMode) return 'i2v';
    if (params.imageCount + params.videoCount + params.audioCount > 0) return 'r2v';
    return 't2v';
}

export function apiPathForSeedance26Fal(mode: Seedance26FalMode): string {
    if (mode === 'i2v') return SEEDANCE_26_FAL_I2V_PATH;
    if (mode === 'r2v') return SEEDANCE_26_FAL_R2V_PATH;
    return SEEDANCE_26_FAL_T2V_PATH;
}

export function assertSeedance26FalInputs(params: {
    mode: Seedance26FalMode;
    task?: Seedance26FalTask;
    imageCount: number;
    videoCount: number;
    audioCount: number;
}): void {
    const workflow =
        params.mode === 'i2v'
            ? 'frames'
            : params.task === 'editing'
              ? 'edit'
              : params.task === 'extension'
                ? 'extend'
                : 'reference';
    if (params.mode === 'i2v') {
        // i2v 支持首帧/尾帧独立连线，不把参考条计数代入首尾帧校验；只检查总上限
        if (params.imageCount + params.videoCount + params.audioCount > SEEDANCE_26_FAL_MAX_TOTAL_FILES) {
            throw new Error('Seedance 2.6 最多支持 30 张图片、10 个视频、10 段音频，合计 50 个素材；请减少素材后重试');
        }
        return;
    }
    if (
        params.imageCount > SEEDANCE_26_FAL_MAX_IMAGE_URLS ||
        params.videoCount > SEEDANCE_26_FAL_MAX_VIDEO_URLS ||
        params.audioCount > SEEDANCE_26_FAL_MAX_AUDIO_URLS ||
        params.imageCount + params.videoCount + params.audioCount > SEEDANCE_26_FAL_MAX_TOTAL_FILES
    ) {
        throw new Error('Seedance 2.6 最多支持 30 张图片、10 个视频、10 段音频，合计 50 个素材；请减少素材后重试');
    }
    if (params.mode === 'r2v' && (workflow === 'edit' || workflow === 'extend') && params.videoCount === 0) {
        throw new Error(`Seedance 2.6 ${workflow === 'edit' ? '视频编辑' : '视频延长'}需要至少一条参考视频`);
    }
}

/** UI 时长 → Fal duration 字符串；自适应 / Auto → auto */
export function resolveSeedance26FalDuration(durationUi: string | undefined): Seedance26FalDuration {
    const raw = String(durationUi ?? '自适应').trim();
    if (!raw || raw === '自适应' || raw === '-1' || raw.toLowerCase() === 'auto') return 'auto';
    const m = raw.match(/^(\d+)\s*s?$/i);
    if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n >= 4 && n <= 30) return String(n) as Seedance26FalDuration;
    }
    return 'auto';
}

/** UI 分辨率 → Fal 720p / 1080p / 4k（2.6 无 480p） */
export function resolveSeedance26FalResolution(res?: string): Seedance26FalResolution {
    const r = String(res || '720p').trim().toLowerCase().replace(/\s+/g, '');
    if (r === '1080p' || r === '1080') return '1080p';
    if (r === '4k' || r === '2160p' || r === '2160') return '4k';
    return '720p';
}

/** UI 比例 → Fal aspect_ratio（Auto → auto） */
export function resolveSeedance26FalAspectRatio(ratio: string | undefined): string {
    const raw = String(ratio ?? 'Auto').trim();
    if (!raw || raw === 'Auto' || raw.toLowerCase() === 'auto' || raw === 'adaptive' || raw === '自适应') {
        return 'auto';
    }
    if ((CONCRETE_ASPECT_RATIOS as readonly string[]).includes(raw as (typeof CONCRETE_ASPECT_RATIOS)[number])) {
        return raw;
    }
    return 'auto';
}

function falReferenceLabel(type: Seedance26FalRefType, zeroBased: number): string {
    const n = zeroBased + 1;
    if (type === 'video') return `@Video${n}`;
    if (type === 'audio') return `@Audio${n}`;
    return `@Image${n}`;
}

/**
 * 画布 @1 / @图片1 / @视频2 / 图片1 → Fal「@Image1 / @Video1 / @Audio1」。
 * @N 使用参考条槽位；带类型的标签使用该类型内的序号。
 */
export function convertSeedance26FalPromptTags(
    prompt: string,
    strip: Array<{ type: Seedance26FalRefType }>,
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
                ? falReferenceLabel(type, slot - 1)
                : full;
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

export function buildSeedance26FalDefaultReferencePrompt(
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

export function seedance26FalPromptHasReferenceLabels(prompt: string): boolean {
    return /@(?:Image|Video|Audio)\d+\b/i.test(String(prompt || ''));
}

export type Seedance26FalMaterial = {
    type?: string;
    url?: string;
    assetUrl?: string;
    _cacheAssetId?: string;
};

export function collectSeedance26FalMaterials(
    materials: Seedance26FalMaterial[] | undefined | null,
): {
    images: string[];
    videos: string[];
    audios: string[];
    strip: Array<{ type: Seedance26FalRefType; url: string; assetId?: string }>;
} {
    const strip: Array<{ type: Seedance26FalRefType; url: string; assetId?: string }> = [];
    const images: string[] = [];
    const videos: string[] = [];
    const audios: string[] = [];
    for (const raw of Array.isArray(materials) ? materials : []) {
        const typeRaw = String(raw?.type || 'image').toLowerCase();
        const type: Seedance26FalRefType =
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

export type Seedance26FalMediaProbeSource = {
    url: string;
    resolvedUrl?: string;
    knownDurationSec?: number;
    width?: number;
    height?: number;
    fileSize?: number;
    fps?: number;
    mimeType?: string;
    label?: string;
};

/** 校验 Seedance 2.6 参考视频规格（读不到元数据时跳过，避免 CORS 误拦）。 */
export async function assertSeedance26FalReferenceVideoLimits(opts: {
    sources: Seedance26FalMediaProbeSource[];
    task?: Seedance26FalTask;
}): Promise<void> {
    const sources = Array.isArray(opts.sources) ? opts.sources : [];
    if (sources.length === 0) return;
    if (sources.length > SEEDANCE_26_FAL_MAX_VIDEO_URLS) {
        throw new Error(`Seedance 2.6 最多支持 ${SEEDANCE_26_FAL_MAX_VIDEO_URLS} 个参考视频`);
    }
    const allowSingleExtend120 = opts.task === 'extension' && sources.length === 1;
    const singleMaxSec = allowSingleExtend120
        ? SEEDANCE_26_FAL_MAX_EXTEND_SINGLE_VIDEO_SEC
        : SEEDANCE_26_FAL_MAX_MEDIA_DURATION_SEC;
    let totalSec = 0;

    for (let i = 0; i < sources.length; i++) {
        const src = sources[i];
        const label = String(src.label || '').trim() ? `第 ${i + 1} 个参考视频「${src.label}」` : `第 ${i + 1} 个参考视频`;
        const probeUrl = src.resolvedUrl || src.url;
        if (!isSeedanceAllowedVideoFormat({ mimeType: src.mimeType, url: probeUrl })) {
            throw new Error(`${label}仅支持 MP4 或 MOV 格式`);
        }
        const fileSize = parseSeedanceComplianceNumber(src.fileSize);
        if (fileSize !== null && fileSize > SEEDANCE_COMPLIANCE_MAX_FILE_BYTES) {
            throw new Error(`${label}不能超过 200 MB`);
        }
        let duration = parseSeedanceComplianceNumber(src.knownDurationSec);
        let width = parseSeedanceComplianceNumber(src.width);
        let height = parseSeedanceComplianceNumber(src.height);
        if (duration === null || width === null || height === null) {
            for (const candidate of [src.url, src.resolvedUrl].filter(Boolean) as string[]) {
                try {
                    const { getVideoMetadata } = await import('./image');
                    const meta = await getVideoMetadata(candidate);
                    if (duration === null && Number.isFinite(meta.duration) && meta.duration > 0) duration = meta.duration;
                    if (width === null && Number.isFinite(meta.w) && meta.w > 0) width = meta.w;
                    if (height === null && Number.isFinite(meta.h) && meta.h > 0) height = meta.h;
                    if (duration !== null && duration > 0) break;
                } catch {
                    /* asset://、CORS 等无法探测时交给服务端校验 */
                }
            }
        }
        if (duration !== null && duration > 0) {
            if (duration < SEEDANCE_26_FAL_MIN_MEDIA_DURATION_SEC - 0.001 || duration > singleMaxSec + 0.001) {
                throw new Error(
                    allowSingleExtend120
                        ? `${label}时长需在 ${SEEDANCE_26_FAL_MIN_MEDIA_DURATION_SEC}-${singleMaxSec} 秒内`
                        : `${label}时长需在 ${SEEDANCE_26_FAL_MIN_MEDIA_DURATION_SEC}-${SEEDANCE_26_FAL_MAX_MEDIA_DURATION_SEC} 秒内`,
                );
            }
            if (!allowSingleExtend120) totalSec += duration;
        }
        if (width !== null && height !== null && width > 0 && height > 0) {
            if (
                width < SEEDANCE_COMPLIANCE_MIN_EDGE ||
                width > SEEDANCE_COMPLIANCE_MAX_EDGE ||
                height < SEEDANCE_COMPLIANCE_MIN_EDGE ||
                height > SEEDANCE_COMPLIANCE_MAX_EDGE
            ) {
                throw new Error(`${label}的宽高需在 300-6000 像素内`);
            }
            const ratio = width / height;
            if (ratio < SEEDANCE_COMPLIANCE_MIN_RATIO || ratio > SEEDANCE_COMPLIANCE_MAX_RATIO) {
                throw new Error(`${label}的宽高比需在 0.4-2.5 之间`);
            }
        }
        const fps = parseSeedanceComplianceNumber(src.fps);
        if (fps !== null && (fps < SEEDANCE_COMPLIANCE_MIN_FPS || fps > SEEDANCE_COMPLIANCE_MAX_FPS)) {
            throw new Error(`${label}帧率需在 24-60 FPS 之间`);
        }
    }
    if (!allowSingleExtend120 && totalSec > SEEDANCE_26_FAL_MAX_MEDIA_DURATION_SEC + 0.001) {
        throw new Error(`Seedance 2.6 参考视频总时长不能超过 ${SEEDANCE_26_FAL_MAX_MEDIA_DURATION_SEC} 秒`);
    }
}

/** 校验 Seedance 2.6 参考音频规格（MP3/WAV，1.8~30.2s，单文件 <=15MB，总时长 <=30.2s）。 */
export async function assertSeedance26FalReferenceAudioLimits(
    sources: Array<{ url: string; knownDurationSec?: number; fileSize?: number; mimeType?: string }>,
): Promise<void> {
    if (sources.length === 0) return;
    if (sources.length > SEEDANCE_26_FAL_MAX_AUDIO_URLS) {
        throw new Error(`Seedance 2.6 最多支持 ${SEEDANCE_26_FAL_MAX_AUDIO_URLS} 段参考音频`);
    }
    let totalSec = 0;
    for (const source of sources) {
        const mime = source.mimeType || /^data:([^;,]+)/i.exec(source.url)?.[1];
        const path = source.url.split(/[?#]/)[0];
        if (
            (mime && !/^(audio\/(mpeg|mp3|wav|x-wav|wave))$/i.test(mime)) ||
            (!mime && !/^asset:\/\//i.test(path) && /\.[a-z0-9]+$/i.test(path) && !/\.(mp3|wav)$/i.test(path))
        ) {
            throw new Error('Seedance 2.6 参考音频仅支持 MP3 或 WAV 格式');
        }
        if (source.fileSize && source.fileSize > SEEDANCE_26_FAL_MAX_AUDIO_FILE_BYTES) {
            throw new Error('Seedance 2.6 单段参考音频不能超过 15 MB');
        }
        let sec = source.knownDurationSec;
        if (!(sec && Number.isFinite(sec))) {
            try {
                const { getVideoMetadata } = await import('./image');
                sec = (await getVideoMetadata(source.url)).duration;
            } catch {
                /* asset://、CORS 等无法探测时交给服务端校验 */
            }
        }
        if (sec && Number.isFinite(sec)) {
            if (sec < SEEDANCE_26_FAL_MIN_MEDIA_DURATION_SEC - 0.001 || sec > SEEDANCE_26_FAL_MAX_MEDIA_DURATION_SEC + 0.001) {
                throw new Error(
                    `Seedance 2.6 单段参考音频时长需在 ${SEEDANCE_26_FAL_MIN_MEDIA_DURATION_SEC}-${SEEDANCE_26_FAL_MAX_MEDIA_DURATION_SEC} 秒内`,
                );
            }
            totalSec += sec;
        }
    }
    if (totalSec > SEEDANCE_26_FAL_MAX_MEDIA_DURATION_SEC + 0.001) {
        throw new Error(`Seedance 2.6 参考音频总时长不能超过 ${SEEDANCE_26_FAL_MAX_MEDIA_DURATION_SEC} 秒`);
    }
}

export async function resolveSeedance26FalImageUrls(refImages: string[]): Promise<string[]> {
    return resolveGptImage2FalImageUrls(refImages);
}

export async function resolveSeedance26FalMediaUrls(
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
