import type { MouseEvent as ReactMouseEvent } from 'react';

export type WindowPointListener = (ev: MouseEvent | PointerEvent) => void;
export type ShellModifierKeys = { ctrlKey: boolean; metaKey: boolean; altKey: boolean };
export type ClientPoint = { x: number; y: number };

export const AUDIO_WAVE_DRAG_THRESHOLD_PX = 2;
export const COMPACT_GEN_PREVIEW_DRAG_THRESHOLD_PX = 2;
export const TEXT_NODE_DRAG_OVERLAY_THRESHOLD_PX = 8;
export const AGENT_TEXTAREA_BLANK_DRAG_THRESHOLD_PX = 4;
export const FOCUS_EDIT_DRAG_THRESHOLD_PX = 2;
export const REFERENCE_PICK_PAN_SLOP_PX = 2;
export const LONG_PRESS_CANCEL_MANHATTAN_PX = 8;
export const INPUT_LONG_PRESS_DRAG_MS = 300;
export const TEXT_NODE_LONG_PRESS_DRAG_MS = 380;

export function addWindowPointFollow(
    move: WindowPointListener,
    up: WindowPointListener,
    target: EventTarget = window,
) {
    target.addEventListener('pointermove', move as EventListener, { capture: true });
    target.addEventListener('mousemove', move as EventListener);
    target.addEventListener('pointerup', up as EventListener, { capture: true });
    target.addEventListener('pointercancel', up as EventListener, { capture: true });
    target.addEventListener('mouseup', up as EventListener);
}

export function removeWindowPointFollow(
    move: WindowPointListener | null,
    up: WindowPointListener | null,
    target: EventTarget = window,
) {
    if (move) {
        target.removeEventListener('pointermove', move as EventListener, true);
        target.removeEventListener('mousemove', move as EventListener);
    }
    if (up) {
        target.removeEventListener('pointerup', up as EventListener, true);
        target.removeEventListener('pointercancel', up as EventListener, true);
        target.removeEventListener('mouseup', up as EventListener);
    }
}

export function shellModifierKeys(e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean }): ShellModifierKeys {
    return { ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey };
}

export function slopExceeded(
    start: ClientPoint,
    client: ClientPoint,
    slopPx: number,
    metric: 'hypot' | 'manhattan' = 'hypot',
): boolean {
    if (metric === 'manhattan') {
        return Math.abs(client.x - start.x) + Math.abs(client.y - start.y) > slopPx;
    }
    return Math.hypot(client.x - start.x, client.y - start.y) > slopPx;
}

/**
 * One pointer follow: slop starts a node drag (and drops listeners), release without slop is a click.
 * Matches current node-shell deferred drags — do not keep the up listener after slop.
 */
export function attachSlopWindowFollow(p: {
    start: ClientPoint;
    slopPx: number;
    metric?: 'hypot' | 'manhattan';
    target?: EventTarget;
    onSlop: (ev: MouseEvent | PointerEvent, start: ClientPoint) => void;
    onRelease?: (ev: MouseEvent | PointerEvent, start: ClientPoint) => void;
}): () => void {
    let live = true;
    const metric = p.metric ?? 'hypot';
    const target = p.target ?? window;
    const clear = () => {
        if (!live) return;
        live = false;
        removeWindowPointFollow(move, up, target);
    };
    const move: WindowPointListener = (ev) => {
        if (!live) return;
        if (!slopExceeded(p.start, { x: ev.clientX, y: ev.clientY }, p.slopPx, metric)) return;
        clear();
        p.onSlop(ev, p.start);
    };
    const up: WindowPointListener = (ev) => {
        if (!live) return;
        clear();
        p.onRelease?.(ev, p.start);
    };
    addWindowPointFollow(move, up, target);
    return clear;
}

/** Compact-ref canvas pick: capture mouseup, ignore if the pointer moved like a pan. */
export function bindReferencePickClick(p: {
    start: ClientPoint;
    slopPx?: number;
    target?: EventTarget;
    onClick: () => void;
}): () => void {
    const slopPx = p.slopPx ?? REFERENCE_PICK_PAN_SLOP_PX;
    const slopSq = slopPx * slopPx;
    const target = p.target ?? window;
    const onUp = (ev: Event) => {
        target.removeEventListener('mouseup', onUp, true);
        const e = ev as MouseEvent;
        const dx = e.clientX - p.start.x;
        const dy = e.clientY - p.start.y;
        if (dx * dx + dy * dy >= slopSq) return;
        p.onClick();
    };
    target.addEventListener('mouseup', onUp, true);
    return () => target.removeEventListener('mouseup', onUp, true);
}

/** 长按/位移阈值后模拟节点壳 mousedown；字段少于完整 React.MouseEvent，经 unknown 断言 */
export function syntheticNodeMouseDownEvent(
    currentTarget: HTMLElement,
    clientX: number,
    clientY: number,
    keys: ShellModifierKeys,
): ReactMouseEvent {
    return {
        button: 0,
        target: currentTarget,
        currentTarget,
        clientX,
        clientY,
        ctrlKey: keys.ctrlKey,
        metaKey: keys.metaKey,
        altKey: keys.altKey,
        preventDefault: () => {},
        stopPropagation: () => {},
    } as unknown as ReactMouseEvent;
}
