/** Kling O1 / O3 Fal：O1 Standard/Pro、O3 Standard（o3/standard/*）、Omni Pro（o3/pro/*）与 Native 4K（o3/4k/*）共用工作流 UI */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const KLING_NATIVE_4K_FAL_MODEL_ID = 'kling-native-4k-fal';
export const KLING_O3_FAL_MODEL_ID = 'kling-o3-fal';
export const KLING_O3_STANDARD_FAL_MODEL_ID = 'kling-o3-standard-fal';
export const KLING_O1_FAL_MODEL_ID = 'kling-o1-fal';
export const KLING_O1_STANDARD_FAL_MODEL_ID = 'kling-o1-standard-fal';

export const KLING_NATIVE_4K_FAL_T2V_PATH = 'fal-ai/kling-video/o3/4k/text-to-video';
export const KLING_NATIVE_4K_FAL_I2V_PATH = 'fal-ai/kling-video/o3/4k/image-to-video';
export const KLING_NATIVE_4K_FAL_R2V_PATH = 'fal-ai/kling-video/o3/4k/reference-to-video';
export const KLING_NATIVE_4K_FAL_EDIT_PATH = 'fal-ai/kling-video/o3/4k/video-to-video/edit';
export const KLING_NATIVE_4K_FAL_V2V_REF_PATH = 'fal-ai/kling-video/o3/4k/video-to-video/reference';

export const KLING_O3_FAL_T2V_PATH = 'fal-ai/kling-video/o3/pro/text-to-video';
export const KLING_O3_FAL_I2V_PATH = 'fal-ai/kling-video/o3/pro/image-to-video';
export const KLING_O3_FAL_R2V_PATH = 'fal-ai/kling-video/o3/pro/reference-to-video';
export const KLING_O3_FAL_EDIT_PATH = 'fal-ai/kling-video/o3/pro/video-to-video/edit';
export const KLING_O3_FAL_V2V_REF_PATH = 'fal-ai/kling-video/o3/pro/video-to-video/reference';

export const KLING_O3_STANDARD_FAL_T2V_PATH = 'fal-ai/kling-video/o3/standard/text-to-video';
export const KLING_O3_STANDARD_FAL_I2V_PATH = 'fal-ai/kling-video/o3/standard/image-to-video';
export const KLING_O3_STANDARD_FAL_R2V_PATH = 'fal-ai/kling-video/o3/standard/reference-to-video';
export const KLING_O3_STANDARD_FAL_EDIT_PATH = 'fal-ai/kling-video/o3/standard/video-to-video/edit';
export const KLING_O3_STANDARD_FAL_V2V_REF_PATH = 'fal-ai/kling-video/o3/standard/video-to-video/reference';

export const KLING_O1_FAL_I2V_PATH = 'fal-ai/kling-video/o1/image-to-video';
export const KLING_O1_FAL_R2V_PATH = 'fal-ai/kling-video/o1/reference-to-video';
export const KLING_O1_FAL_EDIT_PATH = 'fal-ai/kling-video/o1/video-to-video/edit';
export const KLING_O1_FAL_V2V_REF_PATH = 'fal-ai/kling-video/o1/video-to-video/reference';

export const KLING_O1_STANDARD_FAL_I2V_PATH = 'fal-ai/kling-video/o1/standard/image-to-video';
export const KLING_O1_STANDARD_FAL_R2V_PATH = 'fal-ai/kling-video/o1/standard/reference-to-video';
export const KLING_O1_STANDARD_FAL_EDIT_PATH = 'fal-ai/kling-video/o1/standard/video-to-video/edit';
export const KLING_O1_STANDARD_FAL_V2V_REF_PATH = 'fal-ai/kling-video/o1/standard/video-to-video/reference';

export type KlingO3FalVariant = 'standard' | 'pro' | '4k' | 'o1-standard' | 'o1-pro';

export const KLING_NATIVE_4K_FAL_DURATIONS = [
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
] as const;

export const KLING_NATIVE_4K_FAL_RATIOS = ['Auto', '16:9', '9:16', '1:1'] as const;

/** Kling O1 Fal 仅 3–10 秒，无文生、无 generate_audio */
export const KLING_O1_FAL_DURATIONS = ['3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s'] as const;

