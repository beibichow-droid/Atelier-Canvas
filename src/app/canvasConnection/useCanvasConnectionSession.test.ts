import { expect, it, vi } from 'vitest';
import {
    cancelCanvasConnectionGesture,
    dismissConnectingWireContextMenu,
} from './useCanvasConnectionSession';

it('dismisses only connection-drop menus', () => {
    expect(dismissConnectingWireContextMenu({
        visible: true,
        x: 10,
        y: 20,
        sourceNodeId: 'n1',
    })).toEqual({ visible: false, x: 0, y: 0 });
    expect(dismissConnectingWireContextMenu({
        visible: true,
        x: 10,
        y: 20,
    })).toEqual({ visible: true, x: 10, y: 20 });
});

it('clears wire ids, drop menu, hover, and connection menu', () => {
    const clearConnectionDropMenuState = vi.fn();
    const setConnectingSource = vi.fn();
    const setConnectingTarget = vi.fn();
    const setConnectingInputType = vi.fn();
    const setMultiConnectingSourceIds = vi.fn();
    const setMultiConnectingTargetIds = vi.fn();
    const setHoveredGroupId = vi.fn();
    const setContextMenu = vi.fn();
    cancelCanvasConnectionGesture({
        clearConnectionDropMenuState,
        setConnectingSource,
        setConnectingTarget,
        setConnectingInputType,
        setMultiConnectingSourceIds,
        setMultiConnectingTargetIds,
        setHoveredGroupId,
        setContextMenu,
    });
    expect(clearConnectionDropMenuState).toHaveBeenCalledOnce();
    expect(setConnectingSource).toHaveBeenCalledWith(null);
    expect(setConnectingTarget).toHaveBeenCalledWith(null);
    expect(setConnectingInputType).toHaveBeenCalledWith(null);
    expect(setMultiConnectingSourceIds).toHaveBeenCalledWith(null);
    expect(setMultiConnectingTargetIds).toHaveBeenCalledWith(null);
    expect(setHoveredGroupId).toHaveBeenCalledWith(null);
    expect(setContextMenu).toHaveBeenCalledWith(dismissConnectingWireContextMenu);
});
