import { expect, it, vi } from 'vitest';
import { runInputImageEdit } from './runInputImageEdit';
import { imageNode, deferred } from '../media/__tests__/mediaFixture';
import { createGenerationDocumentSession } from '../../../../app/generation/generationDocumentSession';
import { createEditImageTaskStore } from '../../../../app/generation/editImage/editImageTaskStore';
import type { CanvasNode, Connection, HistoryItem } from '../../../../types';
import type { ApiConfig } from '../../../../config/api.types';
vi.mock('../../../../utils/scheduleHistoryThumbnailSave', () => ({ scheduleHistoryThumbnailSave: vi.fn() }));

function fixture(region = false) {
    const document = createGenerationDocumentSession(); document.replace('one', false);
    const tasks = createEditImageTaskStore();
    let nodes: CanvasNode[] = [imageNode()], history: HistoryItem[] = [], connections: Connection[] = [], sequence = 0;
    const runner = vi.fn(async () => ['result']);
    const options: Parameters<typeof runInputImageEdit>[0] = {
        documentSession: document, isEditingImage: false, runEditImage: runner,
        setNodes: update => { nodes = typeof update === 'function' ? update(nodes) : update; },
        setHistory: update => { history = typeof update === 'function' ? update(history) : update; },
        setConnections: update => { connections = typeof update === 'function' ? update(connections) : update; },
        generateIdProp: () => `id-${++sequence}`, originalContent: 'original', displayContent: 'thumb',
        apiConfigs: [{ id: 'test', type: 'Image', modelName: 'test' } as ApiConfig], editImageModelId: 'test',
        editImageMode: region ? 'region' : 'whole', editImageRegionConfirmed: region,
        editImageSelection: { x: 2, y: 3, width: 50, height: 40 }, actualImageSize: { width: 200, height: 100 },
        claimEditTask: selection => tasks.claim('source', selection), setEditImageError: vi.fn(),
        getEraserModelDisplayName: () => '测试模型', editImagePromptRef: { current: null }, editImagePrompt: 'prompt',
        editImageAllRefs: ['ref'], node: nodes[0], nodes, editImageRatio: 'Auto', editImageResolution: '4K',
        isEditImageGpt2SizeToolbar: false, editImagePlatformGroup: 'fixture', resolveEditImageMediaForApi: async url => url,
        editResultSourceRef: { current: nodes[0] }, editLayerHistory: { append: vi.fn(() => true) },
        setSelectedEditLayerId: vi.fn(), setIsEditImageToolOpen: vi.fn(),
    };
    const io: NonNullable<Parameters<typeof runInputImageEdit>[1]> = {
        prepareRegion: async () => ({ cropDataUrl: 'crop', apiRatio: '1:1', pasteBounds: { x: 2, y: 3, width: 50, height: 40 }, maskBase64: 'mask', maskWidth: 50, maskHeight: 40, promptSuffix: '' }),
        dimensions: async () => ({ width: 400, height: 200 }),
        resolveResult: async () => ({ displayUrl: 'display', layerContent: 'full', historyExtras: {} }), now: () => 10,
    };
    return { options, io, document, runner, tasks, get nodes() { return nodes; }, get history() { return history; }, get connections() { return connections; } };
}
it('whole-image dispatch preserves preview, edge, history, resolution and completion', async () => {
    const f = fixture(); await runInputImageEdit(f.options, f.io);
    expect(f.nodes).toHaveLength(2); expect(f.connections[0].to).toBe(f.nodes[1].id);
    expect(f.nodes[1].content).toBe('full'); expect(f.history[0].status).toBe('completed');
    expect(f.options.setIsEditImageToolOpen).toHaveBeenCalledWith(false); expect(f.tasks.read('source').busy).toBe(false);
    expect(f.runner.mock.calls[0]).toEqual(expect.arrayContaining(['4K']));
});
it('region dispatch publishes a layer through its existing owner without creating an extra preview', async () => {
    const f = fixture(true); await runInputImageEdit(f.options, f.io);
    expect(f.nodes).toHaveLength(1); expect(f.connections).toHaveLength(0);
    expect(f.options.editLayerHistory.append).toHaveBeenCalledOnce(); expect(f.options.setIsEditImageToolOpen).not.toHaveBeenCalled();
});
it('document replacement blocks late result/history publication and still releases the task', async () => {
    const f = fixture(), slow = deferred<string[]>(); f.runner.mockImplementation(() => slow.promise);
    const pending = runInputImageEdit(f.options, f.io);
    await vi.waitFor(() => expect(f.runner).toHaveBeenCalled());
    f.document.replace('other', false); slow.resolve(['result']); await pending;
    expect(f.history[0].status).not.toBe('completed'); expect(f.options.setIsEditImageToolOpen).not.toHaveBeenCalled();
    expect(f.tasks.read('source').busy).toBe(false);
});
it('failed execution marks its own pending result failed and permits retry', async () => {
    const f = fixture(); f.runner.mockRejectedValue(new Error('model failed')); await runInputImageEdit(f.options, f.io);
    expect(f.history[0].status).toBe('failed'); expect(f.options.setEditImageError).toHaveBeenLastCalledWith('model failed');
    expect(f.tasks.read('source').busy).toBe(false);
});
it('missing model is rejected before a task, preview or request is created', async () => {
    const f = fixture(); f.options.apiConfigs = []; await runInputImageEdit(f.options, f.io);
    expect(f.runner).not.toHaveBeenCalled(); expect(f.nodes).toHaveLength(1); expect(f.history).toHaveLength(0);
});
