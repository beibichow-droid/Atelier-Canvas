/** HappyWan Prime 视频延长 - Fal（Comfly /fal → alibaba/happy-wan/prime/extend-video） */

export const HAPPY_WAN_EXTEND_FAL_MODEL_ID = 'happy-wan-extend-fal';
export const HAPPY_WAN_EXTEND_FAL_MODEL_NAME = 'alibaba/happy-wan/prime/extend-video';
export const HAPPY_WAN_EXTEND_FAL_PATH = 'alibaba/happy-wan/prime/extend-video';

/** 源视频之外最多附带的参考视频数（所有视频合计 ≤45s，由上游校验） */
export const HAPPY_WAN_EXTEND_FAL_MAX_REF_VIDEOS = 4;
export const HAPPY_WAN_EXTEND_FAL_MIN_DURATION = 2;
export const HAPPY_WAN_EXTEND_FAL_MAX_DURATION = 45;

export const HAPPY_WAN_EXTEND_FAL_DURATIONS: string[] = [
    '自适应',
    ...Array.from(
        { length: HAPPY_WAN_EXTEND_FAL_MAX_DURATION - HAPPY_WAN_EXTEND_FAL_MIN_DURATION + 1 },
        (_, i) => `${i + HAPPY_WAN_EXTEND_FAL_MIN_DURATION}s`,
    ),
];
export const HAPPY_WAN_EXTEND_FAL_RESOLUTIONS = ['480p', '720p', '1080p'] as const;
/** 输出画幅跟随源视频 */
export const HAPPY_WAN_EXTEND_FAL_RATIOS = ['Auto'] as const;

export type HappyWanExtendFalResolution = (typeof HAPPY_WAN_EXTEND_FAL_RESOLUTIONS)[number];

export function isHappyWanExtendFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === HAPPY_WAN_EXTEND_FAL_MODEL_ID;
}

/** UI 时长 → Fal duration（新增片段秒数）；自适应 → null 由模型决定 */
export function resolveHappyWanExtendFalDuration(durationUi: string | number | undefined): number | null {
    const raw = String(durationUi ?? '5s').trim();
    if (!raw || raw === '自适应' || raw === '-1' || raw.toLowerCase() === 'auto') return null;
    const m = raw.match(/^(\d+)\s*s?$/i);
    if (m) {
        const n = Number(m[1]);
        if (n >= HAPPY_WAN_EXTEND_FAL_MIN_DURATION && n <= HAPPY_WAN_EXTEND_FAL_MAX_DURATION) return n;
    }
    return 5;
}

export function resolveHappyWanExtendFalResolution(res?: string): HappyWanExtendFalResolution {
    const r = String(res || '1080p').trim().toLowerCase().replace(/\s+/g, '');
    if (r.startsWith('480')) return '480p';
    if (r.startsWith('720')) return '720p';
    return '1080p';
}

/**
 * 画布 @1 / @视频2 / 视频1 → Fal「Video N」。
 * 只统计视频槽位：第 1 条视频是被延长的源（Video 1），其后为参考视频。
 */
export function convertHappyWanExtendFalPromptTags(
    prompt: string,
    strip: Array<{ type: string }>,
): string {
    const videoIndexBySlot: number[] = [];
    let vidN = 0;
    for (let i = 0; i < strip.length; i++) {
        if (strip[i].type === 'video') {
            videoIndexBySlot[i] = vidN;
            vidN += 1;
        }
    }
    const fromSlot = (full: string, numStr: string): string => {
        const slot = parseInt(numStr, 10);
        if (!Number.isFinite(slot) || slot < 1) return full;
        if (/视频/.test(full)) return `Video ${slot}`;
        const idx = slot - 1;
        if (idx < strip.length && strip[idx].type === 'video') return `Video ${videoIndexBySlot[idx] + 1}`;
        return full;
    };
    return String(prompt || '')
        .replace(/@(?:视频)?(\d+)/g, fromSlot)
        .replace(/视频(\d+)/g, fromSlot);
}

export async function resolveHappyWanExtendFalVideoUrls(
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
