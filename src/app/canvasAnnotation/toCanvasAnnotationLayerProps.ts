import type { CanvasDoodleStroke, CanvasTextBox } from '../canvasDoodle';
import type { DoodleTransientStore } from '../doodleTool/doodleTransientStore';
import type { DoodleSelectionStore } from '../doodleSelection/doodleSelectionStore';
import type { SelectionEvent } from '../doodleSelection/doodleSelectionTypes';
import type { TextToolRuntime } from '../textTool/textToolRuntime';
import type { DoodleStrokeBounds } from '../../utils/doodleGeometry';
import type { CanvasDoodleLayerProps } from '../../components/Canvas/CanvasDoodleLayer';
import type { CanvasTextLayerProps } from '../../components/Canvas/CanvasTextLayer';
import type { useCanvasAnnotationDocument } from './useCanvasAnnotationDocument';

type CanvasAnnotationDocument = ReturnType<typeof useCanvasAnnotationDocument>;

/** World-slot mapping: annotation document + tool runtimes onto doodle/text layers. */
export function toCanvasDoodleLayerProps(params: {
    activeTool: string;
    annotation: CanvasAnnotationDocument;
    visibleStrokes: CanvasDoodleStroke[];
    draftStore: DoodleTransientStore;
    selectionStore: DoodleSelectionStore;
    selectionBounds: DoodleStrokeBounds | null;
    isDark: boolean;
    onBeginMove: (event: SelectionEvent, ids: string[]) => void;
    onBeginResize: (
        event: SelectionEvent,
        handle: string,
        ids: string[],
        bounds: DoodleStrokeBounds,
    ) => void;
    onCreateArtboard: () => void;
}): CanvasDoodleLayerProps {
    const { annotation } = params;
    return {
        active: params.activeTool === 'doodle',
        subTool: annotation.doodleSubTool,
        passthrough: annotation.canvasDoodleBrushOrEraserPassthrough,
        visibleStrokes: params.visibleStrokes,
        draftStore: params.draftStore,
        brushColor: annotation.doodleBrushColor,
        brushWidth: annotation.doodleBrushWidth,
        eraserWidth: annotation.doodleEraserWidth,
        selectionStore: params.selectionStore,
        selectionBounds: params.selectionBounds,
        selectedIds: annotation.selectedDoodleIds,
        selectionColor: annotation.doodleSelCapsuleColor,
        isDark: params.isDark,
        setSelectedIds: annotation.setSelectedDoodleIds,
        setSelectionColor: annotation.setDoodleSelCapsuleColor,
        setStrokes: annotation.setCanvasDoodleStrokes,
        onBeginMove: params.onBeginMove,
        onBeginResize: params.onBeginResize,
        onCreateArtboard: params.onCreateArtboard,
    };
}

export function toCanvasTextLayerProps(params: {
    annotation: CanvasAnnotationDocument;
    visibleTextBoxes: CanvasTextBox[];
    isDark: boolean;
    textTool: TextToolRuntime;
}): CanvasTextLayerProps {
    const { annotation } = params;
    return {
        allTextBoxes: annotation.canvasTextBoxes,
        visibleTextBoxes: params.visibleTextBoxes,
        selectedTextId: annotation.selectedCanvasTextId,
        editingTextId: annotation.editingCanvasTextId,
        isDark: params.isDark,
        textTool: params.textTool,
        setTextBoxes: annotation.setCanvasTextBoxes,
        setSelectedTextId: annotation.setSelectedCanvasTextId,
        setEditingTextId: annotation.setEditingCanvasTextId,
    };
}
