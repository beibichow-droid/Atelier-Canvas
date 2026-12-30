/** Gemini Omni Flash Fal：1.1 与 1.2（google/gemini-omni-flash/v1.x/*） */

import { isGoogleOmniOfficialModel } from '../config/googleOfficialModels';
import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const GEMINI_OMNI_FLASH_FAL_MODEL_ID = 'gemini-omini-flash-fal';
export const GEMINI_OMNI_FLASH_12_FAL_MODEL_ID = 'gemini-omini-flash-1.2-fal';

/** Fal 端点：google/gemini-omni-flash/v1.1/{mode} */
export const GEMINI_OMNI_FLASH_FAL_T2V_PATH = 'google/gemini-omni-flash/v1.1/text-to-video';
export const GEMINI_OMNI_FLASH_FAL_I2V_PATH = 'google/gemini-omni-flash/v1.1/image-to-video';
export const GEMINI_OMNI_FLASH_FAL_R2V_PATH = 'google/gemini-omni-flash/v1.1/reference-to-video';
export const GEMINI_OMNI_FLASH_FAL_EDIT_PATH = 'google/gemini-omni-flash/v1.1/edit';

/** Fal 端点：google/gemini-omni-flash/v1.2/{mode} */
export const GEMINI_OMNI_FLASH_12_FAL_T2V_PATH = 'google/gemini-omni-flash/v1.2/text-to-video';
export const GEMINI_OMNI_FLASH_12_FAL_I2V_PATH = 'google/gemini-omni-flash/v1.2/image-to-video';
export const GEMINI_OMNI_FLASH_12_FAL_R2V_PATH = 'google/gemini-omni-flash/v1.2/reference-to-video';
export const GEMINI_OMNI_FLASH_12_FAL_EDIT_PATH = 'google/gemini-omni-flash/v1.2/edit';
export const GEMINI_OMNI_FLASH_12_FAL_EXTEND_PATH = 'google/gemini-omni-flash/v1.2/extend';
export const GEMINI_OMNI_FLASH_12_FAL_UPSCALE_PATH = 'google/gemini-omni-flash/v1.2/upscale';

/** 1.1 文生/图生/参考：3–10 秒；编辑视频继承原片时长 */
export const GEMINI_OMNI_FLASH_FAL_DURATIONS: string[] = Array.from(
    { length: 8 },
    (_, i) => `${i + 3}s`,
);
/** 1.2 文生/图生/参考：3–15 秒。有尾帧时提交再压到 10 秒。 */
export const GEMINI_OMNI_FLASH_12_FAL_DURATIONS: string[] = Array.from(
    { length: 13 },
    (_, i) => `${i + 3}s`,
);
/** 1.2 延长：新片段 3–10 秒 */
export const GEMINI_OMNI_FLASH_12_FAL_EXTEND_DURATIONS: string[] = Array.from(
    { length: 8 },
    (_, i) => `${i + 3}s`,
);

export const GEMINI_OMNI_FLASH_FAL_RATIOS = ['16:9', '9:16'] as const;
export const GEMINI_OMNI_FLASH_FAL_RESOLUTIONS = ['360p', '720p', '1080p', '4K'] as const;
/** 超分目标必须高于源片，接口只有 720p / 1080p / 4K，默认 1080p */
export const GEMINI_OMNI_FLASH_12_FAL_UPSCALE_RESOLUTIONS = ['720p', '1080p', '4K'] as const;

export type GeminiOmniFlashFalMode = 't2v' | 'i2v' | 'r2v' | 'edit' | 'extend' | 'upscale';
/** 底栏工作流。i2v 仅作提交端点。extend / upscale 只属于 1.2。 */
export type GeminiOmniFlashFalUiMode = 't2v' | 'r2v' | 'edit' | 'extend' | 'upscale';

export const GEMINI_OMNI_FLASH_SETTINGS_WORKFLOW_KEY = 'geminiOmniFlashWorkflowMode';

export const GEMINI_OMNI_FLASH_WORKFLOW_MODE_OPTIONS: Array<{
    value: GeminiOmniFlashFalUiMode;
    label: string;
}> = [
    { value: 't2v', label: '常规生产' },
    { value: 'r2v', label: '视频参考' },
    { value: 'edit', label: '编辑视频' },
];

