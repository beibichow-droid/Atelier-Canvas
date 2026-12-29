import { expect, it } from 'vitest';
import { createSplitBoardNode, detachSplitBoardLayer, reattachSplitBoardLayer, moveSplitBoardLayer, readSplitBoard, splitLayerAlphaBounds, type SplitBoardLayer } from '../layerSplitBoard';
import { shouldUseCanvasLightThumb, isFullMediaEditorShellCandidate } from '../canvasLightThumbPolicy';
import type { CanvasNode } from '../../types';

it('creates one pending downstream board without changing the source', () => {
    const source: CanvasNode = { id: 'source', type: 'input-image', x: 10, y: 20, width: 300, height: 200, content: 'source', nodeName: '猫' };
    const result = createSplitBoardNode(source, 'board');
    expect(result).toMatchObject({ id: 'board', x: 390, y: 20, nodeName: '猫_图层', isGenerating: true });
    expect(readSplitBoard(result)).toMatchObject({ status: 'pending', layers: [] });
    expect(source.settings).toBeUndefined();
    expect(isFullMediaEditorShellCandidate(result)).toBe(false);
    expect(shouldUseCanvasLightThumb('medium', result, null)).toBe(false);
});

it('finds exact transparent margins, preserving low alpha and the original offset', () => {
    const pixels = new Uint8ClampedArray(8 * 6 * 4);
    pixels[(2 * 8 + 3) * 4 + 3] = 1; pixels[(4 * 8 + 6) * 4 + 3] = 255;
    expect(splitLayerAlphaBounds(pixels, 8, 6)).toEqual({ x: 3, y: 2, width: 4, height: 3 });
    expect(splitLayerAlphaBounds(new Uint8ClampedArray(4), 1, 1)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
});

it('reorders editable layers while preserving the locked background and original layout across JSON save/load', () => {
    const layers = [0, 1, 2].map(i => ({ id: String(i), locked: i === 0, content: `local-asset://layer-${i}`,
        bounds: { x: i, y: i, width: 10, height: 20 }, visible: true, rotation: 90, flipX: true })) as SplitBoardLayer[];
    const changed = moveSplitBoardLayer(layers, '1', 1);
    expect(changed.map(l => l.id)).toEqual(['0', '2', '1']);
    expect(moveSplitBoardLayer(layers, '1', -1)).toBe(layers);
    expect(moveSplitBoardLayer(layers, '0', 1)).toBe(layers);
    const saved = JSON.parse(JSON.stringify({ layers: changed, originalLayers: layers }));
    expect(saved.originalLayers.map((l: SplitBoardLayer) => l.id)).toEqual(['0', '1', '2']);
    expect(saved.layers[1]).toMatchObject({ content: 'local-asset://layer-2', rotation: 90, flipX: true });
});

function boardFixture() {
    const layers = [0, 1, 2, 3].map(i => ({ id: String(i), name: `layer ${i}`, locked: i === 0, content: `local-asset://${i}`,
        bounds: { x: i * 20, y: i * 10, width: 80, height: 60 }, opacity: 75, visible: true,
        rotation: 90, flipX: true, flipY: false })) as SplitBoardLayer[];
    const owner: CanvasNode = { id: 'board', type: 'input-image', x: 100, y: 200, width: 300, height: 250, content: 'composite',
        settings: { unrelated: true, layerSplitBoard: { status: 'ready', width: 1000, height: 800, layers, originalLayers: layers } } };
    const image: CanvasNode = { id: 'image', type: 'input-image', x: 500, y: 500, width: 80, height: 60, content: 'content_ref:detached' };
    return { layers, owner, image };
}

it('moves a layer into an ordinary node and restores its exact saved transform after save/load and board movement', () => {
    const { layers, owner, image } = boardFixture();
    const unrelated = { ...image, id: 'unrelated' };
    const detached = detachSplitBoardLayer([owner, unrelated], owner.id, layers[2], image);
    expect(readSplitBoard(detached[0])?.layers.map(layer => layer.id)).toEqual(['0', '1', '3']);
    expect(detached[2]).toMatchObject({ type: 'input-image', settings: { splitLayerOrigin: { boardId: 'board', layerId: '2' } } });
    expect(readSplitBoard(owner)?.layers).toBe(layers);
    const loaded: CanvasNode[] = JSON.parse(JSON.stringify(detached));
    loaded[0] = { ...loaded[0], x: 800, y: 900, width: 600, height: 500 };
    expect(reattachSplitBoardLayer(loaded, image.id, { x: 200, y: 300 })).toBe(loaded);
    const restored = reattachSplitBoardLayer(loaded, image.id, { x: 1000, y: 1000 });
    expect(restored.map(item => item.id)).toEqual(['board', 'unrelated']);
    expect(readSplitBoard(restored[0])?.layers).toEqual(layers);
    expect(readSplitBoard(restored[0])?.detached).toEqual({});
    expect(restored[0]).toMatchObject({ x: 800, y: 900, width: 600, settings: { unrelated: true } });
    const again = detachSplitBoardLayer(restored, 'board', readSplitBoard(restored[0])!.layers[2], image);
    expect(readSplitBoard(reattachSplitBoardLayer(again, image.id)[0])?.layers).toEqual(layers);
});

it.each([[1, 2, 3], [3, 1, 2], [2, 3, 1]])('preserves layer order when multiple detached layers return in order %j', (...order) => {
    const { layers, owner, image } = boardFixture();
    let nodes = [owner];
    for (const i of [2, 1, 3]) nodes = detachSplitBoardLayer(nodes, owner.id, layers[i], { ...image, id: `image-${i}` });
    expect(readSplitBoard(nodes[0])?.layers.map(layer => layer.id)).toEqual(['0']);
    for (const i of order) nodes = reattachSplitBoardLayer(nodes, `image-${i}`);
    expect(nodes).toHaveLength(1);
    expect(readSplitBoard(nodes[0])?.layers).toEqual(layers);
});

it('does not move a locked/stale layer or consume a copied image or a node without its owner', () => {
    const { layers, owner, image } = boardFixture();
    const initial = [owner];
    expect(detachSplitBoardLayer(initial, owner.id, layers[0], image)).toBe(initial);
    expect(detachSplitBoardLayer(initial, owner.id, { ...layers[1] }, image)).toBe(initial);
    const detached = detachSplitBoardLayer(initial, owner.id, layers[1], image);
    const withCopy = [...detached, { ...detached[1], id: 'copy' }];
    expect(reattachSplitBoardLayer(withCopy, 'copy')).toBe(withCopy);
    const withoutOwner = detached.slice(1);
    expect(reattachSplitBoardLayer(withoutOwner, image.id)).toBe(withoutOwner);
    const restored = reattachSplitBoardLayer(withCopy, image.id);
    expect(restored.map(item => item.id)).toEqual(['board', 'copy']);
    expect(reattachSplitBoardLayer(restored, image.id)).toBe(restored);
});
