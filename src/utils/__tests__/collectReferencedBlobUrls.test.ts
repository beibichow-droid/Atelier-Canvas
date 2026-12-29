import { afterEach, describe, expect, it } from 'vitest';
import { collectReferencedBlobUrls as collect } from '../collectReferencedBlobUrls';
import { captureProductionRunUndoBaseline, clearProductionRunUndoForTests, getProductionRunUndoMemoryRoots,
    recordProductionRunCanvasMutation, prepareProductionRunUndo } from '../productionRunUndo';
import type { CanvasNode } from '../../types';

afterEach(clearProductionRunUndoForTests);
describe('known blob reference roots', () => {
    it('deduplicates shared node/history/material references', () => {
        expect([...collect({ nodes: [{ settings: { seedanceMaterials: [{ url: 'blob:shared' }] } }],
            history: [{ url: 'blob:shared' }, { url: 'https://example.test/a' }] })]).toEqual(['blob:shared']);
    });
    it('handles cyclic roots and nested Maps/Sets', () => {
        const root: { self?: unknown; map: Map<string, Set<string>> } = { map: new Map([['blob:key', new Set(['blob:value'])]]) };
        root.self = root;
        expect(collect(root)).toEqual(new Set(['blob:key', 'blob:value']));
    });
    it('keeps a deleted material reachable through undo and preserves undo behavior', () => {
        const node: CanvasNode = { id: 'n', type: 'gen-video', x: 0, y: 0, width: 100, height: 100,
            settings: { seedanceMaterials: [{ id: 'm', url: 'blob:undo' }] } };
        captureProductionRunUndoBaseline('run', [node], [], 0);
        recordProductionRunCanvasMutation({ runId: 'run', beforeNodes: [node], beforeConnections: [],
            afterNodes: [], afterConnections: [], afterRevision: 1 });
        expect(collect({ nodes: [], undo: getProductionRunUndoMemoryRoots() })).toEqual(new Set(['blob:undo']));
        const plan = prepareProductionRunUndo({ runId: 'run', currentNodes: [], currentConnections: [], currentRevision: 1 });
        expect(plan.ok && collect(plan.nodes).has('blob:undo')).toBe(true);
    });
    it('stops reporting snapshots after the undo owner clears them', () => {
        captureProductionRunUndoBaseline('run', [{ id: 'n', type: 'input-image', x: 0, y: 0, width: 1, height: 1, content: 'blob:old' }], [], 0);
        expect(collect(getProductionRunUndoMemoryRoots()).has('blob:old')).toBe(true);
        clearProductionRunUndoForTests(); expect(collect(getProductionRunUndoMemoryRoots()).size).toBe(0);
    });
});
