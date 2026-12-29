import { afterEach, describe, expect, it } from 'vitest';
import {
    getLatestCanvasView,
    publishCanvasMinimapPan,
    subscribeCanvasMinimapPan,
    subscribeCanvasViewPanFrame,
} from '../canvasDragState';

describe('publishCanvasMinimapPan', () => {
    const restore = getLatestCanvasView();

    afterEach(() => {
        publishCanvasMinimapPan(restore);
    });

    it('moves only the minimap viewport listener, not the pan-frame fanout', () => {
        const minimap: number[] = [];
        const panFrame: number[] = [];
        const offMini = subscribeCanvasMinimapPan((view) => minimap.push(view.x));
        const offPan = subscribeCanvasViewPanFrame((view) => panFrame.push(view.x));
        publishCanvasMinimapPan({ x: 48, y: 6, zoom: 1 });
        expect(minimap).toEqual([48]);
        expect(panFrame).toEqual([]);
        expect(getLatestCanvasView()).toMatchObject({ x: 48, y: 6, zoom: 1 });
        offMini();
        offPan();
    });
});
