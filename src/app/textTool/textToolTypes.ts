import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import type { CanvasTextBox } from '../canvasDoodle';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';

export type TextPoint = { x: number; y: number };
export type TextDraft = { startX: number; startY: number; endX: number; endY: number };
export interface TextToolBindings {
    document: GenerationDocumentSession;
    canvasRef: RefObject<HTMLDivElement>;
    boxes: CanvasTextBox[];
    activeTool: string; dark: boolean;
    selectedId: string | null; editingId: string | null;
    setBoxes: Dispatch<SetStateAction<CanvasTextBox[]>>;
    setSelectedId: Dispatch<SetStateAction<string | null>>;
    setEditingId: Dispatch<SetStateAction<string | null>>;
    setActiveTool: Dispatch<SetStateAction<string>>;
    skipClick: MutableRefObject<boolean>;
    generateId(): string;
    toWorld(x: number, y: number, options?: { allowLayoutRead?: boolean }): TextPoint | null;
}
export interface TextFrameServices {
    request(callback: FrameRequestCallback): number;
    cancel(id: number): void;
}
