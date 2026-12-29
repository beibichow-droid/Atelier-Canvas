import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { hasMaterialLibraryReferences, remapMaterialLibraryNodes } from './materialLibraryDocument';

const node = (id: string, path?: string): CanvasNode => ({
    id, type: 'input-image', x: 1, y: 2, width: 320, height: 280,
    content: 'blob:canvas-owned', settings: { mediaType: 'image', ...(path !== undefined ? { _materialLibraryPath: path } : {}) },
});
describe('material library document boundary', () => {
    it('does not activate disk runtime for ordinary nodes or empty paths', () => {
        expect(hasMaterialLibraryReferences([])).toBe(false);
        expect(hasMaterialLibraryReferences([node('a'), node('b', '')])).toBe(false);
        expect(hasMaterialLibraryReferences([node('a', 'D:/素材/a.png')])).toBe(true);
    });
    it('preserves the array and every node when an unrelated file moves', () => {
        const nodes = [node('a', 'D:/素材/a.png'), node('b')];
        expect(remapMaterialLibraryNodes(nodes, { oldPath: 'D:/other.png', newPath: 'D:/new.png' })).toBe(nodes);
    });
    it('changes only matching path metadata; keeps canvas resources and geometry', () => {
        const nodes = [node('a', 'D:/素材/a.png'), node('b')];
        const next = remapMaterialLibraryNodes(nodes, { oldPath: 'd:/素材/A.png', newPath: 'D:/素材/b.png' });
        expect(next).not.toBe(nodes); expect(next[1]).toBe(nodes[1]);
        expect(next[0]).toEqual({ ...nodes[0], settings: { ...nodes[0].settings, _materialLibraryPath: 'D:\\素材\\b.png' } });
        expect(nodes[0].settings?._materialLibraryPath).toBe('D:/素材/a.png');
    });
    it('remaps nested directory paths without matching a sibling prefix', () => {
        const nodes = [node('a', 'D:/素材/sub/a.png'), node('b', 'D:/素材2/b.png')];
        const next = remapMaterialLibraryNodes(nodes, { oldPath: 'D:/素材/', newPath: 'D:/新目录', isDirectory: true });
        expect(next[0].settings?._materialLibraryPath).toBe('D:\\新目录\\sub\\a.png'); expect(next[1]).toBe(nodes[1]);
    });
    it('file mode does not remap directory descendants', () => {
        const nodes = [node('a', 'D:/素材/a.png')];
        expect(remapMaterialLibraryNodes(nodes, { oldPath: 'D:/素材', newPath: 'D:/新目录' })).toBe(nodes);
    });
    it('empty remaps and repeated events do not publish document changes', () => {
        const nodes = [node('a', 'D:/素材/a.png')];
        expect(remapMaterialLibraryNodes(nodes, { oldPath: '', newPath: 'D:/新目录' })).toBe(nodes);
        const event = { oldPath: 'D:/素材/a.png', newPath: 'D:/素材/b.png' };
        const next = remapMaterialLibraryNodes(nodes, event); expect(remapMaterialLibraryNodes(next, event)).toBe(next);
    });
});
