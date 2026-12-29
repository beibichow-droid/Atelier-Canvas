import { useSyncExternalStore } from 'react';
import type { CanvasNode, NodeGroup } from '../types';
import { pileDisplaySize, resolvePileCardModel, type PileCardModel } from './pileCardFace';

/** 对应 Qiaodoumayi Pile：N4 层叠表 + Ao.stack.entry / unstack */
export const BOX_SELECT_STACK_COUNT_CAP = 50;
export const PILE_COVER_INSET = 8;
export const PILE_VISIBLE_MAX = 5;
export const PILE_EXPANSION_COMPACT = 1;
export const PILE_EXPANSION_HOVER = 2;

export const PILE_EASE_MOVE = 'cubic-bezier(0.65, 0, 0.35, 1)';
export const PILE_EASE_ROTATE = 'cubic-bezier(0.16, 1, 0.3, 1)';

export const PILE_ENTRY = {
    movementMs: 460,
    rotationMs: 280,
    rotationDelayMs: 160,
    staggerMs: 18,
    maxStagger: 5,
} as const;

export const PILE_UNSTACK = {
    movementMs: 440,
    rotationMs: 260,
    staggerMs: 16,
    maxStagger: 5,
} as const;

export const PILE_REFLOW_MS = 340;

/** 层序最后一项永远是正主 {0,0,0} */
export const PILE_STACK_LAYOUT: Record<number, { x: number; y: number; rotation: number }[]> = {
    1: [{ x: 0, y: 0, rotation: 0 }],
    2: [
        { x: -14, y: 5, rotation: -3.5 },
        { x: 0, y: 0, rotation: 0 },
    ],
    3: [
        { x: -18, y: 6, rotation: -4 },
        { x: 18, y: 7, rotation: 4 },
        { x: 0, y: 0, rotation: 0 },
    ],
    4: [
        { x: -24, y: 9, rotation: -5 },
        { x: 24, y: 10, rotation: 5 },
        { x: -11, y: 4, rotation: -2.5 },
        { x: 0, y: 0, rotation: 0 },
    ],
    5: [
        { x: -28, y: 11, rotation: -5.5 },
        { x: 28, y: 12, rotation: 5.5 },
        { x: -14, y: 5, rotation: -3 },
        { x: 14, y: 6, rotation: 3 },
        { x: 0, y: 0, rotation: 0 },
    ],
};

export type BoxSelectStackAnimPose = {
    cx: number;
    cy: number;
    width: number;
    height: number;
    rotate: number;
    scale: number;
};

export type BoxSelectStackAnimItem = {
    id: string;
    from: BoxSelectStackAnimPose;
    to: BoxSelectStackAnimPose;
    zIndex: number;
    staggerIndex: number;
    thumbUrl: string;
    face: PileCardModel;
};

export type BoxSelectStackAnimKind = 'entry' | 'unstack';

export function boxSelectStackCountLabel(totalCount: number): string {
    if (totalCount >= BOX_SELECT_STACK_COUNT_CAP) return '50+';
    return String(Math.max(0, totalCount));
}

