import { expect, it, vi } from 'vitest';
import {
    toCanvasSelectionGroupDocument,
    toCanvasSelectionGroupSession,
} from './toCanvasSelectionGroupHostBindings';

it('keeps overlay/group chrome pan on isCanvasPanningActive, not React isPanning', () => {
    const session = toCanvasSelectionGroupSession({
        connectingSource: 'n1',
        connectingTarget: null,
        multiConnectingSourceIds: null,
        multiConnectingTargetIds: ['t1'],
        reverseBatchConnectionActive: true,
        isCanvasPanningActive: true,
    });
    expect(session.isCanvasPanningActive).toBe(true);
    expect(session.reverseBatchConnectionActive).toBe(true);
    expect('isPanning' in session).toBe(false);
    expect('canvasViewPanning' in session).toBe(false);
    expect('onGroupSelect' in session).toBe(false);
    expect('setSelectedGroupId' in session).toBe(false);
});

it('keeps group/stack/library on the document bag without overlay aliases', () => {
    const createGroup = vi.fn();
    const setSelectedGroupId = vi.fn();
    const openSaveSelectedNodesToMaterialLibrary = vi.fn(async () => undefined);
    const document = toCanvasSelectionGroupDocument({
        selectedNodeIds: new Set(['a']),
        nodes: [],
        connections: [],
        createGroup,
        createStackCard: vi.fn(),
        setSelectedNodeIds: vi.fn(),
        setSelectedNodeId: vi.fn(),
        setSelectedGroupId,
        setShowCollectionForBoxSelect: vi.fn(),
        setShowBoxSelectBounds: vi.fn(),
        openSaveSelectedNodesToMaterialLibrary,
    });
    expect(document.createGroup).toBe(createGroup);
    expect(document.setSelectedGroupId).toBe(setSelectedGroupId);
    expect(document.openSaveSelectedNodesToMaterialLibrary).toBe(openSaveSelectedNodesToMaterialLibrary);
    expect('onGroupSelect' in document).toBe(false);
    expect('handleGroupSelect' in document).toBe(false);
    expect('isCanvasPanningActive' in document).toBe(false);
    expect('generate' in document).toBe(false);
});
