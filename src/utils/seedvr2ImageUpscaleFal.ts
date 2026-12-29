/**
 * SeedVR2 图片放大（Fal）：fal-ai/seedvr/upscale/image
 * upscale_mode：factor 直接倍率；target 按目标分辨率推算倍率。
 */

export const SEEDVR2_IMAGE_UPSCALE_MODEL_ID = 'seedvr2-upscale-image';
export const SEEDVR2_IMAGE_UPSCALE_API_PATH = 'fal-ai/seedvr/upscale/image';
export const SEEDVR2_IMAGE_UPSCALE_API_MODEL = 'fal-ai/seedvr/upscale/image';

export const SEEDVR2_UPSCALE_MODES = ['factor', 'target'] as const;
export type Seedvr2UpscaleMode = (typeof SEEDVR2_UPSCALE_MODES)[number];

export const SEEDVR2_TARGET_RESOLUTIONS = ['720p', '1080p', '1440p', '2160p'] as const;
export type Seedvr2TargetResolution = (typeof SEEDVR2_TARGET_RESOLUTIONS)[number];

export const SEEDVR2_OUTPUT_FORMATS = ['png', 'jpg', 'webp'] as const;
export type Seedvr2OutputFormat = (typeof SEEDVR2_OUTPUT_FORMATS)[number];

/** UI 倍率档：覆盖文档 1–10 范围，常用档位优先 */
export const SEEDVR2_FACTOR_CHOICES = [1, 2, 3, 4, 5, 6, 8, 10] as const;
export type Seedvr2FactorChoice = (typeof SEEDVR2_FACTOR_CHOICES)[number];

export const SEEDVR2_FACTOR_MIN = 1;
export const SEEDVR2_FACTOR_MAX = 10;
export const SEEDVR2_FACTOR_DEFAULT = 2;
export const SEEDVR2_NOISE_MIN = 0;
export const SEEDVR2_NOISE_MAX = 1;
export const SEEDVR2_NOISE_STEP = 0.001;
export const SEEDVR2_NOISE_DEFAULT = 0.1;
export const SEEDVR2_OUTPUT_FORMAT_DEFAULT: Seedvr2OutputFormat = 'jpg';
export const SEEDVR2_TARGET_RESOLUTION_DEFAULT: Seedvr2TargetResolution = '1080p';
export const SEEDVR2_UPSCALE_MODE_DEFAULT: Seedvr2UpscaleMode = 'factor';

export function isSeedvr2ImageUpscaleModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SEEDVR2_IMAGE_UPSCALE_MODEL_ID;
}

export function normalizeSeedvr2UpscaleMode(value: unknown): Seedvr2UpscaleMode {
    return String(value || '').trim() === 'target' ? 'target' : 'factor';
}

export function clampSeedvr2UpscaleFactor(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return SEEDVR2_FACTOR_DEFAULT;
    const clamped = Math.min(SEEDVR2_FACTOR_MAX, Math.max(SEEDVR2_FACTOR_MIN, n));
    return Math.round(clamped * 1000) / 1000;
}

export function normalizeSeedvr2TargetResolution(value: unknown): Seedvr2TargetResolution {
    const raw = String(value || '').trim().toLowerCase();
    if (raw === '720p') return '720p';
    if (raw === '1440p') return '1440p';
    if (raw === '2160p' || raw === '4k') return '2160p';
    return '1080p';
}

export function clampSeedvr2NoiseScale(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return SEEDVR2_NOISE_DEFAULT;
    const clamped = Math.min(SEEDVR2_NOISE_MAX, Math.max(SEEDVR2_NOISE_MIN, n));
    return Math.round(clamped / SEEDVR2_NOISE_STEP) * SEEDVR2_NOISE_STEP;
}

export function normalizeSeedvr2OutputFormat(value: unknown): Seedvr2OutputFormat {
    const raw = String(value || '').trim().toLowerCase();
    if (raw === 'png') return 'png';
    if (raw === 'webp') return 'webp';
    if (raw === 'jpg' || raw === 'jpeg') return 'jpg';
    return 'jpg';
}

export function normalizeSeedvr2Seed(value: unknown): number | undefined {
    if (value === '' || value == null) return undefined;
    const n = Number(value);
    if (!Number.isInteger(n)) return undefined;
    return n;
}

export function buildSeedvr2ImageUpscaleInput(options: {
    imageUrl: string;
    upscaleMode: Seedvr2UpscaleMode;
    upscaleFactor?: number;
    targetResolution?: string;
    noiseScale?: number;
    outputFormat?: string;
    seed?: number | null;
}): Record<string, unknown> {
    const mode = normalizeSeedvr2UpscaleMode(options.upscaleMode);
    const body: Record<string, unknown> = {
        image_url: options.imageUrl,
        upscale_mode: mode,
        noise_scale: clampSeedvr2NoiseScale(options.noiseScale),
        output_format: normalizeSeedvr2OutputFormat(options.outputFormat),
    };
    if (mode === 'target') {
        body.target_resolution = normalizeSeedvr2TargetResolution(options.targetResolution);
    } else {
        body.upscale_factor = clampSeedvr2UpscaleFactor(options.upscaleFactor);
    }
    const seed = normalizeSeedvr2Seed(options.seed);
    if (seed !== undefined) body.seed = seed;
    return body;
}
