import { describe, expect, it } from 'vitest';
import { applyNodePatches, applyNodeSettings } from '../nodePatchPlan';
import { collectDeletedNodePolls, selectDeletedNodesForCleanup } from '../nodeDeletionPlan';
import { commandFixture, historyItem, node } from './commandFixture';

describe('node patch plan and scheduling', () => {
    it('keeps document identity for equal settings while preserving undefined ownership', () => {
        const previous = [node('a', { settings: { prompt: 'x', progress: 20 } })];
        expect(applyNodeSettings(previous, 'a', { prompt: 'x' })).toBe(previous);
        const next = applyNodeSettings(previous, 'a', { missing: undefined });
        expect(next).not.toBe(previous);
        expect(Object.hasOwn(next[0].settings!, 'missing')).toBe(true);
        expect(applyNodeSettings(next, 'a', { missing: undefined })).toBe(next);
    });
    it('merges settings, deletes explicit undefined and preserves untouched identity', () => {
        const previous = [node('a', { settings: { prompt: 'old', progress: 1 } }), node('b')];
        const next = applyNodePatches(previous, [
            { nodeId: 'a', updates: { settings: { prompt: undefined, foo: 1 } } },
            { nodeId: 'a', updates: { content: 'done', settings: { bar: 2 } } },
        ], new Set());
        expect(next[0]).toMatchObject({ content: 'done', settings: { progress: 1, foo: 1, bar: 2 } });
        expect(Object.prototype.hasOwnProperty.call(next[0].settings!, 'prompt')).toBe(false);
        expect(next[1]).toBe(previous[1]); expect(previous[0].settings?.prompt).toBe('old');
    });
    it('agent expansion reorders without corrupting subsequent indices', () => {
        const nodes = [node('a', { type: 'custom-agent', settings: { isCollapsed: true } }), node('b'), node('c')];
        const next = applyNodePatches(nodes, [
            { nodeId: 'a', updates: { settings: { isCollapsed: false } } },
            { nodeId: 'b', updates: { prompt: 'b' } }, { nodeId: 'a', updates: { prompt: 'a' } },
        ], new Set());
        expect(next.map(n => n.id)).toEqual(['b', 'c', 'a']); expect(next[0].prompt).toBe('b'); expect(next[2].prompt).toBe('a');
    });
    it('runtime progress is visual only; legacy ownerless progress still updates', () => {
        const nodes = [node('a')], patch = [{ nodeId: 'a', updates: { settings: { progress: 45 } } }];
        expect(applyNodePatches(nodes, patch, new Set(['a']))).toBe(nodes);
        expect(applyNodePatches(nodes, patch, new Set())[0].settings?.progress).toBe(45);
        expect(applyNodePatches(nodes, [{ nodeId: 'missing', updates: { prompt: 'x' } }], new Set())).toBe(nodes);
    });
    it('settings-only compatibility keeps explicit undefined', () => {
        const previous = [node('a', { settings: { prompt: 'x' } })];
        expect(Object.prototype.hasOwnProperty.call(applyNodeSettings(previous, 'a', { prompt: undefined })[0].settings!, 'prompt')).toBe(true);
        expect(applyNodeSettings(previous, 'absent', {})).toBe(previous);
    });
    it('100 queued updates have one setNodes and preserve concurrent other-node completion', () => {
        const f = commandFixture();
        for (let i = 0; i < 100; i++) f.queue.updateNode('a', { content: String(i) });
        f.nodesRef.current[1] = { ...f.nodesRef.current[1], content: 'concurrent completion' };
        expect(f.callbacks.size).toBe(1); expect(f.writes).toBe(0);
        f.frame(); expect(f.writes).toBe(1);
        expect(f.nodesRef.current.map(n => n.content)).toEqual(['99', 'concurrent completion', '']);
    });
    it('interactive updates drain older writes in order, including settings endpoint', () => {
        const f = commandFixture();
        f.queue.updateNode('a', { content: 'old', prompt: undefined });
        f.queue.updateNode('a', { prompt: 'new' });
        f.queue.updateNode('a', { content: 'later', settings: { prompt: 'old' } });
        f.queue.updateNodeSettings('a', { prompt: 'new' });
        f.frame(); expect(f.nodesRef.current[0]).toMatchObject({ prompt: 'new', settings: { prompt: 'new' } });
        expect(f.callbacks.size).toBe(0);
    });
    it.each(['replace', 'dispose'] as const)('drops queued and already submitted patches on %s', kind => {
        const f = commandFixture(); f.defer();
        f.queue.updateNode('a', { content: 'old project' }); f.frame();
        f.queue.updateNode('b', { content: 'pending' });
        if (kind === 'replace') f.ports.document.replace('new', false); else f.dispose();
        f.commit(); f.frame();
        expect(f.nodesRef.current.map(n => n.content)).toEqual(['', '', '']);
        expect(f.callbacks.size).toBe(0);
    });
    it('loading rejects commands and visual side effects', () => {
        const f = commandFixture(); f.ports.document.replace('p', true);
        f.queue.updateNode('a', { isGenerating: true, settings: { progress: 20 } });
        expect(f.visual).toEqual([]); expect(f.writes).toBe(0); expect(f.commands.deleteNodes(['a'])).toBe(false);
    });
    it('completion removes generating visual and progress updates runtime', () => {
        const f = commandFixture(); f.owned.add('a');
        const previous = f.nodesRef.current;
        f.queue.updateNode('a', { isGenerating: true, settings: { progress: 20 } });
        f.queue.updateNode('a', { isGenerating: false }); f.frame();
        expect(f.visual).toEqual([['a', true], ['a', false]]); expect(f.progress).toEqual([['a', 20]]);
        expect(f.nodesRef.current).toBe(previous);
    });
});

