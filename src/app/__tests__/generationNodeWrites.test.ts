import { describe, expect, it, vi } from 'vitest';
import { guardGenerationNodeSetter } from '../generation/generationNodeWriteTypes';
import { nodeWriteRuntime, writeNode } from './generationNodeWriteTestRuntime';

describe('generation result write boundary', () => {
    it('merges adjacent terminal patches and preserves world geometry, model and 4K settings', () => {
        const s = nodeWriteRuntime();
        s.controller.update('source', { isGenerating: false, content: 'https://example.test/full.png', settings: { progress: 90 } }, () => true);
        s.controller.update('source', { isGenerating: false, settings: { progress: 100, error: null } }, () => true);
        expect(s.runtime.setNodes).not.toHaveBeenCalled(); expect(s.frames.size).toBe(1);
        s.frame();
        expect(s.state.nodes[0]).toMatchObject({ content: 'https://example.test/full.png', x: 10, y: 20, width: 240,
            settings: { model: 'test', resolution: '4K', progress: 100, error: null }, isGenerating: false });
        expect(s.runtime.setNodes).toHaveBeenCalledOnce();
    });
    it.each([false, true])('keeps the per-frame terminal batch limit (interacting=%s)', (interacting) => {
        const s = nodeWriteRuntime(); s.state.interacting = interacting;
        s.state.nodes = Array.from({ length: 5 }, (_, i) => writeNode(String(i)));
        s.state.nodes.forEach((node) => s.controller.update(node.id, { isGenerating: false, content: node.id }, () => true));
        s.frame();
        expect(s.state.nodes.filter((node) => node.content !== undefined)).toHaveLength(interacting ? 1 : 2);
        while (s.frames.size) s.frame();
        expect(s.state.nodes.every((node) => node.isGenerating === false)).toBe(true);
    });
    it.each(['before-frame', 'before-react'])('ignores an expired document %s without applying stale media', (phase) => {
        const s = nodeWriteRuntime(); let current = true; s.state.delayedReact = true;
        s.controller.update('source', { isGenerating: false, content: 'old' }, () => current);
        if (phase === 'before-frame') current = false;
        s.frame(); current = false; s.commit();
        expect(s.state.nodes[0].content).toBeUndefined();
    });
    it('a new generation invalidates a terminal patch already handed to React and does not clear its visual', () => {
        const s = nodeWriteRuntime(); s.state.delayedReact = true;
        s.controller.update('source', { isGenerating: false, content: 'old' }, () => true);
        s.frame(); s.controller.update('source', { isGenerating: true, prompt: 'new' }, () => true);
        s.commit(); expect(s.state.nodes[0].content).toBeUndefined();
        expect(vi.mocked(s.runtime.visual).mock.calls.at(-1)).toEqual(['source', true]);
    });
    it('late old-attempt callbacks cannot alter the source, preview or direct preview-creation writes', () => {
        const s = nodeWriteRuntime(); let epoch = 1; const first = epoch;
        const scope = s.controller.captureSource('source', () => epoch === first);
        const direct = guardGenerationNodeSetter(s.runtime.setNodes, scope);
        epoch++;
        s.controller.update('source', { isGenerating: false, content: 'old' }, scope);
        s.controller.update('preview', { content: 'old preview' }, scope);
        direct((nodes) => [...nodes, writeNode('stale-created-preview')]);
        s.frame(); expect(s.runtime.setNodes).not.toHaveBeenCalled(); expect(s.runtime.visual).not.toHaveBeenCalled();
    });
    it('guards direct React writes again when React evaluates them, including source deletion in the same batch', () => {
        const s = nodeWriteRuntime(); s.state.delayedReact = true;
        const scope = s.controller.captureSource('source', () => true);
        const write = guardGenerationNodeSetter(s.runtime.setNodes, scope);
        const action = vi.fn((nodes) => [...nodes, writeNode('output')]); write(action);
        s.state.nodes = s.state.nodes.filter((node) => node.id !== 'source');
        s.commit(); expect(action).not.toHaveBeenCalled(); expect(s.state.nodes.map((node) => node.id)).toEqual(['preview']);
    });
    it('does not revive old source/preview callbacks after observed deletion and same-ID recreation', () => {
        const s = nodeWriteRuntime(), scope = s.controller.captureSource('source', () => true);
        s.controller.update('preview', { isGenerating: false, content: 'old preview' }, scope);
        s.state.nodes = [writeNode('preview')]; s.controller.observeNodes(s.state.nodes);
        s.state.nodes.push(writeNode('source')); s.controller.observeNodes(s.state.nodes);
        s.frame(); expect(s.state.nodes[0].content).toBeUndefined();
        s.controller.update('preview', { content: 'late old' }, scope); expect(s.state.nodes[0].content).toBeUndefined();
    });
    it('allows newly created annotation sources that are not yet committed, without treating normal updates as removal', () => {
        const s = nodeWriteRuntime(), scope = s.controller.captureSource('new', () => true);
        const write = guardGenerationNodeSetter(s.runtime.setNodes, scope);
        write((nodes) => [...nodes, writeNode('new')]); s.controller.observeNodes(s.state.nodes);
        s.controller.update('new', { isGenerating: true, prompt: 'created' }, scope);
        s.controller.update('new', { isGenerating: false, content: 'https://example.test/new.png' }, scope); s.frame();
        expect(s.state.nodes.find((node) => node.id === 'new')?.content).toContain('new.png');
    });
    it('invalidates removed target patches that were already extracted for a React commit', () => {
        const s = nodeWriteRuntime(); s.state.delayedReact = true;
        s.controller.update('preview', { isGenerating: false, content: 'old' }, () => true); s.frame();
        s.state.nodes = [writeNode('source')]; s.controller.observeNodes(s.state.nodes);
        s.state.nodes.push(writeNode('preview')); s.controller.observeNodes(s.state.nodes); s.commit();
        expect(s.state.nodes[1].content).toBeUndefined();
    });
    it('keeps progress-only traffic out of React, including legacy spread settings', () => {
        const s = nodeWriteRuntime(); vi.mocked(s.runtime.progressActive).mockReturnValue(true);
        s.controller.update('source', { settings: { ...s.state.nodes[0].settings, progress: 50 } }, () => true);
        expect(s.runtime.progress).toHaveBeenCalledWith('source', 50);
        expect(s.runtime.setNodes).not.toHaveBeenCalled();
    });
    it('retains orphan-progress suppression and delayed interaction updates', () => {
        const s = nodeWriteRuntime(); s.state.interacting = true;
        vi.mocked(s.runtime.orphaned).mockReturnValue(true);
        s.controller.update('source', { isGenerating: true }, () => true);
        expect(s.runtime.visual).not.toHaveBeenCalled();
        s.controller.update('source', { prompt: 'updated' }, () => true);
        expect(s.deferred).toHaveLength(1); expect(s.runtime.setNodes).not.toHaveBeenCalled();
        s.deferred[0](); expect(s.state.nodes[0].prompt).toBe('updated');
    });
    it('skips expired interaction callbacks and delayed setters', () => {
        const s = nodeWriteRuntime(); s.state.interacting = true; let current = true;
        s.controller.update('source', { prompt: 'stale' }, () => current);
        current = false; s.deferred[0](); expect(s.runtime.setNodes).not.toHaveBeenCalled();
    });
    it('coalesces idle running patches into one setNodes when transition is deferred', () => {
        const s = nodeWriteRuntime();
        const queued: Array<() => void> = [];
        s.runtime.transition = (callback) => { queued.push(callback); };
        s.state.nodes = [writeNode('a'), writeNode('b')];
        s.controller.observeNodes(s.state.nodes);
        s.controller.update('a', { prompt: 'one' }, () => true);
        s.controller.update('b', { prompt: 'two' }, () => true);
        s.controller.update('a', { prompt: 'one-b', settings: { seed: 7 } }, () => true);
        expect(s.runtime.setNodes).not.toHaveBeenCalled();
        queued.forEach((callback) => callback());
        expect(s.runtime.setNodes).toHaveBeenCalledOnce();
        expect(s.state.nodes[0].prompt).toBe('one-b');
        expect(s.state.nodes[0].settings?.seed).toBe(7);
        expect(s.state.nodes[1].prompt).toBe('two');
    });
    it('preserves node/array identities on no-op patches and tolerates a stale cached index', () => {
        const s = nodeWriteRuntime(), before = s.state.nodes;
        s.runtime.getIndex = () => 99;
        s.controller.update('source', { settings: { ...s.state.nodes[0].settings } }, () => true);
        expect(s.state.nodes).toBe(before);
        s.controller.update('preview', { prompt: 'right target' }, () => true);
        expect(s.state.nodes[0]).toBe(before[0]); expect(s.state.nodes[1].prompt).toBe('right target');
    });
    it('cancel and unmount discard terminal work even if its scheduled callback cannot be cancelled', () => {
        const s = nodeWriteRuntime();
        s.controller.update('source', { isGenerating: false, content: 'cancelled' }, () => true);
        s.controller.cancel('source'); s.frame(); expect(s.runtime.setNodes).not.toHaveBeenCalled();
        s.controller.update('source', { isGenerating: false, content: 'unmounted' }, () => true);
        s.controller.dispose(); s.controller.activate(); s.frame(); expect(s.runtime.setNodes).not.toHaveBeenCalled();
    });
    it('routes a parked node write away from the live canvas', () => {
        const s = nodeWriteRuntime();
        const backgroundWrite = vi.fn();
        s.runtime.backgroundWrite = backgroundWrite;
        s.runtime.parked = () => true;
        let projectId = 'original';
        s.runtime.projectId = () => projectId;
        const writes = s.controller.bind(() => true, 'source');
        projectId = 'foreground';
        writes.updateNode('source', { isGenerating: false, content: 'https://cdn.example/done.png' });
        expect(backgroundWrite).toHaveBeenCalledWith('original', 'source', { isGenerating: false, content: 'https://cdn.example/done.png' }, undefined);
        expect(s.runtime.setNodes).not.toHaveBeenCalled();
    });
});
