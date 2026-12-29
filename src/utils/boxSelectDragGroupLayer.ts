/**
 * 框选组拖：把选中节点临时挂到同一父层，热路径只改父层一次 translate3d。
 *
 * 节点本地 transform 冻结在拖动起点（anchor）；松手后再摊回最终世界坐标并归位。
 * React 若中途把节点抢回 canvas-world，MutationObserver + rAF 会立即重新收养
 * （不依赖下一次 mousemove，避免「按住不动时 API 回传」造成节点与包围框分离）。
 */

const LAYER_ATTR = 'data-box-select-drag-group';

/** 低于此数量不走组层 reparent：文字/音乐/语音等非轻壳节点 appendChild 会整框重栅格化闪一下 */
export const BOX_SELECT_GROUP_LAYER_MIN_COUNT = 12;

/** 远距时更早启用组层：屏上节点多、逐节点写 transform 更重 */
export const BOX_SELECT_GROUP_LAYER_FAR_ZOOM = 0.45;
export const BOX_SELECT_GROUP_LAYER_MIN_COUNT_FAR = 4;

export function shouldUseBoxSelectDragGroupLayer(
    memberCount: number,
    zoom = 1,
): boolean {
    const min =
        zoom > 0 && zoom < BOX_SELECT_GROUP_LAYER_FAR_ZOOM
            ? BOX_SELECT_GROUP_LAYER_MIN_COUNT_FAR
            : BOX_SELECT_GROUP_LAYER_MIN_COUNT;
    return memberCount >= min;
}

interface NodeHome {
    parent: Node;
    nextSibling: Node | null;
    el: HTMLElement;
}

interface GroupLayerSession {
    layer: HTMLElement;
    homes: Map<string, NodeHome>;
    anchors: Map<string, { x: number; y: number }>;
    delta: { x: number; y: number };
    membersDirty: boolean;
    observer: MutationObserver | null;
    repairRafId: number | null;
}

let session: GroupLayerSession | null = null;

function queryNodeEl(nodeId: string): HTMLElement | null {
    const safeId =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(nodeId)
            : nodeId;
    return document.querySelector(`[data-node-id="${safeId}"]`) as HTMLElement | null;
}

function markMembersDirtyAndScheduleRepair(state: GroupLayerSession): void {
    state.membersDirty = true;
    if (state.repairRafId != null) return;
    const schedule =
        typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame
            : (cb: FrameRequestCallback) =>
                  setTimeout(() => cb(Date.now()), 0) as unknown as number;
    state.repairRafId = schedule(() => {
        state.repairRafId = null;
        if (session !== state || !state.membersDirty) return;
        repairBoxSelectDragGroupLayerMembers();
    });
}

function findCanvasWorld(): HTMLElement | null {
    return (
        // 与工具栏同属内容层，避免组拖层越过整个内容层、让节点标签盖住工具栏。
        document.querySelector('.canvas-content') ??
        document.querySelector('[data-canvas-world-layer="front"]') ??
        document.querySelector('.canvas-world')
    ) as HTMLElement | null;
}

function createLayer(world: HTMLElement): HTMLElement {
    const existing = world.querySelector(`[${LAYER_ATTR}]`) as HTMLElement | null;
    if (existing) existing.remove();

    const layer = document.createElement('div');
    layer.setAttribute(LAYER_ATTR, 'true');
    layer.style.cssText = [
        'position:absolute',
        'left:0',
        'top:0',
        'width:0',
        'height:0',
        'z-index:60',
        'pointer-events:none',
        'will-change:transform',
        'transform:translate3d(0px, 0px, 0)',
    ].join(';');
    world.appendChild(layer);
    return layer;
}

function freezeNodeAtAnchor(el: HTMLElement, anchor: { x: number; y: number }): void {
    el.style.transform = `translate3d(${anchor.x}px, ${anchor.y}px, 0)`;
    el.style.willChange = '';
}

function adoptNode(
    state: GroupLayerSession,
    nodeId: string,
    el: HTMLElement,
    anchor: { x: number; y: number },
): void {
    if (!el.isConnected) return;
    el.classList.add('node-dragging-self');

    const alreadyHome = state.homes.get(nodeId);
    if (alreadyHome?.el === el && el.parentElement === state.layer) {
        freezeNodeAtAnchor(el, anchor);
        state.anchors.set(nodeId, anchor);
        return;
    }

    if (!state.homes.has(nodeId) || alreadyHome?.el !== el) {
        state.homes.set(nodeId, {
            parent: el.parentNode as Node,
            nextSibling: el.nextSibling,
            el,
        });
    }

    state.anchors.set(nodeId, anchor);
    freezeNodeAtAnchor(el, anchor);
    if (el.parentElement !== state.layer) {
        state.layer.appendChild(el);
    }
}

