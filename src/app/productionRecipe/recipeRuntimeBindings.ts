import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { CanvasNode, Connection } from '../../types';
import type { CanvasChatAgentBridge } from '../../services/canvasChatAgent.service';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';

interface Ref<T> { current: T }
export interface RecipeRuntimeBindings {
    nodesRef: Ref<CanvasNode[]>;
    connectionsRef: Ref<Connection[]>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    canvasRef: RefObject<HTMLElement>;
    viewRef: Ref<{ x: number; y: number; zoom: number }>;
    projectIdRef: Ref<string | null>;
    projectId: string | null;
    projectLoading: boolean;
    bridgeRef: Ref<CanvasChatAgentBridge | null>;
    readState: () => SafeCanvasAgentState;
    generateId: () => string;
    toastSuccess: (message: string) => unknown;
    toastError: (message: string, duration?: number) => unknown;
}
