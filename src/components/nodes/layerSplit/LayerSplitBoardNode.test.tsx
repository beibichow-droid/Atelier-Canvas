import React, { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { LayerSplitBoardNode } from './LayerSplitBoardNode';
import { placeLayerSplitBlobs } from '../../../services/layerSplitApi';
import { renderDetachedSplitLayer } from '../../../services/layerSplitBoard';
import { readSplitBoard, type SplitBoardLayer } from '../../../utils/layerSplitBoard';
import type { CanvasNode } from '../../../types';
import type { InputImageNodeProps } from '../inputImage/inputImageNodeTypes';

vi.mock('react', async () => ({ ...await vi.importActual('react'), useEffect: () => {}, useLayoutEffect: () => {},
    useRef: (value: unknown) => ({ current: value }), useState: vi.fn((value: unknown) => [value, () => {}]) }));
vi.mock('../../../services/layerSplitBoard', () => ({ composeSplitBoard: vi.fn(), renderDetachedSplitLayer: vi.fn(async () => ({ blob: new Blob(['png']), width: 80, height: 60 })) }));
vi.mock('../../../services/layerSplitApi', () => ({ placeLayerSplitBlobs: vi.fn(async ({ setNodes }: { setNodes: (action: (nodes: CanvasNode[]) => CanvasNode[]) => void }) => {
    setNodes(previous => [...previous, { id: 'detached', type: 'input-image', x: 0, y: 0, width: 80, height: 60,
        content: 'blob:cached-image', settings: { _assetId: 'durable-layer' } }]);
}) }));
vi.mock('../../../utils/canvasRenderScale', () => ({ canvasPointerEventToWorld: () => ({ x: 600, y: 500 }) }));
vi.mock('../../../utils/canvasDragState', () => ({ getLatestCanvasView: () => ({ x: 0, y: 0, zoom: 1 }) }));
vi.mock('../../../hooks/useGeneration/helpers', () => ({ getBlobFromUrl: vi.fn() }));
vi.mock('../../../utils/appToastBridge', () => ({ showAppToast: vi.fn() }));
vi.mock('../../../app/generation/generationDocumentCanvasWrites', () => ({ captureRefreshCanvasWrites: (setNodes: unknown) => ({ setNodes, isCurrent: () => true }) }));
beforeEach(() => vi.clearAllMocks());

function setup(nodeSize = 400) {
    const layers = [0, 1].map(i => ({ id: String(i), name: `layer ${i}`, content: 'local-asset://layer', locked: i === 0,
        bounds: { x: 20, y: 30, width: 80, height: 60 }, opacity: 100, visible: true, rotation: 0, flipX: false, flipY: false })) as SplitBoardLayer[];
    const board: CanvasNode = { id: 'board', type: 'input-image', x: 0, y: 0, width: nodeSize, height: nodeSize,
        settings: { layerSplitBoard: { status: 'ready', width: 400, height: 400, layers, originalLayers: layers } } };
    let nodes = [board];
    const updateNode = vi.fn();
    const tree = LayerSplitBoardNode({ node: board, setNodes: action => { nodes = typeof action === 'function' ? action(nodes) : action; },
        updateNode, isDark: true } as InputImageNodeProps);
    function find(element: any, predicate: (props: any) => boolean): any {
        if (!React.isValidElement(element)) return null;
        const props = element.props as any;
        if (predicate(props)) return element;
        return React.Children.toArray(props.children).map(child => find(child, predicate)).find(Boolean);
    }
    const stage = find(tree, props => 'data-split-board-stage' in props);
    const children = stage.props.children;
    const event = (x: number, y: number) => ({ button: 0, pointerId: 1, clientX: x, clientY: y,
        stopPropagation: vi.fn(), preventDefault: vi.fn(), currentTarget: { setPointerCapture: vi.fn(),
            closest: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }) }) } });
    return { layer: children[1].props, background: children[0].props, nodes: () => nodes, layers, event, updateNode };
}

it('moves through the normal image asset pipeline and preserves return metadata', async () => {
    const f = setup();
    f.layer.onPointerDown(f.event(60, 60)); f.layer.onPointerMove(f.event(600, 500)); f.layer.onPointerUp(f.event(600, 500));
    await vi.waitFor(() => expect(f.nodes()).toHaveLength(2));
    expect(placeLayerSplitBlobs).toHaveBeenCalledOnce();
    expect(f.nodes()[1]).toMatchObject({ content: 'blob:cached-image', x: 560, y: 470,
        settings: { _assetId: 'durable-layer', splitLayerOrigin: { boardId: 'board', layerId: '1' } } });
    expect(readSplitBoard(f.nodes()[0])?.detached?.['1'].layer).toEqual(f.layers[1]);
});

it.each(['return', 'cancel'])('keeps the original layer for a %s before drop', mode => {
    const f = setup();
    f.layer.onPointerDown(f.event(60, 60)); f.layer.onPointerMove(f.event(600, 500));
    if (mode === 'return') { f.layer.onPointerMove(f.event(90, 90)); f.layer.onPointerUp(f.event(90, 90)); }
    else f.layer.onPointerCancel(f.event(600, 500));
    expect(renderDetachedSplitLayer).not.toHaveBeenCalled(); expect(f.updateNode).not.toHaveBeenCalled();
    expect(f.nodes()).toHaveLength(1);
});

it('allows the locked background to bubble into whole-node dragging', () => {
    const f = setup(), event = f.event(10, 10);
    f.background.onPointerDown(event);
    expect(event.stopPropagation).not.toHaveBeenCalled(); expect(event.currentTarget.setPointerCapture).not.toHaveBeenCalled();
});

it('keeps the same world size when detaching from a scaled board instead of enlarging a small layer', async () => {
    const f = setup(100);
    f.layer.onPointerDown(f.event(60, 60)); f.layer.onPointerMove(f.event(600, 500)); f.layer.onPointerUp(f.event(600, 500));
    await vi.waitFor(() => expect(f.nodes()).toHaveLength(2));
    expect(f.nodes()[1]).toMatchObject({ width: 20, height: 15, x: 590, y: 492.5, settings: { hasCustomSize: true } });
});

it('resizes a corner uniformly while keeping the opposite corner in place', () => {
    vi.mocked(useState).mockImplementationOnce(() => ['1', () => {}] as any);
    const f = setup();
    const handle = f.layer.children[1].find((child: any) => child.props.className.endsWith('se'));
    handle.props.onPointerDown(f.event(100, 90));
    f.layer.onPointerMove(f.event(200, 90)); f.layer.onPointerUp(f.event(200, 90));
    const layers = f.updateNode.mock.calls[0][1].settings.layerSplitBoard.layers;
    expect(layers[1].bounds).toEqual({ x: 20, y: 30, width: 144, height: 108 });
});
