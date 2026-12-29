import { expect, it } from 'vitest';
import {
    isCanvasStageConnectingWireClass,
    isCanvasStageConnectionDropMenuOpen,
    isCanvasStageDoodlePenDown,
    isCanvasStageLeaveNodeDragging,
    isCanvasStageLeavePanning,
    isCanvasStageLeaveWireActive,
    shouldCancelWireOnStageLeave,
    shouldEndNodeDragOnStageLeave,
    shouldIdleResetOnStageLeave,
} from './canvasStageLeavePolicy';

const idleWire = {
    connectingSource: null as string | null,
    connectingTarget: null as string | null,
    multiConnectingSourceIds: null as string[] | null,
    multiConnectingTargetIds: null as string[] | null,
};

it('treats a null-but-empty source as leave-active, not as a connecting-wire class', () => {
    expect(isCanvasStageLeaveWireActive({ ...idleWire, connectingSource: '' })).toBe(true);
    expect(isCanvasStageConnectingWireClass({ ...idleWire, connectingSource: '' })).toBe(false);
    expect(isCanvasStageLeaveWireActive({ ...idleWire, connectingSource: 'n1' })).toBe(true);
    expect(isCanvasStageConnectingWireClass({ ...idleWire, multiConnectingSourceIds: ['a'] })).toBe(true);
});

it('keeps sticky connection-drop menus from cancelling the preview wire', () => {
    expect(isCanvasStageConnectionDropMenuOpen({
        visible: true,
        sourceNodeId: 'n1',
    })).toBe(true);
    expect(isCanvasStageConnectionDropMenuOpen({ visible: true })).toBe(false);
    expect(isCanvasStageConnectionDropMenuOpen({ visible: false, sourceNodeId: 'n1' })).toBe(false);
    expect(shouldCancelWireOnStageLeave(true, true)).toBe(false);
    expect(shouldCancelWireOnStageLeave(true, false)).toBe(true);
    expect(shouldCancelWireOnStageLeave(true, false, false)).toBe(false);
});

it('ends node drag on leave only when the button is up; pan uses React or live ref', () => {
    expect(isCanvasStageLeaveNodeDragging(null, 'n1')).toBe(true);
    expect(isCanvasStageLeaveNodeDragging('n1', null)).toBe(true);
    expect(shouldEndNodeDragOnStageLeave(true, 0)).toBe(true);
    expect(shouldEndNodeDragOnStageLeave(true, 1)).toBe(false);
    expect(shouldEndNodeDragOnStageLeave(true, 0, false)).toBe(false);
    expect(isCanvasStageLeavePanning(false, true)).toBe(true);
    expect(isCanvasStageLeavePanning(true, false)).toBe(true);
    expect(shouldIdleResetOnStageLeave({
        connectionActive: false,
        nodeDragging: false,
        actuallyPanning: true,
    })).toBe(false);
});

it('forwards doodle pen presses only', () => {
    expect(isCanvasStageDoodlePenDown('doodle', 'pen')).toBe(true);
    expect(isCanvasStageDoodlePenDown('doodle', 'mouse')).toBe(false);
    expect(isCanvasStageDoodlePenDown('select', 'pen')).toBe(false);
});
