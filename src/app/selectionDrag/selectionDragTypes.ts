import type { MutableRefObject, RefObject } from 'react';
import type { CanvasNode, Connection, ViewState } from '../../types';
import type { CollectionEndpoints } from '../../hooks/useEdgeSystem';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import type { DragPositions } from './selectionDragGeometry';

export interface BoxSelectGroupDragOptions { altKey?: boolean }
export interface SelectionDragBindings {
    document: GenerationDocumentSession;
    selectedNodeIdsRef: MutableRefObject<Set<string>>;
    nodesRef: MutableRefObject<CanvasNode[]>;
    viewRef: MutableRefObject<ViewState>;
    onCommitPositions(updates: DragPositions, current: () => boolean): void;
    onDragActiveChange?(active: boolean): void;
    isDraggingRef: MutableRefObject<boolean>;
    getConnections?(): Connection[];
    svgContainerRef?: RefObject<SVGSVGElement | null>;
    collectionEndpointsRef?: MutableRefObject<CollectionEndpoints | undefined>;
    intraGroupConnectionIdsRef?: MutableRefObject<ReadonlySet<string>>;
    onDuplicateForAltDrag?(): { copyIds: Set<string>; initialPositions: DragPositions } | null;
    /** 框选整组拖动：吸附只在拖动循环里做，松手不再算一遍 */
    snapToGrid?: boolean;
    snapGrid?: number;
}
