import type { MutableRefObject } from 'react';
import type { AlignmentGuide } from '../../utils/snapToGrid';
import type { CanvasEventSelectionBindings } from '../useCanvasEventSelectionBindings';

const NOOP_ALIGNMENT_GUIDES = (_guides: AlignmentGuide[]) => {};

export type CanvasEventsHostAliases = CanvasEventSelectionBindings & {
    canvasContentRef: MutableRefObject<HTMLDivElement | null>;
    snapToGrid: boolean;
    canvasGridSpacing: number;
    followDownstreamOnDrag: boolean;
    onAlignmentGuidesChange: (guides: AlignmentGuide[]) => void;
    onDropNodeOntoGroup: (
        worldX: number,
        worldY: number,
        nodeIds: string[],
        positionOverrides?: Map<string, { x: number; y: number }>,
    ) => void;
    onDismissCompactRefCanvasPick: () => void;
    compactRefCanvasPickActive: boolean;
};

/**
 * App → useCanvasEvents rename aliases.
 * World transform lives on canvasWorldRef; compact-ref pick is the gen-node target id.
 */
export function toCanvasEventsHostAliases(params: {
    canvasWorldRef: CanvasEventsHostAliases['canvasContentRef'];
    showCanvasSnap: boolean;
    showAlignmentGuides?: boolean;
    effectiveCanvasGridSpacing: number;
    followDownstreamOnDrag: boolean;
    setAlignmentGuides: CanvasEventsHostAliases['onAlignmentGuidesChange'];
    handleDropNodeOntoGroup: CanvasEventsHostAliases['onDropNodeOntoGroup'];
    dismissCompactRefCanvasPick: () => void;
    compactRefCanvasPickTargetGenNodeId: string | null | undefined;
    canvasEventSelectionBindings: CanvasEventSelectionBindings;
}): CanvasEventsHostAliases {
    return {
        canvasContentRef: params.canvasWorldRef,
        snapToGrid: params.showCanvasSnap,
        canvasGridSpacing: params.effectiveCanvasGridSpacing,
        followDownstreamOnDrag: params.followDownstreamOnDrag,
        onAlignmentGuidesChange: params.showAlignmentGuides === false
            ? NOOP_ALIGNMENT_GUIDES
            : params.setAlignmentGuides,
        onDropNodeOntoGroup: params.handleDropNodeOntoGroup,
        onDismissCompactRefCanvasPick: params.dismissCompactRefCanvasPick,
        compactRefCanvasPickActive: Boolean(params.compactRefCanvasPickTargetGenNodeId),
        ...params.canvasEventSelectionBindings,
    };
}
