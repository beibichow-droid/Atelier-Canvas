import type { CanvasNode, Connection } from '../../types';
import type { CanvasAgentCapabilities } from '../../config/canvasAgentCapabilities';
import type { CanvasChatAgentBridge } from '../../services/canvasChatAgent.service';
import type { CanvasAgentAction, CanvasAgentActionOptions } from './canvasAgentActionRuntime';
import type { CanvasBridgeExecutionRuntime } from './canvasBridgeExecutionTypes';

interface Ref<T> { current: T }
export interface CanvasBridgeBindings {
    nodesRef: Ref<CanvasNode[]>;
    connectionsRef: Ref<Connection[]>;
    bridgeRef: Ref<CanvasChatAgentBridge | null>;
    capabilitiesRef: Ref<CanvasAgentCapabilities>;
    redesignGateRef: Ref<boolean>;
    flushStateRef: Ref<() => void>;
    projectIdRef: Ref<string | null>;
    projectId: string | null;
    projectLoading: boolean;
    getState: CanvasBridgeExecutionRuntime['getState'];
    execute: (message: CanvasAgentAction, options?: CanvasAgentActionOptions) => ReturnType<CanvasBridgeExecutionRuntime['executeBuiltin']>;
}
