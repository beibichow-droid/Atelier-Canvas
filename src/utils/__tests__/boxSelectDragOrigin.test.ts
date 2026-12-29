import { describe, expect, it, vi, afterEach } from 'vitest';
import {
    doesVisibleNodeIntersectWorldRect,
    readNodeWorldPositionFromDom,
    resolveNodeWorldPosition,
} from '../boxSelectDragChrome';
import {
    clearCanvasNodeDragLivePositions,
    setCanvasNodeDragLivePosition,
} from '../canvasNodeDragLive';
import {
    invalidateCanvasInnerScale,
    measureFreshCanvasWorldPerScreen,
} from '../canvasRenderScale';
import type { CanvasNode } from '../../types';

describe('readNodeWorldPositionFromDom', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        clearCanvasNodeDragLivePositions();
    });

    it('parses translate3d from the node shell', () => {
        const el = {
            style: { transform: 'translate3d(120.5px, 80px, 0)' },
        } as unknown as HTMLElement;
        vi.stubGlobal('document', {
            querySelector: vi.fn(() => el),
        });

        expect(readNodeWorldPositionFromDom('n1', { x: 0, y: 0 })).toEqual({
            x: 120.5,
            y: 80,
        });
    });

    it('falls back when transform is missing', () => {
        vi.stubGlobal('document', {
            querySelector: vi.fn(() => ({ style: { transform: '' } })),
        });
        expect(readNodeWorldPositionFromDom('n1', { x: 9, y: 8 })).toEqual({
            x: 9,
            y: 8,
        });
    });

    it('uses left/top when transform is an identity translate during size transition', () => {
        const el = {
            style: {
                transform: 'translate(0px, 0px)',
                left: '420px',
                top: '180px',
            },
        } as unknown as HTMLElement;
        vi.stubGlobal('document', {
            querySelector: vi.fn(() => el),
        });

        expect(readNodeWorldPositionFromDom('n1', { x: 9, y: 8 })).toEqual({
            x: 420,
            y: 180,
        });
    });

    it('prefers live drag coordinates over stale React x/y for Alt-copy origin', () => {
        setCanvasNodeDragLivePosition('n1', 640, 220);
        expect(resolveNodeWorldPosition('n1', { x: 1800, y: 220 })).toEqual({
            x: 640,
            y: 220,
        });
    });

    it('marquee hit-testing ignores an Alt copy whose visible DOM is far away', () => {
        const el = {
            style: { transform: 'translate3d(900px, 700px, 0)' },
        } as unknown as HTMLElement;
        vi.stubGlobal('document', {
            querySelector: vi.fn(() => el),
        });
        const staleCopy = {
            id: 'copy-1',
            type: 'input-image',
            x: 120,
            y: 80,
            width: 200,
            height: 120,
            content: '',
            settings: {},
        } as CanvasNode;

        expect(
            doesVisibleNodeIntersectWorldRect(staleCopy, {
                left: 100,
                top: 60,
                right: 400,
                bottom: 240,
            }),
        ).toBe(false);
    });
});

describe('measureFreshCanvasWorldPerScreen', () => {
    afterEach(() => {
        invalidateCanvasInnerScale();
        vi.unstubAllGlobals();
    });

    it('remeasures from a fresh bounding rect instead of a stale unit cache', () => {
        const target = {
            getBoundingClientRect: () => ({
                left: 0,
                top: 0,
                width: 100,
                height: 100,
                right: 100,
                bottom: 100,
                x: 0,
                y: 0,
                toJSON: () => ({}),
            }),
            offsetWidth: 200,
            offsetHeight: 200,
        } as unknown as HTMLElement;

        const measured = measureFreshCanvasWorldPerScreen(1, target);
        expect(measured.dx).toBeCloseTo(2, 5);
        expect(measured.dy).toBeCloseTo(2, 5);
    });
});
