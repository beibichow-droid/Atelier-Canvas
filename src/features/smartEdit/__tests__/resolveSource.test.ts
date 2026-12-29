import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { isSmartEditSourceNode, resolveSmartEditSource } from '../resolveSource';

function node(partial: Partial<CanvasNode> & Pick<CanvasNode, 'id' | 'type'>): CanvasNode {
    return {
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        content: '',
        ...partial,
    } as CanvasNode;
}

describe('smart edit source', () => {
    it('requires a single selected image', () => {
        const image = node({ id: 'img-1', type: 'input-image', content: 'https://cdn.example/a.png', nodeName: '仓鼠' });
        expect(resolveSmartEditSource({ nodes: [image], selectedIds: [] }).ok).toBe(false);
        expect(resolveSmartEditSource({ nodes: [image], selectedIds: ['img-1', 'img-2'] }).ok).toBe(false);
        expect(isSmartEditSourceNode(node({ id: 'v1', type: 'gen-video' }))).toBe(false);
    });

    it('opens from a selected input image', () => {
        const image = node({ id: 'img-1', type: 'input-image', content: 'https://cdn.example/a.png', nodeName: '仓鼠' });
        const resolved = resolveSmartEditSource({ nodes: [image], selectedIds: ['img-1'] });
        expect(resolved.ok).toBe(true);
        if (resolved.ok) {
            expect(resolved.source.imageUrl).toBe('https://cdn.example/a.png');
            expect(resolved.source.title).toBe('仓鼠');
        }
    });
});
