import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';

const runtime = vi.hoisted(() => ({
    cleanups: [] as Array<() => void>, scheduled: [] as Array<() => void>,
    register: vi.fn(() => () => {}), track: vi.fn(), background: vi.fn(), visual: vi.fn(),
}));
// Exercise hook wiring and the real write controller with deterministic scheduling.
vi.mock('react', async importOriginal => ({
    ...await importOriginal<typeof import('react')>(),
    useRef: (value: unknown) => ({ current: value }), useState: (init: () => unknown) => [init()],
    useCallback: (fn: unknown) => fn, startTransition: (fn: () => void) => fn(),
    useLayoutEffect: (fn: () => void | (() => void)) => { const cleanup = fn(); if (cleanup) runtime.cleanups.push(cleanup); },
}));
vi.mock('../../utils/canvasDragState', async importOriginal => ({
    ...await importOriginal<typeof import('../../utils/canvasDragState')>(),
    cancelDeferredCanvasUpdatesForNode: vi.fn(), deferCanvasReactUpdate: (fn: () => void) => fn(), isCanvasViewInteracting: () => false,
}));
vi.mock('../../utils/generationTerminalCommitQueue', () => ({ enqueueGenerationTerminalCommit: (_key: object, fn: () => void) => runtime.scheduled.push(fn) }));
vi.mock('../../utils/projectOpenGenerationReconcile', () => ({ isCanvasGenerationOrphanedAfterProjectOpen: () => false }));
vi.mock('../../utils/canvasNodeGeneratingVisual', () => ({ setNodeGeneratingVisual: runtime.visual }));
vi.mock('../../stores/taskRuntimeStore', () => ({ taskRuntimeStore: { getNodeGeneratingSnapshot: () => false, updateLatestProgressForNode: vi.fn() } }));
vi.mock('./canvasGenerationBackground', () => ({
    isStudioCanvasParked: () => false, readStudioCanvasProjectId: () => 'canvas-a', registerStudioCanvasLiveApply: runtime.register,
    trackStudioCanvasNode: runtime.track, writeStudioCanvasBackground: runtime.background,
}));
import { useGenerationNodeWrites } from './useGenerationNodeWrites';

beforeEach(() => {
    runtime.cleanups.splice(0).forEach(fn => fn()); runtime.scheduled.length = 0; vi.clearAllMocks();
});
describe('standalone workspace write ownership', () => {
    it('keeps canvas registration and results separate when both runners are mounted', () => {
        const make = (id: string, canvasBackground: boolean) => {
            let nodes: CanvasNode[] = [{ id, type: 'gen-image', x: 0, y: 0, width: 100, height: 100 }];
            const hook = useGenerationNodeWrites(nodes, new Map(nodes.map(node => [node.id, node])), action => { nodes = typeof action === 'function' ? action(nodes) : action; }, () => true, canvasBackground);
            return { writes: hook.bind(() => true, id), nodes: () => nodes };
        };
        const canvas = make('canvas-output', true);
        const workspace = make('workspace-output', false);
        expect(runtime.register).toHaveBeenCalledOnce();
        workspace.writes.updateNode('workspace-output', { isGenerating: true });
        workspace.writes.updateNode('workspace-output', { isGenerating: false, content: 'standalone result' });
        while (runtime.scheduled.length) runtime.scheduled.splice(0).forEach(fn => fn());
        expect(workspace.nodes()[0]).toMatchObject({ isGenerating: false, content: 'standalone result' });
        expect(canvas.nodes()[0].content).toBeUndefined();
        expect(runtime.track).not.toHaveBeenCalled();
        expect(runtime.background).not.toHaveBeenCalled();
        expect(runtime.visual).not.toHaveBeenCalled();
        canvas.writes.updateNode('canvas-output', { isGenerating: true });
        expect(runtime.track).toHaveBeenCalledWith('canvas-output', true);
    });
});
