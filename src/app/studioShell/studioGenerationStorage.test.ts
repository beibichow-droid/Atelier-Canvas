import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../types';

const io = vi.hoisted(() => ({
    ensureRestored: vi.fn(), readDiskLocalStorageEntry: vi.fn(), writeDiskLocalStorageEntry: vi.fn(), isAvailable: vi.fn(),
    oss: vi.fn(), sanitize: vi.fn(), hydrate: vi.fn(), prepare: vi.fn(), revive: vi.fn(),
}));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: io }));
vi.mock('../../utils/globalOssMaterial', () => ({ isGlobalOssUploadEnabled: io.oss, sanitizeCanvasNodeForProjectSave: io.sanitize, sanitizeCanvasNodeOnLoad: (node: CanvasNode) => node }));
vi.mock('../../utils/projectLocalRefPersist', () => ({ hydrateLocalRefAssetsBeforeOpen: io.hydrate, prepareLocalCacheReferencePayload: io.prepare }));
vi.mock('../../utils/projectLocalAssetResolve', () => ({ reviveProjectNodesMediaAfterOpen: io.revive }));
import { loadStudioGenerationWorkspace, saveStudioGenerationWorkspace, STUDIO_GENERATION_STORAGE_KEY as key, STUDIO_GENERATION_WORKSPACE_ID as workspace } from './studioGenerationStorage';

const node = (id = 'reference'): CanvasNode => ({ id, type: 'input-image', x: 0, y: 0, width: 100, height: 100, content: 'blob:preview', _contentAssetId: 'local-original' });
const saved = (nodes: CanvasNode[], updatedAt = 1, connections: Connection[] = []) => JSON.stringify({ version: 1, updatedAt, nodes, connections });
let values: Map<string, string>;
beforeEach(() => {
    vi.resetAllMocks();
    values = new Map([['active-canvas', 'untouched canvas document']]);
    vi.stubGlobal('localStorage', { getItem: vi.fn((key: string) => values.get(key) ?? null), setItem: vi.fn((key: string, value: string) => values.set(key, value)) });
    io.readDiskLocalStorageEntry.mockResolvedValue(null);
    io.revive.mockImplementation(async nodes => nodes);
    io.sanitize.mockImplementation(node => ({ ...node, content: 'https://media.example/original.png' }));
});
it('edits teaching generations without dropping hidden nodes or edges, then restores the combined document', async () => {
    const old = node('old'); const reference = node('old-reference');
    const connection = { id: 'old-edge', from: old.id, to: reference.id } as Connection;
    values.set(key, saved([old, reference], 1, [connection]));
    values.set('qiaodoumayi_teaching_mode', '1');
    expect((await loadStudioGenerationWorkspace()).nodes).toEqual([]);
    await saveStudioGenerationWorkspace([node('lesson')], []);
    expect(JSON.parse(values.get(key)!).nodes).toHaveLength(3);
    expect((await loadStudioGenerationWorkspace()).nodes.map(item => item.id)).toEqual(['lesson']);
    await saveStudioGenerationWorkspace([], []);
    values.set('qiaodoumayi_teaching_mode', '0');
    const restored = await loadStudioGenerationWorkspace();
    expect(restored.nodes).toEqual([old, reference]);
    expect(restored.connections).toEqual([connection]);
});