export const GEMINI_OMNI_FLASH_FAL_MAX_REF_IMAGES = 7;
export const GEMINI_OMNI_FLASH_12_FAL_MAX_REF_IMAGES = 10;
export const GOOGLE_OMNI_OFFICIAL_MAX_REF_IMAGES = 6;
export const GEMINI_OMNI_FLASH_FAL_MAX_REF_VIDEOS = 3;

export function isGeminiOmniFlash12FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GEMINI_OMNI_FLASH_12_FAL_MODEL_ID;
}

/** 具备 Omni 1.2 全五种模式（常规生产 / 视频参考 / 编辑视频 / 延长视频 / 超分视频）的模型 */
export function isGeminiOmniFlash12WorkflowModel(modelId: string | undefined | null): boolean {
    return isGeminiOmniFlash12FalModel(modelId) || isGoogleOmniOfficialModel(modelId);
}

export function isGeminiOmniFlashFalModel(modelId: string | undefined | null): boolean {
    const id = String(modelId || '').trim();
    return id === GEMINI_OMNI_FLASH_FAL_MODEL_ID || id === GEMINI_OMNI_FLASH_12_FAL_MODEL_ID;
}

export function geminiOmniFlashFalMaxRefImages(modelId?: string | null): number {
    if (isGoogleOmniOfficialModel(modelId)) return GOOGLE_OMNI_OFFICIAL_MAX_REF_IMAGES;
    return isGeminiOmniFlash12FalModel(modelId)
        ? GEMINI_OMNI_FLASH_12_FAL_MAX_REF_IMAGES
        : GEMINI_OMNI_FLASH_FAL_MAX_REF_IMAGES;
}

export function isGeminiOmniFlashFalMode(value: unknown): value is GeminiOmniFlashFalMode {
    return (
        value === 't2v' ||
        value === 'i2v' ||
        value === 'r2v' ||
        value === 'edit' ||
        value === 'extend' ||
        value === 'upscale'
    );
}

export function geminiOmniFlashFalWorkflowModeOptions(
    modelId?: string | null,
): Array<{ value: GeminiOmniFlashFalUiMode; label: string }> {
    if (!isGeminiOmniFlash12WorkflowModel(modelId)) return GEMINI_OMNI_FLASH_WORKFLOW_MODE_OPTIONS;
    return [
        ...GEMINI_OMNI_FLASH_WORKFLOW_MODE_OPTIONS,
        { value: 'extend', label: '延长视频' },
        { value: 'upscale', label: '超分视频' },
    ];
}

export function resolveGeminiOmniFlashFalWorkflowMode(
    settings: Record<string, unknown> | undefined | null,
    modelId?: string | null,
): GeminiOmniFlashFalUiMode {
    const raw = settings?.[GEMINI_OMNI_FLASH_SETTINGS_WORKFLOW_KEY];
    if (raw === 'r2v' || raw === 'edit') return raw;
    if (isGeminiOmniFlash12WorkflowModel(modelId) && (raw === 'extend' || raw === 'upscale')) return raw;
    // 旧「图生视频」并入常规生产；按是否带图在提交时再走 i2v
    return 't2v';
}

/**
 * 常规生产：无图 → 文生；单图/首尾帧 → 图生；两张及以上 → 参考视频（多角色）。
 * 视频参考 / 编辑 / 延长 / 超分原样提交。
 */
export function resolveGeminiOmniFlashFalSubmitMode(
    workflow: GeminiOmniFlashFalMode | GeminiOmniFlashFalUiMode,
    opts: {
        imageCount: number;
        framesMode?: boolean;
        hasStart?: boolean;
        hasEnd?: boolean;
    },
): GeminiOmniFlashFalMode {
    if (workflow === 'r2v' || workflow === 'edit' || workflow === 'extend' || workflow === 'upscale') {
        return workflow;
    }
    if (opts.framesMode && (opts.hasStart || opts.hasEnd)) return 'i2v';
    if (opts.imageCount >= 2) return 'r2v';
    if (opts.imageCount > 0) return 'i2v';
    return 't2v';
}

