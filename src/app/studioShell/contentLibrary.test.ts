import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import type { ChatContent } from './contentLibraryTypes';

const mock = vi.hoisted(() => ({ remote: new Map<string, Uint8Array>(), writes: [] as string[], fail: '', listFails: false, localAssets: new Map<string, Blob>(), scope: 'bucket-a' }));
vi.mock('../../utils/assetStore', () => ({ assetStore: {
    getAssetBlob: async (id: string) => mock.localAssets.get(id) || null,
    saveBlobAsset: async (id: string, blob: Blob) => { mock.localAssets.set(id, blob); return true; },
    getAssetUrl: async (id: string) => mock.localAssets.has(id) ? `blob:test-${id}` : null,
} }));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: { ensureRestored: async () => {}, readAsset: async () => null } }));
vi.mock('../../utils/chatDocumentPreview', () => ({ readChatDocumentSource: async ({ _documentAssetId }: { _documentAssetId: string }) => mock.localAssets.get(_documentAssetId), saveChatDocumentSource: async (id: string, blob: Blob) => mock.localAssets.set(id, blob) }));
vi.mock('../../utils/chatLocalMedia', () => ({ fetchMediaUrlAsBlobForChat: async (url: string) => { if (url.includes('missing')) throw new Error('missing'); if (url.includes('empty-video')) return new Blob([], { type: 'video/webm' }); return new Blob([url], { type: 'image/png' }); } }));
vi.mock('../../utils/projectOssBackup', () => ({ loadProjectOssBackupSettings: () => ({ folderName: 'project management' }), buildProjectOssRootPrefix: () => 'project management/' }));
vi.mock('../../utils/mediaHostingOss', () => ({ getMediaHostingProvider: () => 'aliyun', loadMediaHostingOssConfig: () => ({ bucket: mock.scope }), isQiniuPublicHttpUrl: () => false }));
vi.mock('../../utils/mediaHostingBackupStorage', () => ({
    assertMediaHostingBackupReady: () => ({ bucket: mock.scope }),
    isMediaHostingNotFoundError: (error: Error) => error.message === '404',
    mediaHostingPutBytes: async (key: string, bytes: Uint8Array) => { mock.writes.push(key); if (mock.fail && key.includes(mock.fail)) throw new Error('network interrupted'); mock.remote.set(key, bytes); },
    mediaHostingGetBytes: async (key: string) => { if (!mock.remote.has(key)) throw new Error('404'); return mock.remote.get(key); },
    mediaHostingListObjectKeys: async (prefix: string) => { if (mock.listFails) throw new Error('list unavailable'); return { keys: [...mock.remote.keys()].filter(key => key.startsWith(prefix)), prefixes: [] }; },
    mediaHostingDeleteObject: async (key: string) => { mock.remote.delete(key); },
}));
vi.mock('./studioGeneration', () => ({ studioGenerationMeta: (node: CanvasNode) => node.settings?.studioGeneration || null }));

import { saveLocalContent, uploadLibrary, listCloudLibrary, downloadLibrary, deleteCloudLibrary } from './contentLibraryStore';
import { deleteLocalLibrary, listLocalLibrary, readLibraryRecord } from './contentLibraryDb';
import { packLibraryMedia, unpackLibraryMedia, hydrateLibraryGenerationNodes, freezeLibraryGenerationNode } from './contentLibraryMedia';
import { captureGenerationContent, cloneGenerationContent } from './contentLibraryGeneration';

