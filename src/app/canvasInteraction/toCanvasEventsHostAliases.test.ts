import { expect, it, vi } from 'vitest';
import { toCanvasEventsHostAliases } from './toCanvasEventsHostAliases';
import type { CanvasEventSelectionBindings } from '../useCanvasEventSelectionBindings';

const selectionBindings: CanvasEventSelectionBindings = {
    onBoxSelectComplete: vi.fn(),
    onSelectionCleared: vi.fn(),
    onClearGroupSelection: vi.fn(),
    isPointInsideBoxSelection: () => false,
    onBoxSelectionDragStart: vi.fn(),
    onCancelBoxSelectGroupDrag: vi.fn(),
    onForceEndInteraction: vi.fn(),
};

it('aliases world ref, snap, and compact-ref pick without a mega-hook', () => {
    const canvasWorldRef = { current: null };
    const setAlignmentGuides = vi.fn();
    const handleDropNodeOntoGroup = vi.fn();
    const dismissCompactRefCanvasPick = vi.fn();
    const aliases = toCanvasEventsHostAliases({
        canvasWorldRef,
        showCanvasSnap: true,
        effectiveCanvasGridSpacing: 32,
        followDownstreamOnDrag: true,
        setAlignmentGuides,
        handleDropNodeOntoGroup,
        dismissCompactRefCanvasPick,
        compactRefCanvasPickTargetGenNodeId: 'gen-1',
        canvasEventSelectionBindings: selectionBindings,
    });

    expect(aliases.canvasContentRef).toBe(canvasWorldRef);
    expect(aliases.snapToGrid).toBe(true);
    expect(aliases.canvasGridSpacing).toBe(32);
    expect(aliases.followDownstreamOnDrag).toBe(true);
    expect(aliases.onAlignmentGuidesChange).toBe(setAlignmentGuides);
    expect(aliases.onDropNodeOntoGroup).toBe(handleDropNodeOntoGroup);
    expect(aliases.onDismissCompactRefCanvasPick).toBe(dismissCompactRefCanvasPick);
    expect(aliases.compactRefCanvasPickActive).toBe(true);
    expect(aliases.onBoxSelectionDragStart).toBe(selectionBindings.onBoxSelectionDragStart);
    expect('canvasWorldRef' in aliases).toBe(false);
    expect('showCanvasSnap' in aliases).toBe(false);
});

it('treats a missing compact-ref target as inactive', () => {
    const aliases = toCanvasEventsHostAliases({
        canvasWorldRef: { current: null },
        showCanvasSnap: false,
        effectiveCanvasGridSpacing: 16,
        followDownstreamOnDrag: false,
        setAlignmentGuides: vi.fn(),
        handleDropNodeOntoGroup: vi.fn(),
        dismissCompactRefCanvasPick: vi.fn(),
        compactRefCanvasPickTargetGenNodeId: null,
        canvasEventSelectionBindings: selectionBindings,
    });
    expect(aliases.compactRefCanvasPickActive).toBe(false);
    expect(aliases.followDownstreamOnDrag).toBe(false);
});

it('drops alignment-guide writes when the overlay is turned off', () => {
    const setAlignmentGuides = vi.fn();
    const aliases = toCanvasEventsHostAliases({
        canvasWorldRef: { current: null },
        showCanvasSnap: true,
        showAlignmentGuides: false,
        effectiveCanvasGridSpacing: 16,
        followDownstreamOnDrag: false,
        setAlignmentGuides,
        handleDropNodeOntoGroup: vi.fn(),
        dismissCompactRefCanvasPick: vi.fn(),
        compactRefCanvasPickTargetGenNodeId: null,
        canvasEventSelectionBindings: selectionBindings,
    });
    aliases.onAlignmentGuidesChange([{ x1: 0, y1: 0, x2: 1, y2: 1 }]);
    expect(setAlignmentGuides).not.toHaveBeenCalled();
});
