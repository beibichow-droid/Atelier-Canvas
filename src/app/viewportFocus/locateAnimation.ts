export const LOCATE_ANIMATION_DURATION_MS = 380;
export const LOCATE_ANIMATION_MAX_NODES_DEFAULT = 100;
export const LOCATE_ANIMATION_MAX_NODES_MIN = 50;
export const LOCATE_ANIMATION_MAX_NODES_MAX = 500;
export const LOCATE_ANIMATION_MAX_NODES_STEP = 50;

export function clampLocateAnimationMaxNodes(value: number): number {
    if (!Number.isFinite(value)) return LOCATE_ANIMATION_MAX_NODES_DEFAULT;
    const snapped = Math.round(value / LOCATE_ANIMATION_MAX_NODES_STEP) * LOCATE_ANIMATION_MAX_NODES_STEP;
    return Math.min(
        LOCATE_ANIMATION_MAX_NODES_MAX,
        Math.max(LOCATE_ANIMATION_MAX_NODES_MIN, snapped),
    );
}

/** 节点数超过上限时跳过视口补间，避免大画布定位掉帧。 */
export function resolveLocateAnimationDuration(nodeCount: number, maxNodes: number): number {
    const limit = clampLocateAnimationMaxNodes(maxNodes);
    return nodeCount > limit ? 0 : LOCATE_ANIMATION_DURATION_MS;
}

export function formatLocateAnimationMaxNodesLabel(value: number): string {
    return `${clampLocateAnimationMaxNodes(value)}`;
}
