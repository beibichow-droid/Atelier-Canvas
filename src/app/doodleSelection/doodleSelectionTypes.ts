import type { Dispatch, RefObject, SetStateAction, MouseEvent as ReactMouseEvent } from 'react';
import type { CanvasDoodleStroke } from '../canvasDoodle';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import type { DoodleFrames, DoodlePoint } from '../doodleTool/doodleToolTypes';
import type { DoodleStrokeBounds } from '../../utils/doodleGeometry';

export type SelectionEvent = MouseEvent | ReactMouseEvent;
export type Marquee = { x0: number; y0: number; x1: number; y1: number };
export interface DoodleSelectionBindings {
    document: GenerationDocumentSession;
    canvasRef: RefObject<HTMLDivElement>;
    activeTool: string;
    subTool: string;
    strokes: CanvasDoodleStroke[];
    selectedIds: string[];
    setStrokes: Dispatch<SetStateAction<CanvasDoodleStroke[]>>;
    setSelectedIds: Dispatch<SetStateAction<string[]>>;
    toWorld(x: number, y: number, options?: { allowLayoutRead?: boolean }): DoodlePoint | null;
}
export interface SelectionPreview {
    marquee: Marquee | null;
    points: ReadonlyMap<string, DoodlePoint[]>;
    bounds: DoodleStrokeBounds | null;
}
export type { DoodleFrames, DoodlePoint, DoodleStrokeBounds };