/** 提交端点：文生 / 图生 / 视频参考 / 视频转视频编辑 / 视频转视频参考 */
export type KlingNative4kFalMode = 't2v' | 'i2v' | 'r2v' | 'edit' | 'v2v-ref';
/**
 * 底栏工作流：常规生产（文/图自动）/ 视频参考 / 视频编辑 / 转视频参考。
 * i2v 仅作提交端点，不单独出现在列表里。
 */
export type KlingNative4kFalUiMode = 't2v' | 'r2v' | 'edit' | 'v2v-ref';

export const KLING_NATIVE_4K_SETTINGS_WORKFLOW_KEY = 'klingNative4kWorkflowMode';
export const KLING_NATIVE_4K_SETTINGS_SOUND_KEY = 'klingNative4kSound';
export const KLING_NATIVE_4K_SETTINGS_KEEP_AUDIO_KEY = 'klingNative4kKeepAudio';

export const KLING_NATIVE_4K_WORKFLOW_MODE_OPTIONS: Array<{
    value: KlingNative4kFalUiMode;
    label: string;
}> = [
    { value: 't2v', label: '常规生产' },
    { value: 'r2v', label: '视频参考' },
    { value: 'edit', label: '视频编辑' },
    { value: 'v2v-ref', label: '转视频参考' },
];

/** 视频参考：elements + image_urls 最多 7 */
export const KLING_NATIVE_4K_FAL_MAX_REF_IMAGES = 7;
/** 带参考视频时：elements + image_urls 最多 4 */
export const KLING_NATIVE_4K_FAL_MAX_V2V_IMAGES = 4;

export function isKlingNative4kFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === KLING_NATIVE_4K_FAL_MODEL_ID;
}

export function isKlingO3FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === KLING_O3_FAL_MODEL_ID;
}

export function isKlingO3StandardFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === KLING_O3_STANDARD_FAL_MODEL_ID;
}

export function isKlingO1FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === KLING_O1_FAL_MODEL_ID;
}

export function isKlingO1StandardFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === KLING_O1_STANDARD_FAL_MODEL_ID;
}

export function isKlingO1FalFamily(modelId: string | undefined | null): boolean {
    return isKlingO1FalModel(modelId) || isKlingO1StandardFalModel(modelId);
}

/** Kling O1 Standard/Pro 与 O3 Standard / Omni Pro / Native 4K 共用底栏工作流 / 首尾帧 */
export function isKlingO3FalFamily(modelId: string | undefined | null): boolean {
    return (
        isKlingNative4kFalModel(modelId) ||
        isKlingO3FalModel(modelId) ||
        isKlingO3StandardFalModel(modelId) ||
        isKlingO1FalFamily(modelId)
    );
}

export function resolveKlingO3FalVariant(
    modelId: string | undefined | null,
): KlingO3FalVariant | null {
    if (isKlingNative4kFalModel(modelId)) return '4k';
    if (isKlingO3FalModel(modelId)) return 'pro';
    if (isKlingO3StandardFalModel(modelId)) return 'standard';
    if (isKlingO1FalModel(modelId)) return 'o1-pro';
    if (isKlingO1StandardFalModel(modelId)) return 'o1-standard';
    return null;
}

export function isKlingNative4kFalUiMode(value: unknown): value is KlingNative4kFalUiMode {
    return value === 't2v' || value === 'r2v' || value === 'edit' || value === 'v2v-ref';
}

export function isKlingNative4kFalMode(value: unknown): value is KlingNative4kFalMode {
    return isKlingNative4kFalUiMode(value) || value === 'i2v';
}

export function resolveKlingNative4kFalWorkflowMode(
    settings: Record<string, unknown> | undefined | null,
): KlingNative4kFalUiMode {
    const raw = settings?.[KLING_NATIVE_4K_SETTINGS_WORKFLOW_KEY];
    if (raw === 'r2v' || raw === 'edit' || raw === 'v2v-ref') return raw;
    return 't2v';
}

/**
 * 常规生产：无图 → 文生；单图/首尾帧 → 图生；两张及以上 → 参考生（多角色）。
 * 视频参考 / 视频编辑 / 转视频参考原样提交。
 */
