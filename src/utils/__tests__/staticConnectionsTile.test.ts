import { describe, expect, it } from 'vitest';
import {
    CANVAS_VIEWPORT_MARGIN_SCREENS,
    collectEnteringStaticConnectionIds,
    computeStaticConnectionsTile,
    getStaticConnectionsCanvasLayout,
    getStaticConnectionsPaintScale,
    shouldFreezeStaticConnectionPaint,
    shouldRetileStaticConnections,
    staticConnectionsTileAtZoom,
    staticTileCoversViewport,
    STATIC_CONNECTION_ENTER_FADE_MS,
    LIVE_ZOOM_REPAINT_RATIO,
    shouldLiveRepaintStaticConnections,
    staticTileCoversView,
} from '../../components/Canvas/StaticConnectionsCanvas';

describe('static connections tile freeze', () => {
    const view = { x: 100, y: 40, zoom: 1 };
    const vw = 1000;
    const vh = 800;

    it('covers the viewport plus margin on each side', () => {
        const tile = computeStaticConnectionsTile(view, vw, vh);
        expect(CANVAS_VIEWPORT_MARGIN_SCREENS).toBe(0.5);
        expect(tile.rectW).toBe(vw * 2);
        expect(tile.rectH).toBe(vh * 2);
        expect(tile.worldLeft).toBe(-view.x / view.zoom - vw * 0.5);
        expect(tile.worldTop).toBe(-view.y / view.zoom - vh * 0.5);
    });

    it('does not retile for pan within half a margin', () => {
        const tile = computeStaticConnectionsTile(view, vw, vh);
        expect(shouldRetileStaticConnections(tile, { ...view, x: view.x + 200 }, vw, vh)).toBe(false);
        expect(shouldRetileStaticConnections(tile, { ...view, y: view.y + 150 }, vw, vh)).toBe(false);
    });

    it('retiles when pan exceeds half a margin so idle strokes do not clip', () => {
        const tile = computeStaticConnectionsTile(view, vw, vh);
        expect(shouldRetileStaticConnections(tile, { ...view, x: view.x + 251 }, vw, vh)).toBe(true);
        expect(shouldRetileStaticConnections(tile, { ...view, y: view.y + 201 }, vw, vh)).toBe(true);
    });

    it('retiles on zoom, and on a viewport that grows past the tile margin', () => {
        const tile = computeStaticConnectionsTile(view, vw, vh);
        expect(shouldRetileStaticConnections(tile, { ...view, zoom: 0.5 }, vw, vh)).toBe(true);
        expect(staticTileCoversViewport(tile, 1200, vh)).toBe(true);
        expect(shouldRetileStaticConnections(tile, view, 1200, vh)).toBe(false);
        expect(shouldRetileStaticConnections(tile, view, vw, 700)).toBe(false);
        expect(staticTileCoversViewport(tile, 1600, vh)).toBe(false);
        expect(shouldRetileStaticConnections(tile, view, 1600, vh)).toBe(true);
    });

    it('always retiles when there is no committed tile', () => {
        expect(shouldRetileStaticConnections(null, view, vw, vh)).toBe(true);
    });

    it('freezes connection paint during pan and zoom, not while a node is being dragged', () => {
        expect(shouldFreezeStaticConnectionPaint({
            interacting: true,
            zooming: false,
            nodeMovement: false,
        })).toBe(true);
        expect(shouldFreezeStaticConnectionPaint({
            interacting: true,
            zooming: true,
            nodeMovement: false,
        })).toBe(true);
        expect(shouldFreezeStaticConnectionPaint({
            interacting: true,
            zooming: false,
            nodeMovement: true,
        })).toBe(false);
        expect(shouldFreezeStaticConnectionPaint({
            interacting: false,
            zooming: false,
            nodeMovement: false,
        })).toBe(false);
    });
});

