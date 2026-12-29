import { describe, expect, it } from 'vitest';
import { parseAssetDropPayload } from '../assetDrop/assetDropPayload';
import { delegatesHistoryToStoryboard } from '../assetDrop/assetDropRouting';
import type { CanvasNode } from '../../types';
describe('asset drop payload and routing policy', () => {
    it.each(['', 'bad-json', 'null', '[]', '{}', '{"type":"unrelated"}', '{"type":"history-item","item":[]}', '{"type":"history-item","item":{"prompt":{}}}'])('ignores invalid/unsupported payload: %s', raw => {
        expect(parseAssetDropPayload(raw)).toBeNull();
    });
    it('keeps opaque MJ/OSS/local history metadata intact', () => {
        const item = { id: 'h', type: 'image', url: 'thumb', _assetId: 'full', selectedMjImageIndex: 2, mjImages: ['a', 'b', 'c'] };
        expect(parseAssetDropPayload(JSON.stringify({ type: 'history-item', item }))).toEqual({ type: 'history-item', item });
    });
    it('accepts 3D history items so they can drop onto the canvas', () => {
        const item = {
            id: 'd3',
            type: '3d',
            url: 'https://cdn.example/ship.glb',
            thumbnailUrl: 'https://cdn.example/ship.png',
            threeDFormat: 'glb',
        };
        expect(parseAssetDropPayload(JSON.stringify({ type: 'history-item', item }))).toEqual({
            type: 'history-item',
            item,
        });
    });
    it('supports material, legacy numeric pose IDs and local Skill paths', () => {
        expect(parseAssetDropPayload('{"type":"material-library-asset","assetPath":"a","parentPath":"p"}')?.type).toBe('material-library-asset');
        expect(parseAssetDropPayload('{"type":"pose-reference","itemId":0,"title":"姿势"}')).toMatchObject({ itemId: '0', title: '姿势' });
        expect(parseAssetDropPayload('{"type":"local-skill-image","rootPath":" root ","relPath":" a.png "}')).toMatchObject({ rootPath: 'root', relPath: 'a.png' });
    });
    it('delegates storyboard hits before canvas claims the event, including live DOM positions', () => {
        const nodes = [{ id: 'story', type: 'storyboard-node', x: 0, y: 0, width: 100, height: 100 }] as CanvasNode[];
        const payload = parseAssetDropPayload('{"type":"history-item","item":{"url":"image"}}')!;
        expect(delegatesHistoryToStoryboard(payload, 'story', { x: 999, y: 999 }, nodes)).toBe(true);
        expect(delegatesHistoryToStoryboard(payload, null, { x: 550, y: 550 }, nodes, () => ({ x: 500, y: 500 }))).toBe(true);
        expect(delegatesHistoryToStoryboard(payload, null, { x: 550, y: 550 }, nodes)).toBe(false);
        expect(delegatesHistoryToStoryboard({ type: 'pose-reference', itemId: 'p', title: 'pose' }, 'story', { x: 0, y: 0 }, nodes)).toBe(false);
    });
});
