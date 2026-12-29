import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { probeDropImage } from '../assetDrop/probeDropImage';
describe('private drop image dimension probe', () => {
    let images: any[];
    beforeEach(() => {
        vi.useFakeTimers(); images = [];
        vi.stubGlobal('Image', class { onload: (() => void) | null = null; onerror: (() => void) | null = null; src = ''; naturalWidth = 800; naturalHeight = 600;
            constructor() { images.push(this); } });
    });
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
    it('reads dimensions and removes handlers/timers', async () => {
        const task = probeDropImage('image', new AbortController().signal); images[0].onload();
        expect(await task).toEqual({ w: 800, h: 600 }); expect(images[0].onload).toBeNull(); expect(vi.getTimerCount()).toBe(0);
    });
    it.each(['abort', 'timeout', 'error'])('settles and cleans a %s probe', async reason => {
        const controller = new AbortController(), task = probeDropImage('image', controller.signal);
        if (reason === 'abort') controller.abort(); else if (reason === 'timeout') vi.runAllTimers(); else images[0].onerror();
        expect(await task).toBeNull(); expect(images[0].src).toBe(''); expect(images[0].onload).toBeNull(); expect(vi.getTimerCount()).toBe(0);
    });
    it('does not start IO for an already cancelled request', async () => {
        const controller = new AbortController(); controller.abort(); expect(await probeDropImage('image', controller.signal)).toBeNull(); expect(images).toHaveLength(0);
    });
});
