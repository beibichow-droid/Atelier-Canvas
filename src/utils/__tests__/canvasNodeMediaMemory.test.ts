import { describe, expect, it } from 'vitest';
import {
    forgetRememberedCanvasNodeMediaSrc,
    getRememberedCanvasNodeMediaSrc,
    rememberCanvasNodeMediaSrc,
    subscribeRememberedCanvasNodeMedia,
    subscribeRememberedCanvasNodeMediaForNode,
} from '../canvasNodeMediaMemory';

describe('canvasNodeMediaMemory', () => {
    it('reuses only successfully supplied display URLs by node id', () => {
        rememberCanvasNodeMediaSrc('gen-1', 'blob:https://app/thumb-1');

        expect(getRememberedCanvasNodeMediaSrc('gen-1')).toBe('blob:https://app/thumb-1');
        expect(getRememberedCanvasNodeMediaSrc('gen-2')).toBe('');
    });

    it('ignores unresolved content references', () => {
        rememberCanvasNodeMediaSrc('gen-ref', 'content_ref:pending-image');

        expect(getRememberedCanvasNodeMediaSrc('gen-ref')).toBe('');
    });

    it('does not clear a newer URL when an older image reports an error', () => {
        rememberCanvasNodeMediaSrc('gen-race', 'blob:https://app/old');
        rememberCanvasNodeMediaSrc('gen-race', 'blob:https://app/new');

        forgetRememberedCanvasNodeMediaSrc('gen-race', 'blob:https://app/old');
        expect(getRememberedCanvasNodeMediaSrc('gen-race')).toBe('blob:https://app/new');

        forgetRememberedCanvasNodeMediaSrc('gen-race', 'blob:https://app/new');
        expect(getRememberedCanvasNodeMediaSrc('gen-race')).toBe('');
    });

    it('notifies listeners when the remembered url changes', () => {
        let ticks = 0;
        const stop = subscribeRememberedCanvasNodeMedia(() => {
            ticks += 1;
        });
        rememberCanvasNodeMediaSrc('upload-old', 'asset://preview/old');
        rememberCanvasNodeMediaSrc('upload-old', 'asset://preview/old');
        expect(ticks).toBe(1);
        expect(getRememberedCanvasNodeMediaSrc('upload-old')).toBe('asset://preview/old');
        forgetRememberedCanvasNodeMediaSrc('upload-old', 'asset://preview/old');
        expect(ticks).toBe(2);
        stop();
    });

    it('only wakes per-node subscribers for the matching node id', () => {
        let aTicks = 0;
        let bTicks = 0;
        const stopA = subscribeRememberedCanvasNodeMediaForNode('node-a', () => {
            aTicks += 1;
        });
        const stopB = subscribeRememberedCanvasNodeMediaForNode('node-b', () => {
            bTicks += 1;
        });
        rememberCanvasNodeMediaSrc('node-a', 'asset://preview/a');
        expect(aTicks).toBe(1);
        expect(bTicks).toBe(0);
        forgetRememberedCanvasNodeMediaSrc('node-b', 'asset://preview/b');
        expect(bTicks).toBe(0);
        forgetRememberedCanvasNodeMediaSrc('node-a', 'asset://preview/a');
        expect(aTicks).toBe(2);
        expect(bTicks).toBe(0);
        stopA();
        stopB();
    });
});
