import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import type { CanvasDoodleStroke } from '../canvasDoodle';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import type { DoodleStrokeBounds } from '../../utils/doodleGeometry';

export interface DoodleExportRequest { strokes: CanvasDoodleStroke[]; bounds: DoodleStrokeBounds; width: number; height: number }
export interface PreparedDoodleImage {
    content: string; width: number; height: number; settings: Record<string, unknown>; assetId?: string;
    dispose(): void;
}
export interface DoodleExportBindings {
    document: GenerationDocumentSession; strokes: CanvasDoodleStroke[]; selectedIds: string[];
    nodesRef: MutableRefObject<CanvasNode[]>; setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>; generateId(): string;
}
export interface DoodleExportServices {
    encode(request: DoodleExportRequest): Promise<Blob>;
    prepare(blob: Blob, request: DoodleExportRequest, id: string, current: () => boolean): Promise<PreparedDoodleImage>;
    loading(): () => void;
    success(): void;
    error(error: unknown): void;
}
