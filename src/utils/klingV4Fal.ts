/** Kling 4.0 - Fal（Comfly /fal → kling/v4/*） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const KLING_V4_FAL_MODEL_ID = 'kling-4.0-fal';

export const KLING_V4_FAL_T2V_PATH = 'kling/v4/text-to-video';
export const KLING_V4_FAL_I2V_PATH = 'kling/v4/image-to-video';
export const KLING_V4_FAL_R2V_PATH = 'kling/v4/reference-to-video';
export const KLING_V4_FAL_EDIT_PATH = 'kling/v4/video-to-video/edit';

/** 3–30 秒 */
export const KLING_V4_FAL_DURATIONS: string[] = Array.from({ length: 28 }, (_, index) => `${index + 3}s`);
export const KLING_V4_FAL_RATIOS = ['Auto', '16:9', '9:16', '1:1', '21:9'] as const;
export const KLING_V4_FAL_RESOLUTIONS = ['720p', '1080p'] as const;

export type KlingV4FalMode = 't2v' | 'i2v' | 'r2v' | 'edit';
/** 底栏：常规生产（文/图自动）/ 参考生视频 / 视频编辑。i2v 只作提交端点。 */
export type KlingV4FalUiMode = 't2v' | 'r2v' | 'edit';
export type KlingV4FalResolution = '720p' | '1080p';
export type KlingV4FalRefType = 'image' | 'video';

export const KLING_V4_FAL_SETTINGS_WORKFLOW_KEY = 'klingV4FalWorkflowMode';

export const KLING_V4_FAL_WORKFLOW_MODE_OPTIONS: Array<{
    value: KlingV4FalUiMode;
    label: string;
}> = [
    { value: 't2v', label: '常规生产' },
    { value: 'r2v', label: '参考生视频' },
    { value: 'edit', label: '视频编辑' },
];

/** reference-to-video：image_urls 最多 10 */
export const KLING_V4_FAL_MAX_REF_IMAGES = 10;
/** reference-to-video：video_urls 最多 5 */
export const KLING_V4_FAL_MAX_REF_VIDEOS = 5;
/** video-to-video/edit：image_urls 与参考生共用上限 */
export const KLING_V4_FAL_MAX_EDIT_IMAGES = 10;

export function isKlingV4FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === KLING_V4_FAL_MODEL_ID;
}

export function isKlingV4FalUiMode(value: unknown): value is KlingV4FalUiMode {
    return value === 't2v' || value === 'r2v' || value === 'edit';
}

export function isKlingV4FalMode(value: unknown): value is KlingV4FalMode {
    return isKlingV4FalUiMode(value) || value === 'i2v';
}

export function resolveKlingV4FalWorkflowMode(
    settings: Record<string, unknown> | undefined | null,
): KlingV4FalUiMode {
    const raw = settings?.[KLING_V4_FAL_SETTINGS_WORKFLOW_KEY];
    if (raw === 'r2v' || raw === 'edit') return raw;
    return 't2v';
}

/** 常规生产：无图文生，单图图生，两张及以上参考生。参考生 / 视频编辑原样提交。 */
export function resolveKlingV4FalSubmitMode(
    workflow: KlingV4FalMode | KlingV4FalUiMode,
    imageCount: number,
): KlingV4FalMode {
    if (workflow === 'r2v' || workflow === 'edit') return workflow;
    if (imageCount >= 2) return 'r2v';
    if (imageCount > 0) return 'i2v';
    return 't2v';
}

export function applyKlingV4FalWorkflowModeChange(
    settings: Record<string, unknown>,
    mode: KlingV4FalMode,
): Record<string, unknown> {
    const uiMode: KlingV4FalUiMode = mode === 'r2v' || mode === 'edit' ? mode : 't2v';
    return {
        ...settings,
        [KLING_V4_FAL_SETTINGS_WORKFLOW_KEY]: uiMode,
        veoFramesMode: false,
    };
}

export function klingV4FalWorkflowNeedsSourceVideo(mode: KlingV4FalMode): boolean {
    return mode === 'edit';
}

