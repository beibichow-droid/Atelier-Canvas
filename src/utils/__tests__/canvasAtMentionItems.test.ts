import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { collectCanvasAtMentionItems } from '../canvasAtMentionItems';

vi.mock('../genNodeOutputUrl', () => ({
    getGenImageVideoOutputUrlAndAssetId: (node: CanvasNode) => {
        if (node.type !== 'gen-image' && node.type !== 'gen-video') return null;
        const url = typeof node.content === 'string' ? node.content.trim() : '';
        if (!url) return null;
        const assetId = (node.settings as Record<string, unknown> | undefined)?._assetId;
        return {
            url,
            assetId: typeof assetId === 'string' ? assetId : undefined,
        };
    },
}));

function node(partial: Partial<CanvasNode> & Pick<CanvasNode, 'id' | 'type'>): CanvasNode {
    return {
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        ...partial,
    } as CanvasNode;
}

describe('collectCanvasAtMentionItems', () => {
    it('includes input-image and gen-image/video outputs', () => {
        const items = collectCanvasAtMentionItems([
            node({ id: 'img-1', type: 'input-image', content: 'https://cdn.example/a.png', nodeName: '角色A' }),
            node({
                id: 'gen-1',
                type: 'gen-image',
                content: 'https://cdn.example/out.jpg',
                settings: { _assetId: 'asset-1' },
            }),
            node({ id: 'vid-1', type: 'gen-video', content: 'https://cdn.example/clip.mp4' }),
            node({ id: 'empty', type: 'input-image', content: '' }),
            node({ id: 'text', type: 'text-node', content: 'hello' }),
        ]);
        expect(items.map((i) => i.id)).toEqual(['canvas-img-1', 'canvas-gen-1', 'canvas-vid-1']);
        expect(items[0].name).toBe('角色A');
        expect(items[0].fromCanvas).toBe(true);
        expect(items[0].canvasMediaKind).toBe('image');
        expect(items[1].canvasAssetId).toBe('asset-1');
        expect(items[2].canvasMediaKind).toBe('video');
    });

    it('treats input-image with mediaType video as video', () => {
        const items = collectCanvasAtMentionItems([
            node({
                id: 'v',
                type: 'input-image',
                content: 'https://cdn.example/clip.webm',
                settings: { mediaType: 'video' },
            }),
        ]);
        expect(items[0]?.canvasMediaKind).toBe('video');
        expect(items[0]?.name).toBe('画布视频');
    });
});