export function prefersBoxSelectStackReducedMotion(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function pileStaggerMs(index: number, stepMs: number, cap: number): number {
    return Math.min(Math.max(index, 0), cap - 1) * stepMs;
}

export function pileEntryTotalMs(): number {
    const last = pileStaggerMs(PILE_ENTRY.maxStagger - 1, PILE_ENTRY.staggerMs, PILE_ENTRY.maxStagger);
    return Math.max(PILE_ENTRY.movementMs, PILE_ENTRY.rotationDelayMs + PILE_ENTRY.rotationMs) + last;
}

export function pileUnstackTotalMs(count: number): number {
    const last = pileStaggerMs(Math.max(count - 1, 0), PILE_UNSTACK.staggerMs, PILE_UNSTACK.maxStagger);
    return Math.max(PILE_UNSTACK.movementMs, PILE_UNSTACK.rotationMs) + last;
}

function nodeSize(node: { type?: string; width?: number; height?: number }): { width: number; height: number } {
    return pileDisplaySize(node);
}

/** 堆可视尺寸只锚定最后 5 张的最大宽高 */
export function lastFiveCoverSize(sizes: Array<{ width: number; height: number }>): {
    width: number;
    height: number;
} {
    const tail = sizes.slice(-PILE_VISIBLE_MAX);
    if (tail.length === 0) return { width: 250, height: 250 };
    return {
        width: Math.max(...tail.map((item) => item.width)),
        height: Math.max(...tail.map((item) => item.height)),
    };
}

export function pileStackTransform(
    index: number,
    count: number,
    expansion: number,
): { x: number; y: number; rotate: number } {
    const row = PILE_STACK_LAYOUT[count]?.[index] ?? PILE_STACK_LAYOUT[1][0];
    const isFront = index === count - 1;
    const lift = Math.max(expansion - 1, 0);
    return {
        x: row.x * expansion,
        y: row.y * expansion + (isFront ? -PILE_COVER_INSET * lift : 0),
        rotate: row.rotation * expansion,
    };
}

export function pileMemberTransform(
    visibleIndex: number,
    visibleCount: number,
    expansion: number,
    memberSize: { width: number; height: number },
    coverSize: { width: number; height: number },
): { x: number; y: number; rotate: number; scale: number; zIndex: number } {
    if (visibleIndex >= 0) {
        return {
            ...pileStackTransform(visibleIndex, visibleCount, expansion),
            scale: 1,
            zIndex: visibleIndex + 1,
        };
    }
    const base = pileStackTransform(0, visibleCount, expansion);
    const maxW = Math.max(coverSize.width - PILE_COVER_INSET * 2, 1);
    const maxH = Math.max(coverSize.height - PILE_COVER_INSET * 2, 1);
    const scale = Math.min(maxW / Math.max(memberSize.width, 1), maxH / Math.max(memberSize.height, 1), 1);
    return { ...base, scale, zIndex: 0 };
}

export function computeBoxSelectPileGeometry(nodes: CanvasNode[]): {
    cover: { width: number; height: number };
    center: { x: number; y: number };
} {
    if (nodes.length === 0) {
        return { cover: { width: 250, height: 250 }, center: { x: 0, y: 0 } };
    }
    const cover = lastFiveCoverSize(nodes.map(nodeSize));
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of nodes) {
        const size = nodeSize(node);
        minX = Math.min(minX, node.x);
        minY = Math.min(minY, node.y);
        maxX = Math.max(maxX, node.x + size.width);
        maxY = Math.max(maxY, node.y + size.height);
    }
    return {
        cover,
        center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
    };
}

export type BoxSelectPileLayer = {
    id: string;
    thumbUrl: string;
    face: PileCardModel;
    width: number;
    height: number;
    x: number;
    y: number;
    rotate: number;
    zIndex: number;
};

export function resolveStackPileLayers(
    nodeIds: string[],
    nodes: CanvasNode[],
    expansion = PILE_EXPANSION_COMPACT,
): BoxSelectPileLayer[] {
    const visibleIds = nodeIds.slice(-PILE_VISIBLE_MAX);
    const count = visibleIds.length;
    return visibleIds.map((id, index) => {
        const pose = pileStackTransform(index, count, expansion);
        const node = nodes.find((item) => item.id === id);
        const size = node ? pileDisplaySize(node) : { width: 250, height: 250 };
        const face = resolvePileCardModel(node);
        return {
            id,
            thumbUrl: face.thumbUrl,
            face,
            width: size.width,
            height: size.height,
            x: pose.x,
            y: pose.y,
            rotate: pose.rotate,
            zIndex: index + 1,
        };
    });
}

function visibleIndexOf(nodeId: string, orderedIds: string[]): number {
    const visibleIds = orderedIds.slice(-PILE_VISIBLE_MAX);
    const index = visibleIds.indexOf(nodeId);
    return index;
}

