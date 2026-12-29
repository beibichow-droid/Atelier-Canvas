/**
 * Comfly AI HappyWan / HappyWan Prime（POST /v1/videos）：
 * - model: `happywan`（标准版） / `happywan-prime`（高速版）
 * - 支持文生视频、图生视频、首尾帧图生视频，轮询 GET /v1/videos/{task_id}
 */

export const HAPPY_WAN_COMFLY_MODEL_ID = 'happywan';
export const HAPPY_WAN_PRIME_COMFLY_MODEL_ID = 'happywan-prime';

export const HAPPY_WAN_COMFLY_MODEL_IDS = [
    HAPPY_WAN_COMFLY_MODEL_ID,
    HAPPY_WAN_PRIME_COMFLY_MODEL_ID,
] as const;

export const HAPPY_WAN_COMFLY_RATIOS = ['Auto', '16:9', '9:16', '1:1', '4:3', '3:4'] as const;
export const HAPPY_WAN_COMFLY_RESOLUTIONS = ['480P', '720P', '1080P'] as const;
export const HAPPY_WAN_COMFLY_DURATIONS: string[] = [
    '自适应',
    ...Array.from({ length: 44 }, (_, i) => `${i + 2}s`),
];

export type HappyWanComflyResolution = (typeof HAPPY_WAN_COMFLY_RESOLUTIONS)[number];

export function isHappyWanComflyModel(modelId: string | undefined | null): boolean {
    const id = String(modelId || '').trim();
    return id === HAPPY_WAN_COMFLY_MODEL_ID || id === HAPPY_WAN_PRIME_COMFLY_MODEL_ID;
}

export function resolveHappyWanComflyApiModel(
    modelId: string | undefined | null,
    modelName?: string | null,
): string {
    const custom = String(modelName || '').trim();
    if (custom) return custom;
    return String(modelId || '').trim() === HAPPY_WAN_PRIME_COMFLY_MODEL_ID
        ? HAPPY_WAN_PRIME_COMFLY_MODEL_ID
        : HAPPY_WAN_COMFLY_MODEL_ID;
}

export function normalizeHappyWanComflyResolution(resolution: string | undefined | null): HappyWanComflyResolution {
    const raw = String(resolution || '').trim().toUpperCase();
    if (raw === '480P' || raw === '480') return '480P';
    if (raw === '1080P' || raw === '1080') return '1080P';
    return '720P';
}

export function normalizeHappyWanComflyDuration(durationUi: string | number | undefined | null): number | undefined {
    if (durationUi === undefined || durationUi === null) return undefined;
    const raw = String(durationUi).trim();
    if (!raw || raw === '自适应' || raw === '-1' || raw.toLowerCase() === 'auto') return undefined;
    const match = raw.match(/^(\d+)\s*s?$/i);
    if (!match) return undefined;
    const sec = Number(match[1]);
    if (!Number.isFinite(sec)) return undefined;
    return Math.min(45, Math.max(2, Math.round(sec)));
}

const HAPPY_WAN_TEXT_SIZE_MAP: Record<HappyWanComflyResolution, Record<string, string>> = {
    '480P': {
        '16:9': '832*480',
        '9:16': '480*832',
        '1:1': '624*624',
        '4:3': '832*480',
        '3:4': '480*832',
    },
    '720P': {
        '16:9': '1280*720',
        '9:16': '720*1280',
        '1:1': '960*960',
        '4:3': '1088*832',
        '3:4': '832*1088',
    },
    '1080P': {
        '16:9': '1920*1080',
        '9:16': '1080*1920',
        '1:1': '1440*1440',
        '4:3': '1632*1248',
        '3:4': '1248*1632',
    },
};

export function resolveHappyWanComflyTextSize(
    resolution: HappyWanComflyResolution,
    ratio: string | undefined | null,
): string | undefined {
    const raw = String(ratio || '').trim();
    if (!raw || raw === 'Auto' || raw.toLowerCase() === 'auto' || raw === '自适应') return undefined;
    return HAPPY_WAN_TEXT_SIZE_MAP[resolution][raw];
}