export function resolveKlingNative4kFalSubmitMode(
    workflow: KlingNative4kFalMode | KlingNative4kFalUiMode,
    opts: {
        imageCount: number;
        framesMode?: boolean;
        hasStart?: boolean;
        hasEnd?: boolean;
    },
): KlingNative4kFalMode {
    if (workflow === 'r2v' || workflow === 'edit' || workflow === 'v2v-ref') return workflow;
    if (opts.framesMode && (opts.hasStart || opts.hasEnd)) return 'i2v';
    if (opts.imageCount >= 2) return 'r2v';
    if (opts.imageCount > 0) return 'i2v';
    return 't2v';
}

export function applyKlingNative4kFalWorkflowModeChange(
    settings: Record<string, unknown>,
    mode: KlingNative4kFalMode,
): Record<string, unknown> {
    const uiMode: KlingNative4kFalUiMode =
        mode === 'r2v' || mode === 'edit' || mode === 'v2v-ref' ? mode : 't2v';
    const next: Record<string, unknown> = {
        ...settings,
        [KLING_NATIVE_4K_SETTINGS_WORKFLOW_KEY]: uiMode,
    };
    if (uiMode !== 't2v') {
        next.veoFramesMode = false;
    }
    return next;
}

export function klingNative4kFalWorkflowNeedsSourceVideo(mode: KlingNative4kFalMode): boolean {
    return mode === 'edit' || mode === 'v2v-ref';
}

export function klingNative4kFalWorkflowUsesReferenceImages(
    mode: KlingNative4kFalMode | KlingNative4kFalUiMode,
): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v' || mode === 'edit' || mode === 'v2v-ref';
}

/** 连线/素材条是否接纳视频：视频转视频编辑 + 视频转视频参考 */
export function klingNative4kFalWorkflowAcceptsConnectedVideo(
    mode: KlingNative4kFalMode | KlingNative4kFalUiMode,
): boolean {
    return mode === 'edit' || mode === 'v2v-ref';
}

export function klingNative4kFalWorkflowShowsRatio(
    mode: KlingNative4kFalMode | KlingNative4kFalUiMode,
): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v' || mode === 'v2v-ref';
}

export function klingNative4kFalWorkflowShowsDuration(
    mode: KlingNative4kFalMode | KlingNative4kFalUiMode,
): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v' || mode === 'v2v-ref';
}

export function klingNative4kFalWorkflowShowsSound(
    mode: KlingNative4kFalMode | KlingNative4kFalUiMode,
    modelId?: string | null,
): boolean {
    if (isKlingO1FalFamily(modelId)) return false;
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v';
}

export function klingNative4kFalWorkflowShowsKeepAudio(
    mode: KlingNative4kFalMode | KlingNative4kFalUiMode,
): boolean {
    return mode === 'edit' || mode === 'v2v-ref';
}

export function apiPathForKlingNative4kFalMode(mode: KlingNative4kFalMode): string {
    switch (mode) {
        case 'i2v':
            return KLING_NATIVE_4K_FAL_I2V_PATH;
        case 'r2v':
            return KLING_NATIVE_4K_FAL_R2V_PATH;
        case 'edit':
            return KLING_NATIVE_4K_FAL_EDIT_PATH;
        case 'v2v-ref':
            return KLING_NATIVE_4K_FAL_V2V_REF_PATH;
        default:
            return KLING_NATIVE_4K_FAL_T2V_PATH;
    }
}

export function apiPathForKlingO1FalMode(
    mode: KlingNative4kFalMode,
    variant: 'o1-standard' | 'o1-pro' = 'o1-pro',
): string {
    if (variant === 'o1-standard') {
        switch (mode) {
            case 'r2v':
                return KLING_O1_STANDARD_FAL_R2V_PATH;
            case 'edit':
                return KLING_O1_STANDARD_FAL_EDIT_PATH;
            case 'v2v-ref':
                return KLING_O1_STANDARD_FAL_V2V_REF_PATH;
            default:
                return KLING_O1_STANDARD_FAL_I2V_PATH;
        }
    }
    switch (mode) {
        case 'r2v':
            return KLING_O1_FAL_R2V_PATH;
        case 'edit':
            return KLING_O1_FAL_EDIT_PATH;
        case 'v2v-ref':
            return KLING_O1_FAL_V2V_REF_PATH;
        default:
            return KLING_O1_FAL_I2V_PATH;
    }
}

