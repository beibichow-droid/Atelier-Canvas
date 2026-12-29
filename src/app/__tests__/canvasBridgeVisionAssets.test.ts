import { describe, expect, it } from 'vitest';
import { resolveCanvasBridgeVisionAssets } from '../canvasAgent/canvasBridgeVisionAssets';
import type { CanvasNode } from '../../types';

const node = (id: string, type = 'input-image', content = 'https://example.test/image.png'): CanvasNode =>
    ({ id, type, content, nodeName: id, x: 0, y: 0, width: 100, height: 100 });
describe('canvas bridge vision assets', () => {
    it('preserves order, trims and deduplicates IDs and limits one turn to four candidates', () => {
        const nodes = ['a', 'b', 'c', 'd', 'e'].map((id) => node(id));
        const result = resolveCanvasBridgeVisionAssets([' a ', 'a', '', 'b', 'c', 'd', 'e'], nodes);
        expect(result.assets.map((asset) => asset.nodeId)).toEqual(['a', 'b', 'c', 'd']);
        expect(result.unavailableNodeIds).toEqual([]);
    });
    it('reports missing, unsupported and empty nodes without fetching or modifying media', () => {
        const nodes = [node('text', 'text-node'), node('empty', 'preview', ''), node('ready', 'gen-image')];
        const before = JSON.stringify(nodes);
        const result = resolveCanvasBridgeVisionAssets(['missing', 'text', 'empty', 'ready'], nodes);
        expect(result.unavailableNodeIds).toEqual(['missing', 'text', 'empty']);
        expect(result.assets).toEqual([expect.objectContaining({ nodeId: 'ready', nodeName: 'ready', url: 'https://example.test/image.png' })]);
        expect(JSON.stringify(nodes)).toBe(before);
    });
});
