import { beforeEach, describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import {
    captureProductionRunUndoBaseline,
    clearProductionRunUndoForTests,
    hasProductionRunUndo,
    prepareProductionRunUndo,
    recordProductionRunCanvasMutation,
} from '../productionRunUndo';

const node = (id: string, prompt = ''): CanvasNode => ({
    id,
    type: 'gen-image',
    x: 0,
    y: 0,
    width: 320,
    height: 320,
    prompt,
});

describe('productionRunUndo', () => {
    beforeEach(() => clearProductionRunUndoForTests());

    it('restores modified nodes and removes nodes created by one production run', () => {
        const baseline = [node('existing', '旧提示词')];
        captureProductionRunUndoBaseline('run-1', baseline, [], 4, 1000);
        const after = [node('existing', '新提示词'), node('created', '生成')];
        recordProductionRunCanvasMutation({
            runId: 'run-1',
            beforeNodes: baseline,
            beforeConnections: [],
            afterNodes: after,
            afterConnections: [],
            afterRevision: 7,
        });
        expect(hasProductionRunUndo('run-1')).toBe(true);
        const plan = prepareProductionRunUndo({
            runId: 'run-1',
            currentNodes: after,
            currentConnections: [],
            currentRevision: 7,
            expectedRevision: 7,
            now: 2000,
        });
        expect(plan.ok).toBe(true);
        if (!plan.ok) return;
        expect(plan.nodes).toHaveLength(1);
        expect(plan.nodes[0]?.prompt).toBe('旧提示词');
        expect(plan.removedNodeIds).toEqual(['created']);
        expect(plan.restoredNodeIds).toEqual(['existing']);
    });

    it('restores changed connections while preserving unrelated later work', () => {
        const baselineNodes = [node('a'), node('b'), node('c')];
        const baselineConnections: Connection[] = [{ id: 'edge-1', from: 'a', to: 'b' }];
        const afterConnections: Connection[] = [{ id: 'edge-2', from: 'a', to: 'c' }];
        recordProductionRunCanvasMutation({
            runId: 'run-2',
            beforeNodes: baselineNodes,
            beforeConnections: baselineConnections,
            afterNodes: baselineNodes,
            afterConnections,
            afterRevision: 3,
        });
        const laterUnrelated: Connection = { id: 'edge-user', from: 'b', to: 'c' };
        const plan = prepareProductionRunUndo({
            runId: 'run-2',
            currentNodes: baselineNodes,
            currentConnections: [...afterConnections, laterUnrelated],
            currentRevision: 3,
            expectedRevision: 3,
        });
        expect(plan.ok).toBe(true);
        if (!plan.ok) return;
        expect(plan.connections.map((item) => item.id).sort()).toEqual(['edge-1', 'edge-user']);
    });

    it('requires a second confirmation when the canvas revision advanced', () => {
        const baseline = [node('a')];
        const after = [node('a', 'changed')];
        recordProductionRunCanvasMutation({
            runId: 'run-3',
            beforeNodes: baseline,
            beforeConnections: [],
            afterNodes: after,
            afterConnections: [],
            afterRevision: 2,
        });
        const first = prepareProductionRunUndo({
            runId: 'run-3',
            currentNodes: after,
            currentConnections: [],
            currentRevision: 4,
            expectedRevision: 2,
            now: 1000,
        });
        expect(first).toMatchObject({ ok: false, reason: 'canvas_changed' });
        const confirmed = prepareProductionRunUndo({
            runId: 'run-3',
            currentNodes: after,
            currentConnections: [],
            currentRevision: 4,
            expectedRevision: 2,
            now: 5000,
        });
        expect(confirmed.ok).toBe(true);
    });
});

