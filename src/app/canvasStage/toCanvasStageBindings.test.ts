import { expect, it, vi } from 'vitest';
import {
    resolveCanvasStageVisualState,
    toCanvasStageBindingEvents,
    toCanvasStageBindingVisual,
} from './toCanvasStageBindings';

it('keeps text-tool wrappers on down/move/up-event and raw mouseup for leave', () => {
    const handleCanvasMouseDownWithTextTool = vi.fn();
    const handleCanvasMouseMoveWithTextTool = vi.fn();
    const handleCanvasMouseUp = vi.fn();
    const handleCanvasMouseUpWithTextTool = vi.fn();
    const events = toCanvasStageBindingEvents({
        handleCanvasMouseDownWithTextTool,
        handleCanvasMouseMoveWithTextTool,
        handleCanvasMouseUp,
        handleCanvasMouseUpWithTextTool,
        handleCanvasDoubleClick: vi.fn(),
        handleBackgroundClick: vi.fn(),
        handleCanvasContextMenu: vi.fn(),
    });
    expect(events.handleCanvasMouseDown).toBe(handleCanvasMouseDownWithTextTool);
    expect(events.handleCanvasMouseMove).toBe(handleCanvasMouseMoveWithTextTool);
    expect(events.handleCanvasMouseUpEvent).toBe(handleCanvasMouseUpWithTextTool);
    expect(events.handleCanvasMouseUp).toBe(handleCanvasMouseUp);
    expect(events.handleCanvasMouseUp).not.toBe(handleCanvasMouseUpWithTextTool);
    expect('handleCanvasMouseDownWithTextTool' in events).toBe(false);
});

it('ORs storyboard into compact-ref class but keeps focus-edit on its own flag', () => {
    const visual = toCanvasStageBindingVisual({
        compactRefCanvasPickTargetGenNodeId: null,
        storyboardShotCanvasPick: { nodeId: 's1' },
        focusEditTargetGenNodeId: null,
        isViewportTransforming: true,
        deferredCanvasPanning: false,
        localCacheMode: false,
        isCanvasTextDragging: false,
        denseMediaOverviewActive: true,
        denseMediaMicroActive: false,
        showBoxSelectBounds: true,
        selectedNodeIdsSize: 3,
        zoomClassName: 'zoom-100',
    });
    expect(visual.compactReferencePick).toBe(true);
    expect(visual.focusEditPick).toBe(false);
    expect(visual.referencePickActive).toBe(false);
    expect(visual.viewportTransforming).toBe(true);
    expect(visual.denseMediaOverview).toBe(true);
    expect(visual.boxSelectMulti).toBe(true);
    expect('isCanvasPanningActive' in visual).toBe(false);
    expect('storyboardShotCanvasPick' in visual).toBe(false);
    expect('focusEditTargetGenNodeId' in visual).toBe(false);

    const compactOnly = toCanvasStageBindingVisual({
        compactRefCanvasPickTargetGenNodeId: 'gen-1',
        storyboardShotCanvasPick: null,
        focusEditTargetGenNodeId: null,
        isViewportTransforming: false,
        deferredCanvasPanning: true,
        localCacheMode: true,
        isCanvasTextDragging: true,
        denseMediaOverviewActive: false,
        denseMediaMicroActive: true,
        showBoxSelectBounds: true,
        selectedNodeIdsSize: 1,
        zoomClassName: '',
    });
    expect(compactOnly.referencePickActive).toBe(true);
    expect(compactOnly.compactReferencePick).toBe(true);
    expect(compactOnly.focusEditPick).toBe(false);

    const focusOnly = toCanvasStageBindingVisual({
        compactRefCanvasPickTargetGenNodeId: null,
        storyboardShotCanvasPick: null,
        focusEditTargetGenNodeId: 'gen-1',
        isViewportTransforming: false,
        deferredCanvasPanning: false,
        localCacheMode: false,
        isCanvasTextDragging: false,
        denseMediaOverviewActive: false,
        denseMediaMicroActive: false,
        showBoxSelectBounds: false,
        selectedNodeIdsSize: 0,
        zoomClassName: '',
    });
    expect(focusOnly.focusEditPick).toBe(true);
    expect(focusOnly.compactReferencePick).toBe(false);
    expect(compactOnly.boxSelectMulti).toBe(false);
    expect(compactOnly.deferredCanvasPanning).toBe(true);
});

it('builds connecting-wire and node-dragging classes from React ids, not the live drag ref', () => {
    const visual = toCanvasStageBindingVisual({
        compactRefCanvasPickTargetGenNodeId: null,
        storyboardShotCanvasPick: null,
        focusEditTargetGenNodeId: null,
        isViewportTransforming: false,
        deferredCanvasPanning: false,
        localCacheMode: false,
        isCanvasTextDragging: false,
        denseMediaOverviewActive: false,
        denseMediaMicroActive: false,
        showBoxSelectBounds: false,
        selectedNodeIdsSize: 0,
        zoomClassName: '',
    });
    const state = resolveCanvasStageVisualState(
        visual,
        {
            connectingSource: 'n1',
            connectingTarget: null,
            multiConnectingSourceIds: null,
            multiConnectingTargetIds: null,
            dragNodeId: null,
        },
        { activeTool: 'doodle', doodleSubTool: 'brush' },
    );
    expect(state.connectingWire).toBe(true);
    expect(state.nodeDragging).toBe(false);
    expect(state.doodleBrushCursor).toBe(true);
    expect(state.textCreateCursor).toBe(false);
    expect(resolveCanvasStageVisualState(
        visual,
        {
            connectingSource: null,
            connectingTarget: null,
            multiConnectingSourceIds: null,
            multiConnectingTargetIds: null,
            dragNodeId: 'n2',
        },
        { activeTool: 'text-create', doodleSubTool: 'brush' },
    ).nodeDragging).toBe(true);
});
