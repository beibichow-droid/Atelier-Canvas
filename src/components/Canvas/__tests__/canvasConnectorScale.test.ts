import { describe, expect, it } from 'vitest';
import {
    CANVAS_CONNECTOR_MAX_SCALE,
    CANVAS_CONNECTOR_MIN_SCALE,
    getCanvasConnectorUiScale,
    setConnectorScaleActive,
} from '../canvasConnectorScale';
import { publishCanvasView, publishCanvasZoomChrome } from '../../../utils/canvasDragState';

function makeFakeEl() {
    let writes = 0;
    let current = '';
    const style = {
        get transform() {
            return current;
        },
        set transform(value: string) {
            writes += 1;
            current = value;
        },
    };
    return {
        el: { style } as unknown as HTMLElement,
        getTransform: () => current,
        getWrites: () => writes,
    };
}

describe('canvasConnectorScale', () => {
    it('enlarges relative connector scale on zoom out and shrinks on zoom in', () => {
        expect(getCanvasConnectorUiScale(0.18)).toBe(CANVAS_CONNECTOR_MAX_SCALE);
        expect(getCanvasConnectorUiScale(0.4)).toBeCloseTo(2.5);
        expect(getCanvasConnectorUiScale(0.5)).toBeCloseTo(2);
        expect(getCanvasConnectorUiScale(1)).toBe(1);
        expect(getCanvasConnectorUiScale(1.5)).toBeCloseTo(1 / 1.5);
        expect(getCanvasConnectorUiScale(2)).toBeCloseTo(0.5);
        expect(getCanvasConnectorUiScale(5)).toBe(CANVAS_CONNECTOR_MIN_SCALE);
        expect(getCanvasConnectorUiScale(0)).toBe(1);
        expect(getCanvasConnectorUiScale(Number.NaN)).toBe(1);
    });

    it('updates only active connectors on zoom-chrome and view updates, then cleans up when idle', () => {
        const fake = makeFakeEl();
        publishCanvasView({ x: 0, y: 0, zoom: 0.5 });

        setConnectorScaleActive(fake.el, true);
        expect(fake.getTransform()).toBe('translateY(-50%) scale(2)');

        // Same-frame wheel zoom channel
        publishCanvasZoomChrome({ x: 0, y: 0, zoom: 2 });
        expect(fake.getTransform()).toBe('translateY(-50%) scale(0.5)');

        // Zoom back to 1 clears inline transform so CSS default applies
        publishCanvasView({ x: 0, y: 0, zoom: 1 });
        expect(fake.getTransform()).toBe('');

        // Deactivating clears listener so subsequent zooms do not touch the element
        setConnectorScaleActive(fake.el, false);
        const writesAfterOff = fake.getWrites();
        publishCanvasZoomChrome({ x: 0, y: 0, zoom: 0.25 });
        publishCanvasView({ x: 0, y: 0, zoom: 0.5 });
        expect(fake.getWrites()).toBe(writesAfterOff);
        expect(fake.getTransform()).toBe('');
    });
});
