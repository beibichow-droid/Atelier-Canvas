import { describe, expect, it, vi } from 'vitest';
import {
    isCanvasGroupConnectionBlocked,
    toGroupChromeBindingProps,
    toSelectionOverlayBindingProps,
    type CanvasSelectionGroupBindings,
} from '../useCanvasSelectionGroupBindings';

describe('isCanvasGroupConnectionBlocked', () => {
    it('blocks group handles for every active connection direction and while panning', () => {
        const idle = {
            connectingSource: null,
            connectingTarget: null,
            multiConnectingSourceIds: null,
            multiConnectingTargetIds: null,
            isCanvasPanningActive: false,
        };

        expect(isCanvasGroupConnectionBlocked(idle)).toBe(false);
        expect(isCanvasGroupConnectionBlocked({ ...idle, connectingSource: 'source' })).toBe(true);
        expect(isCanvasGroupConnectionBlocked({ ...idle, connectingTarget: 'target' })).toBe(true);
        expect(isCanvasGroupConnectionBlocked({ ...idle, multiConnectingSourceIds: ['a'] })).toBe(true);
        expect(isCanvasGroupConnectionBlocked({ ...idle, multiConnectingTargetIds: ['b'] })).toBe(true);
        expect(isCanvasGroupConnectionBlocked({ ...idle, isCanvasPanningActive: true })).toBe(true);
    });

    it('does not treat empty batch arrays as an active connection', () => {
        expect(isCanvasGroupConnectionBlocked({
            connectingSource: null,
            connectingTarget: null,
            multiConnectingSourceIds: [],
            multiConnectingTargetIds: [],
            isCanvasPanningActive: false,
        })).toBe(false);
    });
});

describe('selection overlay binding map', () => {
    it('renames handlers onto the overlay slot without changing identity', () => {
        const handleCreateGroup = vi.fn();
        const handleStackCollapse = vi.fn();
        const handleClearSelection = vi.fn();
        const handleGroupSelect = vi.fn();
        const handleSaveSelectedToMaterialLibrary = vi.fn();
        const bindings: CanvasSelectionGroupBindings = {
            groupConnectionBlocked: true,
            batchConnectionHandleHidden: true,
            handleCreateGroup,
            handleStackCollapse,
            handleClearSelection,
            handleGroupSelect,
            handleSaveSelectedToMaterialLibrary,
        };

        expect(toSelectionOverlayBindingProps(bindings)).toEqual({
            batchConnectionHandleHidden: true,
            groupConnectionBlocked: true,
            onCreateGroup: handleCreateGroup,
            onStackCollapse: handleStackCollapse,
            onClearSelection: handleClearSelection,
            onGroupSelect: handleGroupSelect,
            onSaveToMaterialLibrary: handleSaveSelectedToMaterialLibrary,
        });
        expect(toGroupChromeBindingProps(bindings)).toEqual({
            groupConnectionBlocked: true,
        });
    });
});
