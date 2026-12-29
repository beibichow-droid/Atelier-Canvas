import { vi } from 'vitest';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { CanvasBridgeExecutionRuntime } from '../canvasAgent/canvasBridgeExecutionTypes';
import { createProductionRunFromRecipePlan } from '../../utils/productionRecipeExecution';
import { captureProductionRunUndoBaseline, recordProductionRunCanvasMutation } from '../../utils/productionRunUndo';
import { recipeTestRuntime } from './recipeExecutionTestRuntime';

export function bridgeTestRuntime(withRun = true) {
    const s = recipeTestRuntime();
    if (withRun) s.state.active = createProductionRunFromRecipePlan(s.plan(), s.runtime.getState());
    let revision = 1;
    const runtime: CanvasBridgeExecutionRuntime = {
        session: {}, projectId: 'project-a', isCurrent: () => s.state.current,
        getState: vi.fn(() => ({ ...s.runtime.getState(), stateVersion: revision })),
        getNodes: () => s.state.nodes, getConnections: () => [],
        getActiveRun: () => s.state.active,
        executeBuiltin: vi.fn(async () => {
            s.state.nodes.push({ id: 'output', type: 'gen-image', x: 0, y: 0, width: 200, height: 200 });
            revision++;
            return { ok: true, nodeId: 'output' };
        }),
        executeCli: vi.fn(async () => ({ ok: true, nodeId: 'cli-output' })),
        cliEnabled: () => false, flush: vi.fn(), delay: vi.fn(async () => {}),
        lookupReceipt: vi.fn(() => null), writeReceipt: vi.fn((receipt) => receipt),
        captureBaseline: vi.fn(captureProductionRunUndoBaseline), recordMutation: vi.fn(recordProductionRunCanvasMutation),
        enqueue: vi.fn(async (_input, execute) => execute()), now: vi.fn(() => 1000 + revision),
    };
    const action = { requestId: 'request', action: 'create_node', payload: { type: 'gen-image' } };
    const resolveResult = (value: CanvasAgentExecuteResult) => Promise.resolve(value);
    return { ...s, runtime, action, resolveResult };
}
