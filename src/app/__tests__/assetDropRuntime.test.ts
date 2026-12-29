import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import type { AssetDropBindings, AssetDropServices, AssetDropPayload } from '../assetDrop/assetDropTypes';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { clearCanvasNodeDragLivePositions, setCanvasNodeDragLivePosition } from '../../utils/canvasNodeDragLive';
import { createAssetDropRuntime } from '../assetDrop/assetDropRuntime';
import { commitCanvasNodeReplace, mergeResolvedDropNode } from '../assetDrop/commitCanvasInsertion';
import { mergeLiveCanvasNode } from '../mergeLiveCanvasNode';
const deferred = <T>() => { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; };
const history: AssetDropPayload = { type: 'history-item', item: { id: 'h', type: 'image', url: 'image', prompt: '测试' } as any };
const local: AssetDropPayload = { type: 'local-skill-image', rootPath: 'root', relPath: 'a.png' };
const drop = { content: 'display', mediaType: 'image' as const, settings: { _assetId: 'original' } };
function setup() {
    const document = createGenerationDocumentSession(); document.commit('A', false); let id = 0;
    const r: AssetDropBindings = {
        document, canvasRef: { current: null }, viewRef: { current: { x: 0, y: 0, zoom: 1 } }, nodesRef: { current: [] },
        setNodes: vi.fn(), setSelectedNodeId: vi.fn(), setSelectedNodeIds: vi.fn(), materialFolders: [],
        resolvePose: vi.fn(async () => ({ url: 'pose', settingsExtras: {} })), reconcileViewport: vi.fn(), endInteraction: vi.fn(), generateId: vi.fn(() => 'n' + ++id), suspended: false,
    };
    const services: AssetDropServices = {
        history: vi.fn(async () => drop), material: vi.fn(async () => ({ content: 'material', settingsExtras: {} })),
        dimensions: vi.fn(async () => ({ w: 800, h: 600 })), poseUrl: vi.fn(async () => 'pose-url'), localSkill: vi.fn(async () => drop),
        loading: vi.fn(() => 'toast'), removeLoading: vi.fn(), error: vi.fn(), success: vi.fn(), report: vi.fn(),
    };
    const runtime = createAssetDropRuntime(() => r, services); runtime.activate();
    const apply = (previous: CanvasNode[] = []) => (vi.mocked(r.setNodes).mock.calls.at(-1)![0] as (nodes: CanvasNode[]) => CanvasNode[])(previous);
    return { r, services, runtime, apply };
}
afterEach(() => { vi.restoreAllMocks(); });
describe('asset drop transaction boundary', () => {
    it('ends the old gesture once before IO and leaves a later gesture alone', async () => {
        const s = setup(), pending = deferred<typeof drop>();
        vi.mocked(s.services.localSkill).mockImplementation(() => {
            expect(s.r.endInteraction).toHaveBeenCalledOnce();
            return pending.promise;
        });
        const task = s.runtime.insert(local, { x: 500, y: 400 });
        pending.resolve(drop); await task;
        expect(s.r.endInteraction).toHaveBeenCalledOnce();
    });
    it('does not insert or start media IO if ending the gesture changes projects', async () => {
        const s = setup();
        vi.mocked(s.r.endInteraction).mockImplementation(() => s.r.document.replace('B', false));
        expect(await s.runtime.insert(history, { x: 500, y: 400 })).toBe(false);
        expect(s.r.setNodes).not.toHaveBeenCalled();
        expect(s.services.history).not.toHaveBeenCalled();
    });
    it('keeps the document reference when resolved media is identical to its preview', () => {
        const s = setup();
        const preview = { id: 'n1', type: 'input-image', x: 10, y: 20, width: 444, height: 250,
            content: 'https://example.invalid/poster.webp', settings: { mediaType: 'video', imageSize: '1920×1080' } } as CanvasNode;
        const nodes = [preview, { id: 'other' } as CanvasNode];
        commitCanvasNodeReplace(s.r, () => true, preview.id, () => ({ ...preview, settings: { ...preview.settings } }), preview);
        expect(s.apply(nodes)).toBe(nodes);
        commitCanvasNodeReplace(s.r, () => true, preview.id, () => ({ ...preview, content: 'resolved-video' }), preview);
        const changed = s.apply(nodes);
        expect(changed[0].content).toBe('resolved-video');
        expect(changed[1]).toBe(nodes[1]);
    });
    it.each(['video', 'audio'] as const)('Eagle %s drops retain their media type through preparation', async mediaType => {
        const s = setup();
        vi.mocked(s.r.resolvePose).mockResolvedValue({ url: 'blob:original', settingsExtras: { mediaType } });
        await s.runtime.insert({ type: 'pose-reference', itemId: 'eagle:file', title: 'media', mediaType }, { x: 500, y: 400 });
        expect(s.r.resolvePose).toHaveBeenCalledWith('pose-url', 'media', mediaType);
        expect(s.apply()[0]).toMatchObject({ content: 'blob:original', settings: { mediaType } });
    });
    it('patches the latest document and keeps IDs stable under updater replay', async () => {
        const s = setup(); await s.runtime.insert(history, { x: 500, y: 400 });
        const fresh = [{ id: 'api', content: 'fresh result', nodeName: '测试' }] as CanvasNode[];
        expect(s.apply(fresh)[0]).toBe(fresh[0]); expect(s.apply(fresh)[1]).toMatchObject({ id: 'n1', nodeName: '测试-1' });
        expect(s.apply(fresh)[1].id).toBe(s.apply(fresh)[1].id); expect(s.r.generateId).toHaveBeenCalledOnce();
        expect(s.r.setSelectedNodeIds).toHaveBeenCalledOnce(); expect(s.r.endInteraction).toHaveBeenCalled();
    });
    it('places a history preview node before IO returns, then patches the same id', async () => {
        const s = setup(), pending = deferred<typeof drop>(); vi.mocked(s.services.history).mockReturnValue(pending.promise);
        const task = s.runtime.insert(history, { x: 500, y: 400 });
        expect(s.apply()[0]).toMatchObject({ id: 'n1', content: 'image', x: 375, y: 275 });
        pending.resolve(drop); await task;
        expect(s.apply()[0]).toMatchObject({ id: 'n1', content: 'display' });
        expect(s.r.generateId).toHaveBeenCalledOnce();
    });
    it('does not write the drop point back after the user has already moved the node', async () => {
        const s = setup(), pending = deferred<typeof drop>(); vi.mocked(s.services.history).mockReturnValue(pending.promise);
        const task = s.runtime.insert(history, { x: 500, y: 400 });
        const preview = s.apply()[0];
        pending.resolve(drop); await task;
        expect(s.apply([{ ...preview, x: 900, y: 80 }])[0]).toMatchObject({ id: 'n1', content: 'display', x: 900, y: 80 });
        setCanvasNodeDragLivePosition('n1', 12, 34);
        expect(s.apply([preview])[0]).toMatchObject({ id: 'n1', content: 'display', x: 12, y: 34, width: preview.width, height: preview.height });
        clearCanvasNodeDragLivePositions();
        expect(s.r.endInteraction).toHaveBeenCalledOnce();
    });
    it('keeps live prompt, committed resize and replaced media when history resolve lands', async () => {
        const s = setup(), pending = deferred<typeof drop>(); vi.mocked(s.services.history).mockReturnValue(pending.promise);
        const task = s.runtime.insert(history, { x: 500, y: 400 });
        const preview = s.apply()[0];
        pending.resolve({ ...drop, settings: { ...drop.settings, imageSize: '1920×1080' } }); await task;
        expect(s.apply([{ ...preview, prompt: '我改过了', width: 640, height: 360 }])[0]).toMatchObject({
            id: 'n1', content: 'display', prompt: '我改过了', width: 640, height: 360, x: preview.x, y: preview.y,
        });
        expect(s.apply([{ ...preview, content: 'user-media', prompt: '我改过了' }])[0]).toMatchObject({
            id: 'n1', content: 'user-media', prompt: '我改过了', width: preview.width, height: preview.height,
        });
        expect(s.apply([preview])[0]).toMatchObject({ id: 'n1', content: 'display', prompt: '测试' });
        expect(s.apply([preview])[0].width).not.toBe(preview.width);
    });
    it('shows a history node immediately and does not let late restore write into a new project', async () => {
        const s = setup(), pending = deferred<typeof drop>(); vi.mocked(s.services.history).mockReturnValue(pending.promise);
        const task = s.runtime.insert(history, { x: 0, y: 0 });
        expect(s.r.setNodes).toHaveBeenCalledOnce();
        s.r.document.replace('B', false); pending.resolve(drop);
        expect(await task).toBe(false); expect(s.r.setNodes).toHaveBeenCalledOnce();
    });
    it('guards queued updaters after project switch or unmount/remount', async () => {
        const s = setup(); await s.runtime.insert(history, { x: 0, y: 0 });
        const original: CanvasNode[] = []; s.runtime.dispose(); s.runtime.activate(); expect(s.apply(original)).toBe(original);
        await s.runtime.insert(history, { x: 0, y: 0 }); s.r.document.replace('B', false); expect(s.apply(original)).toBe(original);
        const selection = vi.mocked(s.r.setSelectedNodeId).mock.calls.at(-1)![0] as (v: string | null) => string | null;
        expect(selection('new-project-selection')).toBe('new-project-selection');
    });
    it('allows concurrent independent drops to append without overwriting each other', async () => {
        const s = setup(); await Promise.all([s.runtime.insert(history, { x: 100, y: 100 }), s.runtime.insert(history, { x: 400, y: 400 })]);
        let nodes: CanvasNode[] = [];
        for (const [update] of vi.mocked(s.r.setNodes).mock.calls) nodes = (update as (p: CanvasNode[]) => CanvasNode[])(nodes);
        expect(nodes.map(n => n.id)).toEqual(['n1', 'n2']); expect(nodes.map(n => n.nodeName)).toEqual(['测试', '测试-1']);
        expect(nodes[0].x).not.toBe(nodes[1].x);
    });
    it('freezes placement even if the caller mutates its point during IO', async () => {
        const s = setup(), pending = deferred<typeof drop>(); vi.mocked(s.services.localSkill).mockReturnValue(pending.promise);
        const point = { x: 500, y: 400 }, task = s.runtime.insert(local, point); point.x = 9000; pending.resolve(drop); await task;
        expect(s.apply()[0].x).toBe(340); expect(s.services.removeLoading).toHaveBeenCalledExactlyOnceWith('toast');
        expect(s.services.success).toHaveBeenCalledOnce();
    });
    it('cancels loading UI immediately and ignores late IO/failures after disposal', async () => {
        const s = setup(), pending = deferred<typeof drop>(); vi.mocked(s.services.localSkill).mockReturnValue(pending.promise);
        const task = s.runtime.insert(local, { x: 0, y: 0 }); s.runtime.dispose();
        expect(s.services.removeLoading).toHaveBeenCalledOnce(); pending.resolve(drop); await task;
        expect(s.r.setNodes).not.toHaveBeenCalled(); expect(s.services.success).not.toHaveBeenCalled(); expect(s.services.removeLoading).toHaveBeenCalledOnce();
    });
    it('reports current failures and always removes loading UI', async () => {
        const s = setup(); vi.mocked(s.services.localSkill).mockRejectedValue(new Error('read failed'));
        expect(await s.runtime.insert(local, { x: 0, y: 0 })).toBe(false);
        expect(s.services.error).toHaveBeenCalledWith('read failed'); expect(s.services.removeLoading).toHaveBeenCalledOnce();
    });
    it('does not call services while loading a project', async () => {
        const s = setup(); s.r.document.replace('A', true);
        expect(await s.runtime.insert(history, { x: 0, y: 0 })).toBe(false); expect(s.services.history).not.toHaveBeenCalled();
    });
    it('resolves library image size before constructing a node and preserves its single-selection rule', async () => {
        const s = setup(); s.r.materialFolders = [{ path: 'folder', assets: [{ path: 'asset', kind: 'image', name: 'photo.png' }] }] as any;
        await s.runtime.insert({ type: 'material-library-asset', assetPath: 'asset', parentPath: 'folder' }, { x: 500, y: 400 });
        expect(s.apply()[0]).toMatchObject({ nodeName: 'photo', settings: { imageSize: '800×600' } });
        expect(s.services.dimensions).toHaveBeenCalledOnce(); expect(s.r.setSelectedNodeIds).not.toHaveBeenCalled();
    });
    it('stops before probing/loading the next resource when an earlier stage is invalidated', async () => {
        const s = setup(); s.r.materialFolders = [{ path: 'folder', assets: [{ path: 'asset', kind: 'image', name: 'photo.png' }] }] as any;
        vi.mocked(s.services.material).mockImplementation(async () => { s.r.document.replace('B', false); return { content: 'image' }; });
        await s.runtime.insert({ type: 'material-library-asset', assetPath: 'asset', parentPath: 'folder' }, { x: 0, y: 0 });
        expect(s.services.dimensions).not.toHaveBeenCalled();
        vi.mocked(s.services.poseUrl).mockImplementation(async () => { s.r.document.replace('C', false); return 'pose'; });
        await s.runtime.insert({ type: 'pose-reference', itemId: 'p', title: 'pose' }, { x: 0, y: 0 });
        expect(s.r.resolvePose).not.toHaveBeenCalled();
    });
    it('keeps pose drops from changing selection and preserves cache metadata', async () => {
        const s = setup(); await s.runtime.insert({ type: 'pose-reference', itemId: 'p', title: '姿势' }, { x: 500, y: 400 });
        expect(s.apply()[0]).toMatchObject({ content: 'pose', width: 280, height: 280 });
        expect(s.r.setSelectedNodeId).not.toHaveBeenCalled(); expect(s.r.setSelectedNodeIds).not.toHaveBeenCalled();
    });
    it('revokes only drop-owned backfill URLs after cancel, never the optimistic history preview', async () => {
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:owned-backfill');
        const s = setup(), pending = deferred<typeof drop>();
        vi.mocked(s.services.history).mockImplementation(async (_item, _nodes, create) => {
            await pending.promise;
            return { content: create!(new Blob(['owned'])), mediaType: 'image', settings: {} };
        });
        const task = s.runtime.insert(history, { x: 500, y: 400 });
        expect(s.apply()[0]).toMatchObject({ id: 'n1', content: 'image' });
        s.r.document.replace('B', false);
        pending.resolve(drop);
        expect(await task).toBe(false);
        expect(s.r.setNodes).toHaveBeenCalledOnce();
        expect(revoke).toHaveBeenCalledWith('blob:owned-backfill');
        expect(revoke).not.toHaveBeenCalledWith('image');
    });
    it('adopts drop-owned backfill URLs after the node commits so dispose cannot revoke canvas media', async () => {
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:owned-backfill');
        const s = setup();
        vi.mocked(s.services.history).mockImplementation(async (_item, _nodes, create) => (
            { content: create!(new Blob(['owned'])), mediaType: 'image', settings: {} }
        ));
        expect(await s.runtime.insert(history, { x: 500, y: 400 })).toBe(true);
        expect(s.apply()[0]).toMatchObject({ id: 'n1', content: 'blob:owned-backfill' });
        expect(revoke).not.toHaveBeenCalled();
    });
    it('does not revoke shared or live URLs while merging a resolved history node', () => {
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        const original = { id: 'n1', type: 'upload', content: 'image', previewType: 'image', prompt: '测试' } as CanvasNode;
        const built = { ...original, content: 'blob:owned-backfill', settings: { imageSize: '1920×1080' } };
        const live = { ...original, prompt: '我改过了', x: 12, y: 34 };
        expect(mergeResolvedDropNode(live, built, original)).toMatchObject({ content: 'blob:owned-backfill', prompt: '我改过了', x: 12, y: 34 });
        expect(mergeLiveCanvasNode(original, built, live)).toMatchObject({ content: 'blob:owned-backfill', prompt: '我改过了' });
        expect(revoke).not.toHaveBeenCalled();
    });
});

