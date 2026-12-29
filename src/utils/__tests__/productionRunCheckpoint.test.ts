import { describe, expect, it, beforeEach } from 'vitest';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';
import {
    ABORTED_BEFORE_DISPATCH,
    applyNodeIdContextSnapshot,
    buildProductionActionKey,
    buildPreciseResumeBrief,
    canvasHasConnection,
    clearProductionRunCheckpoint,
    compactProductionExecuteResult,
    getProductionActionReceipt,
    getProductionActionReceiptByKey,
    loadProductionRunCheckpoint,
    lookupSucceededReceiptResult,
    markReceiptAbortedBeforeDispatch,
    simulateProductionCheckpointReloadForTests,
    reconcileProductionCheckpointWithCanvas,
    resetProductionRunCheckpointsForTests,
    saveProductionRunCheckpoint,
    shouldSkipDuplicateMutatingAction,
    snapshotAgentNodeIdContext,
    upsertProductionActionReceipt,
} from '../productionRunCheckpoint';
import { beginProductionRun } from '../productionRun';
import { createAgentNodeIdContext } from '../canvasAgentNodeIdResolve';

function state(overrides: Partial<SafeCanvasAgentState> = {}): SafeCanvasAgentState {
    return {
        ok: true,
        version: 1,
        projectId: 'project-1',
        stateVersion: 12,
        updatedAt: 1000,
        projectName: '测试项目',
        view: { zoom: 1, centerX: 0, centerY: 0 },
        selectedNodeId: null,
        selectedNodeIds: [],
        nodes: [
            { id: 'node-1', type: 'input-image', x: 0, y: 0, width: 100, height: 100 },
            { id: 'node-2', type: 'gen-image', x: 120, y: 0, width: 100, height: 100 },
            { id: 'node-3', type: 'gen-image', x: 240, y: 0, width: 100, height: 100, isGenerating: true },
        ],
        connections: [{ id: 'edge-1', from: 'node-1', to: 'node-2' }],
        visibleModels: [],
        availableWorkflows: [],
        projectIntelligence: {
            version: 1,
            projectId: 'project-1',
            projectName: '测试项目',
            stage: 'empty',
            updatedAt: 1000,
            canonicalReferences: [],
            versionGroups: [],
            assetIndex: [],
            qualityChecks: [],
            risks: [],
            nextActions: [],
        },
        ...overrides,
    } as SafeCanvasAgentState;
}

function runAt(now = 1500) {
    return beginProductionRun({
        goal: '根据参考图生成三张海报',
        state: state(),
        now,
    });
}

