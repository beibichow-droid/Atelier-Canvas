import { describe, expect, it, vi } from 'vitest';
import { subscribeProductionOutputs } from '../productionOutputs/productionOutputSubscription';
import { PRODUCTION_DELIVERY_RETRY_EVENT } from '../../utils/productionRecovery';

describe('production output subscriptions', () => {
    it('subscribes once to queue/run events and releases every source on cleanup', () => {
        const target = new EventTarget(), changed = vi.fn(), retry = vi.fn(), report = vi.fn();
        const cleanQueue = vi.fn(), cleanRun = vi.fn();
        const queue = vi.fn(() => cleanQueue), runs = vi.fn(() => cleanRun);
        const stop = subscribeProductionOutputs({ target, queue, runs, changed, retry, report });
        expect(queue).toHaveBeenCalledWith(changed); expect(runs).toHaveBeenCalledWith(changed);
        const event = new Event(PRODUCTION_DELIVERY_RETRY_EVENT);
        Object.assign(event, { detail: { runId: 'run', directory: 'D:/outputs' } });
        target.dispatchEvent(event);
        expect(retry).toHaveBeenCalledWith({ runId: 'run', directory: 'D:/outputs' });
        stop(); target.dispatchEvent(event);
        expect(retry).toHaveBeenCalledOnce();
        expect(cleanQueue).toHaveBeenCalledOnce(); expect(cleanRun).toHaveBeenCalledOnce();
    });
    it('contains malformed-event handler errors', () => {
        const target = new EventTarget(), report = vi.fn();
        const stop = subscribeProductionOutputs({ target, queue: () => () => {}, runs: () => () => {}, changed: vi.fn(),
            retry: () => { throw new Error('bad event'); }, report });
        target.dispatchEvent(new Event(PRODUCTION_DELIVERY_RETRY_EVENT));
        expect(report).toHaveBeenCalledWith(expect.objectContaining({ message: 'bad event' }));
        stop();
    });
});
