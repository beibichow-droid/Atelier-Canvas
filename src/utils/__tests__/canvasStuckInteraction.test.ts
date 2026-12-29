import { describe, expect, it } from 'vitest';
import {
    collectCanvasBlockingClassState,
    isMatchingRecoveredPointerDown,
    isStuckViewportInteractingClass,
    LIVE_GESTURE_RELEASED_CONFIRM_MS,
    nextReleasedPointerRecover,
    shouldApplyViewportInteractingClass,
    shouldRecoverCanvasWatchdog,
} from '../canvasStuckInteraction';

describe('shouldRecoverCanvasWatchdog', () => {
    it('does not kill a stale-looking drag while a physical button is still held', () => {
        expect(shouldRecoverCanvasWatchdog({
            hasRealGesture: true,
            blockingClasses: true,
            stale: true,
            pointerButtonsDown: true,
        })).toBe(false);
    });

    it('recovers a stale gesture after the native pointer reports all buttons released', () => {
        expect(shouldRecoverCanvasWatchdog({
            hasRealGesture: true,
            blockingClasses: true,
            stale: true,
            pointerButtonsDown: false,
        })).toBe(true);
    });

    it('still clears blocking classes when no real gesture exists', () => {
        expect(shouldRecoverCanvasWatchdog({
            hasRealGesture: false,
            blockingClasses: true,
            stale: false,
            pointerButtonsDown: false,
        })).toBe(true);
    });
});

describe('isMatchingRecoveredPointerDown', () => {
    const recovery = { clientX: 300, clientY: 180, expiresAt: 1250 };

    it('matches only the immediate primary-button compatibility mousedown', () => {
        expect(isMatchingRecoveredPointerDown(recovery, {
            button: 0,
            clientX: 301,
            clientY: 179,
            now: 1100,
        })).toBe(true);
    });

    it('rejects expired, displaced, or non-primary events', () => {
        expect(isMatchingRecoveredPointerDown(recovery, {
            button: 0,
            clientX: 300,
            clientY: 180,
            now: 1251,
        })).toBe(false);
        expect(isMatchingRecoveredPointerDown(recovery, {
            button: 0,
            clientX: 303,
            clientY: 180,
            now: 1100,
        })).toBe(false);
        expect(isMatchingRecoveredPointerDown(recovery, {
            button: 1,
            clientX: 300,
            clientY: 180,
            now: 1100,
        })).toBe(false);
    });
});

function classListOf(...names: string[]) {
    const set = new Set(names);
    return { contains: (name: string) => set.has(name) };
}

describe('nextReleasedPointerRecover', () => {
    it('does not recover while a button is held', () => {
        expect(
            nextReleasedPointerRecover({
                buttons: 1,
                connectionMenuSticky: false,
                liveGesture: false,
                hasBlockingState: true,
                now: 1000,
                releasedSince: 900,
            }),
        ).toEqual({ recover: false, releasedSince: null });
    });

    it('recovers leftover class immediately when pointer is up and no live gesture', () => {
        expect(
            nextReleasedPointerRecover({
                buttons: 0,
                connectionMenuSticky: false,
                liveGesture: false,
                hasBlockingState: true,
                now: 1000,
                releasedSince: null,
            }),
        ).toEqual({ recover: true, releasedSince: null });
    });

    it('does not force recover during the normal release settle window', () => {
        expect(
            nextReleasedPointerRecover({
                buttons: 0,
                connectionMenuSticky: false,
                liveGesture: false,
                hasBlockingState: true,
                releaseSettling: true,
                now: 1000,
                releasedSince: 920,
            }),
        ).toEqual({ recover: false, releasedSince: null });
    });

    it('does not treat leftover dragging class as a live gesture', () => {
        const leftover = collectCanvasBlockingClassState(
            { classList: classListOf('canvas-interacting', 'canvas-node-dragging') },
            { classList: classListOf('canvas-node-dragging') },
        );
        expect(leftover).toBe(true);
        expect(
            nextReleasedPointerRecover({
                buttons: 0,
                connectionMenuSticky: false,
                liveGesture: false,
                hasBlockingState: leftover,
                now: 1000,
                releasedSince: null,
            }).recover,
        ).toBe(true);
    });

    it('waits before aborting a live drag, then recovers after confirm window', () => {
        const first = nextReleasedPointerRecover({
            buttons: 0,
            connectionMenuSticky: false,
            liveGesture: true,
            hasBlockingState: true,
            now: 1000,
            releasedSince: null,
        });
        expect(first).toEqual({ recover: false, releasedSince: 1000 });

        const stillWaiting = nextReleasedPointerRecover({
            buttons: 0,
            connectionMenuSticky: false,
            liveGesture: true,
            hasBlockingState: true,
            now: 1000 + LIVE_GESTURE_RELEASED_CONFIRM_MS - 1,
            releasedSince: first.releasedSince,
        });
        expect(stillWaiting.recover).toBe(false);

        const confirmed = nextReleasedPointerRecover({
            buttons: 0,
            connectionMenuSticky: false,
            liveGesture: true,
            hasBlockingState: true,
            now: 1000 + LIVE_GESTURE_RELEASED_CONFIRM_MS,
            releasedSince: first.releasedSince,
        });
        expect(confirmed.recover).toBe(true);
    });

    it('resets the confirm window when buttons return', () => {
        const mid = nextReleasedPointerRecover({
            buttons: 0,
            connectionMenuSticky: false,
            liveGesture: true,
            hasBlockingState: true,
            now: 1000,
            releasedSince: null,
        });
        expect(mid.releasedSince).toBe(1000);
        expect(
            nextReleasedPointerRecover({
                buttons: 1,
                connectionMenuSticky: false,
                liveGesture: true,
                hasBlockingState: true,
                now: 1040,
                releasedSince: mid.releasedSince,
            }).releasedSince,
        ).toBeNull();
    });
});

