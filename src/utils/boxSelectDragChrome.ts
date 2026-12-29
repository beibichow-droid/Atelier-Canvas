/**
 * Ctrl+框选多选拖动：包围框、顶栏、「+」跟手。React 重渲染冲掉 transform 后可重放位移。
 */

import type { CanvasNode } from '../types';
import { calculateBoxSelectBounds } from './groupHelpers';
import { applyFrameAboveToolbarWrapStyleToElement, FRAME_ABOVE_TOOLBAR_GAP, type GroupToolbarBounds } from './selectionFrameStyles';
import { canvasToolbarClearance } from './canvasNodeLabelScale';

/** 框选工具条须越过选区顶排节点的标题，不能只贴节点外沿 */
export const BOX_SELECT_TOOLBAR_GAP = canvasToolbarClearance(FRAME_ABOVE_TOOLBAR_GAP);
import { getCanvasNodeDragLivePosition } from './canvasNodeDragLive';

export function queryNodeElementById(nodeId: string): HTMLElement | null {
    const safeId =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(nodeId)
            : nodeId;
    return document.querySelector(`[data-node-id="${safeId}"]`) as HTMLElement | null;
}

function parseStylePx(value: string | undefined): number | null {
    if (!value) return null;
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : null;
}

/** 从节点壳 inline transform / left+top 读取当前世界坐标（API 回传后可能与 React x/y 短暂不一致） */
export function readNodeWorldPositionFromDom(
    nodeId: string,
    fallback: { x: number; y: number },
    el?: HTMLElement | null,
): { x: number; y: number } {
    const target = el ?? queryNodeElementById(nodeId);
    if (!target) return fallback;
    const left = parseStylePx(target.style.left);
    const top = parseStylePx(target.style.top);
    const fromBox =
        left != null && top != null ? { x: left, y: top } : null;

    const inline = target.style.transform?.trim() ?? '';
    if (inline) {
        const match =
            inline.match(/translate3d\(\s*([-\d.]+)px\s*,\s*([-\d.]+)px/i) ||
            inline.match(/translate\(\s*([-\d.]+)px\s*,\s*([-\d.]+)px/i);
        if (match) {
            const x = parseFloat(match[1]);
            const y = parseFloat(match[2]);
            if (Number.isFinite(x) && Number.isFinite(y)) {
                // 空态比例过渡期间 transform 被置为 translate(0,0)，真实坐标在 left/top
                const isIdentity = Math.abs(x) < 0.01 && Math.abs(y) < 0.01;
                if (isIdentity) return fromBox ?? fallback;
                return { x, y };
            }
        }
    }
    return fromBox ?? fallback;
}

/** Alt 复制 / 拖动起手：live 优先，其次 DOM 壳，最后才用 React x/y */
export function resolveNodeWorldPosition(
    nodeId: string,
    fallback: { x: number; y: number },
    el?: HTMLElement | null,
): { x: number; y: number } {
    const live = getCanvasNodeDragLivePosition(nodeId);
    if (live) return { x: live.x, y: live.y };
    return readNodeWorldPositionFromDom(nodeId, fallback, el);
}

/**
 * 框选命中必须以用户当前看到的位置为准。
 *
 * Alt 复制拖动松手后，生成结果/缩略图等异步回填可能短暂把 React node.x/y
 * 覆盖回复制起点，而节点壳仍由 release live/DOM 保持在最终位置。若直接用
 * node.x/y 做命中，远处的副本会像“幽灵节点”一样在原位置被框选。
 */
export function doesVisibleNodeIntersectWorldRect(
    node: CanvasNode,
    rect: { left: number; top: number; right: number; bottom: number },
    el?: HTMLElement | null,
): boolean {
    const position = resolveNodeWorldPosition(
        node.id,
        { x: node.x, y: node.y },
        el,
    );
    const width = Number.isFinite(node.width) ? node.width : 260;
    const height = Number.isFinite(node.height) ? node.height : 200;
    return (
        position.x < rect.right &&
        position.x + width > rect.left &&
        position.y < rect.bottom &&
        position.y + height > rect.top
    );
}

/** 将单个节点壳 transform 与 state 对齐（清除拖动期 DOM 直驱残留） */
export function syncNodeElementTransformToState(
    node: CanvasNode,
    el?: HTMLElement | null,
): void {
    const target = el ?? queryNodeElementById(node.id);
    if (!target) return;
    target.style.willChange = '';
    target.classList.remove('node-dragging-self');
    target.style.transform = `translate3d(${node.x}px, ${node.y}px, 0)`;
}

/** 批量将节点壳 transform 与 nodes 列表对齐 */
export function syncNodesTransformToState(
    nodes: CanvasNode[],
    nodeIds?: Iterable<string>,
): void {
    const idSet = nodeIds ? new Set(nodeIds) : null;
    for (const node of nodes) {
        if (idSet && !idSet.has(node.id)) continue;
        syncNodeElementTransformToState(node);
    }
}

/**
 * 将节点壳直接对齐到一次拖动已经确认的最终坐标。
 *
 * 松手后的 API 完成态、缩略图和尺寸回填可能晚于 React 坐标提交。此时不能再从
 * nodesRef 反向读取坐标，因为该 ref 可能正好处在旧 render；最终拖动坐标才是这次
 * 直接操作的权威结果。
 */
export function syncNodesTransformToPositions(
    positions: ReadonlyMap<string, { x: number; y: number }>,
): void {
    positions.forEach((position, nodeId) => {
        const target = queryNodeElementById(nodeId);
        if (!target) return;
        target.style.willChange = '';
        target.classList.remove('node-dragging-self');
        target.style.transform = `translate3d(${position.x}px, ${position.y}px, 0)`;
    });
}

/** 仅修复仍带 node-dragging-self 的节点（拖动异常中断后的粘手/错位） */
export function syncDraggingNodesTransformToState(nodes: CanvasNode[]): void {
    if (typeof document === 'undefined') return;
    // 框选组拖松手瞬间 canvas mouseup 可能先于组拖 commit：此时壳上仍有
    // node-dragging-self 且 DOM 已是最终坐标，若按旧 state 回写会「先跳回再回正」。
    if (
        document.body.classList.contains('canvas-box-select-group-dragging') ||
        document.body.classList.contains('canvas-node-dragging')
    ) {
        return;
    }
    document.querySelectorAll<HTMLElement>('.node-dragging-self[data-node-id]').forEach((el) => {
        const id = el.getAttribute('data-node-id');
        if (!id) return;
        const live = getCanvasNodeDragLivePosition(id);
        if (live) {
            el.style.transform = `translate3d(${live.x}px, ${live.y}px, 0)`;
            return;
        }
        const node = nodes.find((n) => n.id === id);
        if (node) syncNodeElementTransformToState(node, el);
    });
}

/**
 * 扫描 nodes：若 DOM transform 与 state 偏差 >0.5px 则对齐。
 * 用于拖动中断后 class 已摘但 inline transform 残留的场景。
 * 有 live 坐标时以 live 为准，绝不能把已跟手的 DOM 拽回未提交的旧 state。
 */
export function syncStaleNodeTransformsToState(nodes: CanvasNode[]): void {
    if (typeof document !== 'undefined') {
        if (
            document.body.classList.contains('canvas-box-select-group-dragging') ||
            document.body.classList.contains('canvas-node-dragging')
        ) {
            return;
        }
    }
    for (const node of nodes) {
        const live = getCanvasNodeDragLivePosition(node.id);
        const el = queryNodeElementById(node.id);
        if (!el) continue;
        if (live) {
            const inline = el.style.transform;
            const match = inline?.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/);
            const dx = match ? parseFloat(match[1]) : NaN;
            const dy = match ? parseFloat(match[2]) : NaN;
            if (
                !Number.isFinite(dx) ||
                !Number.isFinite(dy) ||
                Math.abs(dx - live.x) > 0.5 ||
                Math.abs(dy - live.y) > 0.5
            ) {
                el.style.transform = `translate3d(${live.x}px, ${live.y}px, 0)`;
            }
            continue;
        }
        const inline = el.style.transform;
        if (!inline) continue;
        const match = inline.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/);
        if (!match) continue;
        const dx = parseFloat(match[1]);
        const dy = parseFloat(match[2]);
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) continue;
        if (Math.abs(dx - node.x) > 0.5 || Math.abs(dy - node.y) > 0.5) {
            syncNodeElementTransformToState(node, el);
        }
    }
}

