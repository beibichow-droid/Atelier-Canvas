import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import type { ProjectPayload } from './projectTypes';
import { projectPersistencePorts } from './projectPersistencePorts';
import { persistProjectSnapshot } from './persistProjectSnapshot';
import { persistProjectDelta } from './persistProjectDelta';
import { cloneProjectPayloadResponsive, cloneProjectAutosaveDeltaResponsive } from './cloneProjectSnapshot';
import { applyProjectAutosavePatch, type ProjectAutosaveDelta } from '../../utils/projectAutosavePatch';
import { PROJECT_PERSIST_FORMAT_LOCAL_REFS } from '../../utils/projectLocalRefPersist';

const node = (id = 'a'): CanvasNode => ({ id, type: 'gen-image', x: 1, y: 2, width: 320, height: 280,
    content: 'https://example.test/image.png', prompt: '保留提示词', isGenerating: true,
    settings: { isGenerating: true, progress: 24, model: 'fixture-model' } });
const source = (): ProjectPayload => ({ nodes: [node()], connections: [], view: { x: 10, y: 20, zoom: 0.8 },
    groups: [], canvasTextBoxes: [], canvasDoodleStrokes: [] });
const request = () => ({ source: source(), projectId: 'project-a', projectName: '测试项目' });
function setup(oss = false) {
    return {
        ...projectPersistencePorts,
        clearResolveCaches: vi.fn(), clearSaveCache: vi.fn(), isOss: vi.fn(() => oss),
        flushLocalCache: vi.fn(async () => {}),
        prepareLocalRefs: vi.fn<typeof projectPersistencePorts.prepareLocalRefs>(async payload => {
            payload.persistFormat = PROJECT_PERSIST_FORMAT_LOCAL_REFS; payload.cacheDir = 'fixture-cache';
            payload.assetIdToLocalPath = { 'asset-a': 'images/a.png' };
            return { assetCount: 1, orphanPersisted: 0 };
        }),
        beginAssetWrite: vi.fn(), endAssetWrite: vi.fn(),
        extractOversizedMedia: vi.fn<typeof projectPersistencePorts.extractOversizedMedia>(async (_payload, projectId) =>
            ({ version: 1, projectId, updatedAt: 1, entries: [], canonicalFullByNode: {} })),
        createSnapshotId: vi.fn(() => 'snapshot-1'), stringify: vi.fn((value: unknown) => JSON.stringify(value)),
        saveSnapshot: vi.fn<typeof projectPersistencePorts.saveSnapshot>(async () => {}),
        savePatch: vi.fn<typeof projectPersistencePorts.savePatch>(async () => ({ bytes: 50, upsertCount: 1 })),
        now: () => 123,
    };
}
beforeEach(() => vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('responsive snapshot copying', () => {
    it('copies all document collections without mutating or sharing their contents', async () => {
        const original = source(); original.nodes = Array.from({ length: 49 }, (_, i) => node(String(i)));
        const copied = await cloneProjectPayloadResponsive(original);
        expect(copied).toEqual(original); expect(copied.nodes[0].settings).not.toBe(original.nodes[0].settings);
        expect(copied.view).not.toBe(original.view); expect(copied.groups).not.toBe(original.groups);
    });
    it('preserves omitted versus explicitly empty incremental fields', async () => {
        const minimal: ProjectAutosaveDelta = { upserts: [], deletedIds: ['gone'], nodeCount: 0 };
        const copied = await cloneProjectAutosaveDeltaResponsive(minimal);
        expect(copied).toEqual(minimal); expect('groups' in copied).toBe(false);
        const full = { ...minimal, groups: [], canvasTextBoxes: [], canvasDoodleStrokes: [], connections: [], view: { x: 0, y: 0, zoom: 1 } };
        expect(await cloneProjectAutosaveDeltaResponsive(full)).toEqual(full);
    });
});

describe('full snapshot service', () => {
    it('flushes and saves local refs, strips transient state only in the copy', async () => {
        const ports = setup(), input = request(), original = JSON.stringify(input.source);
        const result = await persistProjectSnapshot(input, ports);
        expect(result).toEqual({ snapshotId: 'snapshot-1', nodeCount: 1, stripped: false });
        expect(JSON.stringify(input.source)).toBe(original);
        const [id, name, json, count] = ports.saveSnapshot.mock.calls[0]; const saved = JSON.parse(json);
        expect([id, name, count]).toEqual(['project-a', '测试项目', 1]);
        expect(saved).toMatchObject({ __snapshotId: 'snapshot-1', persistFormat: PROJECT_PERSIST_FORMAT_LOCAL_REFS, cacheDir: 'fixture-cache', assetIdToLocalPath: { 'asset-a': 'images/a.png' } });
        expect(saved.nodes[0].isGenerating).toBe(false); expect(saved.nodes[0].settings.model).toBe('fixture-model');
        expect(saved.nodes[0].prompt).toBe('保留提示词'); expect(ports.extractOversizedMedia).not.toHaveBeenCalled();
        expect(ports.flushLocalCache.mock.invocationCallOrder[0]).toBeLessThan(ports.prepareLocalRefs.mock.invocationCallOrder[0]);
        expect(ports.clearSaveCache).toHaveBeenCalledTimes(1);
    });
    it('workflow-only skips cache flush, local references and asset extraction', async () => {
        const ports = setup(), input = request();
        input.source.nodes[0].frames = [{ time: 1, url: 'blob:frame' }];
        await persistProjectSnapshot({ ...input, saveMode: 'workflow-only' }, ports);
        const saved = JSON.parse(ports.saveSnapshot.mock.calls[0][2]);
        expect(saved.nodes[0].content).toBe(''); expect(saved.nodes[0].frames[0].url).toBe('');
        expect(saved.nodes[0].prompt).toBe(input.source.nodes[0].prompt);
        expect(ports.flushLocalCache).not.toHaveBeenCalled(); expect(ports.prepareLocalRefs).not.toHaveBeenCalled();
        expect(ports.beginAssetWrite).not.toHaveBeenCalled();
    });
    for (const saveMode of ['workflow+assets', 'workflow+assets+video'] as const) {
        it(`OSS ${saveMode} uses asset session and preserves remote media routes`, async () => {
            const ports = setup(true); await persistProjectSnapshot({ ...request(), saveMode }, ports);
            expect(ports.beginAssetWrite).toHaveBeenCalledExactlyOnceWith('project-a'); expect(ports.endAssetWrite).toHaveBeenCalledTimes(1);
            expect(ports.extractOversizedMedia).toHaveBeenCalledTimes(1); expect(ports.prepareLocalRefs).not.toHaveBeenCalled();
            expect(JSON.parse(ports.saveSnapshot.mock.calls[0][2]).nodes[0].content).toBe('https://example.test/image.png');
        });
    }
    it('local flush failure aborts before persisting and always clears temporary resolution cache', async () => {
        const ports = setup(); ports.flushLocalCache.mockRejectedValueOnce(new Error('flush failed')); vi.spyOn(console, 'warn').mockImplementation(() => {});
        await expect(persistProjectSnapshot(request(), ports)).rejects.toThrow('flush failed');
        expect(ports.saveSnapshot).not.toHaveBeenCalled(); expect(ports.clearSaveCache).toHaveBeenCalledTimes(1);
    });
    it('OSS mode preserves the existing optional local-cache flush failure fallback', async () => {
        const ports = setup(true); ports.flushLocalCache.mockRejectedValueOnce(new Error('no local cache'));
        await expect(persistProjectSnapshot(request(), ports)).resolves.toMatchObject({ snapshotId: 'snapshot-1' });
    });
    it('local reference preparation failure prevents snapshot write', async () => {
        const ports = setup(); ports.prepareLocalRefs.mockRejectedValueOnce(new Error('refs failed'));
        await expect(persistProjectSnapshot(request(), ports)).rejects.toThrow('refs failed');
        expect(ports.saveSnapshot).not.toHaveBeenCalled(); expect(ports.clearSaveCache).toHaveBeenCalledTimes(1);
    });
    it('asset extraction failure closes the write session and prevents snapshot write', async () => {
        const ports = setup(true); ports.extractOversizedMedia.mockRejectedValueOnce(new Error('extract failed'));
        await expect(persistProjectSnapshot(request(), ports)).rejects.toThrow('extract failed');
        expect(ports.endAssetWrite).toHaveBeenCalledTimes(1); expect(ports.saveSnapshot).not.toHaveBeenCalled();
        expect(ports.clearSaveCache).toHaveBeenCalledTimes(1);
    });
    it('write failure cannot produce a durable result', async () => {
        const ports = setup(); ports.saveSnapshot.mockRejectedValueOnce(new Error('disk full'));
        await expect(persistProjectSnapshot(request(), ports)).rejects.toThrow('disk full');
        expect(ports.clearSaveCache).toHaveBeenCalledTimes(1);
    });
    it('does not resolve before the write acknowledges completion', async () => {
        const ports = setup(); let complete!: () => void, settled = false;
        ports.saveSnapshot.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
        const job = persistProjectSnapshot(request(), ports).then(result => { settled = true; return result; });
        await vi.waitFor(() => expect(complete).toBeDefined()); expect(settled).toBe(false);
        complete(); await job; expect(settled).toBe(true);
    });
    it('serialization length fallback returns stripped status only after successful write', async () => {
        const ports = setup(), input = request(); input.source.nodes[0].prompt = 'x'.repeat(300001);
        ports.stringify.mockImplementationOnce(() => { throw new RangeError('Invalid string length'); });
        const result = await persistProjectSnapshot(input, ports); expect(result.stripped).toBe(true);
        expect(JSON.parse(ports.saveSnapshot.mock.calls[0][2]).nodes[0].prompt).toBe('[内容过大已省略]');
        expect(input.source.nodes[0].prompt).toHaveLength(300001);
    });
    it('failed fallback cannot persist or report success', async () => {
        const ports = setup(); ports.stringify.mockImplementation(() => { throw new RangeError('Invalid string length'); });
        await expect(persistProjectSnapshot(request(), ports)).rejects.toThrow('项目过大'); expect(ports.saveSnapshot).not.toHaveBeenCalled();
    });
    it('non-length serialization failures propagate without lossy fallback', async () => {
        const ports = setup(); ports.stringify.mockImplementationOnce(() => { throw new Error('unexpected serializer failure'); });
        await expect(persistProjectSnapshot(request(), ports)).rejects.toThrow('unexpected serializer failure');
        expect(ports.stringify).toHaveBeenCalledTimes(1); expect(ports.saveSnapshot).not.toHaveBeenCalled();
    });
});

describe('incremental persistence service', () => {
    const input = () => ({ delta: { upserts: [node()], deletedIds: ['old'], nodeCount: 1 } as ProjectAutosaveDelta,
        projectId: 'project-a', projectName: '测试项目', baseSnapshotId: 'base-1' });
    it('keeps the base snapshot and all explicit empty collections while cloning only the delta', async () => {
        const ports = setup(), req = input(); req.delta.groups = []; req.delta.connections = []; req.delta.canvasTextBoxes = []; req.delta.canvasDoodleStrokes = [];
        const original = JSON.stringify(req.delta); const result = await persistProjectDelta(req, ports);
        const patch = ports.savePatch.mock.calls[0][2];
        expect(patch).toMatchObject({ version: 1, baseSnapshotId: 'base-1', updatedAt: 123, nodeCount: 1, deletedIds: ['old'], groups: [], connections: [], canvasTextBoxes: [], canvasDoodleStrokes: [] });
        expect('view' in patch).toBe(false); expect(patch.persistFormat).toBe(PROJECT_PERSIST_FORMAT_LOCAL_REFS);
        expect(JSON.stringify(req.delta)).toBe(original); expect(result).toEqual({ info: { bytes: 50, upsertCount: 1 }, updatedAt: 123, nodeCount: 1 });
        expect(ports.saveSnapshot).not.toHaveBeenCalled(); expect(ports.flushLocalCache).not.toHaveBeenCalled();
    });
    it('OSS delta does not introduce local reference fields', async () => {
        const ports = setup(true); await persistProjectDelta(input(), ports);
        expect(ports.prepareLocalRefs).not.toHaveBeenCalled(); expect(ports.savePatch.mock.calls[0][2].persistFormat).toBeUndefined();
    });
    it('deletion-only patches still persist and do not resurrect omitted collections', async () => {
        const ports = setup(), req = input(); req.delta = { upserts: [], deletedIds: ['a'], nodeCount: 0 };
        await persistProjectDelta(req, ports); expect(ports.savePatch.mock.calls[0][2]).toMatchObject(req.delta);
        expect('groups' in ports.savePatch.mock.calls[0][2]).toBe(false);
    });
    for (const failure of ['prepareLocalRefs', 'savePatch'] as const) {
        it(`${failure} failure propagates and cleans temporary state`, async () => {
            const ports = setup(); ports[failure].mockRejectedValueOnce(new Error('failure'));
            await expect(persistProjectDelta(input(), ports)).rejects.toThrow('failure');
            expect(ports.clearSaveCache).toHaveBeenCalledTimes(1);
        });
    }
    it('full snapshot plus generated delta replays through the existing open-side patch format', async () => {
        const ports = setup(); await persistProjectSnapshot(request(), ports);
        const base = JSON.parse(ports.saveSnapshot.mock.calls[0][2]); const req = input();
        req.baseSnapshotId = base.__snapshotId; req.delta.upserts[0].x = 99;
        await persistProjectDelta(req, ports);
        const applied = applyProjectAutosavePatch(base, ports.savePatch.mock.calls[0][2]);
        expect(applied.nodes[0].x).toBe(99); expect(applied.view).toEqual(base.view);
    });
});
