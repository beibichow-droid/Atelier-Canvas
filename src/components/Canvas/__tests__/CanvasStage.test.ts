import { describe, expect, it } from 'vitest';
import {
    buildCanvasStageClassName,
    type CanvasStageVisualState,
} from '../CanvasStage';
import { CANVAS_WORLD_CONTENT_Z_INDEX } from '../CanvasWorldStack';

function createVisualState(
    patch: Partial<CanvasStageVisualState> = {},
): CanvasStageVisualState {
    return {
        compactReferencePick: false,
        focusEditPick: false,
        referencePickActive: false,
        connectingWire: false,
        viewportTransforming: false,
        deferredCanvasPanning: false,
        localCacheMode: false,
        nodeDragging: false,
        canvasTextDragging: false,
        textCreateCursor: false,
        doodleBrushCursor: false,
        denseMediaOverview: false,
        denseMediaMicro: false,
        boxSelectMulti: false,
        zoomClassName: 'zoom-100',
        ...patch,
    };
}

describe('buildCanvasStageClassName', () => {
    it('keeps the base canvas and zoom classes', () => {
        expect(buildCanvasStageClassName(createVisualState())).toBe(
            'absolute inset-0 canvas-custom-cursor zoom-100',
        );
    });

    it('uses lightweight pan and drag classes in local cache mode', () => {
        const className = buildCanvasStageClassName(createVisualState({
            deferredCanvasPanning: true,
            nodeDragging: true,
            localCacheMode: true,
        }));
        expect(className).toContain('canvas-local-panning');
        expect(className).toContain('canvas-local-node-dragging');
        expect(className).not.toContain('canvas-node-dragging');
    });

    it('preserves pick, connection, tool, LOD and box-selection states', () => {
        const className = buildCanvasStageClassName(createVisualState({
            compactReferencePick: true,
            focusEditPick: true,
            referencePickActive: true,
            connectingWire: true,
            viewportTransforming: true,
            canvasTextDragging: true,
            textCreateCursor: true,
            doodleBrushCursor: true,
            denseMediaOverview: true,
            denseMediaMicro: true,
            boxSelectMulti: true,
        }));
        for (const expected of [
            'canvas-compact-ref-pick',
            'canvas-focus-edit-pick',
            'canvas-reference-pick-active',
            'canvas-connecting-wire',
            'canvas-viewport-interacting',
            'canvas-text-dragging',
            'canvas-text-create-cursor',
            'canvas-doodle-cursor',
            'dense-media-overview',
            'dense-media-micro',
            'canvas-box-select-multi',
        ]) {
            expect(className).toContain(expected);
        }
    });
});

describe('canvas world stack', () => {
    it('keeps node content above group atmosphere and connection SVG', () => {
        expect(CANVAS_WORLD_CONTENT_Z_INDEX).toBe(10);
    });
});