export interface BoxSelectDragChrome {
    boundsEl: HTMLElement | null;
    toolbarEl: HTMLElement | null;
    batchConnectEl: HTMLElement | null;
    toolbarBaseTransform: string;
}

/** 最近一次组拖写入的 chrome 位移；React 重渲染冲掉 transform 后可重放。 */
let lastChromeOffset = { x: 0, y: 0 };
/** 拖动开始时捕获的工具条基准 transform（不含拖动 delta） */
let lastToolbarBaseTransform = '';

export function getLastBoxSelectDragChromeOffset(): { x: number; y: number } {
    return lastChromeOffset;
}

function resetLastChromeOffsetState(): void {
    lastChromeOffset = { x: 0, y: 0 };
    lastToolbarBaseTransform = '';
}

function stripLeadingTranslate3d(value: string): string {
    return value.replace(/^translate3d\([^)]+\)\s*/, '').trim();
}

function readToolbarBaseTransform(el: HTMLElement): string {
    const inline = el.style.transform?.trim() ?? '';
    if (inline) {
        return inline.startsWith('translate3d(') ? stripLeadingTranslate3d(inline) : inline;
    }
    if (typeof window === 'undefined') return '';
    const computed = window.getComputedStyle(el).transform;
    return computed === 'none' ? '' : computed;
}

