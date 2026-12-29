import { beforeEach, expect, it, vi } from 'vitest';
import type { CanvasNode, HistoryItem } from '../../types';
import { createGenerationDocumentSession } from '../../app/generation/generationDocumentSession';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { runCanvasImageWash, washNodeOptions } from './imageWashNode';
import { runWashImage, storeWashResult } from './imageWash';
import { readMotionAssetFile } from '../../app/studioShell/studioMotionAssets';
import { resolveNodeGroupId } from '../../components/nodes/nodeGroups/nodeGroupMap';
import { getNodeTypeName } from '../../utils/nodeTypeNames';
import { QUICK_CONNECT_CONFIG } from '../../config/quickConnectConfig';

vi.mock('../../app/studioShell/studioMotionAssets', () => ({ readMotionAssetFile: vi.fn(async () => new File(['original'], 'source.png', { type: 'image/png' })) }));
vi.mock('../../hooks/useGeneration/generationTaskLifecycle', () => ({ clearPollingCancelledForNode: vi.fn() }));
vi.mock('../../services/localModels', () => ({ localModelCommand: vi.fn(async () => ({ root: 'ready', imageWashMissingFiles: [] })) }));
vi.mock('../../utils/assetStore', () => ({ assetStore: { init: vi.fn(), saveBlobAsset: vi.fn(), getAssetUrl: vi.fn(async () => 'blob:original-snapshot') } }));
vi.mock('../../utils/canvasNodeGeneratingVisual', () => ({ setNodeGeneratingVisual: vi.fn() }));
vi.mock('../../utils/historyPersistence', () => ({ ensureHistorySqliteMigrated: vi.fn(), persistHistoryToStorage: vi.fn() }));
vi.mock('../../utils/cacheStorageGuard', () => ({ isStorageTransactionActive: () => false }));
vi.mock('../../utils/scheduleHistoryThumbnailSave', () => ({ scheduleHistoryThumbnailSave: vi.fn() }));
vi.mock('../../utils/globalOssMaterial', () => ({ isOssPublicHttpUrl: () => false, resolveConnectedInputOriginalUrlAsync: vi.fn(async (_id, url) => url) }));
vi.mock('./imageWash', () => ({
    WASH_STYLES: [{ value: 'natural' }, { value: 'default' }, { value: 'cinematic' }],
    DEFAULT_WASH_CONFIG: { localComfy: { providerId: 'local', model: 'image-wash' } },
    prepareWash: vi.fn(), washUnavailable: () => '', washImageSize: vi.fn(async () => ({ width: 640, height: 400 })),
    runWashImage: vi.fn(async () => new Blob(['result'])),
    storeWashResult: vi.fn(async () => ({ id: crypto.randomUUID(), type: 'image', url: 'blob:result', _assetId: 'saved-result', status: 'completed' })),
}));

let nodes: CanvasNode[], history: HistoryItem[];
const node = { id: 'wash', type: 'image-wash', width: 250, height: 250, x: 0, y: 0, content: 'old-result', settings: { washStyle: 'cinematic', washIntensity: .75 } } as CanvasNode;
const session = createGenerationDocumentSession();
const args = () => ({ node: nodes[0], nodes, connections: [], input: { url: 'original-full', assetId: 'source-asset' }, options: washNodeOptions(node.settings), documentSession: session,
    setNodes: (next: any) => { nodes = typeof next === 'function' ? next(nodes) : next; },
    setHistory: (next: any) => { history = typeof next === 'function' ? next(history) : next; },
});
beforeEach(() => {
    vi.clearAllMocks(); taskRuntimeStore.reset(); session.replace('project', false);
    vi.stubGlobal('window', new EventTarget()); nodes = [structuredClone(node)]; history = [];
});

it('registers a named image processing node with upstream and downstream ports', () => {
    expect(resolveNodeGroupId('image-wash')).toBe('media');
    expect(getNodeTypeName('image-wash')).toBe('质感增强');
    expect(QUICK_CONNECT_CONFIG['input-image'].output?.some(item => item.type === 'image-wash')).toBe(true);
    expect(QUICK_CONNECT_CONFIG['image-wash'].output?.some(item => item.type === 'gen-image')).toBe(true);
    expect(washNodeOptions({ washStyle: 'invalid', washIntensity: NaN })).toEqual({ style: 'natural', intensity: .5 });
    expect(washNodeOptions({ washStyle: 'cinematic', washIntensity: 3 })).toEqual({ style: 'cinematic', intensity: 1 });
});

it('reads the full original, stores a stable comparison snapshot and allows repeated processing', async () => {
    await runCanvasImageWash(args());
    expect(readMotionAssetFile).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'source-asset', history: expect.objectContaining({ url: 'original-full' }) }));
    expect(runWashImage).toHaveBeenCalledWith(expect.anything(), expect.any(File), { style: 'cinematic', intensity: .75 }, expect.anything());
    expect(nodes[0]).toMatchObject({ content: 'blob:result', _contentAssetId: 'saved-result', settings: { washOriginalUrl: 'blob:original-snapshot', previewActualSize: '640×400' } });
    expect(taskRuntimeStore.getNodeSnapshot('wash').status).toBe('completed');
    await runCanvasImageWash(args());
    expect(history).toHaveLength(2);
});

it('preserves the last output on failure and permits retry', async () => {
    vi.mocked(runWashImage).mockRejectedValueOnce(new Error('backend failed'));
    await runCanvasImageWash(args());
    expect(nodes[0].content).toBe('old-result'); expect(history).toHaveLength(0);
    expect(taskRuntimeStore.getNodeSnapshot('wash').errorMsg).toBe('backend failed');
    await runCanvasImageWash(args()); expect(history).toHaveLength(1);
});

it('deduplicates concurrent clicks and keeps runtime busy until saving finishes', async () => {
    let finish!: (value: any) => void;
    vi.mocked(storeWashResult).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const work = runCanvasImageWash(args());
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    expect(taskRuntimeStore.getNodeSnapshot('wash').status).toBe('generating');
    await runCanvasImageWash(args()); expect(runWashImage).toHaveBeenCalledTimes(1);
    finish({ id: 'saved', type: 'image', url: 'blob:result' }); await work;
    expect(taskRuntimeStore.getNodeSnapshot('wash').status).toBe('completed');
});

it.each(['cancel', 'switch'] as const)('ignores a late backend result after %s', async reason => {
    let finish!: (value: Blob) => void;
    vi.mocked(runWashImage).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const work = runCanvasImageWash(args());
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    if (reason === 'cancel') window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { nodeId: 'wash' } }));
    else session.replace('other-project', false);
    finish(new Blob(['late'])); await work;
    expect(nodes[0].content).toBe('old-result'); expect(history).toHaveLength(0);
    expect(storeWashResult).not.toHaveBeenCalled();
    expect(taskRuntimeStore.getNodeSnapshot('wash').status).toBe('failed');
});