/** 组层拖动是否进行中（外壳读 transform 时用来避免把 delta 写进节点本地） */
export function isBoxSelectDragGroupLayerActive(): boolean {
    return session !== null;
}

/** 节点在组层内应保持的本地锚点；无会话或不在组内时返回 null */
export function getBoxSelectDragGroupAnchor(
    nodeId: string,
): { x: number; y: number } | null {
    return session?.anchors.get(nodeId) ?? null;
}

/**
 * 外壳写 transform 时：仅当节点 DOM 仍挂在组层下才冻结锚点。
 * API 回传导致 React 重挂后，旧壳已断开，若仍读锚点会把新壳钉在起点，
 * 而包围框/父层仍带着 delta → 表现为节点与框分离漂移。
 */
export function shouldFreezeBoxSelectDragGroupAnchor(nodeId: string): boolean {
    const state = session;
    if (!state?.anchors.has(nodeId)) return false;
    const home = state.homes.get(nodeId);
    if (!home?.el?.isConnected) return false;
    return home.el.parentElement === state.layer;
}

export function getBoxSelectDragGroupLayerDelta(): { x: number; y: number } {
    return session?.delta ?? { x: 0, y: 0 };
}

/**
 * 开始组层拖动：收养已有节点壳，本地 transform 冻在起点。
 */
export function beginBoxSelectDragGroupLayer(
    nodeElements: Map<string, HTMLElement>,
    anchors: Map<string, { x: number; y: number }>,
): boolean {
    endBoxSelectDragGroupLayer(null);

    const world = findCanvasWorld();
    if (!world || anchors.size === 0) return false;

    const layer = createLayer(world);
    const state: GroupLayerSession = {
        layer,
        homes: new Map(),
        anchors: new Map(),
        delta: { x: 0, y: 0 },
        membersDirty: false,
        observer: null,
        repairRafId: null,
    };
    session = state;

    anchors.forEach((anchor, nodeId) => {
        const el = nodeElements.get(nodeId);
        if (el) adoptNode(state, nodeId, el, anchor);
    });

    // React may replace/reparent a selected node while an API result arrives.
    // Observe structural changes and schedule an immediate rAF repair so the
    // user does not need to keep moving the mouse for membership to heal.
    if (typeof MutationObserver !== 'undefined') {
        state.observer = new MutationObserver((records) => {
            if (session !== state) return;
            for (const record of records) {
                const changed = [...record.addedNodes, ...record.removedNodes];
                for (const changedNode of changed) {
                    if (!(changedNode instanceof HTMLElement)) continue;
                    const directId = changedNode.getAttribute('data-node-id');
                    if (directId && state.anchors.has(directId)) {
                        markMembersDirtyAndScheduleRepair(state);
                        return;
                    }
                    const nestedNode = changedNode.querySelector('[data-node-id]');
                    const nestedId = nestedNode?.getAttribute('data-node-id');
                    if (nestedId && state.anchors.has(nestedId)) {
                        markMembersDirtyAndScheduleRepair(state);
                        return;
                    }
                }
            }
        });
        state.observer.observe(world, { childList: true, subtree: true });
    }

    return true;
}

/** 仅凭 session 补收养（MutationObserver rAF / 无外部 cache 时） */
export function repairBoxSelectDragGroupLayerMembers(): void {
    const state = session;
    if (!state) return;
    state.membersDirty = false;
    state.anchors.forEach((anchor, nodeId) => {
        const home = state.homes.get(nodeId);
        let el =
            home?.el?.isConnected && home.el.getAttribute('data-node-id') === nodeId
                ? home.el
                : null;
        if (!el || el.parentElement !== state.layer) {
            el = queryNodeEl(nodeId);
        }
        if (!el) return;
        if (el.parentElement !== state.layer) {
            adoptNode(state, nodeId, el, anchor);
        } else {
            state.anchors.set(nodeId, anchor);
            freezeNodeAtAnchor(el, anchor);
        }
    });
}