function buildMemberAnim(
    node: { id: string; type?: string; x: number; y: number; width?: number; height?: number },
    orderedIds: string[],
    pileCenter: { x: number; y: number },
    cover: { width: number; height: number },
    expansion: number,
): { pile: BoxSelectStackAnimPose; origin: BoxSelectStackAnimPose; zIndex: number; staggerIndex: number } {
    const size = nodeSize(node);
    const visIdx = visibleIndexOf(node.id, orderedIds);
    const visibleCount = Math.min(orderedIds.length, PILE_VISIBLE_MAX);
    const pile = pileMemberTransform(
        visIdx,
        visibleCount,
        expansion,
        size,
        cover,
    );
    const origin: BoxSelectStackAnimPose = {
        cx: node.x + size.width / 2,
        cy: node.y + size.height / 2,
        width: size.width,
        height: size.height,
        rotate: 0,
        scale: 1,
    };
    const pilePose: BoxSelectStackAnimPose = {
        cx: pileCenter.x + pile.x,
        cy: pileCenter.y + pile.y,
        width: size.width,
        height: size.height,
        rotate: pile.rotate,
        scale: pile.scale,
    };
    return {
        pile: pilePose,
        origin,
        zIndex: pile.zIndex,
        staggerIndex: visIdx >= 0 ? visIdx : PILE_ENTRY.maxStagger - 1,
    };
}

/** 入场：从各自节点中心飞到 N4 扇形槽位（先位移，再回正旋转） */
export function buildBoxSelectCollapseAnimItems(selectedNodes: CanvasNode[]): BoxSelectStackAnimItem[] {
    if (selectedNodes.length === 0) return [];
    const geo = computeBoxSelectPileGeometry(selectedNodes);
    const orderedIds = selectedNodes.map((node) => node.id);
    return selectedNodes.map((node) => {
        const built = buildMemberAnim(node, orderedIds, geo.center, geo.cover, 1);
        const face = resolvePileCardModel(node);
        return {
            id: node.id,
            from: built.origin,
            to: built.pile,
            zIndex: built.zIndex,
            staggerIndex: built.staggerIndex,
            thumbUrl: face.thumbUrl,
            face,
        };
    });
}

export type StackRestoreLayoutItem = {
    nodeId: string;
    x: number;
    y: number;
    width: number;
    height: number;
};

export function stackRestoreLayoutsFromGroup(
    group: Pick<NodeGroup, 'stackRestoreLayout' | 'nodeIds'>,
    nodes: CanvasNode[],
    fallbackSize?: { width: number; height: number },
): StackRestoreLayoutItem[] {
    if (group.stackRestoreLayout?.length) return group.stackRestoreLayout;
    return group.nodeIds
        .map((id) => nodes.find((node) => node.id === id))
        .filter((node): node is CanvasNode => Boolean(node))
        .map((node) => ({
            nodeId: node.id,
            x: node.x,
            y: node.y,
            width: node.width ?? fallbackSize?.width ?? 260,
            height: node.height ?? fallbackSize?.height ?? 200,
        }));
}

