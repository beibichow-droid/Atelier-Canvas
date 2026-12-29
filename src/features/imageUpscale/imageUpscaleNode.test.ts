import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode, HistoryItem } from '../../types';
import { createGenerationDocumentSession } from '../../app/generation/generationDocumentSession';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { runCanvasImageUpscale, upscaleNodeOptions } from './imageUpscaleNode';
import { runUpscale, storeUpscaleResult } from './imageUpscale';
import { localModelCommand } from '../../services/localModels';
import { readMotionAssetFile } from '../../app/studioShell/studioMotionAssets';
import { resolveNodeGroupId } from '../../components/nodes/nodeGroups/nodeGroupMap';
import { getNodeTypeName } from '../../utils/nodeTypeNames';
import { QUICK_CONNECT_CONFIG } from '../../config/quickConnectConfig';
import { resolveDenseOverviewIconKey } from '../../components/Canvas/denseOverviewLabelIcons';
import { TOOLBAR_OVERFLOW_NODE_TYPES } from '../../utils/toolbarOverflowOrder';
import { collectLocalCacheAssetIdsFromNode } from '../../utils/projectLocalRefPersist';

vi.mock('../../app/studioShell/studioMotionAssets', () => ({
    readMotionAssetFile: vi.fn(async () => new File(['original'], 'source.png', { type: 'image/png' })),
}));
vi.mock('../../hooks/useGeneration/generationTaskLifecycle', () => ({ clearPollingCancelledForNode: vi.fn() }));
vi.mock('../../services/localModels', () => ({
    localModelCommand: vi.fn(async (cmd: string) =>
        cmd === 'local_models_status'
            ? { imageUpscaleCacheRoot: '/cache', imageUpscaleCreativeSupported: true, hardware: { backend: 'cuda', error: '' } }
            : undefined,
    ),
}));
vi.mock('../../utils/assetStore', () => ({
    assetStore: {
        init: vi.fn(),
        saveBlobAsset: vi.fn(),
        getAssetUrl: vi.fn(async () => 'blob:upscale-original-snapshot'),
    },
}));
vi.mock('../../utils/canvasNodeGeneratingVisual', () => ({ setNodeGeneratingVisual: vi.fn() }));
vi.mock('../../utils/historyPersistence', () => ({ ensureHistorySqliteMigrated: vi.fn(), persistHistoryToStorage: vi.fn() }));
vi.mock('../../utils/cacheStorageGuard', () => ({ isStorageTransactionActive: () => false }));
vi.mock('../../utils/scheduleHistoryThumbnailSave', () => ({ scheduleHistoryThumbnailSave: vi.fn() }));
vi.mock('../../utils/globalOssMaterial', () => ({
    isOssPublicHttpUrl: () => false,
    resolveConnectedInputOriginalUrlAsync: vi.fn(async (_id, url) => url),
}));
vi.mock('../../utils/taskCompletionNotification', () => ({
    createTaskCompletionNotifier: () => () => {},
}));
vi.mock('../imageWash/imageWash', () => ({
    washImageSize: vi.fn(async (file: Blob) =>
        file.size === 6 ? { width: 1280, height: 800 } : { width: 640, height: 400 },
    ),
}));
vi.mock('./imageUpscale', async importOriginal => {
    const actual = await importOriginal<typeof import('./imageUpscale')>();
    return {
        ...actual,
        runUpscale: vi.fn(async () => new Blob(['result'])),
        storeUpscaleResult: vi.fn(async (_blob, id) => ({
            id,
            type: 'image' as const,
            url: 'blob:upscale-result',
            _assetId: 'saved-upscale-result',
            status: 'completed' as const,
            timestamp: Date.now(),
            time: '',
        })),
    };
});

let nodes: CanvasNode[];
let history: HistoryItem[];
const node = {
    id: 'upscale-1',
    type: 'image-upscale',
    width: 250,
    height: 250,
    x: 0,
    y: 0,
    content: 'old-result',
    settings: {
        upscaleOptions: { engine: 'creative', scale: '2x', creativity: 0, similarity: 4, structure: 2, seedLocked: true, seed: 123 },
    },
} as CanvasNode;
const session = createGenerationDocumentSession();
const args = () => ({
    node: nodes[0],
    nodes,
    connections: [],
    input: { url: 'original-full', assetId: 'source-asset' },
    options: upscaleNodeOptions(node.settings),
    documentSession: session,
    setNodes: (next: any) => { nodes = typeof next === 'function' ? next(nodes) : next; },
    setHistory: (next: any) => { history = typeof next === 'function' ? next(history) : next; },
});

beforeEach(() => {
    vi.clearAllMocks();
    taskRuntimeStore.reset();
    session.replace('project', false);
    vi.stubGlobal('window', new EventTarget());
    nodes = [structuredClone(node)];
    history = [];
});

