import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';

export type NodeCommandIO = {
    schedule: (callback: () => void) => number;
    cancel: (handle: number) => void;
    commitSync: (write: () => void) => void;
    generating: (nodeId: string, value: boolean) => void;
    progress: (nodeId: string, value: number) => void;
    runtimeOwned: (nodeId: string) => boolean;
    cancelDeferred: (nodeId: string) => void;
    cancelPolling: (detail: { nodeId?: string; taskId?: string }) => void;
    preserveHistory: (deleted: CanvasNode[], all: CanvasNode[], history: HistoryItem[]) => HistoryItem[];
    persistHistory: (latest: () => HistoryItem[]) => Promise<unknown>;
    cleanup: (deleted: CanvasNode[], current: () => CanvasNode[] | null) => Promise<unknown>;
    report: (message: string, error: unknown) => void;
};
export type NodeCommandPorts = {
    document: GenerationDocumentSession;
    nodesRef: MutableRefObject<CanvasNode[]>;
    historyRef: MutableRefObject<HistoryItem[]>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    io: NodeCommandIO;
};

