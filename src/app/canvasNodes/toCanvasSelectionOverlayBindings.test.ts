import { expect, it, vi } from 'vitest';
import {
    toCanvasSelectionOverlayCommands,
    toCanvasSelectionOverlayDocument,
} from './toCanvasSelectionOverlayBindings';

it('aliases collection popup, batch sources, and group-output id onto overlay document names', () => {
    const nodes: never[] = [];
    const nodesGeometryMap = new Map();
    const groups: never[] = [];
    const selectedNodeIds = new Set(['n1']);
    const collectedNodeIds = new Set(['n2']);
    const effectiveView = { x: 1, y: 2, zoom: 1 };
    const document = toCanvasSelectionOverlayDocument({
        nodes,
        nodesGeometryMap,
        groups,
        selectedNodeIds,
        isSelecting: true,
        showBoxSelectBounds: true,
        showCollectionForBoxSelect: true,
        isDark: true,
        effectiveView,
        boxSelectBatchConnectSourceIds: ['n1'],
        connectingGroupOutputId: 'g1',
        focusRippleNodeId: 'n1',
        focusRippleNonce: 7,
        collectedNodeIds,
        isDownloading: false,
        canDemoSelected: true,
    });
    expect(document.view).toBe(effectiveView);
    expect(document.showCollectionPopup).toBe(true);
    expect(document.batchConnectSourceIds).toEqual(['n1']);
    expect(document.connectingGroupId).toBe('g1');
    expect(document.selectedNodeIds).toBe(selectedNodeIds);
    expect(document.collectedNodeIds).toBe(collectedNodeIds);
    expect(document.focusRippleNonce).toBe(7);
    expect('showCollectionForBoxSelect' in document).toBe(false);
    expect('onGroupSelect' in document).toBe(false);
    expect('setSelectedGroupId' in document).toBe(false);
    expect('handleGroupSelect' in document).toBe(false);
});

it('binds overlay collection commands without overlay or chrome group-select', () => {
    const startBoxSelectGroupDrag = vi.fn();
    const handleStartBoxSelectBatchConnect = vi.fn();
    const handleArrangeSelected = vi.fn();
    const expandCollection = vi.fn();
    const updateCollectionPosition = vi.fn();
    const handleCollectionDragFrame = vi.fn();
    const handleStartGroupConnect = vi.fn();
    const handleDownloadSelected = vi.fn();
    const handleDemoSelected = vi.fn();
    const commands = toCanvasSelectionOverlayCommands({
        startBoxSelectGroupDrag,
        handleStartBoxSelectBatchConnect,
        handleArrangeSelected,
        expandCollection,
        updateCollectionPosition,
        handleCollectionDragFrame,
        handleStartGroupConnect,
        handleDownloadSelected,
        handleDemoSelected,
    });
    expect(commands.onDragAreaMouseDown).toBe(startBoxSelectGroupDrag);
    expect(commands.onStartBatchConnect).toBe(handleStartBoxSelectBatchConnect);
    expect(commands.onArrangeNodes).toBe(handleArrangeSelected);
    expect(commands.onExpandCollection).toBe(expandCollection);
    expect(commands.updateCollectionPosition).toBe(updateCollectionPosition);
    expect(commands.onCollectionDragFrame).toBe(handleCollectionDragFrame);
    expect(commands.onStartGroupConnect).toBe(handleStartGroupConnect);
    expect(commands.onDownloadSelected).toBe(handleDownloadSelected);
    expect(commands.onDemoSelected).toBe(handleDemoSelected);
    expect('onGroupSelect' in commands).toBe(false);
    expect('onCreateGroup' in commands).toBe(false);
});