describe('image-upscale canvas node', () => {
    it('registers ports, icon, label, overflow key and local asset ids', () => {
        expect(resolveNodeGroupId('image-upscale')).toBe('media');
        expect(getNodeTypeName('image-upscale')).toBe('图像放大');
        expect(resolveDenseOverviewIconKey({ type: 'image-upscale' })).toBe('maximize');
        expect(TOOLBAR_OVERFLOW_NODE_TYPES.has('image-upscale')).toBe(true);
        expect(QUICK_CONNECT_CONFIG['input-image'].output?.some(item => item.type === 'image-upscale')).toBe(true);
        expect(QUICK_CONNECT_CONFIG['gen-image'].output?.some(item => item.type === 'image-upscale')).toBe(true);
        expect(QUICK_CONNECT_CONFIG['image-wash'].output?.some(item => item.type === 'image-upscale')).toBe(true);
        expect(QUICK_CONNECT_CONFIG['image-upscale'].output?.some(item => item.type === 'gen-image')).toBe(true);
        expect(QUICK_CONNECT_CONFIG['image-upscale'].output?.some(item => item.type === 'preview')).toBe(true);

        const persisted = {
            id: 'upscale-1',
            type: 'image-upscale',
            content: 'blob:result',
            _contentAssetId: 'result-id',
            settings: { upscaleOriginalAssetId: 'original-id', upscaleOriginalUrl: 'blob:original' },
        } as CanvasNode;
        expect(collectLocalCacheAssetIdsFromNode(persisted)).toEqual(['result-id', 'original-id']);
    });

    it('sanitizes invalid option payloads back to safe defaults', () => {
        const sanitized = upscaleNodeOptions({
            upscaleOptions: {
                engine: 'invalid',
                scale: '99x',
                creativity: 999,
                similarity: -50,
                structure: 9,
                tile: 123,
                strength: NaN,
                detail: 2,
                seed: -1,
            },
        });
        expect(sanitized.engine).toBe('creative');
        expect(sanitized.scale).toBe('2x');
        expect(sanitized.creativity).toBe(10);
        expect(sanitized.similarity).toBe(-10);
        expect(sanitized.structure).toBe(3);
        expect(sanitized.tile).toBe(512);
        expect(sanitized.strength).toBe(1);
        expect(sanitized.detail).toBe(1);
        expect(sanitized.seed).toBe(42);
    });

    it('reads the full original, validates target dimensions and saves a stable comparison snapshot', async () => {
        await runCanvasImageUpscale(args());
        expect(readMotionAssetFile).toHaveBeenCalledWith(expect.objectContaining({
            assetId: 'source-asset',
            history: expect.objectContaining({ url: 'original-full' }),
        }));
        expect(runUpscale).toHaveBeenCalledWith(
            expect.any(File),
            expect.objectContaining({ scale: '2x', seed: 123, seedLocked: true }),
            expect.anything(),
        );
        expect(nodes[0]).toMatchObject({
            content: 'blob:upscale-result',
            _contentAssetId: 'saved-upscale-result',
            settings: {
                upscaleOriginalUrl: 'blob:upscale-original-snapshot',
                previewActualSize: '1280×800',
            },
        });
        expect(taskRuntimeStore.getNodeSnapshot('upscale-1').status).toBe('completed');
        expect(history).toHaveLength(1);
    });

    it('preserves previous output on failure and allows retry', async () => {
        vi.mocked(runUpscale).mockRejectedValueOnce(new Error('gpu boom'));
        await runCanvasImageUpscale(args());
        expect(nodes[0].content).toBe('old-result');
        expect(history).toHaveLength(0);
        expect(taskRuntimeStore.getNodeSnapshot('upscale-1').errorMsg).toBe('gpu boom');
        await runCanvasImageUpscale(args());
        expect(history).toHaveLength(1);
    });

    it('deduplicates concurrent runs and cancels cleanly without overwriting output', async () => {
        let finish!: (value: Blob) => void;
        vi.mocked(runUpscale).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        const work = runCanvasImageUpscale(args());
        await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
        expect(taskRuntimeStore.getNodeSnapshot('upscale-1').status).toBe('generating');
        await runCanvasImageUpscale(args());
        expect(runUpscale).toHaveBeenCalledTimes(1);
        window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { nodeId: 'upscale-1' } }));
        finish(new Blob(['result']));
        await work;
        expect(nodes[0].content).toBe('old-result');
        expect(storeUpscaleResult).not.toHaveBeenCalled();
        expect(taskRuntimeStore.getNodeSnapshot('upscale-1').status).toBe('failed');
    });

    it('falls back to faithful mode when creative support is unavailable', async () => {
        vi.mocked(localModelCommand).mockImplementation(async (cmd: string) =>
            cmd === 'local_models_status'
                ? { imageUpscaleCacheRoot: '/cache', imageUpscaleCreativeSupported: false, hardware: { backend: 'vulkan', error: '' } }
                : undefined,
        );
        await runCanvasImageUpscale(args());
        expect(runUpscale).toHaveBeenCalledWith(
            expect.any(File),
            expect.objectContaining({ engine: 'faithful' }),
            expect.anything(),
        );
    });
});
