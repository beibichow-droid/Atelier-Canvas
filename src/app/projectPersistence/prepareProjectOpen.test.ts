import { describe, expect, it } from 'vitest';
import { createProjectOpenFixture, deferred, fixturePayload } from '../../../tests/browser/project-open-fixture';
import { prepareProjectOpen } from './prepareProjectOpen';
import { completeProjectOpenMedia } from './completeProjectOpenMedia';
import type { CanvasNode } from '../../types';

describe('project opening resource boundary', () => {
    it('routes asset refs found in the autosave patch and keeps base64 conversion conditional', async () => {
        const f = createProjectOpenFixture();
        f.p.getProjectAutosavePatch = async () => JSON.stringify({ version: 1, baseSnapshotId: 'fixture-base', updatedAt: 2, nodeCount: 2,
            upserts: [{ ...fixturePayload().nodes[0], content: { __projectAsset: true, key: 'fixture-key' } }], deletedIds: [] });
        await prepareProjectOpen(f.r, f.p); expect(f.calls).toContain('refs'); expect(f.calls).not.toContain('base64');
    });
    it('nonlocal local-refs use manifest hydration/hints without inferring project assets', async () => {
        const f = createProjectOpenFixture(); f.r.localCacheOpen = false; f.p.isLocalRefProjectPayload = () => true;
        f.p.loadProjectAssetManifest = async () => { throw Error('must not read assets manifest'); };
        const opened = await prepareProjectOpen(f.r, f.p); expect(opened?.manifest).toBeNull();
        expect(f.calls).toContain('localHydrate'); expect(f.calls).toContain('hints'); expect(f.calls).toContain('revive');
        expect(f.calls).not.toContain('refs');
    });
    it('keeps remapping best-effort and stops before preview IO when its request is cancelled', async () => {
        const f = createProjectOpenFixture(); f.p.isLocalRefProjectPayload = () => true;
        f.p.remapLocalRefAssetsToCurrentCache = async () => { throw Error('mapping unavailable'); };
        expect((await prepareProjectOpen(f.r, f.p))?.shell).toBe(true);
        f.calls.length = 0; f.p.remapLocalRefAssetsToCurrentCache = async () => { f.cancel(); return 0; };
        expect(await prepareProjectOpen(f.r, f.p)).toBeNull(); expect(f.calls).not.toContain('hints');
    });
    it('does not let a canonical hydration failure suppress the independent OSS poster branch', async () => {
        const f = createProjectOpenFixture(); f.r.localCacheOpen = false;
        f.p.loadProjectAssetManifest = async () => ({ version: 1, projectId: 'fixture', updatedAt: 1, entries: [], canonicalFullByNode: {} });
        const opened = (await prepareProjectOpen(f.r, f.p))!;
        f.p.hydrateProjectCanonicalAssetsToAssetStore = async () => { throw Error('cache write failed'); };
        await expect(completeProjectOpenMedia(f.r, opened, () => {}, run => run(), f.p)).resolves.toBeUndefined();
        expect(f.calls).toContain('posters'); expect(f.calls).toContain('rehost');
    });
    it('opens local-ref shell without base64, media revival, frames or canonical pre-read', async () => {
        const f = createProjectOpenFixture(); f.p.isLocalRefProjectPayload = () => true;
        const opened = await prepareProjectOpen(f.r, f.p);
        expect(opened?.shell).toBe(true); expect(opened?.payload.view).toEqual(fixturePayload().view);
        expect(f.calls).toContain('remap'); expect(f.calls).toContain('hints');
        for (const call of ['base64', 'revive', 'canonical', 'localHydrate', 'frame']) expect(f.calls).not.toContain(call);
    });
    it('applies only matching autosave patches before hydration', async () => {
        const f = createProjectOpenFixture();
        f.p.getProjectAutosavePatch = async () => JSON.stringify({ version: 1, baseSnapshotId: 'fixture-base', updatedAt: 2, nodeCount: 1,
            upserts: [{ ...fixturePayload().nodes[0], x: 90 }], deletedIds: ['b'] });
        const opened = await prepareProjectOpen(f.r, f.p); expect(opened?.nodes).toHaveLength(1); expect(opened?.nodes[0].x).toBe(90);
        f.p.getProjectAutosavePatch = async () => 'invalid json';
        expect((await prepareProjectOpen(f.r, f.p))?.nodes).toHaveLength(2);
    });
    it('does not hydrate a stale payload or start another frame after cancellation', async () => {
        const f = createProjectOpenFixture(), pending = deferred<string | null>(); f.p.getProjectPayload = () => pending.promise;
        const run = prepareProjectOpen(f.r, f.p); f.cancel(); pending.resolve(JSON.stringify(fixturePayload()));
        expect(await run).toBeNull(); expect(f.calls).not.toContain('revive');
        const g = createProjectOpenFixture(); g.p.frame = async () => { g.calls.push('frame'); g.cancel(); };
        expect(await prepareProjectOpen(g.r, g.p)).toBeNull(); expect(g.calls.filter(c => c === 'frame')).toHaveLength(1);
    });
    it('preserves missing-storage and missing-project errors and rejects malformed data', async () => {
        const f = createProjectOpenFixture(); f.p.getProjectPayload = async () => null;
        await expect(prepareProjectOpen(f.r, f.p)).rejects.toThrow('项目数据不存在');
        f.p.isProjectFilesystemAvailable = () => false;
        await expect(prepareProjectOpen(f.r, f.p)).rejects.toThrow('资源缓存目录');
        f.p.getProjectPayload = async () => '{'; await expect(prepareProjectOpen(f.r, f.p)).rejects.toThrow();
    });
    it('legacy local mode restores previews before its two frame yields', async () => {
        const f = createProjectOpenFixture();
        f.p.loadProjectAssetManifest = async () => ({ version: 1, projectId: 'fixture', updatedAt: 1, entries: [], canonicalFullByNode: {} });
        f.p.inputImageNodesNeedDisplayResync = () => true; f.p.canvasLightShellPreviewNeedsResync = () => true;
        f.p.containsBase64Media = () => true;
        const opened = await prepareProjectOpen(f.r, f.p); expect(opened?.shell).toBe(false);
        expect(f.calls.indexOf('base64')).toBeLessThan(f.calls.indexOf('revive'));
        expect(f.calls.indexOf('input')).toBeLessThan(f.calls.indexOf('light'));
        expect(f.calls.indexOf('light')).toBeLessThan(f.calls.indexOf('frame'));
        expect(f.calls.filter(c => c === 'frame')).toHaveLength(2); expect(f.calls).not.toContain('canonical');
    });
    it('shell completion keeps user movement, ignores deleted nodes and surfaces best-effort failure only as warning', async () => {
        const f = createProjectOpenFixture(); f.p.isLocalRefProjectPayload = () => true;
        const opened = (await prepareProjectOpen(f.r, f.p))!; let live = [{ ...opened.nodes[0], x: 90 }];
        f.p.reviveProjectNodesMediaAfterOpen = async nodes => nodes.map(node => ({ ...node, content: 'restored' }));
        await completeProjectOpenMedia(f.r, opened, action => { live = typeof action === 'function' ? action(live) : action; }, run => run(), f.p);
        expect(live).toHaveLength(1); expect(live[0]).toMatchObject({ x: 90, content: 'restored' });
        f.p.reviveProjectNodesMediaAfterOpen = async () => { throw new Error('read failed'); };
        await expect(completeProjectOpenMedia(f.r, opened, () => { throw Error('must not publish'); }, run => run(), f.p)).resolves.toBeUndefined();
        expect(f.calls).toContain('warn');
    });
    it('OSS defers display resync, guards a queued transition and orders poster before rehost', async () => {
        const f = createProjectOpenFixture(); f.r.localCacheOpen = false;
        f.p.loadProjectAssetManifest = async () => ({ version: 1, projectId: 'fixture', updatedAt: 1, entries: [], canonicalFullByNode: {} });
        f.p.inputImageNodesNeedDisplayResync = () => true;
        const opened = (await prepareProjectOpen(f.r, f.p))!; expect(f.calls).not.toContain('input');
        const transitions: Array<() => void> = []; let publishes = 0;
        await completeProjectOpenMedia(f.r, opened, () => { publishes++; }, run => transitions.push(run), f.p);
        expect(f.calls).toContain('canonical'); expect(f.calls).toContain('delay:400');
        expect(f.calls.indexOf('posters')).toBeLessThan(f.calls.indexOf('rehost'));
        f.cancel(); transitions.forEach(run => run()); expect(publishes).toBe(0);
    });
    it('stale shell recovery and failed OSS work never publish another document', async () => {
        const f = createProjectOpenFixture(); f.p.isLocalRefProjectPayload = () => true;
        const opened = (await prepareProjectOpen(f.r, f.p))!, late = deferred<CanvasNode[]>();
        f.p.reviveProjectNodesMediaAfterOpen = () => late.promise; let writes = 0;
        const run = completeProjectOpenMedia(f.r, opened, () => { writes++; }, action => action(), f.p);
        f.cancel(); late.resolve(opened.nodes); await run; expect(writes).toBe(0);
    });
});

