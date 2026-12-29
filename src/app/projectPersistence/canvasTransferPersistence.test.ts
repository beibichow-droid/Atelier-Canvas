import { expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';

const fixture = vi.hoisted(() => ({
    root: null as unknown, blobs: new Map<string, Blob>(), assets: {} as Record<string, { fileName: string; mimeType: string; size: number }>,
}));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: {
    isAvailable: () => true, getDirectoryPathTauri: () => null, getDirectoryHandle: () => fixture.root,
    ensureRestored: async () => {}, ensureManifestLoaded: async () => {},
    getManifest: () => ({ assets: fixture.assets }), hasAsset: (id: string) => fixture.blobs.has(id),
    getAssetManifestMeta: (id: string) => fixture.assets[id],
    saveAsset: async (id: string, blob: Blob) => {
        fixture.blobs.set(id, blob);
        fixture.assets[id] = { fileName: `local/${id}.png`, mimeType: blob.type, size: blob.size };
        return true;
    },
    readAsset: async (id: string) => fixture.blobs.has(id) ? { blob: fixture.blobs.get(id) } : null,
    readAssetAsUrl: async (id: string) => fixture.blobs.has(id) ? URL.createObjectURL(fixture.blobs.get(id)!) : null,
    hasThumbnail: () => false, flushPendingAssets: async () => {}, flushManifest: async () => {},
} }));
vi.mock('../../utils/assetStore', () => ({ assetStore: {
    init: async () => {}, getAssetRecord: async () => null,
    getAssetUrl: async (id: string) => fixture.blobs.has(id) ? URL.createObjectURL(fixture.blobs.get(id)!) : null,
} }));

// Exercise the real project store and media serializer through a sandboxed FS adapter.
class Directory {
    kind = 'directory';
    directories = new Map<string, Directory>();
    files = new Map<string, string>();
    constructor(public name = 'fixture-cache') {}
    async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<Directory> {
        if (!this.directories.has(name)) {
            if (!options?.create) throw new DOMException('Missing directory', 'NotFoundError');
            this.directories.set(name, new Directory(name));
        }
        return this.directories.get(name)!;
    }
    async getFileHandle(name: string, options?: { create?: boolean }) {
        if (!this.files.has(name) && !options?.create) throw new DOMException('Missing file', 'NotFoundError');
        return { name, kind: 'file', getFile: async () => new Blob([this.files.get(name) || '']), createWritable: async () => {
            let value = '';
            return { write: async (body: string) => { value = body; }, close: async () => { this.files.set(name, value); } };
        } };
    }
    async removeEntry(name: string) { this.files.delete(name); this.directories.delete(name); }
    async *values() { yield* this.directories.values(); }
}

it.each([
    ['local-refs', 'image', 'image/png'], ['embedded', 'image', 'image/png'],
    ['local-refs', 'video', 'video/mp4'], ['embedded', 'video', 'video/mp4'],
    ['local-refs', 'audio', 'audio/mpeg'], ['embedded', 'audio', 'audio/mpeg'],
])('reopens a transferred %s / %s original after its source blob URL is revoked', async (persistFormat, mediaType, mimeType) => {
    fixture.root = new Directory();
    fixture.blobs.clear();
    fixture.assets = {};
    const { saveProject, getProjectPayload, getProjectAutosavePatch, listProjects } = await import('../../utils/projectStore');
    const { sendContentToCanvas } = await import('./canvasTransfer');
    const { reviveProjectNodesMediaAfterOpen } = await import('../../utils/projectLocalAssetResolve');
    const original = new Blob(['full-original-media-bytes'], { type: mimeType });
    const sourceUrl = URL.createObjectURL(original);
    const source: CanvasNode = { id: 'orphan-source', type: 'input-image', x: -200, y: 100, width: 300, height: 200, content: sourceUrl, prompt: '保留提示词', settings: { mediaType } };
    await saveProject('target', '目标画布', JSON.stringify({
        __snapshotId: 'base', persistFormat, nodes: [], connections: [], groups: [], view: { x: 1, y: 2, zoom: 0.5 }, canvasTextBoxes: [],
    }), 0);
    const pm = await (fixture.root as Directory).getDirectoryHandle('project management');
    const targetDir = await pm.getDirectoryHandle('target');
    targetDir.files.set('autosave-patch.json', JSON.stringify({
        version: 1, baseSnapshotId: 'base', updatedAt: 1, nodeCount: 0, upserts: [], deletedIds: [],
        canvasTextBoxes: [{ id: 'annotation', text: '最新注释' }],
    }));
    await sendContentToCanvas({ content: { kind: 'nodes', nodes: [source] }, sourceId: 'source', targetId: 'target', assertCanWrite: () => {} });
    URL.revokeObjectURL(sourceUrl);
    const payload = JSON.parse((await getProjectPayload('target'))!);
    expect(payload.nodes[0].content).toBe('');
    expect(payload.nodes[0].id).not.toBe('orphan-source');
    expect(payload.canvasTextBoxes[0].text).toBe('最新注释');
    expect(await getProjectAutosavePatch('target')).toBeNull();
    expect((await listProjects())[0].nodeCount).toBe(1);
    expect(source.content).toBe(sourceUrl);
    const reopened = await reviveProjectNodesMediaAfterOpen(payload.nodes, 'target');
    expect(reopened[0].prompt).toBe('保留提示词');
    const recovered = await fetch(reopened[0].content!);
    expect(await recovered.text()).toBe('full-original-media-bytes');
    URL.revokeObjectURL(reopened[0].content!);
});
