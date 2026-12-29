import { describe, expect, it, vi } from 'vitest';
import { isCanvasDoodleBrushOrEraserPassthrough } from './useCanvasAnnotationDocument';
import { toCanvasDoodleLayerProps, toCanvasTextLayerProps } from './toCanvasAnnotationLayerProps';
import { toCanvasViewportDoodleChrome } from '../sidebar/CanvasViewportToolChrome';
import type { DoodleTransientStore } from '../doodleTool/doodleTransientStore';
import type { DoodleSelectionStore } from '../doodleSelection/doodleSelectionStore';
import type { TextToolRuntime } from '../textTool/textToolRuntime';
import type { useCanvasAnnotationDocument } from './useCanvasAnnotationDocument';

type CanvasAnnotationDocument = ReturnType<typeof useCanvasAnnotationDocument>;

function annotation(overrides: Partial<CanvasAnnotationDocument> = {}): CanvasAnnotationDocument {
    return {
        canvasTextBoxes: [{ id: 't', x: 1, y: 2, width: 40, height: 20, text: 'hi', fontSize: 14, color: '#000', bold: false, italic: false, underline: false, strike: false, align: 'left' }],
        setCanvasTextBoxes: vi.fn(),
        canvasDoodleStrokes: [],
        setCanvasDoodleStrokes: vi.fn(),
        canvasDoodleStrokesRef: { current: [] },
        canvasTextBoxesRef: { current: [] },
        lastPenPointerDownAtRef: { current: 0 },
        doodleSubTool: 'brush',
        setDoodleSubTool: vi.fn(),
        doodleBrushColor: '#171717',
        setDoodleBrushColor: vi.fn(),
        doodleBrushWidth: 2.75,
        setDoodleBrushWidth: vi.fn(),
        doodleEraserWidth: 18,
        setDoodleEraserWidth: vi.fn(),
        selectedDoodleIds: ['a'],
        setSelectedDoodleIds: vi.fn(),
        canvasDoodleBrushOrEraserPassthrough: true,
        doodleSelCapsuleColor: '#ff00aa',
        setDoodleSelCapsuleColor: vi.fn(),
        editingCanvasTextId: 't',
        setEditingCanvasTextId: vi.fn(),
        selectedCanvasTextId: 't',
        setSelectedCanvasTextId: vi.fn(),
        skipCanvasTextClearOnClickRef: { current: false },
        ...overrides,
    } as CanvasAnnotationDocument;
}

describe('canvas annotation world slots', () => {
    it('lets brush and eraser events pass through node faces', () => {
        expect(isCanvasDoodleBrushOrEraserPassthrough('doodle', 'brush')).toBe(true);
        expect(isCanvasDoodleBrushOrEraserPassthrough('doodle', 'eraser')).toBe(true);
        expect(isCanvasDoodleBrushOrEraserPassthrough('doodle', 'select')).toBe(false);
        expect(isCanvasDoodleBrushOrEraserPassthrough('select', 'brush')).toBe(false);
    });

    it('maps annotation setters onto viewport doodle chrome aliases', () => {
        const setSubTool = vi.fn();
        const chrome = toCanvasViewportDoodleChrome({
            visible: true,
            isDark: true,
            subTool: 'eraser',
            setSubTool,
            brushColor: '#111',
            setBrushColor: vi.fn(),
            brushWidth: 3,
            setBrushWidth: vi.fn(),
            eraserWidth: 20,
            setEraserWidth: vi.fn(),
            store: {} as DoodleTransientStore,
            zoom: 1.25,
        });
        expect(chrome.onSubToolChange).toBe(setSubTool);
        expect(chrome.subTool).toBe('eraser');
        expect(chrome.visible).toBe(true);
    });

    it('maps the annotation document onto doodle and text world layers', () => {
        const doc = annotation();
        const onCreateArtboard = vi.fn();
        const doodle = toCanvasDoodleLayerProps({
            activeTool: 'doodle',
            annotation: doc,
            visibleStrokes: [],
            draftStore: {} as DoodleTransientStore,
            selectionStore: {} as DoodleSelectionStore,
            selectionBounds: null,
            isDark: false,
            onBeginMove: vi.fn(),
            onBeginResize: vi.fn(),
            onCreateArtboard,
        });
        expect(doodle.active).toBe(true);
        expect(doodle.passthrough).toBe(true);
        expect(doodle.selectionColor).toBe('#ff00aa');
        expect(doodle.setStrokes).toBe(doc.setCanvasDoodleStrokes);
        expect(doodle.onCreateArtboard).toBe(onCreateArtboard);

        const text = toCanvasTextLayerProps({
            annotation: doc,
            visibleTextBoxes: [],
            isDark: true,
            textTool: {} as TextToolRuntime,
        });
        expect(text.allTextBoxes).toBe(doc.canvasTextBoxes);
        expect(text.editingTextId).toBe('t');
        expect(text.setTextBoxes).toBe(doc.setCanvasTextBoxes);
    });
});
