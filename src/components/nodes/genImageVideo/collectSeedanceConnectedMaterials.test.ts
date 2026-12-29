import { expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../../types';
import { collectSeedanceConnectedMaterials } from './collectSeedanceConnectedMaterials';

const node = (id: string, type: CanvasNode['type'], content = '', settings = {}): CanvasNode => ({
    id, type, content, settings, x: 0, y: 0, width: 100, height: 100,
});
const edge = (from: string, index: number, inputType?: string): Connection => ({ id: `c-${index}`, from, to: 'target', inputType });

it('keeps connection order, duplicate-source filtering and connection IDs used by removal', () => {
    const sources = [node('a', 'input-image', 'https://fixture.invalid/a.png'), node('b', 'input-image', 'https://fixture.invalid/b.png'), node('text', 'text-node', '文字')];
    const connections = [edge('missing', 0), edge('b', 1), edge('b', 2), edge('text', 3), edge('a', 4), edge('a', 5, 'mask')];
    expect(collectSeedanceConnectedMaterials('target', sources, connections).map(({ id, name, url }) => ({ id, name, url }))).toEqual([
        { id: 'seedance-conn-b-1', name: '图片1', url: 'https://fixture.invalid/b.png' },
        { id: 'seedance-conn-a-4', name: '图片2', url: 'https://fixture.invalid/a.png' },
    ]);
});

it('preserves video, audio, canvas and generated-image type semantics', () => {
    const sources = [
        { ...node('preview', 'preview', 'https://fixture.invalid/preview.mp4'), previewType: 'video' as const },
        node('video', 'video-input', 'https://fixture.invalid/old.mp4', { seedanceVideoAssetUrl: 'https://fixture.invalid/new.mp4' }),
        node('audio', 'gen-music', '', { audioUrl: 'https://fixture.invalid/music.mp3' }),
        node('canvas', 'canvas-node', '', { canvasData: {} }),
        node('image', 'gen-image', 'https://fixture.invalid/image.png', { mediaType: 'video' }),
    ];
    const items = collectSeedanceConnectedMaterials('target', sources, sources.map((n, i) => edge(n.id, i)));
    expect(items.map(({ type, name, url }) => ({ type, name, url }))).toEqual([
        { type: 'video', name: '视频1', url: 'https://fixture.invalid/preview.mp4' },
        { type: 'video', name: '视频2', url: 'https://fixture.invalid/new.mp4' },
        { type: 'audio', name: '音频1', url: 'https://fixture.invalid/music.mp3' },
        { type: 'image', name: '图片1', url: 'canvas-node:canvas' },
        { type: 'image', name: '图片2', url: 'https://fixture.invalid/image.png' },
    ]);
});

it('retains first-match semantics for duplicate IDs and refreshes after immutable document replacement', () => {
    const first = node('a', 'input-image', 'https://fixture.invalid/first.png');
    const second = node('a', 'input-image', 'https://fixture.invalid/second.png');
    const connections = [edge('a', 0)];
    expect(collectSeedanceConnectedMaterials('target', [first, second], connections)[0].url).toBe(first.content);
    expect(collectSeedanceConnectedMaterials('target', [second], connections)[0].url).toBe(second.content);
});

it('reuses indexes without revisiting 1000 unrelated nodes on repeated projections', () => {
    const visit = vi.fn();
    const sources = Array.from({ length: 1000 }, (_, i) => {
        const value = node(`unrelated-${i}`, 'input-image');
        return Object.defineProperty(value, 'id', { get() { visit(); return `unrelated-${i}`; } });
    });
    sources.push(node('a', 'input-image', 'https://fixture.invalid/a.png'));
    const connections = [edge('a', 0)];
    collectSeedanceConnectedMaterials('target', sources, connections);
    expect(visit).toHaveBeenCalledTimes(1000);
    visit.mockClear();
    for (let i = 0; i < 20; i++) expect(collectSeedanceConnectedMaterials('target', sources, connections)).toHaveLength(1);
    expect(visit).not.toHaveBeenCalled();
});
