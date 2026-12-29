import { useLayoutEffect, type RefObject } from 'react';
import type { ViewState } from '../../types';
import {
    getCanvasPanning,
    getCanvasViewportCullFreeze,
    isCanvasPanPending,
    isCanvasViewInteracting,
} from '../../utils/canvasDragState';
import { shouldSkipCanvasWorldViewSync } from '../canvasInteraction/canvasPanPolicy';
import { applyCanvasWorldViewTransform } from '../../utils/viewportTransform';

type Options = {
    canvasWorldRef: RefObject<HTMLDivElement>;
    effectiveView: ViewState;
    isPanningRef: RefObject<boolean>;
    isViewRefPending: boolean;
};
/** Commit-time fallback only: live gesture DOM writes and the leading view ref take priority. */
export function useCanvasWorldViewSync({ canvasWorldRef, effectiveView, isPanningRef, isViewRefPending }: Options) {
    useLayoutEffect(() => {
        if (
            !canvasWorldRef.current ||
            shouldSkipCanvasWorldViewSync({
                interacting: isCanvasViewInteracting(),
                hookPanning: !!isPanningRef.current,
                viewRefPending: isViewRefPending,
                dragStatePanning: getCanvasPanning(),
                panPending: isCanvasPanPending(),
                cullFrozen: !!getCanvasViewportCullFreeze(),
            })
        ) {
            return;
        }
        applyCanvasWorldViewTransform(canvasWorldRef.current, effectiveView);
    }, [effectiveView.x, effectiveView.y, effectiveView.zoom, isViewRefPending, canvasWorldRef, isPanningRef]);
}
