import { describe, expect, it } from 'vitest';
import { analysis, createFocusFixture, deferred, initialNodes } from './focusEditFixture';
import type { FocusEditAnalysis } from '../../../types/focusEdit';

describe('focus edit transaction boundary', () => {
    it('publishes prompt/cache/connection while preserving unrelated fields', async () => {
        const f = createFocusFixture(); f.actions.toggle('target'); await f.actions.pointPick('source', .2, .3);
        expect(f.target().prompt).toContain('magic_item:'); expect(f.target().prompt).toContain('原提示词');
        expect(f.target().settings).toMatchObject({ custom: true, focusEditThumbCache: { mark: 'thumb' } });
        expect(f.edges).toEqual([{ id: 'edge', from: 'source', to: 'target' }]);
        expect(f.session.getSnapshot().analyzingId).toBeNull(); expect(f.opened).toEqual([['target', 'selection']]);
    });
    it.each(['resolve', 'recognize', 'crop'] as const)('dismiss invalidates pending %s', async phase => {
        const f = createFocusFixture(), gate = deferred<never>();
        if (phase === 'resolve') f.ports.io.resolveImage = () => gate.promise;
        if (phase === 'recognize') f.ports.io.recognize = () => gate.promise;
        if (phase === 'crop') f.ports.io.crop = () => gate.promise;
        f.actions.toggle('target'); const pending = f.actions.pointPick('source', 0, 0);
        await Promise.resolve(); await Promise.resolve(); f.actions.dismiss();
        gate.resolve((phase === 'recognize' ? analysis() : 'image') as never); await pending;
        expect(f.target().prompt).toBe('原提示词'); expect(f.edges).toEqual([]); expect(f.opened).toEqual([]);
        expect(f.session.getSnapshot().analyses).toEqual({});
    });
    it('late failure/finally cannot clear a newer recognition or show stale errors', async () => {
        const f = createFocusFixture(), old = deferred<FocusEditAnalysis>(), fresh = deferred<FocusEditAnalysis>();
        f.actions.toggle('target'); f.ports.io.recognize = () => old.promise;
        const first = f.actions.pointPick('source', 0, 0); await Promise.resolve();
        f.actions.cancelPending(); f.ports.io.recognize = () => fresh.promise;
        const second = f.actions.pointPick('source', 0, 0); await Promise.resolve();
        old.reject(new Error('旧错误')); await first;
        expect(f.errors).toEqual([]); expect(f.session.getSnapshot().analyzingId).toBe('source');
        fresh.resolve(analysis('new')); await second;
        expect(f.target().prompt).toContain('new'); expect(f.target().prompt).not.toContain('旧错误');
    });
    it.each(['switch', 'replace', 'inactive'] as const)('%s blocks old result and queued writes', async mode => {
        const f = createFocusFixture(); f.actions.toggle('target'); f.queue();
        await f.actions.pointPick('source', 0, 0);
        if (mode === 'switch') f.actions.toggle('other');
        if (mode === 'replace') { f.ports.document.replace('project', false); f.ports.nodes = initialNodes(); }
        if (mode === 'inactive') f.ports.active = false;
        f.flush(); expect(f.target().prompt).toBe('原提示词'); expect(f.edges).toEqual([]);
    });
    it('uses the latest target document when merging queued prompt updates', async () => {
        const f = createFocusFixture(); f.actions.toggle('target'); f.queue();
        await f.actions.pointPick('source', 0, 0);
        f.ports.nodes = f.ports.nodes.map(node => node.id === 'target' ? { ...node, prompt: '用户并发编辑' } : node);
        f.flush(); expect(f.target().prompt).toContain('用户并发编辑'); expect(f.target().prompt).toContain('magic_item:');
    });
    it.each(['image', 'deleted', 'targetDeleted'] as const)('%s invalidates an in-flight source/target', async change => {
        const f = createFocusFixture(), gate = deferred<FocusEditAnalysis>(); f.ports.io.recognize = () => gate.promise;
        f.actions.toggle('target'); const pending = f.actions.pointPick('source', 0, 0); await Promise.resolve();
        f.ports.nodes = change === 'image' ? f.ports.nodes.map(node => node.id === 'source' ? { ...node, content: 'different' } : node)
            : f.ports.nodes.filter(node => node.id !== (change === 'deleted' ? 'source' : 'target'));
        gate.resolve(analysis()); await pending;
        expect(f.edges).toEqual([]); expect(f.session.getSnapshot().analyses).toEqual({});
    });
    it('allows source movement without invalidating recognition', async () => {
        const f = createFocusFixture(), gate = deferred<FocusEditAnalysis>(); f.ports.io.recognize = () => gate.promise;
        f.actions.toggle('target'); const pending = f.actions.pointPick('source', 0, 0); await Promise.resolve();
        f.ports.nodes = f.ports.nodes.map(node => node.id === 'source' ? { ...node, x: 300, nodeName: '移动' } : node);
        gate.resolve(analysis()); await pending; expect(f.target().prompt).toContain('magic_item:');
    });
    it('keeps only the newest level result when crop completion order reverses', async () => {
        const f = createFocusFixture(); f.actions.toggle('target'); await f.actions.pointPick('source', 0, 0);
        const old = deferred<string>(), fresh = deferred<string>(); let calls = 0;
        f.ports.io.crop = () => ++calls === 1 ? old.promise : fresh.promise;
        const first = f.actions.changeLevel('source', 'mark', 'part'); await Promise.resolve();
        const second = f.actions.changeLevel('source', 'mark', 'overall'); await Promise.resolve();
        fresh.resolve('overall-thumb'); await second; old.resolve('part-thumb'); await first;
        expect(f.session.find('source', 'mark')?.activeLevel).toBe('overall');
        expect(f.target().settings?.focusEditThumbCache).toEqual({ mark: 'overall-thumb' });
        expect(f.target().prompt).toContain('overall'); expect(f.edges).toHaveLength(1);
        expect(f.opened).toEqual([['target', 'selection'], ['target', 'refresh']]);
    });
    it('removal prevents an awaiting level change from resurrecting a mark', async () => {
        const f = createFocusFixture(); f.actions.toggle('target'); await f.actions.pointPick('source', 0, 0);
        const gate = deferred<string>(); f.ports.io.crop = () => gate.promise;
        const pending = f.actions.changeLevel('source', 'mark', 'part'); await Promise.resolve();
        f.actions.remove('source', 'mark'); gate.resolve('late'); await pending;
        expect(f.session.find('source', 'mark')).toBeUndefined(); expect(f.target().prompt).not.toContain('magic_item:');
        expect(f.target().settings?.focusEditThumbCache).toEqual({});
    });
    it('handles current errors, empty media, and crop fallback without leaving busy state', async () => {
        const f = createFocusFixture(); f.actions.toggle('target');
        f.ports.io.resolveImage = async () => null; await f.actions.pointPick('source', 0, 0);
        expect(f.errors).toHaveLength(1); expect(f.session.getSnapshot().analyzingId).toBeNull();
        f.ports.io.resolveImage = async () => { throw new Error('当前错误'); }; await f.actions.pointPick('source', 0, 0);
        expect(f.errors[1]).toBe('当前错误');
        f.ports.io.resolveImage = async () => 'fallback'; f.ports.io.crop = async () => { throw new Error('crop'); };
        await f.actions.pointPick('source', 0, 0); expect(f.target().settings?.focusEditThumbCache).toEqual({ mark: 'fallback' });
    });
    it('rejects duplicate recognition and loading/unmounted commands', async () => {
        const f = createFocusFixture(), gate = deferred<FocusEditAnalysis>(); f.ports.io.recognize = () => gate.promise;
        f.actions.toggle('target'); const pending = f.actions.pointPick('source', 0, 0); await Promise.resolve();
        await f.actions.pointPick('source', 0, 0); expect(f.errors).toEqual(['正在分析中，请稍候']);
        f.ports.active = false; gate.resolve(analysis()); await pending; expect(f.edges).toEqual([]);
        f.actions.dismiss(); f.actions.toggle('target'); expect(f.session.getSnapshot().targetId).toBeNull();
        f.ports.active = true; f.ports.document.replace('project', true); f.actions.toggle('target');
        expect(f.session.getSnapshot().targetId).toBeNull();
    });
    it('explicit prompt opening is scoped to the active target', () => {
        const f = createFocusFixture(); f.actions.toggle('target');
        f.actions.openTargetPrompt('other'); f.actions.openTargetPrompt('target');
        expect(f.opened).toEqual([['target', 'explicit']]);
    });
    it('exiting the tool does not undo an already requested mark deletion', async () => {
        const f = createFocusFixture(); f.actions.toggle('target'); await f.actions.pointPick('source', 0, 0);
        f.queue(); f.actions.remove('source', 'mark'); f.actions.dismiss(); f.flush();
        expect(f.target().prompt).not.toContain('magic_item:');
        expect(f.target().settings?.focusEditThumbCache).toEqual({});
    });
});
