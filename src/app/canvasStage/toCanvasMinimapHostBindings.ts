import type { RefObject, MutableRefObject } from 'react';
import type { ViewState } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';

export type CanvasMinimapViewport = {
    canvasRef: RefObject<HTMLDivElement>;
    worldRef: RefObject<HTMLDivElement>;
    viewRef: MutableRefObject<ViewState>;
    setView: (view: ViewState) => void;
};

export type CanvasMinimapDocument = {
    document: GenerationDocumentSession;
};

export type CanvasMinimapHost = CanvasMinimapViewport & CanvasMinimapDocument;

/**
 * Minimap camera host. Header minimap dock stays a no-op elsewhere.
 * Live DOM while dragging; one document-view commit on release.
 */
export function toCanvasMinimapHost(
    p: CanvasMinimapHost,
): CanvasMinimapHost {
    return p;
}
