import { useEffect, useRef, useState } from 'react';
import type { CanvasDoodleStroke, CanvasTextBox } from '../canvasDoodle';
import type { DoodleSubTool } from '../../components/Canvas/DoodleFloatingToolbars';

export function isCanvasDoodleBrushOrEraserPassthrough(
    activeTool: string,
    doodleSubTool: DoodleSubTool,
): boolean {
    return activeTool === 'doodle' && (doodleSubTool === 'brush' || doodleSubTool === 'eraser');
}

/**
 * Annotation document (text boxes + doodle strokes) and tool chrome state.
 * Graph nodes/connections stay on the App composition root.
 */
export function useCanvasAnnotationDocument(activeTool: string) {
    const [canvasTextBoxes, setCanvasTextBoxes] = useState<CanvasTextBox[]>([]);
    const [canvasDoodleStrokes, setCanvasDoodleStrokes] = useState<CanvasDoodleStroke[]>([]);
    const canvasDoodleStrokesRef = useRef<CanvasDoodleStroke[]>([]);
    const canvasTextBoxesRef = useRef<CanvasTextBox[]>([]);
    canvasTextBoxesRef.current = canvasTextBoxes;
    const lastPenPointerDownAtRef = useRef(0);
    const [doodleSubTool, setDoodleSubTool] = useState<DoodleSubTool>('brush');
    const [doodleBrushColor, setDoodleBrushColor] = useState('#171717');
    const [doodleBrushWidth, setDoodleBrushWidth] = useState(2.75);
    const [doodleEraserWidth, setDoodleEraserWidth] = useState(18);
    const [selectedDoodleIds, setSelectedDoodleIds] = useState<string[]>([]);
    const [doodleSelCapsuleColor, setDoodleSelCapsuleColor] = useState('#171717');
    const [editingCanvasTextId, setEditingCanvasTextId] = useState<string | null>(null);
    const [selectedCanvasTextId, setSelectedCanvasTextId] = useState<string | null>(null);
    const skipCanvasTextClearOnClickRef = useRef(false);

    useEffect(() => {
        canvasDoodleStrokesRef.current = canvasDoodleStrokes;
    }, [canvasDoodleStrokes]);

    useEffect(() => {
        if (selectedDoodleIds.length === 0) return;
        const firstId = selectedDoodleIds[0];
        const stroke = canvasDoodleStrokesRef.current.find((item) => item.id === firstId);
        if (stroke) setDoodleSelCapsuleColor(stroke.color);
    }, [selectedDoodleIds.join(',')]);

    return {
        canvasTextBoxes,
        setCanvasTextBoxes,
        canvasDoodleStrokes,
        setCanvasDoodleStrokes,
        canvasDoodleStrokesRef,
        canvasTextBoxesRef,
        lastPenPointerDownAtRef,
        doodleSubTool,
        setDoodleSubTool,
        doodleBrushColor,
        setDoodleBrushColor,
        doodleBrushWidth,
        setDoodleBrushWidth,
        doodleEraserWidth,
        setDoodleEraserWidth,
        selectedDoodleIds,
        setSelectedDoodleIds,
        canvasDoodleBrushOrEraserPassthrough: isCanvasDoodleBrushOrEraserPassthrough(
            activeTool,
            doodleSubTool,
        ),
        doodleSelCapsuleColor,
        setDoodleSelCapsuleColor,
        editingCanvasTextId,
        setEditingCanvasTextId,
        selectedCanvasTextId,
        setSelectedCanvasTextId,
        skipCanvasTextClearOnClickRef,
    };
}
