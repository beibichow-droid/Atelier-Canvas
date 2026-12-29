import { afterEach, describe, expect, it } from 'vitest';
import {
    acquireCanvasImageDecodeSlot,
    getCanvasImageDecodeGateStats,
    pumpCanvasImageDecodeGate,
    resetCanvasImageDecodeGateForTests,
    setCanvasImageDecodePausedForTests,
} from '../canvasImageDecodeGate';

describe('canvasImageDecodeGate interaction pause', () => {
    afterEach(() => resetCanvasImageDecodeGateForTests());

    it('queues new decodes while the canvas is interacting and releases them once idle', async () => {
        resetCanvasImageDecodeGateForTests();
        let interacting = true;
        setCanvasImageDecodePausedForTests(() => interacting);

        const slot = acquireCanvasImageDecodeSlot();
        expect(slot.immediate).toBe(false);
        expect(getCanvasImageDecodeGateStats()).toEqual({ active: 0, queued: 1 });

        pumpCanvasImageDecodeGate();
        expect(getCanvasImageDecodeGateStats().queued).toBe(1);

        interacting = false;
        pumpCanvasImageDecodeGate();
        await slot.ready;
        expect(getCanvasImageDecodeGateStats()).toEqual({ active: 1, queued: 0 });
        slot.release();
        expect(getCanvasImageDecodeGateStats().active).toBe(0);
    });

    it('cancelled waiters never take a slot after the pause ends', () => {
        resetCanvasImageDecodeGateForTests();
        let interacting = true;
        setCanvasImageDecodePausedForTests(() => interacting);
        const slot = acquireCanvasImageDecodeSlot();
        slot.cancel();
        interacting = false;
        pumpCanvasImageDecodeGate();
        expect(getCanvasImageDecodeGateStats()).toEqual({ active: 0, queued: 0 });
    });
});
