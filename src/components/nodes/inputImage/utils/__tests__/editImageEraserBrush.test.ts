import { describe, expect, it } from 'vitest';
import { cloneEditImageLayersSnapshot } from '../inputImageEditImageHelpers';
import {
    editImageBrushFeatherOuterSize,
    editImageEraserStrokeSpacing,
    scaleEditImageEraserBrushToLayer,
} from '../editImageEraserBrush';

describe('cloneEditImageLayersSnapshot', () => {
    it('copies bounds so later edits do not mutate undo history', () => {
        const layers = [
            { id: 'a', bounds: { x: 1, y: 2, width: 10, height: 20 } },
        ];
        const snapshot = cloneEditImageLayersSnapshot(layers);
        snapshot[0].bounds.x = 99;
        expect(layers[0].bounds.x).toBe(1);
        expect(snapshot[0].id).toBe('a');
    });
});

describe('edit image eraser brush', () => {
    it('expands feather outside the brush instead of eating into it', () => {
        expect(editImageBrushFeatherOuterSize(32, 0)).toBe(32);
        expect(editImageBrushFeatherOuterSize(32, 24)).toBe(80);
    });

    it('scales feather with the layer so large images keep a visible soft edge', () => {
        const scaled = scaleEditImageEraserBrushToLayer(32, 24, 4);
        expect(scaled.width).toBe(128);
        expect(scaled.feather).toBe(96);
    });

    it('uses a wider stamp spacing so opacity does not immediately stack to 100%', () => {
        expect(editImageEraserStrokeSpacing(32)).toBeGreaterThan(8);
        expect(editImageEraserStrokeSpacing(32)).toBeLessThan(32);
    });
});
