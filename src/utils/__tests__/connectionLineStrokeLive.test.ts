import { afterEach, expect, it, vi } from 'vitest';
import {
    clearConnectionLineStrokeLive,
    getConnectionLineStrokeLive,
    setConnectionLineStrokeLive,
    subscribeConnectionLineStrokeLive,
} from '../connectionLineStrokeLive';

afterEach(() => {
    clearConnectionLineStrokeLive();
    vi.restoreAllMocks();
});

it('publishes live stroke width on the next animation frame', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
        cb(0);
        return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const seen: Array<number | null> = [];
    const stop = subscribeConnectionLineStrokeLive(() => {
        seen.push(getConnectionLineStrokeLive());
    });
    setConnectionLineStrokeLive(1.37);
    expect(getConnectionLineStrokeLive()).toBe(1.37);
    expect(seen).toEqual([1.37]);
    stop();
});
