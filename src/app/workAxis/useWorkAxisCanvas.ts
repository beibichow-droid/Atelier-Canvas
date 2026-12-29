import { useEffect, useRef, type MutableRefObject } from 'react';
import type { CanvasNode, ViewState } from '../../types';
import { CANVAS_CONFIG, clampCanvasZoom, getDefaultCanvasView, getFitViewForNodes } from '../../config/canvas';
import { toastError, toastInfo } from '../../components/UI/Toast';
import { getStudioView } from '../studioShell/studioShellStore';
import { isEditingShortcutTarget } from '../keyboard/keyboardEventPolicy';
import { WORKAXIS_CANVAS_EVENT, type WorkAxisCanvasRequest } from './workAxisShortcuts';

type Actions = {
    enabled: boolean; zoomLocked: boolean;
    viewRef: MutableRefObject<ViewState>; nodesRef: MutableRefObject<CanvasNode[]>;
    viewport: { width: number; height: number };
    save: () => Promise<void>; undo: () => unknown; redo: () => unknown;
    zoom: (value: number) => void; commitView: (view: ViewState) => void;
};

export function runWorkAxisCanvasCommand(detail: WorkAxisCanvasRequest, actions: Actions): void {
    if (getStudioView() !== 'canvas' || !actions.enabled || isEditingShortcutTarget(document.activeElement) ||
        document.body.matches('.canvas-interacting, .canvas-node-dragging, .canvas-box-select-group-dragging')) return;
    detail.handled = true;
    const view = actions.viewRef.current;
    if (detail.command === 'save') { void actions.save().catch(error => toastError(String(error))); return; }
    if (detail.command === 'undo') { actions.undo(); return; }
    if (detail.command === 'redo') { actions.redo(); return; }
    if (['zoom-in', 'zoom-out', 'fit'].includes(detail.command) && actions.zoomLocked) {
        toastInfo('画布缩放已锁定，请先解锁'); return;
    }
    switch (detail.command) {
        case 'zoom-in': actions.zoom(clampCanvasZoom(view.zoom * 1.15)); break;
        case 'zoom-out': actions.zoom(clampCanvasZoom(view.zoom / 1.15)); break;
        case 'fit': actions.commitView(getFitViewForNodes(actions.nodesRef.current, actions.viewport,
            { minZoom: CANVAS_CONFIG.MIN_ZOOM, maxZoom: 1 }) || getDefaultCanvasView()); break;
        case 'pan-up': actions.commitView({ ...view, y: view.y + 80 }); break;
        case 'pan-down': actions.commitView({ ...view, y: view.y - 80 }); break;
        case 'pan-left': actions.commitView({ ...view, x: view.x + 80 }); break;
        case 'pan-right': actions.commitView({ ...view, x: view.x - 80 }); break;
    }
}

/** Delegate to the same save/history/viewport owners already used by the canvas UI. */
export function useWorkAxisCanvas(actions: Actions): void {
    const latest = useRef(actions);
    latest.current = actions;
    useEffect(() => {
        const handle = (event: Event) => runWorkAxisCanvasCommand((event as CustomEvent<WorkAxisCanvasRequest>).detail, latest.current);
        window.addEventListener(WORKAXIS_CANVAS_EVENT, handle);
        return () => window.removeEventListener(WORKAXIS_CANVAS_EVENT, handle);
    }, []);
}
