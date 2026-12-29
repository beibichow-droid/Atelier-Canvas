import { describe, expect, it } from 'vitest';
import {
    EDGE_AUTO_PAN_MAX_SPEED,
    EDGE_AUTO_PAN_MIN_SPEED,
    EDGE_AUTO_PAN_THRESHOLD_PX,
    computeEdgeAutoPanDelta,
    edgeAutoPanSpeed,
    shouldActivateEdgeAutoPan,
} from './canvasEdgeAutoPan';

describe('canvas edge auto-pan policy', () => {
    it('activates for node drag or live wire, never during blank pan', () => {
        expect(shouldActivateEdgeAutoPan({ isDragging: true, connectingSource: null, isPanning: false })).toBe(true);
        expect(shouldActivateEdgeAutoPan({ isDragging: false, connectingSource: 'n1', isPanning: false })).toBe(true);
        expect(shouldActivateEdgeAutoPan({ isDragging: true, connectingSource: null, isPanning: true })).toBe(false);
        expect(shouldActivateEdgeAutoPan({ isDragging: false, connectingSource: null, isPanning: false })).toBe(false);
    });

    it('keeps the existing speed curve', () => {
        expect(edgeAutoPanSpeed(EDGE_AUTO_PAN_THRESHOLD_PX)).toBe(0);
        expect(edgeAutoPanSpeed(0)).toBe(EDGE_AUTO_PAN_MAX_SPEED);
        expect(edgeAutoPanSpeed(EDGE_AUTO_PAN_THRESHOLD_PX / 2)).toBe(
            EDGE_AUTO_PAN_MIN_SPEED + (EDGE_AUTO_PAN_MAX_SPEED - EDGE_AUTO_PAN_MIN_SPEED) * 0.5,
        );
    });

    it('pans from corners on both axes and ignores the interior', () => {
        expect(computeEdgeAutoPanDelta({ mouseX: 400, mouseY: 300, windowWidth: 800, windowHeight: 600 })).toBeNull();
        expect(computeEdgeAutoPanDelta({ mouseX: 0, mouseY: 300, windowWidth: 800, windowHeight: 600 })).toEqual({
            x: EDGE_AUTO_PAN_MAX_SPEED,
            y: 0,
        });
        expect(computeEdgeAutoPanDelta({ mouseX: 800, mouseY: 0, windowWidth: 800, windowHeight: 600 })).toEqual({
            x: -EDGE_AUTO_PAN_MAX_SPEED,
            y: EDGE_AUTO_PAN_MAX_SPEED,
        });
    });
});
