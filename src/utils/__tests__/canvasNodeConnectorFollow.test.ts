import { describe, expect, it } from 'vitest';
import {
    HANDLE_PROXIMITY,
    getCanvasConnectorScale,
    readConnectorHitRect,
    connectorFollowOffsetFromClient,
    isOutOfFollowRange,
    normalizeRange,
    toFlowOffset,
    writeConnectorMagnetTransform,
    type ConnectorHitRect,
} from '../canvasNodeConnectorFollow';

describe('canvasNodeConnectorFollow', () => {
    const rect: ConnectorHitRect = { left: 100, top: 50, width: 80, height: 80, zoom: 1 };

    it('maps pointer delta from the hit-box center inside the four-way range', () => {
        expect(connectorFollowOffsetFromClient(140, 90, rect)).toEqual({ x: 0, y: 0 });
        expect(connectorFollowOffsetFromClient(150, 90, rect, HANDLE_PROXIMITY.right)).toEqual({ x: 10, y: 0 });
        expect(connectorFollowOffsetFromClient(140, 60, rect, HANDLE_PROXIMITY.right)).toEqual({ x: 0, y: -30 });
    });

    it('returns null instead of clamping when the pointer leaves the range', () => {
        expect(connectorFollowOffsetFromClient(200, 90, rect, HANDLE_PROXIMITY.right)).toBeNull();
        expect(connectorFollowOffsetFromClient(100, 90, rect, HANDLE_PROXIMITY.right)).toBeNull();
        expect(connectorFollowOffsetFromClient(100, 90, rect, HANDLE_PROXIMITY.left)).toEqual({ x: -40, y: 0 });
    });

    it('divides screen delta by zoom so follow stays in world pixels', () => {
        const zoomed = { ...rect, zoom: 0.5 };
        expect(connectorFollowOffsetFromClient(150, 90, zoomed)).toEqual({ x: 20, y: 0 });
        expect(toFlowOffset(150, 90, { x: 140, y: 90 }, 0.5)).toEqual({ x: 20, y: 0 });
    });

    it.each([0.15, 0.18, 0.25, 0.4, 1])('keeps screen follow and hit size at zoom %s', zoom => {
        const point = connectorFollowOffsetFromClient(170, 90, { ...rect, zoom });
        expect(point?.x).toBeCloseTo(30 / zoom);
        expect(connectorFollowOffsetFromClient(181, 90, { ...rect, zoom })).toBeNull();
        expect(40 * getCanvasConnectorScale(zoom) * zoom).toBeCloseTo(40);
    });

    it('measures the effective scale of inverse-scaled overview ports', () => {
        const el = { offsetWidth: 40, getBoundingClientRect: () => ({ left: 100, top: 50, width: 40, height: 40 }) } as HTMLElement;
        expect(readConnectorHitRect(el, 0.15).zoom).toBe(1);
    });

    it('normalizes number and object ranges', () => {
        expect(normalizeRange(8)).toEqual({ left: 8, right: 8, top: 8, bottom: 8 });
        expect(normalizeRange(HANDLE_PROXIMITY.right)).toEqual(HANDLE_PROXIMITY.right);
        expect(isOutOfFollowRange({ x: 25, y: 0 }, HANDLE_PROXIMITY.right)).toBe(false);
        expect(isOutOfFollowRange({ x: -25, y: 0 }, HANDLE_PROXIMITY.right)).toBe(true);
    });

    it('writes compositor transforms instead of CSS variables', () => {
        const style: { transform: string; transition: string } = { transform: 'old', transition: '' };
        const el = { style } as unknown as HTMLElement;
        writeConnectorMagnetTransform(el, 12, -4);
        expect(style.transform).toBe('translate3d(12px, -4px, 0)');
        writeConnectorMagnetTransform(el, 0, 0);
        expect(style.transform).toBe('');
        writeConnectorMagnetTransform(el, 0, 0, 'none');
        expect(style.transform).toBe('');
        expect(style.transition).toBe('none');
    });

    it('releases the promoted layer after a spring return without removing the transition', () => {
        const style = { transform: '', transition: '' };
        const el = { style } as unknown as HTMLElement;
        writeConnectorMagnetTransform(el, 16, 8);
        writeConnectorMagnetTransform(el, 0, 0, 'transform 0.4s ease');
        expect(style.transform).toBe('');
        expect(style.transition).toBe('transform 0.4s ease');
    });
});