export function applyGeminiOmniFlashFalWorkflowModeChange(
    settings: Record<string, unknown>,
    mode: GeminiOmniFlashFalMode,
    modelId?: string | null,
): Record<string, unknown> {
    const v12 = isGeminiOmniFlash12WorkflowModel(modelId);
    const uiMode: GeminiOmniFlashFalUiMode =
        mode === 'r2v' || mode === 'edit'
            ? mode
            : v12 && (mode === 'extend' || mode === 'upscale')
              ? mode
              : 't2v';
    const next: Record<string, unknown> = {
        ...settings,
        [GEMINI_OMNI_FLASH_SETTINGS_WORKFLOW_KEY]: uiMode,
    };
    if (uiMode !== 't2v') {
        next.veoFramesMode = false;
    }
    if (uiMode === 'upscale') {
        const mapped = resolveGeminiOmniFlash12FalUpscaleResolution(String(settings.resolution || ''));
        next.resolution = mapped === '4k' ? '4K' : mapped;
    }
    if (uiMode === 'extend') {
        const dur = String(settings.duration || '8s');
        if (!GEMINI_OMNI_FLASH_12_FAL_EXTEND_DURATIONS.includes(dur)) {
            const n = parseInt(dur, 10);
            const clamped = !Number.isFinite(n) ? 8 : Math.min(10, Math.max(3, n));
            next.duration = `${clamped}s`;
        }
    }
    return next;
}

export function geminiOmniFlashFalWorkflowNeedsSourceVideo(mode: GeminiOmniFlashFalMode): boolean {
    return mode === 'edit' || mode === 'extend' || mode === 'upscale';
}

export function geminiOmniFlashFalWorkflowUsesReferenceImages(
    mode: GeminiOmniFlashFalMode | GeminiOmniFlashFalUiMode,
): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v';
}

/** 连线/素材条是否接纳视频：编辑、参考、延长、超分 */
export function geminiOmniFlashFalWorkflowAcceptsConnectedVideo(
    mode: GeminiOmniFlashFalMode,
): boolean {
    return mode === 'edit' || mode === 'r2v' || mode === 'extend' || mode === 'upscale';
}

export function geminiOmniFlashFalWorkflowShowsRatio(mode: GeminiOmniFlashFalMode): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v';
}

export function geminiOmniFlashFalWorkflowShowsDuration(mode: GeminiOmniFlashFalMode): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v' || mode === 'extend';
}

export function geminiOmniFlashFalWorkflowShowsResolution(_mode: GeminiOmniFlashFalMode): boolean {
    return true;
}

export function apiPathForGeminiOmniFlashFalMode(
    mode: GeminiOmniFlashFalMode,
    modelId?: string | null,
): string {
    const v12 = isGeminiOmniFlash12FalModel(modelId);
    switch (mode) {
        case 'i2v':
            return v12 ? GEMINI_OMNI_FLASH_12_FAL_I2V_PATH : GEMINI_OMNI_FLASH_FAL_I2V_PATH;
        case 'r2v':
            return v12 ? GEMINI_OMNI_FLASH_12_FAL_R2V_PATH : GEMINI_OMNI_FLASH_FAL_R2V_PATH;
        case 'edit':
            return v12 ? GEMINI_OMNI_FLASH_12_FAL_EDIT_PATH : GEMINI_OMNI_FLASH_FAL_EDIT_PATH;
        case 'extend':
            return GEMINI_OMNI_FLASH_12_FAL_EXTEND_PATH;
        case 'upscale':
            return GEMINI_OMNI_FLASH_12_FAL_UPSCALE_PATH;
        default:
            return v12 ? GEMINI_OMNI_FLASH_12_FAL_T2V_PATH : GEMINI_OMNI_FLASH_FAL_T2V_PATH;
    }
}