describe('node deletion transaction', () => {
    it('deletes in a deferred React event, cleans links/selection and runs effects once under replay', () => {
        const f = commandFixture(); f.defer();
        f.ports.setNodes(previous => previous.map(n => n.id === 'b' ? { ...n, content: 'done' } : n));
        expect(f.commands.deleteNodes([' a ', 'a', ''])).toBe(true);
        expect(f.nodesRef.current.map(n => n.id)).toEqual(['b', 'c']);
        expect(f.nodesRef.current[0].content).toBe('done');
        expect(f.connections.current.map(c => c.id)).toEqual(['bc']);
        expect(f.selection.current).toBe(null); expect([...f.selections.current]).toEqual(['b']);
        expect(f.cancelled).toEqual(['a']); expect(f.cleanups).toHaveLength(1);
    });
    it('multi-delete clears only affected links and does not cancel shared task pollers', () => {
        const f = commandFixture();
        f.historyRef.current = [historyItem('own', 'a', 'owned'), historyItem('shared', 'b', 'shared'), historyItem('live', 'c', 'shared')];
        expect(f.commands.deleteNodes(['a', 'b'])).toBe(true);
        expect(f.connections.current).toEqual([]);
        expect(f.polls).toEqual([{ nodeId: 'a' }, { nodeId: 'b' }, { taskId: 'own', nodeId: 'a' }]);
    });
    it('protects same task id even if another live entry has completed', () => {
        const h = [historyItem('same', 'a'), { ...historyItem('same', 'b'), status: 'completed' as const }];
        expect(collectDeletedNodePolls(h, [node('b')], new Set(['a']))).toEqual([]);
    });
    it('missing ids and repeated deletion have no duplicate IO', () => {
        const f = commandFixture(); expect(f.commands.deleteNodes(['missing'])).toBe(false);
        f.commands.deleteNode('a'); expect(f.commands.deleteNodes(['a'])).toBe(false);
        expect(f.cleanups).toHaveLength(1); expect(f.cancelled).toEqual(['a']);
    });
    it('deletion cancels queued old patches so undo cannot resurrect an obsolete result', () => {
        const f = commandFixture(); f.queue.updateNode('a', { content: 'obsolete result' });
        f.commands.deleteNode('a'); f.nodesRef.current = [node('a'), ...f.nodesRef.current]; f.frame();
        expect(f.nodesRef.current[0].content).toBe('');
        f.queue.updateNode('a', { content: 'fresh' }); f.frame(); expect(f.nodesRef.current[0].content).toBe('fresh');
    });
    it('cleanup uses latest surviving owners and skips restored nodes / replaced documents', () => {
        const f = commandFixture(); f.commands.deleteNode('a');
        f.nodesRef.current = [...f.nodesRef.current, node('new', { content: 'blob:shared' })];
        expect(f.cleanups[0].current()).toBe(f.nodesRef.current);
        expect(selectDeletedNodesForCleanup([node('a')], [node('a')])).toEqual([]);
        f.ports.document.replace('next', false); expect(f.cleanups[0].current()).toBe(null);
    });
    it('history persistence reads latest data and cleanup continues after a cancelling listener fails', () => {
        const f = commandFixture();
        f.ports.io.preserveHistory = (_d, _a, history) => [...history, historyItem('retained', 'a')];
        f.ports.io.cancelPolling = () => { throw new Error('listener failed'); };
        f.commands.deleteNode('a'); f.historyRef.current = [...f.historyRef.current, historyItem('new', 'b')];
        expect(f.saves[0]().map(h => h.id)).toEqual(['retained', 'new']);
        expect(f.cleanups).toHaveLength(1); expect(f.errors).toContain('取消节点轮询失败');
    });
});
