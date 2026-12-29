/**
 * 视口裁剪回挂：进屏幕直接显示，不播淡入。
 * 淡入会在松手后让一批节点从 opacity 0 动画到 1，和平移争主线程。
 * 平移仍冻裁切，不在拖动中挂新节点。
 */

const seenMountFadeNodeIds = new Set<string>();
const stickyInViewNodeIds = new Set<string>();
let offscreenCullActive = true;

/** 本地小画布关掉剪裁时，屏外轻壳也留 src；OSS URL 模式会打开剪裁并卸媒体树。 */
export function setCanvasOffscreenCullActive(active: boolean): void {
    offscreenCullActive = active;
}

/** 提前约一屏边距出图，避免节点挂上了图还要等拖到贴边才解码。 */
export const VIEWPORT_ENTER_PAD_PX = 400;
/** 离开余量必须大于进入，避免边缘来回切壳。 */
export const VIEWPORT_LEAVE_PAD_PX = 560;
/** Agent 比普通节点多留一截世界裁剪带，减少短距平移卸载后回挂连闪 */
export const AGENT_VIEWPORT_CULL_EXTRA_WORLD_PX = 560;

/** 视口回挂直接显示，不按类型做淡入。 */
const NO_MOUNT_FADE_TYPES = new Set<string>();

export function resetCanvasViewportMountPolicyForTests(): void {
    seenMountFadeNodeIds.clear();
    stickyInViewNodeIds.clear();
    offscreenCullActive = true;
}

export function shouldSkipCanvasNodeMountFade(nodeType: string): boolean {
    return NO_MOUNT_FADE_TYPES.has(nodeType);
}

export type CanvasCullResistNode = {
    id?: string;
    type?: string;
    isGenerating?: boolean;
    settings?: Record<string, unknown>;
};

/**
 * 文字节点 / Agent 流式写在组件内，运行中屏外卸树会 abort，拖回来只剩旧输出。
 * liveActive：主线程生成视觉标记，覆盖 settings 尚未 commit 的那一帧。
 */
export function canvasNodeResistsOffscreenCull(
    node: CanvasCullResistNode,
    liveActive = false,
): boolean {
    const type = node.type;
    // Agent run requests are consumed by the node component, so it must stay mounted until it starts.
    if (node.settings?._agentRunPending) return true;
    if (type !== 'custom-agent' && type !== 'text-node') return false;
    if (liveActive) return true;
    if (node.isGenerating === true) return true;
    const settings = node.settings;
    if (type === 'custom-agent' && settings?._agentRunning === true) return true;
    if (type === 'text-node' && settings?.textNodeIsAnalyzing === true) return true;
    return false;
}

/** 世界坐标裁剪：Agent 额外外扩，避免刚出视口就被卸树、拖回来连闪。 */
export function canvasNodeIntersectsWorldCullBand(
    node: { type?: string; x: number; y: number; width?: number; height?: number },
    band: { left: number; top: number; right: number; bottom: number },
): boolean {
    const w = node.width ?? 260;
    const h = node.height ?? 200;
    const extra = node.type === 'custom-agent' ? AGENT_VIEWPORT_CULL_EXTRA_WORLD_PX : 0;
    return (
        node.x + w >= band.left - extra &&
        node.x <= band.right + extra &&
        node.y + h >= band.top - extra &&
        node.y <= band.bottom + extra
    );
}

/** 当前仍挂在可见集里时只播一次；卸出可见集后允许再次淡入。 */
export function consumeCanvasNodeMountFade(nodeId: string): boolean {
    if (seenMountFadeNodeIds.has(nodeId)) return false;
    seenMountFadeNodeIds.add(nodeId);
    return true;
}

/** Alt 复制等用户当场造的节点：不要从透明起跳。 */
export function skipCanvasNodeMountFade(nodeIds: Iterable<string>): void {
    for (const id of nodeIds) seenMountFadeNodeIds.add(id);
}

export function isCanvasNodeInViewWithHysteresis(input: {
    screenX: number;
    screenY: number;
    screenW: number;
    screenH: number;
    viewportW: number;
    viewportH: number;
    sticky: boolean;
}): boolean {
    const pad = input.sticky ? VIEWPORT_LEAVE_PAD_PX : VIEWPORT_ENTER_PAD_PX;
    return (
        input.screenX + input.screenW >= -pad &&
        input.screenX <= input.viewportW + pad &&
        input.screenY + input.screenH >= -pad &&
        input.screenY <= input.viewportH + pad
    );
}

export type CanvasNodeScreenRect = {
    screenX: number;
    screenY: number;
    screenW: number;
    screenH: number;
    viewportW: number;
    viewportH: number;
};

/**
 * qiaodomayi 进严出宽：进视口用小余量，出视口用大余量。
 * 离开大余量后解除粘滞，屏外已挂载节点才能卸媒体树（NN：不可见 → src 空）。
 */
export function nextCanvasNodeStickyInView(nodeId: string, screen: CanvasNodeScreenRect): boolean {
    const sticky = stickyInViewNodeIds.has(nodeId);
    const inView = isCanvasNodeInViewWithHysteresis({ ...screen, sticky });
    if (inView) stickyInViewNodeIds.add(nodeId);
    else stickyInViewNodeIds.delete(nodeId);
    return inView;
}

export function shouldOmitOffscreenMediaContent(input: {
    hasStableMediaContent: boolean;
    renderQuality: string;
    inView: boolean;
    shellCandidate: boolean;
}): boolean {
    if (!offscreenCullActive) return false;
    if (!input.hasStableMediaContent || !input.shellCandidate) return false;
    if (input.inView) return false;
    // 视窗外无论画质档，都卸媒体树。灰壳 visibility:hidden 仍占着解码纹理。
    return true;
}

export function retainCanvasViewportMountPolicy(liveNodeIds: Iterable<string>): void {
    const live = liveNodeIds instanceof Set ? liveNodeIds : new Set(liveNodeIds);
    for (const id of seenMountFadeNodeIds) {
        if (!live.has(id)) seenMountFadeNodeIds.delete(id);
    }
    for (const id of stickyInViewNodeIds) {
        if (!live.has(id)) stickyInViewNodeIds.delete(id);
    }
}