export function normalizeGeminiOmniFlashFalNodeSettings(
    settings: Record<string, unknown>,
    modelId?: string | null,
): void {
    const v12 = isGeminiOmniFlash12WorkflowModel(modelId);
    const raw = settings[GEMINI_OMNI_FLASH_SETTINGS_WORKFLOW_KEY];
    if (raw === 'r2v' || raw === 'edit' || (v12 && (raw === 'extend' || raw === 'upscale'))) {
        settings[GEMINI_OMNI_FLASH_SETTINGS_WORKFLOW_KEY] = raw;
    } else {
        settings[GEMINI_OMNI_FLASH_SETTINGS_WORKFLOW_KEY] = 't2v';
    }
    const ratio = String(settings.ratio || '16:9').trim();
    if (!(GEMINI_OMNI_FLASH_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = '16:9';
    }
    const mode = settings[GEMINI_OMNI_FLASH_SETTINGS_WORKFLOW_KEY];
    const durations =
        mode === 'extend'
            ? GEMINI_OMNI_FLASH_12_FAL_EXTEND_DURATIONS
            : v12
              ? GEMINI_OMNI_FLASH_12_FAL_DURATIONS
              : GEMINI_OMNI_FLASH_FAL_DURATIONS;
    const dur = String(settings.duration || '8s').trim();
    settings.duration = durations.includes(dur) ? dur : '8s';
    if (mode === 'upscale') {
        const mapped = resolveGeminiOmniFlash12FalUpscaleResolution(String(settings.resolution || ''));
        settings.resolution = mapped === '4k' ? '4K' : mapped;
        return;
    }
    const res = String(settings.resolution || '720p').trim();
    const mapped = resolveGeminiOmniFlashFalResolution(res);
    settings.resolution = mapped === '4k' ? '4K' : mapped;
}

export function resolveGeminiOmniFlashFalAspectRatio(ratio: string | undefined): '16:9' | '9:16' {
    const r = String(ratio || '16:9').trim();
    if (r === '9:16') return '9:16';
    if (r === '16:9') return '16:9';
    const [rw, rh] = r.split(':').map(Number);
    if (Number.isFinite(rw) && Number.isFinite(rh) && rh > 0) {
        return rw / rh > 1 ? '16:9' : '9:16';
    }
    return '16:9';
}

export function resolveGeminiOmniFlashFalResolution(
    resolution: string | undefined,
): '360p' | '720p' | '1080p' | '4k' {
    const res = String(resolution || '720p').trim().toLowerCase();
    if (res.includes('360')) return '360p';
    if (res.includes('1080')) return '1080p';
    if (res.includes('4k')) return '4k';
    return '720p';
}

export function clampGeminiOmniFlashFalDuration(durationSec: number): number {
    const n = Math.floor(durationSec);
    if (!Number.isFinite(n) || n < 3) return 8;
    return Math.min(10, Math.max(3, n));
}

/** 1.2：常规 3–15 秒；延长、以及带尾帧的图生，最长 10 秒。 */
export function clampGeminiOmniFlash12FalDuration(
    durationSec: number,
    opts?: { mode?: GeminiOmniFlashFalMode; hasEndImage?: boolean },
): number {
    const n = Math.floor(durationSec);
    if (!Number.isFinite(n) || n < 3) return 8;
    const capped =
        opts?.mode === 'extend' || (opts?.mode === 'i2v' && opts.hasEndImage);
    return Math.min(capped ? 10 : 15, Math.max(3, n));
}

export function resolveGeminiOmniFlash12FalUpscaleResolution(
    resolution: string | undefined,
): '720p' | '1080p' | '4k' {
    const res = String(resolution || '1080p').trim().toLowerCase();
    if (res.includes('720') && !res.includes('1080')) return '720p';
    if (res.includes('4k')) return '4k';
    if (res.includes('1080')) return '1080p';
    return '1080p';
}

/**
 * 画布 @1 / @图片1 / @视频2 / @img1 → Fal `<IMAGE_REF_0>` / `<VIDEO_REF_0>`。
 * 序号按参考条槽位（1-based），再按图片/视频各自从 0 起编号。
 */
export function convertGeminiOmniFlashFalPromptTags(
    prompt: string,
    strip: Array<{ type: 'image' | 'video' }>,
): string {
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
            const zero = Math.max(0, slot - 1);
            if (/视频/i.test(full)) return `<VIDEO_REF_${zero}>`;
            return `<IMAGE_REF_${zero}>`;
        }
        if (idx >= strip.length) return full;
        if (strip[idx].type === 'video') {
            return `<VIDEO_REF_${videoIndexBySlot[idx]}>`;
        }
        return `<IMAGE_REF_${imageIndexBySlot[idx]}>`;
    });
}

export function buildGeminiOmniFlashFalDefaultReferencePrompt(
    imageCount: number,
    videoCount: number,
): string {
    const tags: string[] = [];
    for (let i = 0; i < imageCount; i++) tags.push(`<IMAGE_REF_${i}>`);
    for (let i = 0; i < videoCount; i++) tags.push(`<VIDEO_REF_${i}>`);
    return tags.length > 0 ? `${tags.join(' ')} ` : '';
}

export { resolveGptImage2FalImageUrls as resolveGeminiOmniFlashFalImageUrls };

export async function resolveGeminiOmniFlashFalVideoUrls(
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
