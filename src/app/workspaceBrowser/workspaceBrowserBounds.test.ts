import { describe, expect, it } from 'vitest';
import { parseStudioPreviewInset, punchForOverlay, resolveStudioPreviewInset, unionOverlayPunch, withStudioPreviewClip } from './workspaceBrowserBounds';

describe('workspace browser overlay bounds', () => {
    it('leaves the page in place when the sidebar is collapsed', () => {
        expect(withStudioPreviewClip({ x: 58, y: 80, width: 1000, height: 700 }, 0)).toEqual({
            x: 58,
            y: 80,
            width: 1000,
            height: 700,
            clipLeft: 0,
        });
    });

    it('clips the hover-expanded sidebar without moving the native page', () => {
        expect(withStudioPreviewClip({ x: 58, y: 80, width: 1000, height: 700 }, 196)).toEqual({
            x: 58,
            y: 80,
            width: 1000,
            height: 700,
            clipLeft: 196,
        });
    });

    it('reads the resolved CSS inset in pixels', () => {
        expect(parseStudioPreviewInset('196px')).toBe(196);
        expect(parseStudioPreviewInset('0px')).toBe(0);
        expect(parseStudioPreviewInset('')).toBe(0);
    });

    it('punches the menu out of the page without moving the page origin', () => {
        expect(punchForOverlay(
            { x: 60, y: 96, width: 1200, height: 800 },
            { x: 980, y: 96, width: 280, height: 420 },
        )).toEqual({ x: 920, y: 0, width: 280, height: 420, radius: 0 });
    });

    it('keeps the hole flush with a rounded menu', () => {
        expect(punchForOverlay(
            { x: 60, y: 96, width: 1200, height: 800 },
            { x: 980, y: 120, width: 280, height: 420 },
            0,
            16,
        )).toEqual({ x: 920, y: 24, width: 280, height: 420, radius: 16 });
    });

    it('ignores a menu that sits entirely above the page', () => {
        expect(punchForOverlay(
            { x: 60, y: 120, width: 800, height: 600 },
            { x: 700, y: 40, width: 120, height: 40 },
        )).toBeNull();
    });

    it('unions the device submenu into the same hole', () => {
        expect(unionOverlayPunch(
            { x: 0, y: 100, width: 1000, height: 700 },
            [
                { x: 700, y: 100, width: 280, height: 360 },
                { x: 860, y: 430, width: 120, height: 110 },
            ],
        )).toEqual({ x: 700, y: 0, width: 280, height: 440, radius: 0 });
    });

    it('resolves calc() preview insets from sidebar widths', () => {
        expect(resolveStudioPreviewInset('0px', '248px', '52px')).toBe(0);
        expect(resolveStudioPreviewInset('196px', '248px', '52px')).toBe(196);
        expect(resolveStudioPreviewInset('calc(248px - 52px)', '248px', '52px')).toBe(196);
    });
});
