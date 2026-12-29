export const OUTPUT_FILENAME = 'reversed_video.mp4';
export const SOURCE_VIDEO_REVERSE = 'video_reverse';
export const NODE_LABEL = '时序倒置';

export const ERR_NO_VIDEO_ENCODER =
    '当前浏览器不支持视频编码（WebCodecs），无法在本地处理。请更换浏览器（推荐最新版 Chrome/Edge）';
export const ERR_NO_VIDEO_TRACK = '未找到视频轨道';
export const ERR_EMPTY_SOURCE = '源视频地址为空';
export const ERR_NO_NODE_FACTORY = '无法创建节点';
export const ERR_REVERSE_FAILED = '视频倒序处理失败';
export const MSG_REVERSING = '正在倒序处理视频...';
export const MSG_SAVING = '正在保存倒序视频...';
export const MSG_SUCCESS = '视频倒序处理成功，已添加为新节点';
export const MSG_CANCELLED = '已取消视频倒序';

export type ReverseRange = { start: number; end: number };

export function reverseOrder(count: number): number[] {
    const out = new Array(Math.max(0, count));
    for (let i = 0; i < out.length; i++) out[i] = out.length - 1 - i;
    return out;
}

/** 用每帧自身时长重新累加时间戳，顺序翻转，总时长不变 */
export function reverseTimeline(durations: number[]): {
    order: number[];
    timestamps: number[];
    totalDuration: number;
} {
    const order = reverseOrder(durations.length);
    const timestamps = new Array(order.length);
    let t = 0;
    for (let i = 0; i < order.length; i++) {
        timestamps[i] = t;
        t += Number(durations[order[i]]) || 0;
    }
    return { order, timestamps, totalDuration: t };
}

export function clampReverseRange(start: number, end: number, total: number): ReverseRange {
    const duration = Number.isFinite(total) && total > 0 ? total : 0;
    if (!(duration > 0)) {
        const safeStart = Math.max(0, Number.isFinite(start) ? start : 0);
        const safeEnd = Math.max(safeStart + 0.02, Number.isFinite(end) ? end : safeStart + 0.02);
        return { start: safeStart, end: safeEnd };
    }
    const nextStart = Math.max(0, Math.min(Number.isFinite(start) ? start : 0, Math.max(0, duration - 0.02)));
    const nextEnd = Math.max(nextStart + 0.02, Math.min(Number.isFinite(end) ? end : duration, duration));
    return { start: nextStart, end: nextEnd };
}

export function sourceTimeForReverseFrame(index: number, frameCount: number, start: number, end: number): number {
    const range = clampReverseRange(start, end, Math.max(end, start + 0.02));
    const clip = Math.max(0.02, range.end - range.start);
    if (frameCount <= 1) return range.end - 0.001;
    return range.end - (index / Math.max(1, frameCount - 1)) * Math.max(0, clip - 0.001);
}

export function checkReversePrecondition(probe: { hasVideoTrack?: boolean } | null | undefined): string | null {
    if (!probe || probe.hasVideoTrack !== true) return ERR_NO_VIDEO_TRACK;
    return null;
}

export function toFriendlyReverseError(error: unknown, fallback = ERR_REVERSE_FAILED): string {
    if (error && typeof error === 'object' && (error as { cancelled?: boolean }).cancelled) {
        return MSG_CANCELLED;
    }
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    return message || fallback;
}