const chat = (): ChatContent => ({ kind: 'chat', threadId: 'source-a', modelId: 'model-a', effort: 'high', platformGroup: 'auto', historyCount: 50, messages: [{ id: 'msg', role: 'user', content: '正文中的 https://example.test 不应作为素材下载', timestamp: 1, quotedFrom: { text: '完整原文引用' } as never, files: [{ name: '图.png', url: 'https://media.test/a.png', isImage: true }] }] });
beforeEach(async () => {
    for (const meta of await listLocalLibrary()) await deleteLocalLibrary(meta.id);
    mock.remote.clear(); mock.writes.length = 0; mock.fail = ''; mock.listFails = false; mock.scope = 'bucket-a'; mock.localAssets.clear();
});
describe('typed content archives', () => {
    it('keeps one bound entry on repeated saves and makes independent copies', async () => {
        const first = await saveLocalContent(chat(), 'A');
        const second = await saveLocalContent(chat(), 'A2');
        expect(second.meta.id).toBe(first.meta.id); expect(second.meta.revision).not.toBe(first.meta.revision);
        const copy = await saveLocalContent(chat(), '副本', { copy: true });
        expect(copy.meta.id).not.toBe(first.meta.id);
        expect((await saveLocalContent(chat(), 'A3')).meta.id).toBe(first.meta.id);
        expect(await listLocalLibrary()).toHaveLength(2);
    });
    it('uploads bytes and snapshot before committing metadata, without touching canvas keys', async () => {
        const saved = await saveLocalContent(chat(), 'A'); await uploadLibrary(saved.meta.id);
        const asset = mock.writes.findIndex(key => key.includes('/assets/'));
        const snapshot = mock.writes.findIndex(key => key.includes('/snapshots/'));
        const meta = mock.writes.findIndex(key => key.endsWith('/meta.json'));
        expect(asset).toBeLessThan(snapshot); expect(snapshot).toBeLessThan(meta);
        expect(mock.writes.every(key => key.startsWith('project management/library/chat/'))).toBe(true);
        expect((await listCloudLibrary())[0].id).toBe(saved.meta.id);
        expect((await readLibraryRecord(saved.meta.id)).meta.cloudRevision).toBe(saved.meta.revision);
    });
    it('retains a local record and previous cloud snapshot after an interrupted media upload', async () => {
        const saved = await saveLocalContent(chat(), 'A'); await uploadLibrary(saved.meta.id);
        const changed = chat(); changed.messages[0].files![0].url = 'https://media.test/new.png';
        const next = await saveLocalContent(changed, 'A'); mock.fail = '/assets/';
        await expect(uploadLibrary(next.meta.id)).rejects.toThrow('network interrupted');
        expect((await readLibraryRecord(next.meta.id)).meta.revision).toBe(next.meta.revision);
        expect((await listCloudLibrary())[0].revision).toBe(saved.meta.revision);
        expect((await readLibraryRecord(next.meta.id)).meta.cloudError).toBeTruthy();
    });
    it('uses the per-type index when listing is unavailable and ignores uncommitted entries', async () => {
        mock.listFails = true;
        const saved = await saveLocalContent(chat(), 'A'); await uploadLibrary(saved.meta.id);
        expect((await listCloudLibrary()).map(meta => meta.id)).toEqual([saved.meta.id]);
        mock.remote.delete(`project management/library/chat/${saved.meta.id}/meta.json`);
        expect(await listCloudLibrary()).toHaveLength(0);
    });
    it('fails closed for unavailable original media while keeping the local draft', async () => {
        const content = chat(); content.messages[0].files![0].url = 'https://media.test/missing.png';
        const saved = await saveLocalContent(content, '不完整');
        expect(saved.meta.incomplete).toHaveLength(1);
        await expect(uploadLibrary(saved.meta.id)).rejects.toThrow('素材');
        expect(mock.writes).toHaveLength(0); expect(await readLibraryRecord(saved.meta.id)).toBeTruthy();
    });
    it('keeps a previous complete local snapshot when new media cannot be read', async () => {
        const saved = await saveLocalContent(chat(), 'A');
        const content = chat(); content.messages[0].files![0].url = 'https://media.test/missing.png';
        const draft = await saveLocalContent(content, 'A');
        expect(draft.meta.id).not.toBe(saved.meta.id);
        expect((await readLibraryRecord(saved.meta.id)).meta.revision).toBe(saved.meta.revision);
        expect((await saveLocalContent(chat(), 'fixed')).meta.id).toBe(saved.meta.id);
    });
    it('verifies download bytes before overwriting local data, and deletion owns only its prefix', async () => {
        const saved = await saveLocalContent(chat(), 'A'); await uploadLibrary(saved.meta.id);
        const [remote] = await listCloudLibrary();
        const assetKey = mock.writes.find(key => key.includes('/assets/'))!;
        const original = mock.remote.get(assetKey)!; mock.remote.set(assetKey, new Uint8Array([1]));
        await expect(downloadLibrary(remote)).rejects.toThrow('校验');
        expect((await readLibraryRecord(saved.meta.id)).meta.revision).toBe(saved.meta.revision);
        mock.remote.set(assetKey, original); mock.remote.set('project management/project_100_abc/payload.json', new Uint8Array([42]));
        await deleteCloudLibrary(remote);
        expect(mock.remote.has('project management/project_100_abc/payload.json')).toBe(true);
        expect(await listCloudLibrary()).toHaveLength(0); expect(await listLocalLibrary()).toHaveLength(1);
    });
    it('isolates provider scope and downloads a divergent cloud version as a copy', async () => {
        const saved = await saveLocalContent(chat(), 'A'); await uploadLibrary(saved.meta.id);
        const [remote] = await listCloudLibrary(); await saveLocalContent(chat(), 'local change');
        const copy = await downloadLibrary(remote);
        expect(copy.meta.id).not.toBe(saved.meta.id); expect(await listLocalLibrary()).toHaveLength(2);
        expect((await downloadLibrary(remote)).meta.id).toBe(copy.meta.id);
        mock.scope = 'bucket-b'; await expect(downloadLibrary(remote)).rejects.toThrow('配置已改变');
    });
    it('keeps full quotes and document originals, deduplicates by bytes, and excludes credentials', async () => {
        const content = chat(); mock.localAssets.set('doc', new Blob(['full document'], { type: 'application/pdf' }));
        content.messages[0].files!.push({ name: 'doc.pdf', _documentAssetId: 'doc', content: 'extracted' });
        const saved = await saveLocalContent({ ...content, apiKey: 'never-export' } as ChatContent, 'A');
        expect(JSON.stringify(saved.content)).not.toContain('never-export');
        expect(saved.assets).toHaveLength(2);
        const restored = await unpackLibraryMedia(saved) as ChatContent;
        expect(restored.messages[0].quotedFrom).toEqual(content.messages[0].quotedFrom);
        expect(restored.messages[0].files![1]._documentAssetId).toMatch(/^library_/);
        expect(mock.localAssets.get(restored.messages[0].files![1]._documentAssetId!)?.size).toBe(13);
    });
    it('ignores a missing dispensable thumbnail when the original is saved', async () => {
        const content = chat(); content.messages[0].files![0].preview = 'https://media.test/missing-preview.png';
        const packed = await packLibraryMedia(content);
        expect(packed.incomplete).toHaveLength(0); expect(packed.assets).toHaveLength(1);
    });
    it('does not mark a zero-byte video as a usable backup', async () => {
        const content = chat(); content.messages[0].files = [{ name: 'clip.webm', isVideo: true, url: 'https://media.test/empty-video.webm' }];
        expect((await packLibraryMedia(content)).incomplete).toHaveLength(1);
    });
    it('stores harness OSS pictures as links and skips thumbnail and local copies', async () => {
        const original = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/pet.png';
        const second = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/pet-2.png';
        const thumb = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/pet-list.webp';
        mock.localAssets.set('local-full', new Blob(['full-image'], { type: 'image/png' }));
        mock.localAssets.set('local-thumb', new Blob(['thumb-image'], { type: 'image/webp' }));
        mock.localAssets.set('grid-1', new Blob(['grid-1'], { type: 'image/png' }));
        mock.localAssets.set('grid-2', new Blob(['grid-2'], { type: 'image/png' }));
        const content = {
            kind: 'harness' as const, threadId: 'thread', rootPath: 'D:/work', modelId: 'model', preset: 'design-assistant', executions: {}, files: [],
            messages: [{ id: 'user', role: 'user' as const, content: `正文中的 ${original} 不是素材`, timestamp: 1, files: [{ name: '参考.png', isImage: true, url: 'blob:local', preview: 'blob:preview', _ossRemoteUrl: original, _assetId: 'local-full' }] }],
            history: [{ id: 'job', type: 'image', url: thumb, originalUrl: original, thumbnailUrl: 'blob:history-thumb', _ossRemoteUrl: original, _ossThumbnailUrl: thumb, _globalOssUrlOnly: true, ossUploaded: true, _assetId: 'local-full', _thumbnailAssetId: 'local-thumb', mjImages: [original, second], mjThumbnails: ['blob:grid-thumb', thumb], _mjAssetIds: ['grid-1', 'grid-2'] }],
        };
        const packed = await packLibraryMedia(content as never);
        expect(packed.assets).toHaveLength(0);
        expect(packed.incomplete).toHaveLength(0);
        const savedRecord = await saveLocalContent(content as never, 'OSS');
        expect(savedRecord.meta.assetCount).toBe(2);
        expect(savedRecord.meta.bytes).toBe(0);
        const saved = JSON.stringify(packed.content);
        expect(saved).not.toContain('full-image');
        expect(saved).not.toContain('local-full');
        expect(saved).not.toContain('blob:');
        expect(saved).toContain(original);
        expect(saved).toContain(second);
        expect(saved).toContain(thumb);
        const restored = await unpackLibraryMedia({ version: 1, meta: { incomplete: [] } as never, content: packed.content, assets: [], blobs: {} });
        const history = (restored as { history: Array<Record<string, unknown>> }).history[0];
        expect(history._globalOssUrlOnly).toBe(true);
        expect(history._ossRemoteUrl).toBe(original);
        expect(history.mjImages).toEqual([original, second]);
        expect(history._assetId).toBeUndefined();
        expect(history.mjThumbnails).toEqual([thumb]);
    });
    it('still embeds harness files that are not OSS links, and generation OSS bytes', async () => {
        const local = { kind: 'harness' as const, threadId: 'thread', rootPath: 'D:/work', modelId: 'model', preset: 'standard', executions: {}, files: [{ name: '笔记.txt', url: 'https://media.test/note.txt' }], messages: [], history: [] };
        expect((await packLibraryMedia(local as never)).assets).toHaveLength(1);
        const original = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/pet.png';
        const generation = { kind: 'generation' as const, workspaceId: 'w', sessionId: 's', connections: [], draft: { prompt: '', references: [] }, history: [], nodes: [{ id: 'n', type: 'gen-image', x: 0, y: 0, content: original, settings: { _ossRemoteUrl: original, _globalOssUrlOnly: true } }] };
        const packed = await packLibraryMedia(generation as never);
        expect(packed.assets.length).toBeGreaterThan(0);
        expect(JSON.stringify(packed.content)).toContain('library-media:');
    });
});
describe('generation session boundaries', () => {
    const node = (id: string, sessionId?: string, refs: string[] = []): CanvasNode => ({ id, type: 'gen-image', x: 0, y: 0, width: 100, height: 100, settings: sessionId ? { studioGeneration: { sessionId, roundId: `${id}-round`, createdAt: 1, prompt: '@1', references: refs.map(nodeId => ({ nodeId, label: 1, port: 'default' })) } } : {} });
    it('captures every selected-session round and upstream references without another session', () => {
        const nodes = [node('a', 'one', ['ref']), node('b', 'one'), node('other', 'two', ['ref']), node('ref')];
        const edges: Connection[] = [{ id: 'e', from: 'ref', to: 'a' }, { id: 'e2', from: 'ref', to: 'other' }];
        const draft = { prompt: '尚未发送 @1', references: [{ nodeId: 'ref', label: 1, port: 'default' }] } as never;
        const captured = captureGenerationContent('workspace', 'one', nodes, edges, [], draft);
        expect(captured.nodes.map(node => node.id)).toEqual(['a', 'b', 'ref']); expect(captured.connections).toHaveLength(1);
        const restored = cloneGenerationContent(captured, 'new-workspace');
        expect(restored.sessionId).not.toBe('one'); expect(restored.nodes.some(node => ['a', 'b', 'ref'].includes(node.id))).toBe(false);
        expect(restored.draft.prompt).toBe('尚未发送 @1');
        expect(restored.connections[0].from).toBe(restored.draft.references[0].nodeId);
        expect(captured.nodes[0].id).toBe('a');
    });
    it('does not resubmit pending tasks and keeps locally restored media durable across persistence', async () => {
        const source = node('a', 'one'); source.isGenerating = true; source.content = 'https://media.test/a.png';
        source.settings = { ...source.settings, remoteTaskId: 'active', apiKey: 'secret' };
        const data = captureGenerationContent('workspace', 'one', [source], [], [{ id: 'h', sourceNodeId: 'a', status: 'generating', remoteTaskId: 'remote' } as HistoryItem], { prompt: '', references: [] } as never);
        const saved = await saveLocalContent(data, '创作');
        const restored = cloneGenerationContent(await unpackLibraryMedia(saved) as typeof data, 'workspace');
        expect(restored.nodes[0].isGenerating).toBe(false); expect(restored.history[0].status).toBe('failed'); expect(restored.history[0].remoteTaskId).toBeUndefined();
        const hydrated = await hydrateLibraryGenerationNodes(restored.nodes);
        expect(hydrated[0].content).toMatch(/^blob:/);
        const frozen = freezeLibraryGenerationNode(hydrated[0]);
        expect(frozen.content).toMatch(/^local-asset:\/\/library_/); expect(JSON.stringify(frozen)).not.toContain('blob:');
        expect((await hydrateLibraryGenerationNodes([frozen]))[0].content).toBe(hydrated[0].content);
    });
    it('restores an upstream result from another session as a reference without importing that session', () => {
        const captured = captureGenerationContent('workspace', 'one', [node('a', 'one', ['foreign']), node('foreign', 'two')], [], [], { prompt: '', references: [] } as never);
        expect(captured.nodes.find(node => node.id === 'foreign')?.settings?.studioGeneration).toBeUndefined();
        expect(cloneGenerationContent(captured, 'new').nodes.filter(node => node.settings?.studioGeneration)).toHaveLength(1);
    });
    it('gives nested generated results new IDs and remaps favorites without touching asset IDs', () => {
        const source = node('a', 'one');
        source.settings = { ...source.settings, generatedImages: [{ id: 'result-a', assetId: 'library_original', fullUrl: 'local-asset://library_original' }], studioGenerationFavoriteIds: ['result-a'] };
        const captured = captureGenerationContent('workspace', 'one', [source], [], [], { prompt: '', references: [] } as never);
        const restored = cloneGenerationContent(captured, 'workspace');
        const result = (restored.nodes[0].settings?.generatedImages as Array<{ id: string; assetId: string }>)[0];
        expect(result.id).not.toBe('result-a'); expect(result.assetId).toBe('library_original');
        expect(restored.nodes[0].settings?.studioGenerationFavoriteIds).toEqual([result.id]);
    });
});
