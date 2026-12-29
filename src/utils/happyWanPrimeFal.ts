/** HappyWan Prime - Fal（Comfly /fal → alibaba/happy-wan/prime/*）：文生 / 首尾帧 / 参考生合并为一个画布模型 */

export const HAPPY_WAN_PRIME_FAL_MODEL_ID = 'happy-wan-prime-fal';
export const HAPPY_WAN_PRIME_FAL_MODEL_NAME = 'alibaba/happy-wan/prime';

export const HAPPY_WAN_PRIME_FAL_T2V_PATH = 'alibaba/happy-wan/prime/text-to-video';
export const HAPPY_WAN_PRIME_FAL_I2V_PATH = 'alibaba/happy-wan/prime/image-to-video';
export const HAPPY_WAN_PRIME_FAL_R2V_PATH = 'alibaba/happy-wan/prime/reference-to-video';

export const HAPPY_WAN_PRIME_FAL_MAX_IMAGE_URLS = 50;
export const HAPPY_WAN_PRIME_FAL_MAX_VIDEO_URLS = 10;
export const HAPPY_WAN_PRIME_FAL_MAX_AUDIO_URLS = 10;

/** Auto → adaptive（有素材时跟随素材画幅） */
export const HAPPY_WAN_PRIME_FAL_RATIOS = ['Auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;
export const HAPPY_WAN_PRIME_FAL_RESOLUTIONS = ['480p', '720p', '1080p'] as const;
export const HAPPY_WAN_PRIME_FAL_DURATIONS: string[] = ['自适应', ...Array.from({ length: 44 }, (_, i) => `${i + 2}s`)];

export type HappyWanPrimeFalMode = 't2v' | 'i2v' | 'r2v';

export function isHappyWanPrimeFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === HAPPY_WAN_PRIME_FAL_MODEL_ID;
}

/** 首尾帧模式且有帧图 → 图生；否则有任意参考素材 → 参考生；都没有 → 文生 */
export function resolveHappyWanPrimeFalMode(params: {
    framesMode: boolean;
    hasStartFrame: boolean;
    hasEndFrame: boolean;
    refCount: number;
}): HappyWanPrimeFalMode {
    if (params.framesMode && (params.hasStartFrame || params.hasEndFrame)) return 'i2v';
    return params.refCount > 0 ? 'r2v' : 't2v';
}

export function apiPathForHappyWanPrimeFal(mode: HappyWanPrimeFalMode): string {
    if (mode === 'i2v') return HAPPY_WAN_PRIME_FAL_I2V_PATH;
    if (mode === 'r2v') return HAPPY_WAN_PRIME_FAL_R2V_PATH;
    return HAPPY_WAN_PRIME_FAL_T2V_PATH;
}

export function resolveHappyWanPrimeFalAspectRatio(ratio: string | undefined): string {
    const raw = String(ratio ?? 'Auto').trim();
    if ((HAPPY_WAN_PRIME_FAL_RATIOS as readonly string[]).includes(raw) && raw !== 'Auto') return raw;
    return 'adaptive';
}