export function apiPathForKlingO3FalMode(
    mode: KlingNative4kFalMode,
    variant: KlingO3FalVariant = '4k',
): string {
    if (variant === 'o1-standard' || variant === 'o1-pro') {
        return apiPathForKlingO1FalMode(mode, variant);
    }
    if (variant === 'standard') {
        switch (mode) {
            case 'i2v':
                return KLING_O3_STANDARD_FAL_I2V_PATH;
            case 'r2v':
                return KLING_O3_STANDARD_FAL_R2V_PATH;
            case 'edit':
                return KLING_O3_STANDARD_FAL_EDIT_PATH;
            case 'v2v-ref':
                return KLING_O3_STANDARD_FAL_V2V_REF_PATH;
            default:
                return KLING_O3_STANDARD_FAL_T2V_PATH;
        }
    }
    if (variant === 'pro') {
        switch (mode) {
            case 'i2v':
                return KLING_O3_FAL_I2V_PATH;
            case 'r2v':
                return KLING_O3_FAL_R2V_PATH;
            case 'edit':
                return KLING_O3_FAL_EDIT_PATH;
            case 'v2v-ref':
                return KLING_O3_FAL_V2V_REF_PATH;
            default:
                return KLING_O3_FAL_T2V_PATH;
        }
    }
    return apiPathForKlingNative4kFalMode(mode);
}

