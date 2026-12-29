import { beforeEach, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection, HistoryItem } from '../../../types';
import { useLayerSplit } from './useLayerSplit';
import { runSeedreamLayerSplit } from '../../../services/layerSplitApi';
import { createGenerationDocumentSession } from '../../../app/generation/generationDocumentSession';
import { readSplitBoard } from '../../../utils/layerSplitBoard';
import { prepareExpandPreviewDisplayUrls } from '../../../utils/expandResultPreview';
import { packHistoryForClosedPanelMemory } from '../../../utils/historyListLoadPolicy';

vi.mock('react', () => ({
    useCallback: (fn: unknown) => fn, useEffect: () => {}, useMemo: (fn: () => unknown) => fn(),
    useRef: (value: unknown) => ({ current: value }), useState: (value: unknown) => [typeof value === 'function' ? value() : value, () => {}],
}));
vi.mock('../../../services/layerSplitApi', () => ({ resolveLayerSplitAuth: () => ({ modelId: 'soon', apiKey: 'fixture', baseUrl: 'https://example.test' }), runSeedreamLayerSplit: vi.fn() }));
vi.mock('../../../services/layerSplitBoard', () => ({ prepareSplitBoard: async () => ({ content: 'content_ref:composite', layerUrls: ['a', 'b'], board: { status: 'ready', width: 100, height: 100, layers: [{ id: 'a' }, { id: 'b' }], originalLayers: [{ id: 'a' }, { id: 'b' }] } }) }));
vi.mock('../../../config', () => ({ apiConfigManager: {} }));
vi.mock('../../../utils/savedApiKeys', () => ({ SAVED_API_KEYS_CHANGED_EVENT: 'keys' }));
vi.mock('../../../utils/platformGroupTokens', () => ({ PLATFORM_GROUP_TOKENS_CHANGED_EVENT: 'groups', PLATFORM_GROUP_AUTO: '__auto__' }));
vi.mock('../../../utils/layerSplitKeys', () => ({ LAYER_SPLIT_DEFAULT_KEY: '__model_key__', layerSplitKeyScope: () => '', listLayerSplitKeys: () => [], readLayerSplitKeyChoices: () => ({}), writeLayerSplitKeyChoice: () => {} }));
vi.mock('../../../utils/appToastBridge', () => ({ showAppToast: vi.fn() }));
vi.mock('../../../utils/expandResultPreview', () => ({ prepareExpandPreviewDisplayUrls: vi.fn(), buildExpandCompletionHistoryItem: (prepared: { historyPatch?: object }, item: object) => ({ ...item, url: 'https://example.test/result.png', ...prepared.historyPatch }) }));
beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prepareExpandPreviewDisplayUrls).mockResolvedValue({} as Awaited<ReturnType<typeof prepareExpandPreviewDisplayUrls>>);
});

function setup() {
    const source: CanvasNode = { id: 'source', type: 'input-image', x: 0, y: 0, width: 250, height: 250, content: 'source' };
    let nodes = [source], connections: Connection[] = [], history: HistoryItem[] = [], sequence = 0;
    const session = createGenerationDocumentSession(); session.commit('project-a', false);
    let finish!: (result: { blobs: Blob[]; urls: string[]; taskId: string }) => void;
    vi.mocked(runSeedreamLayerSplit).mockImplementation(input => {
        input.onTaskId?.('remote-task'); input.onProgress?.(40);
        return new Promise(resolve => { finish = resolve; });
    });
    const hook = useLayerSplit({ node: source, isImage: true, generateId: () => `id-${++sequence}`, documentSession: session,
        setNodes: update => { nodes = typeof update === 'function' ? update(nodes) : update; },
        setHistory: update => { history = typeof update === 'function' ? update(history) : update; },
        setConnections: update => { connections = typeof update === 'function' ? update(connections) : update; }, resolveImageUrl: async () => 'https://example.test/source.png' });
    return { hook, session, getNodes: () => nodes, getConnections: () => connections, getHistory: () => history,
        replaceNodes: (value: CanvasNode[]) => { nodes = value; }, finish: () => finish({ blobs: [new Blob()], urls: ['a', 'b'], taskId: 'remote-task' }) };
}

it('inserts and connects exactly one pending node before submission, then fills that same node', async () => {
    const f = setup(); f.hook.submitCustom(); f.hook.submitCustom();
    expect(f.getNodes()).toHaveLength(2);
    const outputId = f.getNodes()[1].id;
    expect(f.getConnections()).toEqual([{ id: 'id-3', from: 'source', to: outputId }]);
    expect(readSplitBoard(f.getNodes()[1])?.status).toBe('pending');
    await vi.waitFor(() => expect(runSeedreamLayerSplit).toHaveBeenCalledOnce());
    expect(readSplitBoard(f.getNodes()[1])).toMatchObject({ taskId: 'remote-task', progress: 40 });
    f.finish();
    await vi.waitFor(() => expect(readSplitBoard(f.getNodes()[1])?.status).toBe('ready'));
    expect(f.getNodes()).toHaveLength(2);
    expect(f.getNodes()[1]).toMatchObject({ id: outputId, content: 'content_ref:composite', isGenerating: false });
    await vi.waitFor(() => expect(f.getHistory()[0].status).toBe('completed'));
    expect(f.getHistory()[0].mjImages).toEqual(['a', 'b']);
    expect(f.getHistory()[0].url).toBe('https://example.test/result.png');
});

it('never writes an old result into a different project', async () => {
    const f = setup(); f.hook.submitCustom();
    await vi.waitFor(() => expect(runSeedreamLayerSplit).toHaveBeenCalledOnce());
    f.session.commit('project-b', false); f.replaceNodes([]); f.finish();
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(f.getNodes()).toEqual([]);
});

it('keeps every layer original, thumbnail and count after closing the history panel', async () => {
    const originals = [0, 1].map(i => `https://cdn.example.com/canvas-materials/images/layer_${i}.png`);
    const thumbnails = [0, 1].map(i => `https://cdn.example.com/canvas-materials/thumbnails/layer_${i}-list.webp`);
    vi.mocked(prepareExpandPreviewDisplayUrls).mockResolvedValue({
        usedOss: true, originalUrls: originals, displayUrls: thumbnails,
        historyPatch: { mjImages: thumbnails, _globalOssUrlOnly: true, ossUploaded: true },
    } as Awaited<ReturnType<typeof prepareExpandPreviewDisplayUrls>>);
    const f = setup(); f.hook.submitCustom();
    await vi.waitFor(() => expect(runSeedreamLayerSplit).toHaveBeenCalledOnce());
    f.finish();
    await vi.waitFor(() => expect(f.getHistory()[0].status).toBe('completed'));
    const [packed] = packHistoryForClosedPanelMemory(f.getHistory());
    expect(packed).toMatchObject({ layerSplitCount: 2, mjImages: originals, mjThumbnails: thumbnails });
});

it('does not recreate a pending node deleted while the request was running', async () => {
    const f = setup(); f.hook.submitCustom();
    await vi.waitFor(() => expect(runSeedreamLayerSplit).toHaveBeenCalledOnce());
    f.replaceNodes(f.getNodes().slice(0, 1)); f.finish();
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(f.getNodes()).toHaveLength(1);
});