function applyToolbarChromeOffset(el: HTMLElement, offset: string, baseTransform: string): void {
    let base = baseTransform && !baseTransform.startsWith('translate3d(') ? baseTransform : '';
    if (!base) {
        if (lastToolbarBaseTransform) {
            base = lastToolbarBaseTransform;
        } else {
            const inline = el.style.transform?.trim() ?? '';
            if (inline && !inline.startsWith('translate3d(')) {
                base = inline;
            }
        }
    }
    if (base) lastToolbarBaseTransform = base;
    el.style.transform = base ? `${offset} ${base}` : offset;
}

/** 查询包围框 / 工具条 / 批量「+」，并缓存工具条基准 transform。 */
export function captureBoxSelectDragChrome(): BoxSelectDragChrome {
    const boundsEl = document.querySelector('[data-box-select-bounds]') as HTMLElement | null;
    const toolbarEl = document.querySelector('[data-box-select-toolbar]') as HTMLElement | null;
    const batchConnectEl = document.querySelector(
        '[data-box-select-batch-connect]',
    ) as HTMLElement | null;
    const toolbarBaseTransform = toolbarEl ? readToolbarBaseTransform(toolbarEl) : '';
    if (toolbarBaseTransform) lastToolbarBaseTransform = toolbarBaseTransform;
    return { boundsEl, toolbarEl, batchConnectEl, toolbarBaseTransform };
}

/** 拖动中平移包围框、顶栏和「+」；顶栏在基准定位 transform 前叠加位移。 */
export function applyBoxSelectDragChromeOffset(
    chrome: BoxSelectDragChrome | null | undefined,
    deltaX: number,
    deltaY: number,
): void {
    lastChromeOffset = { x: deltaX, y: deltaY };
    if (!chrome) return;
    const offset = `translate3d(${deltaX}px, ${deltaY}px, 0)`;
    if (chrome.boundsEl) chrome.boundsEl.style.transform = offset;
    if (chrome.batchConnectEl) chrome.batchConnectEl.style.transform = offset;
    if (chrome.toolbarEl) {
        applyToolbarChromeOffset(chrome.toolbarEl, offset, chrome.toolbarBaseTransform);
    }
}

/**
 * React 重渲染工具条/包围框后可能冲掉 DOM 直驱的 translate。
 * 使用拖动会话里记录的 base + 最近 delta 重放，避免把当前 inline（已含 delta）再叠一次。
 * 松手后 offset 已清零时直接跳过，避免把终态 left/top 再叠一层 0 位移。
 */
export function reapplyLastBoxSelectDragChromeOffset(): boolean {
    if (lastChromeOffset.x === 0 && lastChromeOffset.y === 0) return false;
    const boundsEl = document.querySelector('[data-box-select-bounds]') as HTMLElement | null;
    const toolbarEl = document.querySelector('[data-box-select-toolbar]') as HTMLElement | null;
    const batchConnectEl = document.querySelector(
        '[data-box-select-batch-connect]',
    ) as HTMLElement | null;
    const offset = `translate3d(${lastChromeOffset.x}px, ${lastChromeOffset.y}px, 0)`;
    if (boundsEl) boundsEl.style.transform = offset;
    if (batchConnectEl) batchConnectEl.style.transform = offset;
    if (toolbarEl) applyToolbarChromeOffset(toolbarEl, offset, lastToolbarBaseTransform);
    return true;
}

/** 框选组拖开始：包围框 / 顶栏 / 「+」一次性打开 will-change */
export function prepareBoxSelectDragChromeForDrag(chrome: BoxSelectDragChrome | null | undefined): void {
    resetLastChromeOffsetState();
    if (chrome?.toolbarBaseTransform) {
        lastToolbarBaseTransform = chrome.toolbarBaseTransform;
    }
    if (!chrome) return;
    if (chrome.boundsEl) chrome.boundsEl.style.willChange = 'transform';
    if (chrome.toolbarEl) chrome.toolbarEl.style.willChange = 'transform';
    if (chrome.batchConnectEl) chrome.batchConnectEl.style.willChange = 'transform';
}

