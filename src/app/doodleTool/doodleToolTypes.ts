import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { CanvasDoodleStroke, DoodleInputPoint } from '../canvasDoodle';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import type { DoodleSubTool } from '../../components/Canvas/DoodleFloatingToolbars';

export type DoodlePoint = { x: number; y: number };
export type DoodleDraft = { mode: 'brush' | 'eraser'; points: DoodlePoint[]; input: DoodleInputPoint[] };
export type DoodleEvent = MouseEvent | PointerEvent;
export interface DoodleToolBindings {
    document: GenerationDocumentSession;
    canvasRef: RefObject<HTMLDivElement>;
    activeTool: string;
    subTool: DoodleSubTool;
    brushColor: string;
    brushWidth: number;
    eraserWidth: number;
    zoom(): number;
    toWorld(x: number, y: number, options?: { allowLayoutRead?: boolean }): DoodlePoint | null;
    setStrokes: Dispatch<SetStateAction<CanvasDoodleStroke[]>>;
    generateId(): string;
}
export interface DoodleFrames {
    request(callback: FrameRequestCallback): number;
    cancel(id: number): void;
}
