/**
 * SoonStudio Seedance 2.6 / 2.6 Flash 纯常量与设置规范化（零依赖，避免循环导入）
 * - https://soonstudio.ai/model/doubao/doubao-seedance-2-6
 * - https://soonstudio.ai/model/doubao/doubao-seedance-2-6-flash
 * - POST {soonOrigin}/seedance/v3/contents/generations/tasks
 * - GET  {soonOrigin}/seedance/v3/contents/generations/tasks/{task_id}
 */

export const SEEDANCE_26_SOON_MODEL_ID = 'seedance-2.6-soon';
export const SEEDANCE_26_SOON_API_MODEL = 'doubao-seedance-2.6';
export const SEEDANCE_26_FLASH_SOON_MODEL_ID = 'seedance-2.6-flash-soon';
export const SEEDANCE_26_FLASH_SOON_API_MODEL = 'doubao-seedance-2.6-flash';
export const SEEDANCE_26_SOON_BASE_URL = 'https://api.soonstudio.ai';
export const SEEDANCE_26_SOON_TASKS_PATH = '/seedance/v3/contents/generations/tasks';

export const SEEDANCE_26_SOON_RATIOS = ['Auto', '16:9', '4:3', '1:1', '3:4', '9:16', '21:9'] as const;
export const SEEDANCE_26_SOON_RESOLUTIONS = ['720p', 'native1080p', 'native4k', '1080p', '4k'] as const;
export const SEEDANCE_26_FLASH_SOON_RESOLUTIONS = ['720p', 'native1080p'] as const;
export const SEEDANCE_26_SOON_DEFAULT_RESOLUTION = '720p';
export const SEEDANCE_26_SOON_DEFAULT_DURATION = '5s';
export const SEEDANCE_26_SOON_DURATIONS: string[] = [
    '自适应',
    ...Array.from({ length: 27 }, (_, index) => `${index + 4}s`),
];

export const SEEDANCE_26_SOON_BITRATE_MODES = ['standard', 'high'] as const;
export const SEEDANCE_26_SOON_OUTPUT_FORMATS = ['mp4', 'mov'] as const;
export const SEEDANCE_26_SOON_TASK_TYPES = ['auto', 'reference', 'edit', 'extend'] as const;

export const SEEDANCE_26_SOON_WATERMARK_KEY = 'seedanceWatermark';
export const SEEDANCE_26_SOON_RETURN_LAST_FRAME_KEY = 'seedanceReturnLastFrame';
export const SEEDANCE_26_SOON_WEB_SEARCH_KEY = 'seedanceVolcMcpWebSearch';
export const SEEDANCE_26_SOON_BITRATE_KEY = 'seedanceBitrateMode';
export const SEEDANCE_26_SOON_OUTPUT_FORMAT_KEY = 'seedanceOutputFormat';

export type Seedance26SoonResolution = (typeof SEEDANCE_26_SOON_RESOLUTIONS)[number];
export type Seedance26SoonBitrateMode = (typeof SEEDANCE_26_SOON_BITRATE_MODES)[number];
export type Seedance26SoonOutputFormat = (typeof SEEDANCE_26_SOON_OUTPUT_FORMATS)[number];
export type Seedance26SoonTaskType = (typeof SEEDANCE_26_SOON_TASK_TYPES)[number];
export type Seedance26SoonWorkflowMode = 'frames' | Seedance26SoonTaskType;

export const SEEDANCE_26_SOON_MEDIA_LIMITS = { images: 30, videos: 10, audios: 10, total: 50 } as const;
export const SEEDANCE_26_FLASH_SOON_MEDIA_LIMITS = { images: 10, videos: 5, audios: 5, total: 20 } as const;

export function isSeedance26FlashSoonModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SEEDANCE_26_FLASH_SOON_MODEL_ID;
}

export function isSeedance26SoonModel(modelId: string | undefined | null): boolean {
    const id = String(modelId || '').trim();
    return id === SEEDANCE_26_SOON_MODEL_ID || id === SEEDANCE_26_FLASH_SOON_MODEL_ID;
}

