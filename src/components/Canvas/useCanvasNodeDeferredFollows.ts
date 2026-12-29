import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { hasNonCollapsedTextSelectionNearPoint } from './canvasNodeWrapperHitTest';
import {
    AGENT_TEXTAREA_BLANK_DRAG_THRESHOLD_PX,
    AUDIO_WAVE_DRAG_THRESHOLD_PX,
    COMPACT_GEN_PREVIEW_DRAG_THRESHOLD_PX,
    FOCUS_EDIT_DRAG_THRESHOLD_PX,
    INPUT_LONG_PRESS_DRAG_MS,
    LONG_PRESS_CANCEL_MANHATTAN_PX,
    TEXT_NODE_DRAG_OVERLAY_THRESHOLD_PX,
    TEXT_NODE_LONG_PRESS_DRAG_MS,
    attachSlopWindowFollow,
    shellModifierKeys,
    syntheticNodeMouseDownEvent,
    type ClientPoint,
} from './canvasNodeWindowPointFollow';
import { tryPlaceCaretInTextareaFromPoint } from '../../utils/domSelectionFromPoint';

type ShellMouseDown = (event: ReactMouseEvent) => void;

function beginShellDrag(
    onNodeMouseDown: ShellMouseDown,
    wrapperEl: HTMLElement,
    start: ClientPoint,
    keys: ReturnType<typeof shellModifierKeys>,
) {
    onNodeMouseDown(syntheticNodeMouseDownEvent(wrapperEl, start.x, start.y, keys));
}

