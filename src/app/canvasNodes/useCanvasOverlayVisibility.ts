import { useMemo } from 'react';
import type { CanvasDoodleStroke, CanvasTextBox } from '../canvasDoodle';
import { filterCanvasDoodleStrokesForViewport, filterCanvasTextBoxesForViewport, type CanvasOverlayViewState } from '../../utils/canvasOverlayViewportCull';

type Options = {
    canvasTextBoxes: CanvasTextBox[]; canvasDoodleStrokes: CanvasDoodleStroke[];
    view: CanvasOverlayViewState; width: number; height: number;
    selectedCanvasTextId: string | null; editingCanvasTextId: string | null; selectedDoodleIds: readonly string[];
};
/** Standalone text and strokes share the node layer's frozen viewport and existing cull band. */
export function useCanvasOverlayVisibility({ canvasTextBoxes, canvasDoodleStrokes, view, width, height,
    selectedCanvasTextId, editingCanvasTextId, selectedDoodleIds }: Options) {
    const textIds = useMemo(() => {
        const ids = new Set<string>();
        if (selectedCanvasTextId) ids.add(selectedCanvasTextId);
        if (editingCanvasTextId) ids.add(editingCanvasTextId);
        return ids;
    }, [selectedCanvasTextId, editingCanvasTextId]);
    const strokeIds = useMemo(() => new Set(selectedDoodleIds), [selectedDoodleIds]);
    const visibleCanvasTextBoxes = useMemo(() => filterCanvasTextBoxesForViewport(canvasTextBoxes, view, width, height, textIds),
        [canvasTextBoxes, view.x, view.y, view.zoom, width, height, textIds]);
    const visibleCanvasDoodleStrokes = useMemo(() => filterCanvasDoodleStrokesForViewport(canvasDoodleStrokes, view, width, height, strokeIds),
        [canvasDoodleStrokes, view.x, view.y, view.zoom, width, height, strokeIds]);
    return { visibleCanvasTextBoxes, visibleCanvasDoodleStrokes };
}