describe('shouldApplyViewportInteractingClass', () => {
    it('drops the zoom hit-test class once the live zoom ref is off', () => {
        expect(shouldApplyViewportInteractingClass({
            panning: false,
            viewPanning: false,
            zoomingState: true,
            zoomingRef: false,
        })).toBe(false);
        expect(shouldApplyViewportInteractingClass({
            panning: false,
            viewPanning: false,
            zoomingState: true,
            zoomingRef: true,
        })).toBe(true);
        expect(shouldApplyViewportInteractingClass({
            panning: true,
            viewPanning: false,
            zoomingState: false,
            zoomingRef: false,
        })).toBe(true);
    });
});

describe('isStuckViewportInteractingClass', () => {
    it('ignores viewport interacting while zoom/pan refs are live', () => {
        const bg = { classList: classListOf('canvas-viewport-interacting') };
        expect(isStuckViewportInteractingClass(bg, { panning: false, zooming: true })).toBe(false);
        expect(isStuckViewportInteractingClass(bg, { panning: true, zooming: false })).toBe(false);
        expect(isStuckViewportInteractingClass(bg, { panning: false, zooming: false })).toBe(true);
    });
});

describe('collectCanvasBlockingClassState', () => {
    it('detects module-backed pan pending without requiring a body class', () => {
        expect(
            collectCanvasBlockingClassState(
                { classList: classListOf() },
                { classList: classListOf() },
                { panning: false, zooming: false, panPending: true },
            ),
        ).toBe(true);
    });

    it('detects every #canvas-bg class that disables node pointer-events', () => {
        const body = { classList: classListOf() };
        for (const cls of [
            'canvas-node-dragging',
            'canvas-local-node-dragging',
            'canvas-box-select-group-dragging',
            'canvas-panning',
            'canvas-local-panning',
            'canvas-minimap-dragging',
        ]) {
            expect(
                collectCanvasBlockingClassState(
                    body,
                    { classList: classListOf(cls) },
                    { panning: false, zooming: false },
                ),
            ).toBe(true);
        }
    });

    it('treats canvas-viewport-interacting as stuck only when zoom/pan refs are off', () => {
        const bg = { classList: classListOf('canvas-viewport-interacting') };
        const body = { classList: classListOf() };
        expect(
            collectCanvasBlockingClassState(body, bg, { panning: true, zooming: false }),
        ).toBe(false);
        expect(
            collectCanvasBlockingClassState(body, bg, { panning: false, zooming: true }),
        ).toBe(false);
        expect(
            collectCanvasBlockingClassState(body, bg, { panning: false, zooming: false }),
        ).toBe(true);
    });

    it('back-compat: two-arg call still works', () => {
        expect(
            collectCanvasBlockingClassState(
                { classList: classListOf('canvas-interacting') },
                { classList: classListOf() },
            ),
        ).toBe(true);
    });
});
