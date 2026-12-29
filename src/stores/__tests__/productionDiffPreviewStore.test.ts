import { describe, expect, it } from 'vitest';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';
import {
    buildProductionDiffPreview,
    getProductionDiffPreview,
    requestProductionDiffPreview,
    resolveProductionDiffPreview,
} from '../productionDiffPreviewStore';

function state(): SafeCanvasAgentState {
    return {
        ok: true,
        version: 1,
        projectId: 'project-1',
        stateVersion: 7,
        updatedAt: 100,
        projectName: 'test',
        view: { zoom: 1, centerX: 0, centerY: 0 },
        selectedNodeId: 'ref-1',
        selectedNodeIds: ['ref-1'],
        nodes: [
            { id: 'ref-1', type: 'input-image', nodeName: '参考图', x: 0, y: 0, width: 180, height: 220 },
        ],
        connections: [],
        visibleModels: [],
        availableWorkflows: [],
    } as SafeCanvasAgentState;
}

describe('productionDiffPreviewStore', () => {
    it('turns a canvas batch into a compact structural diff', () => {
        const preview = buildProductionDiffPreview({
            runId: 'run-1',
            action: 'batch_actions',
            payload: {
                actions: [
                    { action: 'create_node', payload: { type: 'gen-image', nodeName: '海报候选' } },
                    { action: 'connect_nodes', payload: { from: 'ref-1', to: 'NEW_NODE_1' } },
                    { action: 'run_generation', payload: { nodeId: 'NEW_NODE_1' } },
                ],
            },
            state: state(),
            now: 1000,
        });
        expect(preview?.summary).toBe('新增 1 · 连接 1 · 运行 1');
        expect(preview?.operations.map((item) => item.kind)).toEqual(['create', 'connect', 'run']);
        expect(preview?.operations[0]).toMatchObject({ nodeType: 'gen-image', label: '新增 海报候选' });
    });

    it('waits for the canvas approval result and clears the ghost preview', async () => {
        const preview = buildProductionDiffPreview({
            runId: 'run-2',
            action: 'update_node',
            payload: { nodeId: 'ref-1', nodeName: '新名称' },
            state: state(),
            now: 2000,
        });
        expect(preview).not.toBeNull();
        const result = requestProductionDiffPreview(preview!);
        expect(getProductionDiffPreview()?.id).toBe(preview?.id);
        resolveProductionDiffPreview(preview!.id, true);
        await expect(result).resolves.toBe(true);
        expect(getProductionDiffPreview()).toBeNull();
    });
});

