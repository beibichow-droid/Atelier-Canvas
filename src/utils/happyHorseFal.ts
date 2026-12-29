/** Happy Horse 1.0 - Fal（Comfly /fal → alibaba/happy-horse/*） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const HAPPY_HORSE_FAL_MODEL_ID = 'happy-horse-fal';

export const HAPPY_HORSE_FAL_T2V_PATH = 'alibaba/happy-horse/text-to-video';
export const HAPPY_HORSE_FAL_I2V_PATH = 'alibaba/happy-horse/image-to-video';
export const HAPPY_HORSE_FAL_R2V_PATH = 'alibaba/happy-horse/reference-to-video';
export const HAPPY_HORSE_FAL_EDIT_PATH = 'alibaba/happy-horse/video-edit';

export const HAPPY_HORSE_FAL_DURATIONS = [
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

export const HAPPY_HORSE_FAL_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'] as const;
export const HAPPY_HORSE_FAL_RESOLUTIONS = ['720p', '1080p'] as const;

export type HappyHorseFalMode = 't2v' | 'i2v' | 'r2v' | 'edit';
/**
 * 底栏工作流：常规生产（文/图自动）/ 参考视频 / 视频剪辑。
 * i2v 仅作提交端点，不单独出现在列表里。
 */
export type HappyHorseFalUiMode = 't2v' | 'r2v' | 'edit';
export type HappyHorseFalResolution = '720p' | '1080p';
export type HappyHorseFalAudioSetting = 'auto' | 'origin';
export type HappyHorseFalRefType = 'image' | 'video';

export const HAPPY_HORSE_SETTINGS_WORKFLOW_KEY = 'happyHorseWorkflowMode';
export const HAPPY_HORSE_SETTINGS_AUDIO_KEY = 'happyHorseAudioSetting';

export const HAPPY_HORSE_WORKFLOW_MODE_OPTIONS: Array<{
    value: HappyHorseFalUiMode;
    label: string;
}> = [
    { value: 't2v', label: '常规生产' },
    { value: 'r2v', label: '参考视频' },
    { value: 'edit', label: '视频剪辑' },
];

/** reference-to-video：image_urls 最多 9 张，prompt 用 character1…character9 */
export const HAPPY_HORSE_FAL_MAX_REF_IMAGES = 9;
/** video-edit：reference_image_urls 最多 5 张，prompt 用 @Image1…@Image5 */
export const HAPPY_HORSE_FAL_MAX_EDIT_IMAGES = 5;

export function isHappyHorseFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === HAPPY_HORSE_FAL_MODEL_ID;
}

export function isHappyHorseFalUiMode(value: unknown): value is HappyHorseFalUiMode {
    return value === 't2v' || value === 'r2v' || value === 'edit';
}

export function isHappyHorseFalMode(value: unknown): value is HappyHorseFalMode {
    return isHappyHorseFalUiMode(value) || value === 'i2v';
}

export function resolveHappyHorseFalWorkflowMode(
    settings: Record<string, unknown> | undefined | null,
): HappyHorseFalUiMode {
    const raw = settings?.[HAPPY_HORSE_SETTINGS_WORKFLOW_KEY];
    if (raw === 'r2v' || raw === 'edit') return raw;
    return 't2v';
}

/**
 * 常规生产：无图 → 文生；单图 → 图生；两张及以上 → 参考生。
 * 参考视频 / 视频剪辑原样提交。
 */
export function resolveHappyHorseFalSubmitMode(
    workflow: HappyHorseFalMode | HappyHorseFalUiMode,
    imageCount: number,
): HappyHorseFalMode {
    if (workflow === 'r2v' || workflow === 'edit') return workflow;
    if (imageCount >= 2) return 'r2v';
    if (imageCount > 0) return 'i2v';
    return 't2v';
}

export function applyHappyHorseFalWorkflowModeChange(
    settings: Record<string, unknown>,
    mode: HappyHorseFalMode,
): Record<string, unknown> {
    const uiMode: HappyHorseFalUiMode = mode === 'r2v' || mode === 'edit' ? mode : 't2v';
    return {
        ...settings,
        [HAPPY_HORSE_SETTINGS_WORKFLOW_KEY]: uiMode,
        veoFramesMode: false,
    };
}

export function happyHorseFalWorkflowNeedsSourceVideo(mode: HappyHorseFalMode): boolean {
    return mode === 'edit';
}

export function happyHorseFalWorkflowAcceptsConnectedVideo(mode: HappyHorseFalMode): boolean {
    return mode === 'edit';
}

export function happyHorseFalWorkflowShowsRatio(
    mode: HappyHorseFalMode | HappyHorseFalUiMode,
): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v';
}

export function happyHorseFalWorkflowShowsDuration(
    mode: HappyHorseFalMode | HappyHorseFalUiMode,
): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v';
}

export function happyHorseFalWorkflowShowsAudioSetting(mode: HappyHorseFalMode): boolean {
    return mode === 'edit';
}

export function apiPathForHappyHorseFalMode(mode: HappyHorseFalMode): string {
    switch (mode) {
        case 'i2v':
            return HAPPY_HORSE_FAL_I2V_PATH;
        case 'r2v':
            return HAPPY_HORSE_FAL_R2V_PATH;
        case 'edit':
            return HAPPY_HORSE_FAL_EDIT_PATH;
        default:
            return HAPPY_HORSE_FAL_T2V_PATH;
    }
}

