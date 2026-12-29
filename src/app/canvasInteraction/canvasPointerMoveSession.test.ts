import { expect, it } from 'vitest';
import {
    decideCanvasPointerMoveSession,
    isCanvasWireDragActive,
} from './canvasPointerMoveSession';

const idle = {
    overFullscreenModal: false,
    draggingSelectionBounds: false,
    isPanning: false,
    isWireDrag: false,
    panWindowMoveAttached: false,
    pendingPan: false,
    draggingGroup: false,
};

it('ignores fullscreen modals and selection-bounds group drag', () => {
    expect(decideCanvasPointerMoveSession({ ...idle, overFullscreenModal: true }).type).toBe('ignore');
    expect(decideCanvasPointerMoveSession({ ...idle, draggingSelectionBounds: true }).type).toBe('ignore');
});

it('lets the window pan listener own live pan, and schedules if it is missing', () => {
    expect(decideCanvasPointerMoveSession({
        ...idle,
        isPanning: true,
        panWindowMoveAttached: true,
    }).type).toBe('ignore');
    expect(decideCanvasPointerMoveSession({
        ...idle,
        isPanning: true,
        panWindowMoveAttached: false,
    }).type).toBe('pan-live-schedule');
});

it('does not eat wire drag with a leftover panning flag', () => {
    expect(decideCanvasPointerMoveSession({
        ...idle,
        isPanning: true,
        isWireDrag: true,
        panWindowMoveAttached: true,
    }).type).toBe('continue');
});

it('keeps pending pan off wire and group-frame drags', () => {
    expect(decideCanvasPointerMoveSession({ ...idle, pendingPan: true }).type).toBe('pan-pending');
    expect(decideCanvasPointerMoveSession({
        ...idle,
        pendingPan: true,
        isWireDrag: true,
    }).type).toBe('continue');
    expect(decideCanvasPointerMoveSession({
        ...idle,
        pendingPan: true,
        draggingGroup: true,
    }).type).toBe('continue');
});

it('treats any live wire id set as wire drag', () => {
    expect(isCanvasWireDragActive({
        connectingSource: null,
        connectingTarget: null,
        multiConnectingSourceIds: null,
        multiConnectingTargetIds: null,
    })).toBe(false);
    expect(isCanvasWireDragActive({
        connectingSource: 'n1',
        connectingTarget: null,
        multiConnectingSourceIds: null,
        multiConnectingTargetIds: null,
    })).toBe(true);
    expect(isCanvasWireDragActive({
        connectingSource: null,
        connectingTarget: null,
        multiConnectingSourceIds: ['a', 'b'],
        multiConnectingTargetIds: null,
    })).toBe(true);
});
