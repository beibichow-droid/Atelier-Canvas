/**
 * 进当前视窗马上挂。离开再等 1000ms 才卸，避免边缘来回拆节点。
 * 仅节点数 >40 时启用离开迟滞；更小画布直接跟视口走。
 */

export const VISIBILITY_ENTER_MS = 500;
export const VISIBILITY_LEAVE_MS = 1000;
export const VISIBILITY_HYSTERESIS_NODE_THRESHOLD = 40;

/**
 * 节点数 > 100 时默认裁屏外节点和连线；
 * 全局 OSS 模式（> 24 节点）或高密度连线图（> 80 条连线）也提前开启裁切，
 * 避免几十个屏外 OSS 媒体节点与上百条连线长期常驻占满解码纹理和合成预算。
 */
export const CANVAS_CULL_NODE_THRESHOLD = 100;
export const CANVAS_LOCAL_CULL_NODE_THRESHOLD = 40;
export const CANVAS_OSS_CULL_NODE_THRESHOLD = 24;
export const CANVAS_CULL_CONNECTION_THRESHOLD = 80;

export interface CanvasOffscreenCullOptions {
    connectionCount?: number;
    ossMode?: boolean;
    localCacheMode?: boolean;
}

export function shouldCullCanvasOffscreen(
    nodeCount: number,
    options?: CanvasOffscreenCullOptions,
): boolean {
    if (nodeCount > CANVAS_CULL_NODE_THRESHOLD) return true;
    if (options?.ossMode && nodeCount > CANVAS_OSS_CULL_NODE_THRESHOLD) return true;
    if (options?.localCacheMode && nodeCount > CANVAS_LOCAL_CULL_NODE_THRESHOLD) return true;
    if ((options?.connectionCount ?? 0) > CANVAS_CULL_CONNECTION_THRESHOLD) return true;
    return false;
}

/** 缩到 60% 以下：只挂当前窗。 */
export const CANVAS_PRELOAD_MARGIN_STRICT = 1;
/** 未到 100%：当前窗左右再留约一成，邻节点先挂上，拖进来不用等解码。 */
export const CANVAS_PRELOAD_MARGIN_PAN = 1.2;

/**
 * 挂载环带对齐旧版：100% 左右至少留 1.2 屏。
 * 不能因为节点数到 80 就把整窗收成 1.05，否则当前画面边缘的节点不会挂上。
 */
export function resolveCanvasNodePreloadMarginScreens(
    nodeCount: number,
    zoom: number,
    tierCap: number,
    ossCap: number,
): number {
    const z = zoom > 0 ? zoom : 1;
    const zoomPercent = Math.round(z * 100);
    const defaultMargin = nodeCount > 150 ? 1.1 : nodeCount > 80 ? 1.2 : ossCap;
    const zoomMargin =
        zoomPercent < 60
            ? CANVAS_PRELOAD_MARGIN_STRICT
            : zoomPercent < 100
              ? CANVAS_PRELOAD_MARGIN_PAN
              : zoomPercent > 150
                ? 1.1
                : zoomPercent > 80
                  ? 1.2
                  : defaultMargin;
    return Math.min(zoomMargin, tierCap);
}

export type VisibilityHysteresisDecision =
    | 'mount'
    | 'unmount'
    | 'schedule-enter'
    | 'schedule-leave'
    | 'cancel-timer'
    | 'noop';

export function shouldUseVisibilityHysteresis(nodeCount: number): boolean {
    return nodeCount > VISIBILITY_HYSTERESIS_NODE_THRESHOLD;
}

/** 悬停预览：进立即挂、出等 1000ms 再卸，避免扫过节点就拆 <video>。 */
export function decideHoldAfterLeave(input: {
    active: boolean;
    held: boolean;
    reset: boolean;
}): 'on' | 'off' | 'schedule-off' | 'noop' {
    if (input.reset) return 'off';
    if (input.active) return input.held ? 'noop' : 'on';
    if (input.held) return 'schedule-off';
    return 'noop';
}

export function decideVisibilityHysteresis(input: {
    rawOn: boolean;
    mounted: boolean;
    forced: boolean;
    seen: boolean;
    hasTimer: boolean;
}): VisibilityHysteresisDecision {
    const { rawOn, mounted, hasTimer } = input;
    // 已经在当前视窗里就马上挂。再等 500ms 会看起来像屏内节点被裁没了。
    if (rawOn && !mounted) return 'mount';
    if (!rawOn && mounted) {
        return hasTimer ? 'noop' : 'schedule-leave';
    }
    if (rawOn && mounted && hasTimer) return 'cancel-timer';
    return 'noop';
}

export function reuseIdSet(previous: ReadonlySet<string> | undefined, next: Set<string>): Set<string> {
    if (previous && previous.size === next.size) {
        let same = true;
        for (const id of next) {
            if (!previous.has(id)) {
                same = false;
                break;
            }
        }
        if (same) return previous as Set<string>;
    }
    return next;
}

/** qiaodomayi HTe：列表引用不变则复用，避免可见集内容没变时整层 remap。 */
export function reuseNodeArray<T>(previous: readonly T[] | undefined, next: T[]): T[] {
    if (previous && previous.length === next.length) {
        for (let i = 0; i < next.length; i++) {
            if (previous[i] !== next[i]) return next;
        }
        return previous as T[];
    }
    return next;
}
