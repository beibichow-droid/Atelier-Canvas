import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';

const io = vi.hoisted(() => ({
    list: vi.fn(), read: vi.fn(), patch: vi.fn(), save: vi.fn(), prepare: vi.fn(), saveAsset: vi.fn(),
    record: vi.fn(), projectAsset: vi.fn(), hasAsset: vi.fn(), imageDrop: vi.fn(), videoDrop: vi.fn(),
}));
vi.mock('../../utils/projectStore', () => ({
    listProjects: io.list, getProjectPayload: io.read, getProjectAutosavePatch: io.patch,
    saveProject: io.save, getProjectAssetBlob: io.projectAsset,
}));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: {
    ensureRestored: async () => {}, ensureManifestLoaded: async () => {}, isAvailable: () => true,
    hasAsset: io.hasAsset, saveAsset: io.saveAsset,
} }));
vi.mock('../../utils/assetStore', () => ({ assetStore: { getAssetRecord: io.record } }));
vi.mock('../../utils/contentStore', () => ({ contentStore: { isContentRef: () => false } }));
vi.mock('../../utils/projectAssetManifest', () => ({ parseProjectScopedAssetId: () => null }));
vi.mock('../../utils/globalOssMaterial', () => ({
    isOssPublicHttpUrl: (url: string) => url.startsWith('https://'),
    resolveNodeDownloadUrl: (_node: CanvasNode, url: string) => url,
}));
vi.mock('../../utils/projectOpenGenerationReconcile', () => ({ stripEphemeralGenerationStateFromNodes: (nodes: CanvasNode[]) => nodes }));
vi.mock('../../utils/projectLocalRefPersist', () => ({
    prepareLocalCacheReferencePayload: io.prepare,
    collectLocalCacheAssetIdsFromNode: (node: CanvasNode) => [node._contentAssetId, node.settings?._assetId, node.id].filter(Boolean),
    isLocalRefProjectPayload: (payload: { persistFormat?: string }) => payload.persistFormat === 'local-refs',
}));
vi.mock('../../utils/inputImageCanvasDrop', () => ({
    buildGenNodeInputImageDrop: io.imageDrop, buildGenNodeVideoDrop: io.videoDrop,
    resolveUrlForInputImageCanvas: io.imageDrop,
    defaultCanvasNodeSizeForMediaDrop: () => ({ width: 250, height: 250 }),
}));

import { groupCanvasTransferTargets, sendContentToCanvas, type CanvasTransferContent } from './canvasTransfer';

const node = (id: string, content = 'blob:original'): CanvasNode => ({
    id, type: 'input-image', x: 500, y: -200, width: 300, height: 200, content, prompt: '原提示词', settings: { _assetId: 'original-asset' },
});
const content = (): CanvasTransferContent => ({ kind: 'nodes', nodes: [node('source-node')] });
const base = () => ({
    __snapshotId: 'base', nodes: [node('existing')], connections: [{ id: 'edge', from: 'existing', to: 'existing' }],
    groups: [{ id: 'group', nodeIds: ['existing'] }], view: { x: 10, y: 20, zoom: 0.7 },
    canvasTextBoxes: [{ id: 'text', text: '保留文本' }], canvasDoodleStrokes: [{ id: 'stroke' }],
    persistFormat: 'local-refs', assetIdToLocalPath: { old: 'D:/cache/old.png' }, customField: '保留扩展字段',
});
const send = (overrides = {}) => sendContentToCanvas({ content: content(), sourceId: 'source', targetId: 'target', assertCanWrite: () => {}, ...overrides });

beforeEach(() => {
    vi.resetAllMocks();
    io.list.mockResolvedValue([{ id: 'target', name: '目标画布', nodeCount: 1 }]);
    io.read.mockResolvedValue(JSON.stringify(base()));
    io.patch.mockResolvedValue(null);
    io.hasAsset.mockImplementation((id: string) => id === 'original-asset' || id.startsWith('local_transfer_'));
    io.prepare.mockImplementation(async (payload: { nodes: CanvasNode[]; assetIdToLocalPath?: Record<string, string> }) => {
        for (const node of payload.nodes) node.content = '';
        payload.assetIdToLocalPath = { 'original-asset': 'D:/cache/original.png' };
    });
    io.save.mockResolvedValue(undefined);
});