export function seedance26SoonApiModel(modelId: string | undefined | null): string {
    return isSeedance26FlashSoonModel(modelId)
        ? SEEDANCE_26_FLASH_SOON_API_MODEL
        : SEEDANCE_26_SOON_API_MODEL;
}

/** Soon Playground 默认渠道分组：2.6 为 sd-global，2.6-flash 为 default。 */
export function seedance26SoonDefaultChannelGroup(modelId: string | undefined | null): 'sd-global' | 'default' {
    return isSeedance26FlashSoonModel(modelId) ? 'default' : 'sd-global';
}

export function seedance26SoonMediaLimits(modelId: string | undefined | null) {
    return isSeedance26FlashSoonModel(modelId)
        ? SEEDANCE_26_FLASH_SOON_MEDIA_LIMITS
        : SEEDANCE_26_SOON_MEDIA_LIMITS;
}

export function seedance26SoonResolutions(modelId: string | undefined | null): readonly string[] {
    return isSeedance26FlashSoonModel(modelId)
        ? SEEDANCE_26_FLASH_SOON_RESOLUTIONS
        : SEEDANCE_26_SOON_RESOLUTIONS;
}

export function resolveSeedance26SoonResolution(
    raw: string | undefined | null,
    modelId?: string | null,
): Seedance26SoonResolution {
    const allowed = seedance26SoonResolutions(modelId);
    const cleaned = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
    if (cleaned === 'native1080p') return 'native1080p';
    if (cleaned === 'native4k') {
        return allowed.includes('native4k') ? 'native4k' : 'native1080p';
    }
    if (cleaned === '1080p' || cleaned === '1080') {
        return allowed.includes('1080p') ? '1080p' : 'native1080p';
    }
    if (cleaned === '4k' || cleaned === '2160p' || cleaned === '2160') {
        return allowed.includes('4k') ? '4k' : 'native1080p';
    }
    return SEEDANCE_26_SOON_DEFAULT_RESOLUTION;
}

export function resolveSeedance26SoonRatio(raw: string | undefined | null): string {
    const value = String(raw || '').trim();
    if (!value || value === 'Auto' || value.toLowerCase() === 'auto' || value === 'adaptive' || value === '自适应') {
        return 'adaptive';
    }
    if (
        (SEEDANCE_26_SOON_RATIOS as readonly string[]).includes(value) &&
        value !== 'Auto'
    ) {
        return value;
    }
    return 'adaptive';
}

export function resolveSeedance26SoonDuration(raw: string | number | undefined | null): number {
    const text = String(raw ?? '').trim();
    if (!text || text === '自适应' || text === '-1' || /^auto$/i.test(text)) {
        return text === '自适应' || text === '-1' || /^auto$/i.test(text) ? -1 : 5;
    }
    const seconds = Number.parseInt(text.replace(/s$/i, ''), 10);
    if (!Number.isFinite(seconds)) return 5;
    if (seconds === -1) return -1;
    return Math.min(30, Math.max(4, seconds));
}

export function resolveSeedance26SoonBitrateMode(
    settings?: Record<string, unknown> | null,
): Seedance26SoonBitrateMode {
    const raw = String(settings?.[SEEDANCE_26_SOON_BITRATE_KEY] ?? 'standard').trim().toLowerCase();
    return raw === 'high' ? 'high' : 'standard';
}

export function resolveSeedance26SoonOutputFormat(
    settings?: Record<string, unknown> | null,
): Seedance26SoonOutputFormat {
    const raw = String(settings?.[SEEDANCE_26_SOON_OUTPUT_FORMAT_KEY] ?? 'mp4').trim().toLowerCase();
    return raw === 'mov' ? 'mov' : 'mp4';
}

