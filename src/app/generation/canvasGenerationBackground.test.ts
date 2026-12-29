import { afterEach, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { nodeWriteRuntime } from '../__tests__/generationNodeWriteTestRuntime';
import { resetStudioActivityForTests, studioActivitySnapshot } from '../studioShell/studioActivity';
import {
    bindStudioCanvasProject,
    generationPollTreatsNodeAsDeleted,
    isStudioCanvasParked,
    captureStudioCanvasBackground,
    readStudioCanvasBackgroundTask,
    trackStudioCanvasNode,
    parkStudioCanvasGeneration,
    resetStudioCanvasBackgroundForTests,
    setStudioCanvasBackgroundPersistForTests,
    studioCanvasNodeStillRunning,
    writeStudioCanvasBackground,
} from './canvasGenerationBackground';

const node = (patch: Partial<CanvasNode> = {}): CanvasNode => ({
    id: 'n1', type: 'gen-image', x: 0, y: 0, width: 10, height: 10,
    isGenerating: true, settings: { isGenerating: true }, ...patch,
});

afterEach(() => {
    resetStudioCanvasBackgroundForTests();
    resetStudioActivityForTests();
});

it('keeps a generation running after its canvas leaves and saves the finished image', async () => {
    const persist = vi.fn(async () => undefined);
    setStudioCanvasBackgroundPersistForTests(persist);
    bindStudioCanvasProject({ id: 'p1', name: '角色', snapshotId: 'snap' });
    trackStudioCanvasNode('n1', true);
    // Running intent may exist before React has published the generating flags.
    parkStudioCanvasGeneration([node({ isGenerating: false }), node({ id: 'idle' })]);
    expect(isStudioCanvasParked('n1')).toBe(true);
    expect(isStudioCanvasParked('idle')).toBe(false);
    expect(studioCanvasNodeStillRunning('n1', false)).toBe(true);
    expect(studioCanvasNodeStillRunning('deleted', false)).toBe(false);
    expect(generationPollTreatsNodeAsDeleted('n1', false, false)).toBe(false);
    expect(generationPollTreatsNodeAsDeleted('deleted', false, false)).toBe(true);
    expect(generationPollTreatsNodeAsDeleted('n1', null, false)).toBe(false);
    expect(generationPollTreatsNodeAsDeleted('n1', false, true)).toBe(true);
    expect(studioActivitySnapshot().canvas.has('p1')).toBe(true);

    bindStudioCanvasProject({ id: 'p2', name: '分镜', snapshotId: 'other' });
    expect(writeStudioCanvasBackground('p2', 'n1', { isGenerating: false })).toBe(false);
    expect(generationPollTreatsNodeAsDeleted('n1', false, false, 'p1')).toBe(false);
    const reopen = captureStudioCanvasBackground('p1');
    expect(writeStudioCanvasBackground('p1', 'n1', { content: 'https://cdn.example/a.png', isGenerating: false, settings: { isGenerating: false } })).toBe(true);
    await vi.waitFor(() => expect(readStudioCanvasBackgroundTask('p1', 'n1')?.status).toBe('completed'));
    expect(persist).toHaveBeenCalledOnce();
    expect(reopen([node()])[0].content).toBe('https://cdn.example/a.png');
    expect(persist.mock.calls[0][0].node).toMatchObject({ content: 'https://cdn.example/a.png', isGenerating: false });
    expect(persist.mock.calls[0][0].projectId).toBe('p1');
    expect(studioActivitySnapshot().canvas.has('p1')).toBe(false);
});

it('shows the in-memory result when that canvas is opened again', () => {
    bindStudioCanvasProject({ id: 'p1', name: '角色', snapshotId: 'snap' });
    trackStudioCanvasNode('n1', true);
    parkStudioCanvasGeneration([node()]);
    writeStudioCanvasBackground('p1', 'n1', { settings: { progress: 40 } });
    const opened = captureStudioCanvasBackground('p1')([node({ isGenerating: false, settings: {} })]);
    expect(opened[0].settings).toMatchObject({ isGenerating: true, progress: 40 });
    expect(captureStudioCanvasBackground('p2')([node({ isGenerating: false, settings: {} })])[0].settings).toEqual({});
});

it('routes a queued completion to the original project if the document switches before React commits', async () => {
    const persist = vi.fn(async () => undefined);
    setStudioCanvasBackgroundPersistForTests(persist);
    const { controller, runtime, state, frame } = nodeWriteRuntime();
    runtime.projectId = () => 'p1';
    runtime.parked = isStudioCanvasParked;
    runtime.backgroundWrite = writeStudioCanvasBackground;
    runtime.trackCanvasNode = trackStudioCanvasNode;

    bindStudioCanvasProject({ id: 'p1', name: '角色', snapshotId: 'snap' });
    let live = true;
    const writes = controller.bind(() => live, 'source');
    writes.updateNode('source', { isGenerating: true });
    writes.updateNode('source', { isGenerating: false, content: 'https://cdn.example/finished.png' });
    parkStudioCanvasGeneration(state.nodes);
    live = false;
    bindStudioCanvasProject({ id: 'p2', name: '分镜', snapshotId: 'other' });
    state.nodes = [node({ id: 'different', isGenerating: false })];
    controller.observeNodes(state.nodes);
    frame();

    await vi.waitFor(() => expect(readStudioCanvasBackgroundTask('p1', 'source')?.status).toBe('completed'));
    expect(persist.mock.calls[0][0]).toMatchObject({ projectId: 'p1', snapshotId: 'snap',
        node: { id: 'source', content: 'https://cdn.example/finished.png' } });
    expect(state.nodes[0].content).toBeUndefined();
});
