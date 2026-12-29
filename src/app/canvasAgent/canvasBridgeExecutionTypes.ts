import type { CanvasNode, Connection } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { CanvasAgentAction } from './canvasAgentActionRuntime';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';
import type { ProductionRun } from '../../utils/productionRun';
import type { ProductionJob } from '../../utils/productionJobQueue';
import type { lookupSucceededReceiptResult, upsertProductionActionReceipt } from '../../utils/productionRunCheckpoint';
import type { captureProductionRunUndoBaseline, recordProductionRunCanvasMutation } from '../../utils/productionRunUndo';

export interface CanvasBridgeQueueInput {
    action: ProductionJob['action'];
    actionKey: string;
    nodeId: string;
    requestId?: string;
    label?: string;
}
export interface CanvasBridgeExecutionRuntime {
    session: object;
    projectId: string | null;
    isCurrent: () => boolean;
    getState: () => SafeCanvasAgentState;
    getNodes: () => CanvasNode[];
    getConnections: () => Connection[];
    getActiveRun: () => ProductionRun | null;
    executeBuiltin: (message: CanvasAgentAction) => Promise<CanvasAgentExecuteResult>;
    executeCli: (message: CanvasAgentAction) => Promise<CanvasAgentExecuteResult>;
    cliEnabled: () => boolean;
    flush: () => void;
    delay: (ms: number) => Promise<void>;
    lookupReceipt: typeof lookupSucceededReceiptResult;
    writeReceipt: typeof upsertProductionActionReceipt;
    captureBaseline: typeof captureProductionRunUndoBaseline;
    recordMutation: typeof recordProductionRunCanvasMutation;
    enqueue: (input: CanvasBridgeQueueInput, execute: () => Promise<CanvasAgentExecuteResult>) => Promise<CanvasAgentExecuteResult>;
    now: () => number;
}
export interface CanvasBridgeExecutionOutcome {
    result: CanvasAgentExecuteResult;
    cacheable: boolean;
}