describe('independent generation persistence', () => {
    it('starts without any canvas and does not clear the active canvas media cache', async () => {
        expect((await loadStudioGenerationWorkspace()).nodes).toEqual([]);
        expect(io.readDiskLocalStorageEntry).toHaveBeenCalledExactlyOnceWith(key);
        expect(io.revive).toHaveBeenCalledWith([], workspace, { preserveOpenCache: true });
        expect(localStorage.getItem).toHaveBeenCalledExactlyOnceWith(key);
        expect(values.get('active-canvas')).toBe('untouched canvas document');
    });
    it('saves a copy with stable local references and flushes it to a dedicated disk entry', async () => {
        io.isAvailable.mockReturnValue(true);
        io.prepare.mockImplementation(async payload => { payload.nodes[0].content = ''; payload.persistFormat = 'local-ref'; });
        const input = node();
        await saveStudioGenerationWorkspace([input], []);
        expect(input.content).toBe('blob:preview');
        expect(io.prepare).toHaveBeenCalledOnce();
        expect(io.sanitize).not.toHaveBeenCalled();
        const payload = JSON.parse(values.get(key)!);
        expect(payload.nodes[0]).toMatchObject({ content: '', _contentAssetId: 'local-original' });
        expect(io.writeDiskLocalStorageEntry).toHaveBeenCalledExactlyOnceWith(key, values.get(key));
        expect(values.get('active-canvas')).toBe('untouched canvas document');
    });
    it('uses the existing OSS serializer instead of copying media to local storage', async () => {
        io.oss.mockReturnValue(true);
        await saveStudioGenerationWorkspace([node()], []);
        expect(io.prepare).not.toHaveBeenCalled();
        expect(JSON.parse(values.get(key)!).nodes[0].content).toBe('https://media.example/original.png');
    });
    it('chooses the newer dedicated snapshot, restores local references and removes dangling connections', async () => {
        values.set(key, saved([node('old')], 1));
        io.readDiskLocalStorageEntry.mockResolvedValue(saved([node('new')], 2, [{ id: 'dangling', from: 'gone', to: 'new' }]));
        const result = await loadStudioGenerationWorkspace();
        expect(result.nodes.map(node => node.id)).toEqual(['new']);
        expect(result.connections).toEqual([]);
        expect(io.hydrate).toHaveBeenCalledOnce();
    });
    it('reads a disk-backed marker without interpreting it as JSON', async () => {
        values.set(key, '__QDMY_DISK_V1__');
        io.readDiskLocalStorageEntry.mockResolvedValue(saved([node()]));
        expect((await loadStudioGenerationWorkspace()).nodes).toHaveLength(1);
        io.readDiskLocalStorageEntry.mockResolvedValue(null);
        await expect(loadStudioGenerationWorkspace()).rejects.toThrow('连接原缓存目录');
        expect(values.get(key)).toBe('__QDMY_DISK_V1__');
    });
    it('recovers interrupted jobs as retryable errors instead of resubmitting paid requests', async () => {
        values.set(key, saved([{ ...node(), type: 'gen-image', content: '', isGenerating: true, settings: { isGenerating: true } }]));
        const [result] = (await loadStudioGenerationWorkspace()).nodes;
        expect(result.isGenerating).toBe(false);
        expect(result.settings?.isGenerating).toBe(false);
        expect(result.errorMsg).toContain('上次任务未完成');
    });
    it('preserves unreadable records and surfaces write failures', async () => {
        values.set(key, '{broken');
        await expect(loadStudioGenerationWorkspace()).rejects.toThrow();
        expect(values.get(key)).toBe('{broken');
        io.isAvailable.mockReturnValue(true);
        io.writeDiskLocalStorageEntry.mockRejectedValue(new Error('disk unavailable'));
        await expect(saveStudioGenerationWorkspace([], [])).rejects.toThrow('disk unavailable');
        expect(values.get(key)).toBe('{broken');
    });
});

it('keeps toolbox storyboard snapshots separate from generation and canvas documents', async () => {
    const boardKey = 'qiaodoumayi_storyboard-image_workspace_v1';
    await saveStudioGenerationWorkspace([node('storyboard-reference')], [], boardKey);
    expect(values.has(key)).toBe(false);
    const result = await loadStudioGenerationWorkspace(boardKey, 'storyboard-image');
    expect(result.nodes[0].id).toBe('storyboard-reference');
    expect(io.revive).toHaveBeenLastCalledWith(result.nodes, 'storyboard-image', { preserveOpenCache: true });
    expect(values.get('active-canvas')).toBe('untouched canvas document');
});
