import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { mergeLiveCanvasNode, sameCanvasMediaIdentity } from '../mergeLiveCanvasNode';

const node = (patch: Partial<CanvasNode> = {}): CanvasNode => ({
    id: 'n1', type: 'input-image', x: 10, y: 20, width: 300, height: 200, content: 'thumb', prompt: '原词',
    nodeName: '历史', settings: { mediaType: 'image', marker: 'a' }, ...patch,
});

describe('mergeLiveCanvasNode', () => {
    it('applies untouched media and keeps live layout, name and prompt', () => {
        const original = node();
        const live = node({ x: 90, width: 500, nodeName: '新名', prompt: '我改过了' });
        expect(mergeLiveCanvasNode(original, node({ content: 'display', settings: { mediaType: 'image', marker: 'a', preview: true } }), live)).toMatchObject({
            content: 'display', prompt: '我改过了', nodeName: '新名', x: 90, width: 500,
            settings: { mediaType: 'image', marker: 'a', preview: true },
        });
    });
    it('vetoes the whole node after the user replaces media identity', () => {
        const original = node(), live = node({ content: 'user-media' });
        expect(sameCanvasMediaIdentity(live, original)).toBe(false);
        expect(mergeLiveCanvasNode(original, node({ content: 'display', thumbnailUrl: 'cover' }), live)).toBe(live);
    });
    it('returns the live reference when nothing applyable changed', () => {
        const original = node(), live = node({ x: 8 });
        expect(mergeLiveCanvasNode(original, node(), live)).toBe(live);
    });
});