describe('send content to another canvas', () => {
    it('groups saved targets by project, excludes the source and deleted canvases, and includes unassigned canvases', () => {
        const canvases = ['source', 'target', 'loose'].map(id => ({ id, name: id, nodeCount: 0, updatedAt: 0 }));
        const groups = groupCanvasTransferTargets([{ id: 'project', name: '项目', canvasIds: ['source', 'target', 'deleted'] }], canvases, 'source');
        expect(groups.map(group => [group.id, group.canvases.map(canvas => canvas.id)])).toEqual([['project', ['target']], ['__unassigned__', ['loose']]]);
    });

    it('appends after replaying autosave and preserves the target graph, view, media, annotations and unknown fields', async () => {
        io.patch.mockResolvedValue(JSON.stringify({ version: 1, baseSnapshotId: 'base', updatedAt: 1, nodeCount: 2,
            upserts: [{ ...node('existing'), prompt: '最新改动' }, node('autosaved')], deletedIds: [], view: { x: 99, y: 88, zoom: 2 } }));
        const source = content();
        const before = structuredClone(source);
        expect(await send({ content: source })).toEqual({ name: '目标画布', count: 1 });
        const saved = JSON.parse(io.save.mock.calls[0][2]);
        expect(saved.nodes).toHaveLength(3);
        expect(saved.nodes[0].prompt).toBe('最新改动');
        expect(saved.nodes[0].content).toBe('blob:original');
        expect(saved.view).toEqual({ x: 99, y: 88, zoom: 2 });
        for (const key of ['connections', 'groups', 'canvasTextBoxes', 'canvasDoodleStrokes', 'customField']) expect(saved[key]).toEqual(base()[key as keyof ReturnType<typeof base>]);
        expect(saved.assetIdToLocalPath).toEqual({ old: 'D:/cache/old.png', 'original-asset': 'D:/cache/original.png' });
        expect(saved.nodes[2]).toMatchObject({ type: 'input-image', prompt: '原提示词', x: 880, y: 80, settings: { _assetId: 'original-asset' } });
        expect(saved.nodes[2].id).not.toBe('source-node');
        expect(saved.__snapshotId).not.toBe('base');
        expect(source).toEqual(before);
        expect(io.record).not.toHaveBeenCalled();
    });

    it('leaves embedded destination assets in their original format', async () => {
        const payload = { ...base(), persistFormat: 'embedded', assetIdToLocalPath: undefined };
        io.read.mockResolvedValue(JSON.stringify(payload));
        await send();
        const saved = JSON.parse(io.save.mock.calls[0][2]);
        expect(saved.persistFormat).toBe('embedded');
        expect(saved.assetIdToLocalPath).toBeUndefined();
    });

    it('rejects the current canvas and missing targets without writing', async () => {
        await expect(send({ targetId: 'source' })).rejects.toThrow('其他画布');
        io.list.mockResolvedValue([]);
        await expect(send()).rejects.toThrow('已被删除');
        expect(io.save).not.toHaveBeenCalled();
    });

    it('stops if the source session changes during media IO', async () => {
        const guard = vi.fn().mockImplementationOnce(() => {}).mockImplementation(() => { throw new Error('已切换'); });
        await expect(send({ assertCanWrite: guard })).rejects.toThrow('已切换');
        expect(io.save).not.toHaveBeenCalled();
    });

    it('does not overwrite a sidecar changed by a background save', async () => {
        io.patch.mockResolvedValueOnce(null).mockResolvedValueOnce('changed');
        await expect(send()).rejects.toThrow('刚刚更新');
        expect(io.save).not.toHaveBeenCalled();
    });

    it('copies orphan originals to durable cache and stops on disk failure', async () => {
        io.hasAsset.mockReturnValue(false);
        io.record.mockResolvedValue({ blob: new Blob(['original bytes'], { type: 'image/png' }) });
        io.saveAsset.mockResolvedValue(false);
        await expect(send()).rejects.toThrow('原始素材保存失败');
        expect(io.save).not.toHaveBeenCalled();
        expect(io.saveAsset.mock.calls[0][1].size).toBe(14);
    });

    it('uses exactly the selected gallery slots and keeps original asset ids', async () => {
        io.imageDrop.mockImplementation(async (_source: CanvasNode, url: string, index: number) => ({ content: url, mediaType: 'image', settings: { _assetId: `slot-${index}` } }));
        io.hasAsset.mockReturnValue(true);
        await send({ content: { kind: 'preview', url: 'blob:three', type: 'image', sourceNode: { ...node('gen'), type: 'gen-image' }, selectedUrls: ['blob:three', 'blob:one'], selectedIndices: [3, 1] } });
        expect(io.imageDrop.mock.calls.map(call => call[2])).toEqual([3, 1]);
        const saved = JSON.parse(io.save.mock.calls[0][2]);
        expect(saved.nodes.slice(1).map((node: CanvasNode) => node.settings?._assetId)).toEqual(['slot-3', 'slot-1']);
        expect(new Set(saved.nodes.map((node: CanvasNode) => node.id)).size).toBe(3);
    });

    it('surfaces write failures instead of returning success', async () => {
        io.save.mockRejectedValue(new Error('磁盘写入失败'));
        await expect(send()).rejects.toThrow('磁盘写入失败');
    });

    it('serializes simultaneous appends through the existing autosave queue', async () => {
        let raw = JSON.stringify(base());
        io.read.mockImplementation(async () => raw);
        io.save.mockImplementation(async (_id, _name, next) => { raw = next; });
        await Promise.all([send(), send()]);
        const saved = JSON.parse(raw);
        expect(saved.nodes).toHaveLength(3);
        expect(new Set(saved.nodes.map((node: CanvasNode) => node.id)).size).toBe(3);
        expect(io.save).toHaveBeenCalledTimes(2);
    });
});
