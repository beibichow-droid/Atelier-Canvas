import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';

export type CanvasPasteSelection = {
    selectedNodeIdRef: MutableRefObject<string | null>;
};

export type CanvasPasteDocument = {
    nodesRef: MutableRefObject<CanvasNode[]>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    onFilesPasted?: (files: File[]) => void | Promise<void>;
};

/** Selection is the live selectedNodeIdRef; files create nodes via onFilesPasted. */
export function toCanvasPasteHost(p: CanvasPasteSelection & CanvasPasteDocument) {
    return p;
}