export function normalizeKlingNative4kFalNodeSettings(
    settings: Record<string, unknown>,
    modelId?: string | null,
): void {
    const raw = settings[KLING_NATIVE_4K_SETTINGS_WORKFLOW_KEY];
    if (raw === 'r2v' || raw === 'edit' || raw === 'v2v-ref') {
        settings[KLING_NATIVE_4K_SETTINGS_WORKFLOW_KEY] = raw;
    } else {
        settings[KLING_NATIVE_4K_SETTINGS_WORKFLOW_KEY] = 't2v';
    }
    const ratio = String(settings.ratio || '16:9').trim();
    if (!(KLING_NATIVE_4K_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = '16:9';
    }
    const dur = String(settings.duration || '5s').trim();
    const durationOptions = isKlingO1FalFamily(modelId)
        ? (KLING_O1_FAL_DURATIONS as readonly string[])
        : (KLING_NATIVE_4K_FAL_DURATIONS as readonly string[]);
    settings.duration = durationOptions.includes(dur) ? dur : '5s';
    if (settings[KLING_NATIVE_4K_SETTINGS_SOUND_KEY] == null) {
        settings[KLING_NATIVE_4K_SETTINGS_SOUND_KEY] = 'off';
    }
    if (settings[KLING_NATIVE_4K_SETTINGS_KEEP_AUDIO_KEY] == null) {
        settings[KLING_NATIVE_4K_SETTINGS_KEEP_AUDIO_KEY] = 'on';
    }
}

export function resolveKlingNative4kFalAspectRatio(
    ratio: string | undefined,
    mode: KlingNative4kFalMode | KlingNative4kFalUiMode = 't2v',
): '16:9' | '9:16' | '1:1' | 'auto' {
    const r = String(ratio || '16:9').trim();
    if (r === '9:16') return '9:16';
    if (r === '1:1') return '1:1';
    if (r === '16:9') return '16:9';
    if (r === 'Auto' || r.toLowerCase() === 'auto') {
        return mode === 'v2v-ref' ? 'auto' : '16:9';
    }
    const [rw, rh] = r.split(':').map(Number);
    if (Number.isFinite(rw) && Number.isFinite(rh) && rh > 0) {
        if (Math.abs(rw - rh) < 0.01) return '1:1';
        return rw / rh > 1 ? '16:9' : '9:16';
    }
    return '16:9';
}

export function resolveKlingNative4kFalDuration(
    duration: string | number | undefined,
    opts?: { maxSec?: number },
): string {
    const n = parseInt(String(duration ?? '5').replace(/\D/g, ''), 10);
    const maxSec = opts?.maxSec ?? 15;
    if (!Number.isFinite(n)) return '5';
    if (n < 3) return '3';
    if (n > maxSec) return String(maxSec);
    return String(n);
}

export function resolveKlingNative4kFalGenerateAudio(
    settings: Record<string, unknown> | undefined,
): boolean {
    return String(settings?.[KLING_NATIVE_4K_SETTINGS_SOUND_KEY] || 'off') === 'on';
}

export function resolveKlingNative4kFalKeepAudio(
    settings: Record<string, unknown> | undefined,
): boolean {
    return String(settings?.[KLING_NATIVE_4K_SETTINGS_KEEP_AUDIO_KEY] || 'on') !== 'off';
}

/**
 * 画布 @1 / @图片1 / @视频2 / @img1 → Fal @ImageN / @ElementN / @VideoN（1-based）。
 * 参考生把图片槽当成角色元素（@ElementN）；其余模式用 @ImageN。
 */
export function convertKlingNative4kFalPromptTags(
    prompt: string,
    strip: Array<{ type: 'image' | 'video' }>,
    opts?: { imageAsElement?: boolean },
): string {
    const imageTag = opts?.imageAsElement ? 'Element' : 'Image';
    const imageIndexBySlot: number[] = [];
    const videoIndexBySlot: number[] = [];
    let imgN = 0;
    let vidN = 0;
    for (let i = 0; i < strip.length; i++) {
        if (strip[i].type === 'video') {
            videoIndexBySlot[i] = vidN;
            vidN += 1;
        } else {
            imageIndexBySlot[i] = imgN;
            imgN += 1;
        }
    }

    return String(prompt || '').replace(/@(?:图片|视频|音频|img)?(\d+)/gi, (full, numStr: string) => {
        const slot = parseInt(numStr, 10);
        if (!Number.isFinite(slot) || slot < 1) return full;
        const idx = slot - 1;
        if (strip.length === 0) {
            const one = Math.max(1, slot);
            if (/视频/i.test(full)) return `@Video${one}`;
            return `@${imageTag}${one}`;
        }
        if (idx >= strip.length) return full;
        if (strip[idx].type === 'video') {
            return `@Video${videoIndexBySlot[idx] + 1}`;
        }
        return `@${imageTag}${imageIndexBySlot[idx] + 1}`;
    });
}

export function buildKlingNative4kFalDefaultReferencePrompt(
    imageCount: number,
    videoCount: number,
    opts?: { imageAsElement?: boolean },
): string {
    const imageTag = opts?.imageAsElement ? 'Element' : 'Image';
    const tags: string[] = [];
    for (let i = 0; i < videoCount; i++) tags.push(`@Video${i + 1}`);
    for (let i = 0; i < imageCount; i++) tags.push(`@${imageTag}${i + 1}`);
    return tags.length > 0 ? `${tags.join(' ')} ` : '';
}

/**
 * Fal KlingV3ComboElementInput：reference_image_urls 至少 1 张。
 * 画布每个角色通常只有正面图，用同一张补齐必填侧面参考。
 */
export function buildKlingNative4kFalElements(imageUrls: string[]): Array<{
    frontal_image_url: string;
    reference_image_urls: string[];
}> {
    return imageUrls
        .map((url) => String(url || '').trim())
        .filter(Boolean)
        .map((url) => ({
            frontal_image_url: url,
            reference_image_urls: [url],
        }));
}

export { resolveGptImage2FalImageUrls as resolveKlingNative4kFalImageUrls };

export async function resolveKlingNative4kFalVideoUrls(
    videoUrls: string[],
    opts: {
        apiKey: string;
        baseUrl: string;
        assetIdByUrl?: Map<string, string | undefined>;
    },
): Promise<string[]> {
    if (videoUrls.length === 0) return [];
    const { resolveFalMediaUrl } = await import('./agentAliyunOssMedia');
    const out: string[] = [];
    for (const raw of videoUrls) {
        const url = String(raw || '').trim();
        if (!url) continue;
        const hosted = await resolveFalMediaUrl(url, {
            apiKey: opts.apiKey,
            baseUrl: opts.baseUrl,
            assetId: opts.assetIdByUrl?.get(url),
            mediaType: 'video',
        });
        if (hosted) out.push(hosted);
    }
    return out;
}