export function stackRestoreLayoutBBoxCenter(
    layouts: StackRestoreLayoutItem[],
): { x: number; y: number } | null {
    if (layouts.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const layout of layouts) {
        minX = Math.min(minX, layout.x);
        minY = Math.min(minY, layout.y);
        maxX = Math.max(maxX, layout.x + layout.width);
        maxY = Math.max(maxY, layout.y + layout.height);
    }
    if (!Number.isFinite(minX)) return null;
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

/**
 * 散开落点 = 折叠时的相对布局 +（当前叠卡中心 − 折叠时包围盒中心）。
 * 动画与 expandCollection 必须共用，否则拖过叠卡再取消折叠会先飞回旧位再跳到新位。
 */
export function resolveStackRestoreLayouts(
    group: Pick<NodeGroup, 'stackRestoreLayout' | 'nodeIds' | 'collapsedX' | 'collapsedY'>,
    nodes: CanvasNode[],
    cardCenter?: { x: number; y: number },
    fallbackSize?: { width: number; height: number },
): StackRestoreLayoutItem[] {
    const layouts = stackRestoreLayoutsFromGroup(group, nodes, fallbackSize);
    const cx = cardCenter?.x ?? group.collapsedX;
    const cy = cardCenter?.y ?? group.collapsedY;
    const origin = stackRestoreLayoutBBoxCenter(layouts);
    if (origin == null || cx == null || cy == null) return layouts;
    const dx = cx - origin.x;
    const dy = cy - origin.y;
    if (dx === 0 && dy === 0) return layouts;
    return layouts.map((layout) => ({ ...layout, x: layout.x + dx, y: layout.y + dy }));
}

/** 散开：从 N4 扇形飞回各自还原位（不摆正延迟，位移与旋转同起） */
export function buildBoxSelectExpandAnimItems(
    group: NodeGroup,
    nodes: CanvasNode[],
    card: { width: number; height: number; centerX: number; centerY: number },
): BoxSelectStackAnimItem[] {
    const layouts = resolveStackRestoreLayouts(
        group,
        nodes,
        { x: card.centerX, y: card.centerY },
        { width: card.width, height: card.height },
    );
    const orderedIds = layouts.map((layout) => layout.nodeId);
    const visibleCount = Math.min(orderedIds.length, PILE_VISIBLE_MAX);
    const cover = { width: card.width, height: card.height };
    const pileCenter = { x: card.centerX, y: card.centerY };
    return layouts.map((layout) => {
        const node = nodes.find((item) => item.id === layout.nodeId);
        const size = pileDisplaySize({
            type: node?.type,
            width: layout.width,
            height: layout.height,
        });
        const built = buildMemberAnim(
            {
                id: layout.nodeId,
                type: node?.type,
                x: layout.x,
                y: layout.y,
                width: size.width,
                height: size.height,
            },
            orderedIds,
            pileCenter,
            cover,
            1,
        );
        const face = resolvePileCardModel(node);
        return {
            id: layout.nodeId,
            from: built.pile,
            to: built.origin,
            zIndex: built.zIndex,
            staggerIndex: built.staggerIndex >= 0 ? visibleCount - 1 - Math.min(built.staggerIndex, visibleCount - 1) : 0,
            thumbUrl: face.thumbUrl,
            face,
        };
    });
}

let animHiddenIds = new Set<string>();
const animHiddenListeners = new Set<() => void>();

function emitAnimHidden(): void {
    animHiddenListeners.forEach((listener) => listener());
}

function subscribeAnimHidden(listener: () => void): () => void {
    animHiddenListeners.add(listener);
    return () => {
        animHiddenListeners.delete(listener);
    };
}

export function isBoxSelectStackAnimNodeHidden(nodeId: string): boolean {
    return animHiddenIds.has(nodeId);
}

export function setBoxSelectStackAnimNodeHidden(nodeIds: string[], hidden: boolean): void {
    let changed = false;
    for (const id of nodeIds) {
        if (hidden) {
            if (!animHiddenIds.has(id)) {
                animHiddenIds.add(id);
                changed = true;
            }
        } else if (animHiddenIds.delete(id)) {
            changed = true;
        }
    }
    if (typeof document !== 'undefined') {
        for (const id of nodeIds) {
            const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id;
            document
                .querySelector<HTMLElement>(`.node-wrapper[data-node-id="${escaped}"]`)
                ?.classList.toggle('box-select-stack-anim-hidden', hidden);
        }
    }
    if (changed) emitAnimHidden();
}

export function useBoxSelectStackAnimNodeHidden(nodeId: string): boolean {
    return useSyncExternalStore(subscribeAnimHidden, () => animHiddenIds.has(nodeId), () => false);
}

/** 等叠卡锚点 commit/paint 后再揭开原节点，避免动画结束那一帧原图闪回。 */
export function releaseBoxSelectStackAnimNodeHidden(nodeIds: string[]): void {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        setBoxSelectStackAnimNodeHidden(nodeIds, false);
        return;
    }
    window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setBoxSelectStackAnimNodeHidden(nodeIds, false));
    });
}