/** 根据最终节点坐标计算包围盒（贴齐节点外沿，与 BoxSelectBoundsLayer 一致） */
export function computeBoxSelectFrameBounds(
    nodeIds: Iterable<string>,
    positions: Map<string, { x: number; y: number }>,
    nodes: CanvasNode[],
): GroupToolbarBounds {
    const ids = Array.from(nodeIds);
    const updatedNodes = nodes
        .filter((n) => ids.includes(n.id))
        .map((n) => {
            const pos = positions.get(n.id);
            return pos ? { ...n, x: pos.x, y: pos.y } : n;
        });
    if (updatedNodes.length === 0) {
        return { x: 0, y: 0, width: 0, height: 0 };
    }
    return calculateBoxSelectBounds(ids, updatedNodes);
}

/** 松手后写回包围框 left/top/width/height（与 BoxSelectBoundsLayer 一致） */
export function applyBoxSelectBoundsStyleToElement(
    el: HTMLElement,
    bounds: GroupToolbarBounds,
): void {
    el.style.left = `${bounds.x}px`;
    el.style.top = `${bounds.y}px`;
    el.style.width = `${bounds.width}px`;
    el.style.height = `${bounds.height}px`;
}

/** 框选右侧批量「+」与包围框的世界坐标间距 */
export const BOX_SELECT_BATCH_PLUS_GAP_PX = 8;
/** 命中区 h-20 的一半，外层 top 用包围框垂直中点减去该值 */
export const BOX_SELECT_BATCH_PLUS_HIT_HALF_PX = 40;

/** 外层只写锚点；组拖 translate 由 chrome 直写 */
export function applyBoxSelectBatchConnectAnchorStyle(
    el: HTMLElement,
    bounds: GroupToolbarBounds,
): void {
    el.style.left = `${bounds.x + bounds.width + BOX_SELECT_BATCH_PLUS_GAP_PX}px`;
    el.style.top = `${bounds.y + bounds.height / 2 - BOX_SELECT_BATCH_PLUS_HIT_HALF_PX}px`;
}

/**
 * 松手后把包围框 / 顶栏 / 「+」落到最终坐标，再清拖动 transform。
 * 须在 flushSync 之后调用，使 React 与 DOM 同帧对齐。
 */
export function clearBoxSelectDragChromeOffset(
    chrome: BoxSelectDragChrome | null | undefined,
    options: { finalBounds: GroupToolbarBounds; zoom?: number },
): void {
    resetLastChromeOffsetState();
    if (!chrome) return;
    const { finalBounds } = options;
    if (chrome.boundsEl) {
        chrome.boundsEl.style.willChange = '';
        applyBoxSelectBoundsStyleToElement(chrome.boundsEl, finalBounds);
        chrome.boundsEl.style.transform = '';
    }
    if (chrome.batchConnectEl) {
        chrome.batchConnectEl.style.willChange = '';
        applyBoxSelectBatchConnectAnchorStyle(chrome.batchConnectEl, finalBounds);
        chrome.batchConnectEl.style.transform = '';
    }
    if (chrome.toolbarEl) {
        chrome.toolbarEl.style.willChange = '';
        applyFrameAboveToolbarWrapStyleToElement(chrome.toolbarEl, finalBounds, BOX_SELECT_TOOLBAR_GAP);
    }
}

/** 取消拖动（未提交坐标）：恢复包围框 / 顶栏 / 「+」的 transform */
export function revertBoxSelectDragChrome(chrome: BoxSelectDragChrome | null | undefined): void {
    resetLastChromeOffsetState();
    if (!chrome) return;
    if (chrome.boundsEl) {
        chrome.boundsEl.style.willChange = '';
        chrome.boundsEl.style.transform = '';
    }
    if (chrome.batchConnectEl) {
        chrome.batchConnectEl.style.willChange = '';
        chrome.batchConnectEl.style.transform = '';
    }
    if (chrome.toolbarEl) {
        chrome.toolbarEl.style.willChange = '';
        chrome.toolbarEl.style.transform = chrome.toolbarBaseTransform || '';
    }
}

/** @deprecated 请用 clearBoxSelectDragChromeOffset（flushSync 后同步调用） */
export function clearBoxSelectDragChromeOffsetDeferred(
    chrome: BoxSelectDragChrome | null | undefined,
    options: { finalBounds: GroupToolbarBounds; zoom?: number },
): void {
    clearBoxSelectDragChromeOffset(chrome, options);
}