/** Node-shell deferred drags: one window follow at a time, same slop/session as the canvas. */
export function useCanvasNodeDeferredFollows(p: {
    nodeId: string;
    nodeType: string;
    onNodeMouseDown: ShellMouseDown;
    onFocusEditOpenTargetPrompt?: (genNodeId: string) => void;
    onFocusEditSelectSourceNode?: (sourceNodeId: string) => void;
    onFocusEditPointPick?: (sourceNodeId: string, clickX: number, clickY: number) => void;
}) {
    const clearFollowRef = useRef<(() => void) | null>(null);
    const longPressTimerRef = useRef<number | null>(null);

    const clearAll = useCallback(() => {
        if (longPressTimerRef.current != null) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
        clearFollowRef.current?.();
        clearFollowRef.current = null;
    }, []);

    const startSimpleDeferredDrag = useCallback(
        (e: ReactMouseEvent, wrapperEl: HTMLElement, slopPx: number) => {
            if (e.shiftKey) return;
            clearAll();
            const keys = shellModifierKeys(e);
            const start = { x: e.clientX, y: e.clientY };
            clearFollowRef.current = attachSlopWindowFollow({
                start,
                slopPx,
                onSlop: () => {
                    clearFollowRef.current = null;
                    beginShellDrag(p.onNodeMouseDown, wrapperEl, start, keys);
                },
            });
        },
        [clearAll, p.onNodeMouseDown],
    );

    const startAudioWaveformDeferredNodeDrag = useCallback(
        (e: ReactMouseEvent, wrapperEl: HTMLElement) => {
            startSimpleDeferredDrag(e, wrapperEl, AUDIO_WAVE_DRAG_THRESHOLD_PX);
        },
        [startSimpleDeferredDrag],
    );

    const startTextNodeDragOverlayDeferredDrag = useCallback(
        (e: ReactMouseEvent, wrapperEl: HTMLElement) => {
            startSimpleDeferredDrag(e, wrapperEl, TEXT_NODE_DRAG_OVERLAY_THRESHOLD_PX);
        },
        [startSimpleDeferredDrag],
    );

    const startCompactGenPreviewDeferredNodeDrag = useCallback(
        (e: ReactMouseEvent, wrapperEl: HTMLElement) => {
            startSimpleDeferredDrag(e, wrapperEl, COMPACT_GEN_PREVIEW_DRAG_THRESHOLD_PX);
        },
        [startSimpleDeferredDrag],
    );

    const startAgentTextareaBlankDeferredDrag = useCallback(
        (e: ReactMouseEvent, wrapperEl: HTMLElement, textarea: HTMLTextAreaElement) => {
            if (e.shiftKey) return;
            clearAll();
            const keys = shellModifierKeys(e);
            const start = { x: e.clientX, y: e.clientY };
            clearFollowRef.current = attachSlopWindowFollow({
                start,
                slopPx: AGENT_TEXTAREA_BLANK_DRAG_THRESHOLD_PX,
                onSlop: () => {
                    clearFollowRef.current = null;
                    textarea.blur();
                    beginShellDrag(p.onNodeMouseDown, wrapperEl, start, keys);
                },
                onRelease: () => {
                    clearFollowRef.current = null;
                    if (!textarea.isConnected) return;
                    textarea.focus({ preventScroll: true });
                    void tryPlaceCaretInTextareaFromPoint(textarea, start.x, start.y);
                },
            });
        },
        [clearAll, p.onNodeMouseDown],
    );

    const startFocusEditDeferredInteraction = useCallback(
        (
            e: ReactMouseEvent,
            wrapperEl: HTMLElement,
            mode: 'source' | 'target',
            wasNewSource: boolean,
        ) => {
            if (e.shiftKey) return;
            clearAll();
            const keys = shellModifierKeys(e);
            const start = { x: e.clientX, y: e.clientY };
            clearFollowRef.current = attachSlopWindowFollow({
                start,
                slopPx: FOCUS_EDIT_DRAG_THRESHOLD_PX,
                onSlop: () => {
                    clearFollowRef.current = null;
                    beginShellDrag(p.onNodeMouseDown, wrapperEl, start, keys);
                },
                onRelease: (ev) => {
                    clearFollowRef.current = null;
                    if (mode === 'target') {
                        p.onFocusEditOpenTargetPrompt?.(p.nodeId);
                        return;
                    }
                    if (wasNewSource) p.onFocusEditSelectSourceNode?.(p.nodeId);
                    const mediaEl = wrapperEl.querySelector('[data-input-image-media]');
                    const rect = (mediaEl ?? wrapperEl).getBoundingClientRect();
                    if (rect.width > 0 && rect.height > 0) {
                        const clickX = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
                        const clickY = Math.min(1, Math.max(0, (ev.clientY - rect.top) / rect.height));
                        p.onFocusEditPointPick?.(p.nodeId, clickX, clickY);
                    }
                },
            });
        },
        [
            clearAll,
            p.nodeId,
            p.onFocusEditOpenTargetPrompt,
            p.onFocusEditPointPick,
            p.onFocusEditSelectSourceNode,
            p.onNodeMouseDown,
        ],
    );

    const startInputLongPressDrag = useCallback(
        (e: ReactMouseEvent, currentTargetEl: HTMLElement) => {
            if (e.shiftKey) return;
            clearAll();
            const keys = shellModifierKeys(e);
            const start = { x: e.clientX, y: e.clientY };
            clearFollowRef.current = attachSlopWindowFollow({
                start,
                slopPx: LONG_PRESS_CANCEL_MANHATTAN_PX,
                metric: 'manhattan',
                onSlop: () => {
                    clearFollowRef.current = null;
                    if (longPressTimerRef.current != null) {
                        window.clearTimeout(longPressTimerRef.current);
                        longPressTimerRef.current = null;
                    }
                },
                onRelease: () => {
                    clearFollowRef.current = null;
                    if (longPressTimerRef.current != null) {
                        window.clearTimeout(longPressTimerRef.current);
                        longPressTimerRef.current = null;
                    }
                },
            });
            const delayMs = p.nodeType === 'text-node' ? TEXT_NODE_LONG_PRESS_DRAG_MS : INPUT_LONG_PRESS_DRAG_MS;
            longPressTimerRef.current = window.setTimeout(() => {
                clearAll();
                if (hasNonCollapsedTextSelectionNearPoint(start.x, start.y)) return;
                beginShellDrag(p.onNodeMouseDown, currentTargetEl, start, keys);
            }, delayMs);
        },
        [clearAll, p.nodeType, p.onNodeMouseDown],
    );

    useEffect(() => clearAll, [clearAll]);

    return {
        startAudioWaveformDeferredNodeDrag,
        startTextNodeDragOverlayDeferredDrag,
        startAgentTextareaBlankDeferredDrag,
        startCompactGenPreviewDeferredNodeDrag,
        startFocusEditDeferredInteraction,
        startInputLongPressDrag,
    };
}