export function resolveSeedance26SoonWebSearch(
    settings?: Record<string, unknown> | null,
): 'true' | 'false' {
    const raw = settings?.[SEEDANCE_26_SOON_WEB_SEARCH_KEY];
    return raw === true || String(raw || '').toLowerCase() === 'true' ? 'true' : 'false';
}

export function resolveSeedance26SoonWatermark(
    settings?: Record<string, unknown> | null,
): 'true' | 'false' {
    const raw = settings?.[SEEDANCE_26_SOON_WATERMARK_KEY];
    return raw === true || String(raw || '').toLowerCase() === 'true' ? 'true' : 'false';
}

export function resolveSeedance26SoonReturnLastFrame(
    settings?: Record<string, unknown> | null,
): boolean {
    return settings?.[SEEDANCE_26_SOON_RETURN_LAST_FRAME_KEY] === true;
}

export function resolveSeedance26SoonSeed(settings?: Record<string, unknown> | null): string {
    const raw = String(settings?.seed ?? '').trim();
    if (!raw || raw === '-1') return '-1';
    return /^-?\d+$/.test(raw) ? raw : '-1';
}

export function resolveSeedance26SoonWorkflowMode(
    settings?: Record<string, unknown> | null,
): Seedance26SoonWorkflowMode {
    const explicit = String(settings?.seedance25WorkflowMode || '').trim();
    if (
        explicit === 'auto' ||
        explicit === 'reference' ||
        explicit === 'edit' ||
        explicit === 'extend' ||
        explicit === 'frames'
    ) {
        return explicit;
    }
    return settings?.veoFramesMode ? 'frames' : 'auto';
}

export function resolveSeedance26SoonOmniTaskType(
    mode: Seedance26SoonWorkflowMode,
): Seedance26SoonTaskType {
    return mode === 'frames' ? 'auto' : mode;
}

export function normalizeSeedance26SoonNodeSettings(
    modelId: string,
    settings: Record<string, unknown>,
): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (
        !ratio ||
        ratio === 'Auto' ||
        ratio.toLowerCase() === 'auto' ||
        ratio === 'adaptive' ||
        ratio === '自适应' ||
        !(SEEDANCE_26_SOON_RATIOS as readonly string[]).includes(ratio)
    ) {
        settings.ratio = 'Auto';
    }
    settings.resolution = resolveSeedance26SoonResolution(
        settings.resolution as string | undefined,
        modelId,
    );
    const durRaw = String(settings.duration || SEEDANCE_26_SOON_DEFAULT_DURATION).trim();
    if (durRaw === '自适应' || durRaw === '-1' || /^auto$/i.test(durRaw)) {
        settings.duration = '自适应';
    } else {
        const sec = Number.parseInt(durRaw.replace(/s$/i, ''), 10);
        settings.duration = Number.isFinite(sec) && sec >= 4 && sec <= 30
            ? `${sec}s`
            : SEEDANCE_26_SOON_DEFAULT_DURATION;
    }
    if (settings.seedanceGenerateAudio == null) settings.seedanceGenerateAudio = true;
    settings[SEEDANCE_26_SOON_BITRATE_KEY] = resolveSeedance26SoonBitrateMode(settings);
    settings[SEEDANCE_26_SOON_OUTPUT_FORMAT_KEY] = resolveSeedance26SoonOutputFormat(settings);
    if (settings[SEEDANCE_26_SOON_RETURN_LAST_FRAME_KEY] == null) {
        settings[SEEDANCE_26_SOON_RETURN_LAST_FRAME_KEY] = false;
    }
    if (settings[SEEDANCE_26_SOON_WEB_SEARCH_KEY] == null) {
        settings[SEEDANCE_26_SOON_WEB_SEARCH_KEY] = false;
    }
    if (settings[SEEDANCE_26_SOON_WATERMARK_KEY] == null) {
        settings[SEEDANCE_26_SOON_WATERMARK_KEY] = false;
    }
    const mode = resolveSeedance26SoonWorkflowMode(settings);
    settings.seedance25WorkflowMode = mode;
    settings.veoFramesMode = mode === 'frames';
}
