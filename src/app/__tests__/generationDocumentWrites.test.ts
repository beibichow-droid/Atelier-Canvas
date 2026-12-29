import { describe, expect, it } from 'vitest';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { guardGenerationNodeSetter } from '../generation/generationNodeWriteTypes';
import { nodeWriteRuntime, writeNode } from './generationNodeWriteTestRuntime';

describe('document session with generation result writes', () => {
    it('keeps a normal commit writable, then blocks source and preview writes after switching projects', () => {
        const document = createGenerationDocumentSession();
        document.commit('a', false);
        const s = nodeWriteRuntime();
        const lease = document.lease();
        const old = s.controller.captureSource('source', lease.isCurrent);
        document.commit('a', false);
        s.controller.update('source', { prompt: 'same document' }, old);
        expect(s.state.nodes[0].prompt).toBe('same document');
        s.controller.update('preview', { isGenerating: false, content: 'old result' }, old);
        document.commit('b', false);
        s.state.nodes = [writeNode('source'), writeNode('preview')];
        s.controller.observeNodes(s.state.nodes);
        s.frame();
        guardGenerationNodeSetter(s.runtime.setNodes, old)((nodes) => [...nodes, writeNode('late')]);
        expect(s.state.nodes.map((node) => node.id)).toEqual(['source', 'preview']);
        expect(s.state.nodes[1].content).toBeUndefined();
        const current = s.controller.captureSource('source', document.lease().isCurrent);
        s.controller.update('preview', { isGenerating: false, content: 'new result' }, current);
        s.frame();
        expect(s.state.nodes[1].content).toBe('new result');
    });

    it.each(['reload', 'unmount'])('invalidates released React setters across %s, even with the same project ID', (kind) => {
        const document = createGenerationDocumentSession();
        document.commit('a', false);
        const s = nodeWriteRuntime();
        s.state.delayedReact = true;
        const scope = s.controller.captureSource('source', document.lease().isCurrent);
        s.controller.update('source', { isGenerating: false, content: 'old' }, scope);
        s.frame();
        if (kind === 'reload') {
            document.commit('a', true);
            document.commit('a', false);
        } else {
            document.dispose();
            document.activate();
        }
        s.commit();
        expect(s.state.nodes[0].content).toBeUndefined();
    });
});