export function klingV4FalWorkflowAcceptsConnectedVideo(mode: KlingV4FalMode | KlingV4FalUiMode): boolean {
    return mode === 'r2v' || mode === 'edit';
}

export function klingV4FalWorkflowShowsRatio(mode: KlingV4FalMode | KlingV4FalUiMode): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v';
}

export function klingV4FalWorkflowShowsDuration(mode: KlingV4FalMode | KlingV4FalUiMode): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v' || mode === 'edit';
}

export function apiPathForKlingV4FalMode(mode: KlingV4FalMode): string {
    switch (mode) {
        case 'i2v':
            return KLING_V4_FAL_I2V_PATH;
        case 'r2v':
            return KLING_V4_FAL_R2V_PATH;
        case 'edit':
            return KLING_V4_FAL_EDIT_PATH;
        default:
            return KLING_V4_FAL_T2V_PATH;
    }
}

export function normalizeKlingV4FalNodeSettings(settings: Record<string, unknown>): void {
    const raw = settings[KLING_V4_FAL_SETTINGS_WORKFLOW_KEY];
    settings[KLING_V4_FAL_SETTINGS_WORKFLOW_KEY] = raw === 'r2v' || raw === 'edit' ? raw : 't2v';
    const ratio = String(settings.ratio || '16:9').trim();
    if (!(KLING_V4_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = '16:9';
    }
    const dur = String(settings.duration || '5s').trim();
    settings.duration = KLING_V4_FAL_DURATIONS.includes(dur) ? dur : '5s';
    const res = String(settings.resolution || '1080p').trim().toLowerCase().replace(/\s+/g, '');
    settings.resolution = res === '720p' || res === '720' ? '720p' : '1080p';
}

export function resolveKlingV4FalAspectRatio(
    ratio: string | undefined,
    mode: KlingV4FalMode | KlingV4FalUiMode = 't2v',
): string {
    const raw = String(ratio || '16:9').trim();
    if (raw === 'Auto' || raw.toLowerCase() === 'auto') return mode === 'r2v' ? 'auto' : '16:9';
    if (raw === '16:9' || raw === '9:16' || raw === '1:1' || raw === '21:9') return raw;
    return '16:9';
}

export function resolveKlingV4FalDuration(duration: string | number | undefined): number {
    const n = parseInt(String(duration ?? '5').replace(/\D/g, ''), 10);
    if (!Number.isFinite(n)) return 5;
    if (n < 3) return 3;
    if (n > 30) return 30;
    return n;
}

export function resolveKlingV4FalResolution(res?: string): KlingV4FalResolution {
    const r = String(res || '1080p').trim().toLowerCase().replace(/\s+/g, '');
    return r === '720p' || r === '720' ? '720p' : '1080p';
}

/**
 * 画布 @1 / @图片1 / @视频2 → Fal @ImageN / @VideoN（按类型各自从 1 起）。
 * 文生 / 图生不改写。
 */
export function convertKlingV4FalPromptTags(
    prompt: string,
    strip: Array<{ type: KlingV4FalRefType }>,
    mode: KlingV4FalMode,
): string {
    if (mode !== 'r2v' && mode !== 'edit') return String(prompt || '');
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
            if (/视频/i.test(full)) return `@Video${slot}`;
            return `@Image${slot}`;
        }
        if (idx >= strip.length) return full;
        if (strip[idx].type === 'video') return `@Video${videoIndexBySlot[idx] + 1}`;
        return `@Image${imageIndexBySlot[idx] + 1}`;
    });
}

export function buildKlingV4FalDefaultReferencePrompt(imageCount: number, videoCount: number): string {
    const tags: string[] = [];
    for (let i = 0; i < videoCount; i++) tags.push(`@Video${i + 1}`);
    for (let i = 0; i < imageCount; i++) tags.push(`@Image${i + 1}`);
    return tags.length > 0 ? `${tags.join(' ')} ` : '';
}

export { resolveGptImage2FalImageUrls as resolveKlingV4FalImageUrls };

export async function resolveKlingV4FalVideoUrls(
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