/** 拖动中补收养（Alt 复制晚挂载、或 React 把节点抢回原父级） */
export function ensureBoxSelectDragGroupLayerMembers(
    nodeElements: Map<string, HTMLElement>,
    anchors: Map<string, { x: number; y: number }>,
): void {
    const state = session;
    if (!state) return;
    // Tests/older webviews without MutationObserver keep the explicit repair
    // semantics; modern Chromium takes the O(1) clean fast path.
    if (state.observer && !state.membersDirty) return;
    state.membersDirty = false;

    anchors.forEach((anchor, nodeId) => {
        let el = nodeElements.get(nodeId);
        if (
            !el?.isConnected ||
            el.getAttribute('data-node-id') !== nodeId
        ) {
            el = queryNodeEl(nodeId) ?? undefined;
            if (el) nodeElements.set(nodeId, el);
        }
        if (!el) return;
        if (el.parentElement !== state.layer) {
            adoptNode(state, nodeId, el, anchor);
        } else {
            state.anchors.set(nodeId, anchor);
        }
    });
}

/** 热路径：只写父层一次 transform */
export function setBoxSelectDragGroupLayerDelta(deltaX: number, deltaY: number): void {
    const state = session;
    if (!state) return;
    state.delta = { x: deltaX, y: deltaY };
    state.layer.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0)`;
}

function restoreNodeHome(home: NodeHome): void {
    const { parent, nextSibling, el } = home;
    if (!el.isConnected && !parent) return;

    try {
        if (
            nextSibling &&
            nextSibling.parentNode === parent &&
            nextSibling !== el
        ) {
            parent.insertBefore(el, nextSibling);
        } else if (parent && parent.isConnected) {
            parent.appendChild(el);
        } else {
            const world = findCanvasWorld();
            world?.appendChild(el);
        }
    } catch {
        const world = findCanvasWorld();
        world?.appendChild(el);
    }
}

/** React 删除/换壳前归还 DOM；MutationObserver 在删除后才执行，无法阻止 removeChild 报错。 */
export function restoreBoxSelectDragGroupBeforeUnmount(nodeId: string, el: HTMLElement | null): void {
    const state = session;
    if (!state || !el || state.homes.get(nodeId)?.el !== el || el.parentElement !== state.layer) return;

    const home = state.homes.get(nodeId)!;
    const anchor = state.anchors.get(nodeId);
    if (anchor) {
        el.style.transform = `translate3d(${anchor.x + state.delta.x}px, ${anchor.y + state.delta.y}px, 0)`;
    }
    restoreNodeHome(home);
    state.homes.delete(nodeId);
    // React 完成本次提交后再收养新壳；普通拖动帧仍只更新组层一次 transform。
    markMembersDirtyAndScheduleRepair(state);
}

/**
 * 结束组层：节点归位并写最终世界坐标；positions 为 null 时回到锚点（取消拖动）。
 */
export function endBoxSelectDragGroupLayer(
    positions: ReadonlyMap<string, { x: number; y: number }> | null,
): void {
    const state = session;
    if (!state) return;
    session = null;
    state.observer?.disconnect();
    if (state.repairRafId != null) {
        if (typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(state.repairRafId);
        } else {
            clearTimeout(state.repairRafId);
        }
        state.repairRafId = null;
    }

    // qiaodomayi 松手不跳：先把本地坐标写成最终世界坐标并清掉父层 delta，
    // 再归位。insertBefore 会刷 layout；若此时父层还带着 delta、子节点已是世界坐标，会闪一格。
    state.homes.forEach((home, nodeId) => {
        const el = home.el;
        // React may have removed/replaced this shell before the repair frame ran.
        // Never resurrect a detached old shell on release or project invalidation.
        if (!el.isConnected) return;
        const finalPos =
            positions?.get(nodeId) ?? state.anchors.get(nodeId) ?? null;
        if (finalPos) {
            el.style.transform = `translate3d(${finalPos.x}px, ${finalPos.y}px, 0)`;
        }
        el.style.willChange = '';
        el.classList.remove('node-dragging-self');
    });
    state.layer.style.transform = 'translate3d(0px, 0px, 0)';
    state.delta = { x: 0, y: 0 };

    state.homes.forEach((home) => {
        if (!home.el.isConnected) return;
        restoreNodeHome(home);
    });

    state.layer.remove();
}