export function normalizeHappyHorseFalNodeSettings(settings: Record<string, unknown>): void {
    const raw = settings[HAPPY_HORSE_SETTINGS_WORKFLOW_KEY];
    settings[HAPPY_HORSE_SETTINGS_WORKFLOW_KEY] =
        raw === 'r2v' || raw === 'edit' ? raw : 't2v';
    const ratio = String(settings.ratio || '16:9').trim();
    if (!(HAPPY_HORSE_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = '16:9';
    }
    const dur = String(settings.duration || '5s').trim();
    settings.duration = (HAPPY_HORSE_FAL_DURATIONS as readonly string[]).includes(
        dur as (typeof HAPPY_HORSE_FAL_DURATIONS)[number],
    )
        ? dur
        : '5s';
    const res = String(settings.resolution || '1080p').trim().toLowerCase().replace(/\s+/g, '');
    settings.resolution = res === '720p' || res === '720' ? '720p' : '1080p';
    const audio = settings[HAPPY_HORSE_SETTINGS_AUDIO_KEY];
    settings[HAPPY_HORSE_SETTINGS_AUDIO_KEY] = audio === 'origin' ? 'origin' : 'auto';
}

export function resolveHappyHorseFalAspectRatio(ratio: string | undefined): string {
    const raw = String(ratio || '16:9').trim();
    if ((HAPPY_HORSE_FAL_RATIOS as readonly string[]).includes(raw as (typeof HAPPY_HORSE_FAL_RATIOS)[number])) {
        return raw;
    }
    if (raw === 'Auto' || raw.toLowerCase() === 'auto') return '16:9';
    const [rw, rh] = raw.split(':').map(Number);
    if (Number.isFinite(rw) && Number.isFinite(rh) && rh > 0) {
        const v = rw / rh;
        if (Math.abs(v - 1) < 0.08) return '1:1';
        if (v > 1.4) return '16:9';
        if (v > 1.1) return '4:3';
        if (v > 0.85) return '1:1';
        if (v > 0.7) return '3:4';
        return '9:16';
    }
    return '16:9';
}

export function resolveHappyHorseFalDuration(duration: string | number | undefined): number {
    const n = parseInt(String(duration ?? '5').replace(/\D/g, ''), 10);
    if (!Number.isFinite(n)) return 5;
    if (n < 3) return 3;
    if (n > 15) return 15;
    return n;
}

export function resolveHappyHorseFalResolution(res?: string): HappyHorseFalResolution {
    const r = String(res || '1080p').trim().toLowerCase().replace(/\s+/g, '');
    return r === '720p' || r === '720' ? '720p' : '1080p';
}

export function resolveHappyHorseFalAudioSetting(
    settings: Record<string, unknown> | undefined | null,
): HappyHorseFalAudioSetting {
    return settings?.[HAPPY_HORSE_SETTINGS_AUDIO_KEY] === 'origin' ? 'origin' : 'auto';
}

/**
 * 画布 @1 / @图片1 / @img1 → r2v 的 characterN；edit 的 @ImageN（按图片槽 1 起）。
 * 视频槽在剪辑模式不转标签（源视频走 video_url）。
 */
export function convertHappyHorseFalPromptTags(
    prompt: string,
    strip: Array<{ type: HappyHorseFalRefType }>,
    mode: HappyHorseFalMode,
): string {
    const imageIndexBySlot: number[] = [];
    let imgN = 0;
    for (let i = 0; i < strip.length; i++) {
        if (strip[i].type === 'image') {
            imageIndexBySlot[i] = imgN;
            imgN += 1;
        }
    }
    const tagForImage = (oneBased: number) =>
        mode === 'edit' ? `@Image${oneBased}` : `character${oneBased}`;

    return String(prompt || '').replace(/@(?:图片|img)?(\d+)/gi, (full, numStr: string) => {
        const slot = parseInt(numStr, 10);
        if (!Number.isFinite(slot) || slot < 1) return full;
        if (strip.length === 0) return tagForImage(slot);
        const idx = slot - 1;
        if (idx >= strip.length) return full;
        if (strip[idx].type === 'video') return full;
        return tagForImage(imageIndexBySlot[idx] + 1);
    });
}

export function happyHorseFalPromptHasReferenceLabels(
    prompt: string,
    mode: HappyHorseFalMode,
): boolean {
    const text = String(prompt || '');
    if (mode === 'edit') return /@Image\d+/i.test(text);
    return /\bcharacter\d+\b/i.test(text);
}

export function buildHappyHorseFalDefaultReferencePrompt(
    imageCount: number,
    mode: HappyHorseFalMode,
): string {
    if (imageCount <= 0) return '';
    const tags: string[] = [];
    for (let i = 0; i < imageCount; i++) {
        tags.push(mode === 'edit' ? `@Image${i + 1}` : `character${i + 1}`);
    }
    return `${tags.join(' ')} `;
}

export { resolveGptImage2FalImageUrls as resolveHappyHorseFalImageUrls };

export async function resolveHappyHorseFalVideoUrls(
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
