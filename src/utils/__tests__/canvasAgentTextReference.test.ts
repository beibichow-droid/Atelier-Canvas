import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import type { CanvasAgentMutationRuntime } from '../../app/canvasAgent/canvasAgentActionRuntime';
import { executeCanvasAgentConnectMultiRefs, executeCanvasAgentConnectNodes } from '../../app/canvasAgent/canvasAgentConnectionActions';
import { collectReferenceUrlsFromSourceNode } from '../resolveNodeReferenceUrl';
import { migrateCanvasNodesOnProjectOpen } from '../editImageHistoryLocalCache';

const node = (id: string, type: CanvasNode['type'], content = ''): CanvasNode =>
    ({ id, type, content, x: 0, y: 0, width: 250, height: 250, settings: {} });
const image = 'https://cdn.example.com/chair.png';
const text = '产品口袋位置、轮廓、分隔线与缝制完全按照产品实拍。';

describe('MCP text references', () => {
    it('never resolves text content or its own analysis images as downstream media', () => {
        const source = node('text', 'text-node', text);
        source.settings = { referenceImages: [image] };
        expect(collectReferenceUrlsFromSourceNode(source)).toEqual([]);
        expect(collectReferenceUrlsFromSourceNode({ ...source, content: 'content_ref:text-result' })).toEqual([]);
    });

    it.each(['gen-image', 'gen-video'] as const)('%s keeps text connections without extra image slots', (type) => {
        for (const batch of [false, true]) {
            let nodes = [node('text', 'text-node', text), node('ref', 'input-image', image), node('target', type)];
            let connections: Connection[] = [];
            const runtime: CanvasAgentMutationRuntime = {
                getNodes: () => nodes,
                getConnections: () => connections,
                commitNodes: update => (nodes = update(nodes)),
                commitConnections: update => (connections = update(connections)),
                resolveNode: id => nodes.find(n => n.id === id),
                generateId: () => `edge-${connections.length}`,
            };
            if (batch) {
                executeCanvasAgentConnectMultiRefs({ fromNodes: ['text'], to: 'target' }, runtime);
                expect(nodes[2].settings?.referenceImages).toEqual([]);
                executeCanvasAgentConnectMultiRefs({ fromNodes: ['text', 'ref'], to: 'target' }, runtime);
            } else {
                executeCanvasAgentConnectNodes({ from: 'text', to: 'target' }, runtime);
                executeCanvasAgentConnectNodes({ from: 'ref', to: 'target' }, runtime);
            }
            expect(connections.map(c => c.from)).toEqual(['text', 'ref']);
            expect(nodes).toHaveLength(3);
            expect(nodes[0].content).toBe(text);
            expect(nodes[2].settings?.referenceImages).toEqual([image]);
            expect(nodes[2].settings?.inputImageOrder).toEqual([image]);
        }
    });
});

describe('saved MCP text reference repair', () => {
    it('removes mirrored text from image references and order without changing text or real references', () => {
        const source = node('text', 'text-node', text);
        const target = node('target', 'gen-image');
        const refs = [image, text, 'local-asset://chair-detail'];
        target.settings = { referenceImages: refs, inputImageOrder: [...refs].reverse(), model: 'test-model' };
        const repaired = migrateCanvasNodesOnProjectOpen([source, target]);
        expect(repaired[0]).toBe(source);
        expect(repaired[1].settings).toEqual({
            referenceImages: [image, 'local-asset://chair-detail'],
            inputImageOrder: ['local-asset://chair-detail', image],
            model: 'test-model',
        });
        expect(target.settings.referenceImages).toBe(refs);
        expect(migrateCanvasNodesOnProjectOpen(repaired)).toBe(repaired);
    });

    it('preserves actual media URLs even if a text node contains the same URL', () => {
        const source = node('text', 'text-node', image);
        const target = node('target', 'gen-video');
        target.settings = { referenceImages: [image], inputImageOrder: [image] };
        const nodes = [source, target];
        expect(migrateCanvasNodesOnProjectOpen(nodes)).toBe(nodes);
    });
});