describe('productionRunCheckpoint', () => {
    beforeEach(() => {
        resetProductionRunCheckpointsForTests();
    });

    it('does not reuse a receipt in another project even when node IDs are identical', () => {
        const run = runAt();
        upsertProductionActionReceipt({ requestId: 'shared', runId: run.id, projectId: run.projectId,
            tool: 'execute_canvas_action', action: 'create_node', status: 'succeeded', startedAt: 100,
            result: { ok: true, nodeId: 'node-2' } });
        expect(lookupSucceededReceiptResult('shared', state({ projectId: 'other-project' }))).toBeNull();
        expect(lookupSucceededReceiptResult('shared', state({ projectId: null }))).toBeNull();
        expect(lookupSucceededReceiptResult('shared', state())?.nodeId).toBe('node-2');
    });

    it('does not merge results or timestamps across runs/projects with the same request ID', () => {
        upsertProductionActionReceipt({ requestId: 'shared', runId: 'a', projectId: 'project-1', tool: 'execute_canvas_action',
            action: 'create_node', status: 'succeeded', startedAt: 100, result: { ok: true, nodeId: 'node-2' } });
        const next = upsertProductionActionReceipt({ requestId: 'shared', runId: 'b', projectId: 'project-2', tool: 'execute_canvas_action',
            action: 'create_node', status: 'started', startedAt: 200 });
        expect(next).toMatchObject({ runId: 'b', projectId: 'project-2', status: 'started', startedAt: 200 });
        expect(next.result).toBeUndefined();
    });

    it('finds each project checkpoint receipt after request IDs collide in the latest-request index', () => {
        for (const projectId of ['project-a', 'project-b']) {
            const run = { ...runAt(), id: 'run-' + projectId, projectId };
            upsertProductionActionReceipt({ requestId: 'shared', runId: run.id, projectId, tool: 'execute_canvas_action',
                action: 'update_node', status: 'succeeded', startedAt: 100,
                result: { ok: true, nodeId: 'node-2', hint: projectId } });
            saveProductionRunCheckpoint({ run });
        }
        expect(lookupSucceededReceiptResult('shared', state({ projectId: 'project-a' }))?.hint).toBe('project-a');
        expect(lookupSucceededReceiptResult('shared', state({ projectId: 'project-b' }))?.hint).toBe('project-b');
        simulateProductionCheckpointReloadForTests();
        expect(lookupSucceededReceiptResult('shared', state({ projectId: 'project-a' }))?.hint).toBe('project-a');
    });

    it('can use a matching action key instead of an unrelated request-ID hit', () => {
        upsertProductionActionReceipt({ requestId: 'correct', actionKey: 'right-key', runId: 'a', projectId: 'project-1',
            tool: 'execute_canvas_action', action: 'update_node', status: 'succeeded', startedAt: 100, result: { ok: true, nodeId: 'node-2' } });
        upsertProductionActionReceipt({ requestId: 'collision', actionKey: 'wrong-key', runId: 'b', projectId: 'project-1',
            tool: 'execute_canvas_action', action: 'update_node', status: 'succeeded', startedAt: 200, result: { ok: true, nodeId: 'node-1' } });
        expect(lookupSucceededReceiptResult('collision', state(), 'right-key')?.nodeId).toBe('node-2');
    });

    it('persists requestId receipts so retries do not re-create nodes', () => {
        const run = runAt();
        upsertProductionActionReceipt({
            requestId: 'req-create-1',
            runId: run.id,
            projectId: run.projectId,
            tool: 'execute_canvas_action',
            action: 'create_node',
            status: 'succeeded',
            startedAt: 1600,
            finishedAt: 1610,
            result: compactProductionExecuteResult({ ok: true, nodeId: 'node-2' }),
            nodeIds: ['node-2'],
        });
        saveProductionRunCheckpoint({ run, sessionId: 'chat-1', canvasStateVersion: 13, now: 1620 });

        const cached = lookupSucceededReceiptResult('req-create-1', state());
        expect(cached).toMatchObject({ ok: true, nodeId: 'node-2', reused: true });

        simulateProductionCheckpointReloadForTests();
        const restored = lookupSucceededReceiptResult('req-create-1', state());
        expect(restored).toMatchObject({ ok: true, nodeId: 'node-2', reused: true });
    });

    it('builds a stable action key independent of request ids and object key order', () => {
        const first = buildProductionActionKey({
            runId: 'run-1',
            projectId: 'project-1',
            action: 'update_node',
            payload: { nodeId: 'node-2', patch: { prompt: '海报', width: 1024 }, requestId: 'old' },
        });
        const sameAfterRestart = buildProductionActionKey({
            runId: 'run-1',
            projectId: 'project-1',
            action: 'update_node',
            payload: { requestId: 'new', patch: { width: 1024, prompt: '海报' }, nodeId: 'node-2' },
        });
        const changed = buildProductionActionKey({
            runId: 'run-1',
            projectId: 'project-1',
            action: 'update_node',
            payload: { nodeId: 'node-2', patch: { prompt: '另一张海报', width: 1024 } },
        });
        expect(first).toBe(sameAfterRestart);
        expect(changed).not.toBe(first);
        expect(first).not.toContain('海报');
    });

    it('restores a succeeded receipt by deterministic action key when requestId changes', () => {
        const run = runAt();
        const actionKey = buildProductionActionKey({
            runId: run.id,
            projectId: run.projectId,
            action: 'update_node',
            payload: { nodeId: 'node-2', patch: { prompt: '最终海报' } },
        });
        upsertProductionActionReceipt({
            requestId: 'request-before-restart',
            actionKey,
            runId: run.id,
            projectId: run.projectId,
            tool: 'execute_canvas_action',
            action: 'update_node',
            status: 'succeeded',
            startedAt: 1600,
            finishedAt: 1610,
            result: { ok: true, nodeId: 'node-2' },
            nodeIds: ['node-2'],
        });
        saveProductionRunCheckpoint({ run, now: 1620 });
        simulateProductionCheckpointReloadForTests();

        expect(getProductionActionReceiptByKey(actionKey)?.requestId).toBe('request-before-restart');
        expect(lookupSucceededReceiptResult('request-after-restart', state(), actionKey)).toMatchObject({
            ok: true,
            nodeId: 'node-2',
            reused: true,
        });
    });

    it('does not overwrite a succeeded receipt with a later abort', () => {
        const run = runAt();
        upsertProductionActionReceipt({
            requestId: 'req-1',
            runId: run.id,
            projectId: run.projectId,
            tool: 'execute_canvas_action',
            action: 'create_node',
            status: 'succeeded',
            startedAt: 1600,
            result: { ok: true, nodeId: 'node-2' },
        });
        const aborted = markReceiptAbortedBeforeDispatch({
            requestId: 'req-1',
            runId: run.id,
            projectId: run.projectId,
            action: 'create_node',
            now: 1700,
        });
        expect(aborted.status).toBe('succeeded');
        expect(getProductionActionReceipt('req-1')?.result?.nodeId).toBe('node-2');
    });

    it('records ABORTED_BEFORE_DISPATCH only when the action was never dispatched', () => {
        const run = runAt();
        const receipt = markReceiptAbortedBeforeDispatch({
            requestId: 'req-pending',
            runId: run.id,
            projectId: run.projectId,
            action: 'create_node',
            now: 1800,
        });
        expect(receipt.status).toBe('aborted_before_dispatch');
        expect(receipt.error).toBe(ABORTED_BEFORE_DISPATCH);
    });

    it('saves checkpoints with canvas version, completed tasks and pending tools', () => {
        const base = runAt();
        const run = {
            ...base,
            tasks: [{
                id: 'posters',
                title: '海报三张',
                category: 'image',
                quantity: 3,
                status: 'running' as const,
                nodeIds: ['node-2'],
            }],
        };
        const checkpoint = saveProductionRunCheckpoint({
            run,
            sessionId: 'chat-1',
            canvasStateVersion: 16,
            nodeIdContext: {
                ...createAgentNodeIdContext(),
                createdNodeIds: ['node-2'],
                createdGenNodeIds: ['node-2'],
                lastGenNodeId: 'node-2',
            },
            pendingToolCalls: [{
                toolCallId: 'tool-4',
                tool: 'execute_canvas_action',
                action: 'create_node',
                summary: '创建第四个节点',
                abortReason: ABORTED_BEFORE_DISPATCH,
            }],
            now: 2000,
        });
        expect(checkpoint.canvasStateVersion).toBe(16);
        expect(checkpoint.pendingTaskIds).toEqual(['posters']);
        expect(checkpoint.pendingToolCalls[0]?.toolCallId).toBe('tool-4');
        expect(loadProductionRunCheckpoint('project-1')?.runId).toBe(run.id);
    });

    it('restores after restart by verifying actual canvas nodes', () => {
        const run = runAt();
        saveProductionRunCheckpoint({
            run: { ...run, status: 'running' },
            sessionId: 'chat-1',
            canvasStateVersion: 16,
            nodeIdContext: {
                ...createAgentNodeIdContext(),
                createdNodeIds: ['node-2', 'missing-node'],
                createdGenNodeIds: ['node-2', 'missing-node'],
            },
            receipts: [{
                requestId: 'req-missing',
                runId: run.id,
                projectId: run.projectId,
                tool: 'execute_canvas_action',
                action: 'create_node',
                status: 'succeeded',
                startedAt: 1600,
                result: { ok: true, nodeId: 'missing-node' },
                nodeIds: ['missing-node'],
            }],
            now: 2100,
        });
        const loaded = loadProductionRunCheckpoint('project-1');
        expect(loaded).toBeTruthy();
        const reconciled = reconcileProductionCheckpointWithCanvas(loaded!, state({ stateVersion: 18 }));
        expect(reconciled.run.status).toBe('paused');
        expect(reconciled.nodeIdContext.createdNodeIds).toEqual(['node-2']);
        expect(reconciled.receipts[0]?.status).toBe('failed');
        expect(reconciled.pendingToolCalls.some((item) => item.toolCallId === 'req-missing')).toBe(true);
    });

    it('builds a precise resume brief instead of a generic continue prompt', () => {
        const run = runAt();
        const checkpoint = saveProductionRunCheckpoint({
            run: {
                ...run,
                status: 'paused',
                tasks: [
                    {
                        id: 'one',
                        title: '参考图节点',
                        category: 'image',
                        quantity: 1,
                        status: 'completed',
                        nodeIds: ['node-1'],
                    },
                    {
                        id: 'two',
                        title: '第四张海报',
                        category: 'image',
                        quantity: 1,
                        status: 'pending',
                        nodeIds: [],
                    },
                ],
            },
            nodeIdContext: {
                ...createAgentNodeIdContext(),
                createdNodeIds: ['node-1', 'node-2', 'node-3'],
            },
            receipts: [{
                requestId: 'req-1',
                runId: run.id,
                projectId: run.projectId,
                tool: 'execute_canvas_action',
                action: 'create_node',
                status: 'succeeded',
                startedAt: 1600,
                result: { ok: true, nodeId: 'node-2' },
                nodeIds: ['node-2'],
            }],
            pendingToolCalls: [{
                toolCallId: 'tool-4',
                tool: 'execute_canvas_action',
                action: 'create_node',
                summary: '创建第四个节点',
                abortReason: ABORTED_BEFORE_DISPATCH,
            }],
            now: 2200,
        });
        const brief = buildPreciseResumeBrief(checkpoint, state());
        expect(brief).toContain('精确续跑');
        expect(brief).toContain('create_node → node-2');
        expect(brief).toContain('create_node（ABORTED_BEFORE_DISPATCH）');
        expect(brief).toContain('第四张海报');
        expect(brief).toContain('禁止重复');
        expect(brief).not.toMatch(/token|金额|预算/i);
    });

    it('skips duplicate create/connect/generate when canvas already has the result', () => {
        const checkpoint = saveProductionRunCheckpoint({
            run: runAt(),
            nodeIdContext: {
                ...createAgentNodeIdContext(),
                inputImageNodeIdByIndex: { 1: 'node-1' },
                createdInputImageNodeIds: ['node-1'],
            },
        });
        expect(shouldSkipDuplicateMutatingAction({
            action: 'create_node',
            payload: { type: 'input-image', imageIndex: 1 },
            state: state(),
            checkpoint,
        })).toMatchObject({ skip: true, nodeId: 'node-1' });
        expect(shouldSkipDuplicateMutatingAction({
            action: 'connect_nodes',
            payload: { from: 'node-1', to: 'node-2' },
            state: state(),
            checkpoint,
        }).skip).toBe(true);
        expect(shouldSkipDuplicateMutatingAction({
            action: 'run_generation',
            payload: { nodeId: 'node-3' },
            state: state(),
            checkpoint,
        }).skip).toBe(true);
        expect(shouldSkipDuplicateMutatingAction({
            action: 'connect_multi_refs',
            payload: { fromNodes: ['node-1'], to: 'node-2' },
            state: state(),
            checkpoint,
        }).skip).toBe(true);
        expect(canvasHasConnection(state(), 'node-1', 'node-3')).toBe(false);
    });

    it('restores node id context so continue does not invent new ids', () => {
        const snapshot = snapshotAgentNodeIdContext({
            createdNodeIds: ['a', 'b'],
            createdGenNodeIds: ['b'],
            createdInputImageNodeIds: ['a'],
            inputImageNodeIdByIndex: { 1: 'a' },
            promptByNodeId: { b: 'a cinematic poster' },
            promptNodeIdsThisTurn: ['b'],
            lastGenNodeId: 'b',
            lastInputNodeId: 'a',
        });
        const ctx = applyNodeIdContextSnapshot(createAgentNodeIdContext(), snapshot);
        expect(ctx.createdNodeIds).toEqual(['a', 'b']);
        expect(ctx.lastGenNodeId).toBe('b');
        expect(ctx.promptByNodeId.b).toBe('a cinematic poster');
    });

    it('clears a finished project checkpoint on demand', () => {
        const run = runAt();
        saveProductionRunCheckpoint({ run, now: 2300 });
        clearProductionRunCheckpoint('project-1');
        expect(loadProductionRunCheckpoint('project-1')).toBeNull();
    });
});