describe('parseProjectPayloadJson', () => {
    it('parses small payloads without requiring scheduler yield', async () => {
        const { parseProjectPayloadJson } = await import('./prepareProjectOpen');
        const raw = JSON.stringify({ hello: 1, __snapshotId: 's' });
        await expect(parseProjectPayloadJson(raw)).resolves.toEqual({ hello: 1, __snapshotId: 's' });
    });

    it('yields around large JSON parse', async () => {
        const { parseProjectPayloadJson, PROJECT_OPEN_LARGE_JSON_CHARS } = await import('./prepareProjectOpen');
        const { vi } = await import('vitest');
        const yields: string[] = [];
        vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
            yields.push('raf');
            cb(0);
            return 1;
        });
        try {
            const big = '{"n":"' + 'x'.repeat(PROJECT_OPEN_LARGE_JSON_CHARS) + '"}';
            const parsed = (await parseProjectPayloadJson(big)) as { n: string };
            expect(parsed.n.length).toBe(PROJECT_OPEN_LARGE_JSON_CHARS);
            expect(yields.length).toBeGreaterThanOrEqual(2);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('still rejects malformed JSON', async () => {
        const { parseProjectPayloadJson } = await import('./prepareProjectOpen');
        await expect(parseProjectPayloadJson('{')).rejects.toThrow();
    });
});

