import { describe, expect, it } from 'vitest';
import {
    applyButtonZoom,
    fitWorkspacePixelsPerSecond,
    horizontalAutoScrollDelta,
    horizontalAutoScrollSpeed,
    nextWheelZoom,
    zoomPercent,
    shouldFollowPlayhead,
    viewportTimeWindow,
    windowedFilmstripTiles,
    windowedItems,
    windowedRulerTicks,
} from './timelineViewport';

describe('video timeline viewport', () => {
    it('expands the visible time window with overscan', () => {
        expect(viewportTimeWindow(120, 240, 12, 60)).toEqual({
            start: (120 - 60) / 12,
            end: (120 + 240 + 60) / 12,
        });
    });

    it('keeps only overlapping clips and visible ruler ticks', () => {
        const clips = [
            { id: 'a', start: 0, end: 4 },
            { id: 'b', start: 4, end: 10 },
            { id: 'c', start: 10, end: 18 },
        ];
        expect(windowedItems(clips, 5, 9, (clip) => clip).map((clip) => clip.id)).toEqual(['b']);
        expect(windowedRulerTicks(60, 10, 2, 8, 14).map((tick) => tick.time)).toEqual([8, 10, 12, 14]);
    });

    it('windows filmstrip tiles to the visible clip span', () => {
        expect(windowedFilmstripTiles({
            clipStart: 0,
            clipDuration: 20,
            viewStart: 2,
            viewEnd: 4,
            pixelsPerSecond: 26,
            tileWidth: 52,
        })).toMatchObject({ startIndex: 0, count: 3, tileCount: 10, displayTileWidth: 52, offsetPixels: 0 });
        expect(windowedFilmstripTiles({
            clipStart: 4,
            clipDuration: 3,
            sourceStart: 2,
            viewStart: 4,
            viewEnd: 7,
            pixelsPerSecond: 20,
            tileWidth: 40,
        }).offsetPixels).toBe(40);
    });

    it('scrolls from the 40px edge and keeps wheel zoom anchored in range', () => {
        expect(horizontalAutoScrollDelta(5, { left: 0, right: 200 }, 40)).toBe(-12);
        expect(horizontalAutoScrollDelta(100, { left: 0, right: 200 }, 40)).toBe(0);
        expect(horizontalAutoScrollSpeed(0, { left: 0, right: 200 }, 40, 300)).toBe(-300);
        expect(horizontalAutoScrollSpeed(20, { left: 0, right: 200 }, 40, 300)).toBe(-150);
        expect(horizontalAutoScrollSpeed(100, { left: 0, right: 200 })).toBe(0);
        expect(nextWheelZoom(21.4, 1, 14, 180, 2)).toBe(14);
        expect(nextWheelZoom(21.4, -1, 14, 180, 2)).toBeCloseTo(42.8);
        expect(nextWheelZoom(180, -400, 14, 180, 0)).toBe(180);
        expect(nextWheelZoom(12, -1, 12, 960, 0)).toBeGreaterThan(12);
        expect(shouldFollowPlayhead(10, 80, 200)).toBe(true);
        expect(shouldFollowPlayhead(160, 80, 200)).toBe(false);
    });

    it('fits a short clip across the workspace track', () => {
        expect(fitWorkspacePixelsPerSecond(3, 1200, 64, 14, 180)).toBe(180);
        expect(fitWorkspacePixelsPerSecond(40, 1200)).toBeCloseTo((1200 - 64) / 40);
        expect(fitWorkspacePixelsPerSecond(0, 1200)).toBe(14);
        expect(applyButtonZoom(21.4, 'in')).toBeCloseTo(23.54);
        expect(zoomPercent(21.4)).toBe(100);
        expect(zoomPercent(42.8)).toBe(200);
    });
});