describe('static connections canvas layout at low zoom', () => {
    it('keeps CSS size at screen pixels and pans with translate, without scale(1/zoom)', () => {
        const vw = 1920;
        const vh = 1080;
        const view = { x: 200, y: 80, zoom: 0.3 };
        const tile = computeStaticConnectionsTile(view, vw, vh);
        const layout = getStaticConnectionsCanvasLayout(tile, view);
        const panned = getStaticConnectionsCanvasLayout(tile, { ...view, x: view.x + 25, y: view.y - 12 });

        expect(tile.rectW).toBeCloseTo((vw / 0.3) * 2);
        expect(layout.cssWidth).toBeCloseTo(vw * 2);
        expect(layout.cssHeight).toBeCloseTo(vh * 2);
        expect(layout.cssWidth).toBeLessThan(8192);
        expect(layout.transform).not.toContain('scale(');
        expect(layout.transform).not.toContain('translate3d');
        const read = (transform: string) => {
            const match = transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/);
            return { x: Number(match?.[1]), y: Number(match?.[2]) };
        };
        expect(read(panned.transform).x - read(layout.transform).x).toBeCloseTo(25);
        expect(read(panned.transform).y - read(layout.transform).y).toBeCloseTo(-12);
        expect(getStaticConnectionsCanvasLayout(tile, { ...view, zoom: 0.36 }).transform).toContain('scale(');
        const live = staticConnectionsTileAtZoom(tile, 0.36);
        const sharp = getStaticConnectionsCanvasLayout(live, { ...view, zoom: 0.36 });
        expect(sharp.transform).not.toContain('scale(');
        expect(sharp.cssWidth).toBeCloseTo(live.rectW * 0.36);
    });

    it('bounds the high-DPI connection bitmap without downscaling smaller tiles', () => {
        const view = { x: 0, y: 0, zoom: 0.74 };
        const large = getStaticConnectionsPaintScale(computeStaticConnectionsTile(view, 1518, 876), 2);
        expect(large.internalW * large.internalH).toBeLessThanOrEqual(5_400_000);
        expect(large.sx).toBe(large.sy);
        const small = getStaticConnectionsPaintScale(computeStaticConnectionsTile(view, 600, 400), 2);
        expect(small.sx).toBeCloseTo(view.zoom * 2);
    });

    it('uses uniform world-to-bitmap scale so capped tiles do not stretch off nodes', () => {
        const tile = computeStaticConnectionsTile({ x: 0, y: 0, zoom: 0.3 }, 3840, 2160);
        const paint = getStaticConnectionsPaintScale(tile, 2);
        expect(paint.sx).toBe(paint.sy);
        expect(Math.max(paint.internalW, paint.internalH)).toBeLessThanOrEqual(6144);
    });
});

describe('static connection enter fade', () => {
    it('keeps revealed ids while their visual temporarily moves to SVG', () => {
        const revealed = new Set(['ab', 'deleted']);
        expect(collectEnteringStaticConnectionIds([], revealed, ['ab'])).toEqual([]);
        expect([...revealed]).toEqual(['ab']);
        expect(collectEnteringStaticConnectionIds(['ab', 'new'], revealed, ['ab', 'new'])).toEqual(['new']);
        expect(collectEnteringStaticConnectionIds([], revealed, [])).toEqual([]);
        expect(revealed.size).toBe(0);
    });

    it('treats newly visible ids as entering and prunes ids that left', () => {
        const revealed = new Set(['old', 'gone']);
        expect(collectEnteringStaticConnectionIds(['old', 'next'], revealed)).toEqual(['next']);
        expect(revealed.has('gone')).toBe(false);
        expect(collectEnteringStaticConnectionIds(['old', 'next'], revealed)).toEqual(['next']);
        revealed.add('next');
        expect(collectEnteringStaticConnectionIds(['old', 'next'], revealed)).toEqual([]);
        expect(STATIC_CONNECTION_ENTER_FADE_MS).toBeGreaterThanOrEqual(200);
    });
});

describe('static connections live zoom repaint', () => {
    const vw = 1920;
    const vh = 1080;
    const view = { x: 200, y: 80, zoom: 0.6 };

    it('reuses the bitmap while zooming out inside the painted tile', () => {
        const tile = computeStaticConnectionsTile(view, vw, vh);
        const cx = vw / 2, cy = vh / 2;
        const z = 0.5;
        const zoomedOut = { x: cx - (cx - view.x) * (z / view.zoom), y: cy - (cy - view.y) * (z / view.zoom), zoom: z };
        expect(shouldLiveRepaintStaticConnections(tile, zoomedOut, vw, vh)).toBe(false);
    });

    it('reuses the covered bitmap for a four-notch zoom from 49.5% to 74%', () => {
        const tile = computeStaticConnectionsTile({ x: 0, y: 0, zoom: 0.495 }, vw, vh);
        expect(shouldLiveRepaintStaticConnections(tile, { x: -350, y: -180, zoom: 0.74 }, vw, vh)).toBe(false);
    });

    it('repaints when zooming in past the ratio, not before', () => {
        const tile = computeStaticConnectionsTile(view, vw, vh);
        const at = (z: number) => ({ x: view.x, y: view.y, zoom: z });
        expect(shouldLiveRepaintStaticConnections(tile, at(0.6 * (1 + LIVE_ZOOM_REPAINT_RATIO - 0.05)), vw, vh)).toBe(false);
        expect(shouldLiveRepaintStaticConnections(tile, at(0.6 * (1 + LIVE_ZOOM_REPAINT_RATIO + 0.05)), vw, vh)).toBe(true);
    });

    it('repaints when the view leaves the painted tile so edges never lose lines', () => {
        const tile = computeStaticConnectionsTile(view, vw, vh);
        expect(staticTileCoversView(tile, view, vw, vh)).toBe(true);
        const far = { x: view.x, y: view.y, zoom: 0.2 };
        expect(staticTileCoversView(tile, far, vw, vh)).toBe(false);
        expect(shouldLiveRepaintStaticConnections(tile, far, vw, vh)).toBe(true);
    });
});
