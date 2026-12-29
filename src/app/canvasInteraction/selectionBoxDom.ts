import type { AlignmentGuide } from '../../utils/snapToGrid';

/** 对齐引导线内容是否等价。拖动每帧都会产生 guides 数组，用内容比较避免空数组每帧 setState。 */
export function sameAlignmentGuides(
    a: AlignmentGuide[] | null,
    b: AlignmentGuide[] | null,
): boolean {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        const ga = a[i];
        const gb = b[i];
        if (
            ga.x1 !== gb.x1 ||
            ga.y1 !== gb.y1 ||
            ga.x2 !== gb.x2 ||
            ga.y2 !== gb.y2 ||
            ga.orientation !== gb.orientation ||
            ga.label !== gb.label ||
            ga.labelX !== gb.labelX ||
            ga.labelY !== gb.labelY ||
            Boolean(ga.hideLine) !== Boolean(gb.hideLine)
        ) {
            return false;
        }
    }
    return true;
}

/** 框选 marquee：世界坐标 + DOM 直驱，与节点同属 canvas-world 变换链 */
export function applySelectionBoxDivStyle(
    el: HTMLDivElement,
    start: { startX: number; startY: number },
    end: { endX: number; endY: number },
) {
    const left = Math.min(start.startX, end.endX);
    const top = Math.min(start.startY, end.endY);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.width = `${Math.abs(end.endX - start.startX)}px`;
    el.style.height = `${Math.abs(end.endY - start.startY)}px`;
}

export type SelectionBoxLiveStart = { startX: number; startY: number };
export type SelectionBoxLiveEnd = { endX: number; endY: number };
export type SelectionBoxLiveRect = SelectionBoxLiveStart & SelectionBoxLiveEnd;

type LiveRef<T> = { current: T };

/**
 * Coalesce marquee DOM writes to one RAF. Re-reads start/end/el on the frame
 * so the box tracks the pointer, not a stale React selectionBox.
 * Returns true when a live overlay exists (caller must not setState).
 */
export function scheduleSelectionBoxLiveDom(params: {
    rafIdRef: LiveRef<number | null>;
    getStart: () => SelectionBoxLiveStart | null;
    getEnd: () => SelectionBoxLiveEnd | null;
    getEl: () => HTMLDivElement | null | undefined;
    requestFrame?: (cb: () => void) => number;
}): boolean {
    if (!params.getEl()) return false;
    if (!params.rafIdRef.current) {
        const requestFrame = params.requestFrame ?? requestAnimationFrame;
        params.rafIdRef.current = requestFrame(() => {
            params.rafIdRef.current = null;
            const end = params.getEnd();
            const start = params.getStart();
            const el = params.getEl();
            if (!end || !start || !el) return;
            applySelectionBoxDivStyle(el, start, end);
        });
    }
    return true;
}

/** No overlay ref: patch React state. Prefer existing box start, else the live start ref. */
export function resolveSelectionBoxLiveFallback(params: {
    selectionBox: SelectionBoxLiveRect | null;
    start: SelectionBoxLiveStart | null;
    worldEnd: { x: number; y: number };
}): SelectionBoxLiveRect | null {
    if (params.selectionBox) {
        return { ...params.selectionBox, endX: params.worldEnd.x, endY: params.worldEnd.y };
    }
    if (params.start) {
        return {
            startX: params.start.startX,
            startY: params.start.startY,
            endX: params.worldEnd.x,
            endY: params.worldEnd.y,
        };
    }
    return null;
}

export function writeSelectionBoxLiveFrame(params: {
    worldEnd: { x: number; y: number };
    endRef: LiveRef<SelectionBoxLiveEnd | null>;
    startRef: LiveRef<SelectionBoxLiveStart | null>;
    rafIdRef: LiveRef<number | null>;
    getEl: () => HTMLDivElement | null | undefined;
    selectionBox: SelectionBoxLiveRect | null;
    requestFrame?: (cb: () => void) => number;
}): SelectionBoxLiveRect | null {
    params.endRef.current = { endX: params.worldEnd.x, endY: params.worldEnd.y };
    if (
        scheduleSelectionBoxLiveDom({
            rafIdRef: params.rafIdRef,
            getStart: () => params.startRef.current,
            getEnd: () => params.endRef.current,
            getEl: params.getEl,
            requestFrame: params.requestFrame,
        })
    ) {
        return null;
    }
    return resolveSelectionBoxLiveFallback({
        selectionBox: params.selectionBox,
        start: params.startRef.current,
        worldEnd: params.worldEnd,
    });
}

export function cancelSelectionBoxLiveRaf(
    rafIdRef: LiveRef<number | null>,
    cancelFrame: (id: number) => void = cancelAnimationFrame,
): void {
    if (rafIdRef.current != null) {
        cancelFrame(rafIdRef.current);
        rafIdRef.current = null;
    }
}


const VISIBLE_POSITION_COMMIT_EPSILON = 0.5;

/**
 * Before a new marquee starts, commit the coordinates the user currently sees.
 * Aligning DOM back to stale React state would jump nodes on Ctrl+drag.
 */
export function collectVisibleDragPositionUpdates(params: {
    ids: Iterable<string>;
    getNode: (id: string) => { x: number; y: number } | undefined;
    getPending?: (id: string) => { x: number; y: number } | undefined;
    getLive?: (id: string) => { x: number; y: number } | null | undefined;
    readDom: (id: string, fallback: { x: number; y: number }) => { x: number; y: number };
}): Map<string, { x: number; y: number }> {
    const updates = new Map<string, { x: number; y: number }>();
    for (const id of params.ids) {
        const node = params.getNode(id);
        if (!node) continue;
        const visible =
            params.getPending?.(id) ??
            params.getLive?.(id) ??
            params.readDom(id, { x: node.x, y: node.y });
        if (
            Math.abs(visible.x - node.x) > VISIBLE_POSITION_COMMIT_EPSILON ||
            Math.abs(visible.y - node.y) > VISIBLE_POSITION_COMMIT_EPSILON
        ) {
            updates.set(id, visible);
        }
    }
    return updates;
}

export function applyVisiblePositionsToNodes<T extends { id: string; x: number; y: number }>(
    list: T[],
    updates: Map<string, { x: number; y: number }>,
): T[] {
    if (updates.size === 0) return list;
    return list.map((node) => {
        const position = updates.get(node.id);
        return position ? { ...node, x: position.x, y: position.y } : node;
    });
}
