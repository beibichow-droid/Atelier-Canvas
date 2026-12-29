import { describe, expect, it } from 'vitest';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';
import { planProductionScopeViolation } from '../canvasProductionScopeGuard';
import type { ProductionScope } from '../productionRun';

const state = {
    nodes: [
        { id: 'inside', type: 'input-image', nodeName: '范围内参考图' },
        { id: 'outside', type: 'gen-image', nodeName: '范围外成品' },
        { id: 'created', type: 'gen-image', nodeName: '本轮新节点' },
    ],
    connections: [],
} as unknown as SafeCanvasAgentState;

const scope: ProductionScope = {
    kind: 'selection',
    projectId: 'project-1',
    nodeIds: ['inside'],
    label: '当前选择 · 1 个节点',
    capturedStateVersion: 1,
};

describe('canvasProductionScopeGuard', () => {
    it('allows scoped and current-run nodes but reports existing outside nodes', () => {
        expect(planProductionScopeViolation({
            scope,
            action: 'connect_nodes',
            payload: { from: 'inside', to: 'created' },
            state,
            allowedNodeIds: ['created'],
        })).toBeNull();
        expect(planProductionScopeViolation({
            scope,
            action: 'update_node',
            payload: { nodeId: 'outside', prompt: 'change' },
            state,
        })).toEqual({ outsideNodeIds: ['outside'], labels: ['范围外成品'] });
    });

    it('checks all existing endpoints inside a batch while ignoring new placeholders', () => {
        const result = planProductionScopeViolation({
            scope,
            action: 'batch_actions',
            payload: {
                actions: [
                    { action: 'create_node', payload: { type: 'gen-image' } },
                    { action: 'connect_nodes', payload: { from: 'outside', to: 'NEW_NODE_1' } },
                    { action: 'run_generation', payload: { nodeId: 'NEW_NODE_1' } },
                ],
            },
            state,
        });
        expect(result?.outsideNodeIds).toEqual(['outside']);
    });

    it('does not constrain project-wide runs', () => {
        expect(planProductionScopeViolation({
            scope: { ...scope, kind: 'project', nodeIds: [] },
            action: 'delete_node',
            payload: { nodeId: 'outside' },
            state,
        })).toBeNull();
    });
});