describe('asset drop URL lease isolation', () => {
    it('reuses the import object-URL session and never revokes inside mergers', () => {
        const runtime = readFileSync(resolve(__dirname, '../assetDrop/assetDropRuntime.ts'), 'utf8');
        const prepare = readFileSync(resolve(__dirname, '../assetDrop/prepareAssetDrop.ts'), 'utf8');
        const commit = readFileSync(resolve(__dirname, '../assetDrop/commitCanvasInsertion.ts'), 'utf8');
        const merge = readFileSync(resolve(__dirname, '../mergeLiveCanvasNode.ts'), 'utf8');
        const media = readFileSync(resolve(__dirname, '../projectPersistence/projectMediaPublication.ts'), 'utf8');
        const resolveHistory = readFileSync(resolve(__dirname, '../../utils/inputImageCanvasDrop.ts'), 'utf8');
        expect(runtime).toContain('createImportObjectUrlSession');
        expect(runtime).toContain('objectUrls.adopt()');
        expect(runtime).toContain('objectUrls.dispose()');
        expect(runtime).toContain('objectUrls.create');
        expect(prepare).toContain('createObjectURL');
        expect(commit).not.toContain('revokeObjectURL');
        expect(merge).not.toContain('revokeObjectURL');
        expect(media).not.toContain('revokeObjectURL');
        expect(resolveHistory).toContain('createObjectURL?: (blob: Blob) => string');
        expect(runtime).not.toContain("from '../../App'");
        expect(prepare).not.toContain("from '../../App'");
    });
});
