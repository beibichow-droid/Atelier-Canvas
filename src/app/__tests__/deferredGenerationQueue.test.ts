import { describe, expect, it, vi } from 'vitest';
import { createDeferredGenerationQueue } from '../generation/deferredGenerationQueue';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { generationGate } from './generationDispatchTestRuntime';

function setup() {
    const document = createGenerationDocumentSession(); document.commit('a', false);
    const mount = vi.fn(), queue = createDeferredGenerationQueue<{ value: string }>(document, mount);
    document.subscribe(queue.cancelStale);
    return { document, queue, mount };
}
describe('deferred generation admission', () => {
    it('runs pre-ready operations in order, resolves independently and uses refreshed APIs', async () => {
        const { queue, mount } = setup(), order: number[] = [];
        const a = queue.run((api) => { order.push(1); return api.value + '1'; });
        const b = queue.run((api) => { order.push(2); return Promise.resolve(api.value + '2'); });
        expect(order).toEqual([]); expect(mount).toHaveBeenCalledTimes(2);
        queue.ready({ value: 'old' });
        expect(await Promise.all([a, b])).toEqual(['old1', 'old2']); expect(order).toEqual([1, 2]);
        queue.ready({ value: 'new' });
        expect(queue.run((api) => api.value)).toBe('new');
    });
    it('rejects queued old-project work immediately and waits for the new runner API', async () => {
        const { document, queue } = setup(), execute = vi.fn((api: { value: string }) => api.value);
        const pending = Promise.resolve(queue.run(execute));
        const rejected = expect(pending).rejects.toThrow('项目已切换');
        document.commit('b', false); await rejected;
        queue.ready({ value: 'b' }); expect(execute).not.toHaveBeenCalled();
        document.commit('c', false);
        const next = queue.run(execute); expect(execute).not.toHaveBeenCalled();
        queue.ready({ value: 'c' }); expect(await next).toBe('c');
    });
    it('checks each operation if the first ready callback switches projects synchronously', async () => {
        const { document, queue } = setup();
        const first = queue.run(() => { document.commit('b', false); return 'submitted'; });
        const secondExecute = vi.fn();
        const second = Promise.resolve(queue.run(secondExecute));
        const rejected = expect(second).rejects.toThrow('已切换');
        queue.ready({ value: 'a' }); expect(await first).toBe('submitted'); await rejected;
        expect(secondExecute).not.toHaveBeenCalled();
    });
    it('rejects pending work on unmount, without cancelling already-submitted work', async () => {
        const { queue } = setup(), gate = generationGate();
        const pending = Promise.resolve(queue.run(() => 1)), rejected = expect(pending).rejects.toThrow('已卸载');
        queue.dispose(); await rejected;
        queue.ready({ value: 'a' });
        const started = queue.run(() => gate.promise); queue.dispose();
        gate.resolve(); await expect(started).resolves.toBeUndefined();
    });
    it('does not let a synchronous or asynchronous failure break other queued calls', async () => {
        const { queue } = setup();
        const sync = Promise.resolve(queue.run(() => { throw new Error('sync'); }));
        const async = Promise.resolve(queue.run(() => Promise.reject(new Error('async'))));
        const checks = [expect(sync).rejects.toThrow('sync'), expect(async).rejects.toThrow('async')];
        const good = queue.run(() => 'ok'); queue.ready({ value: 'a' });
        await Promise.all(checks); expect(await good).toBe('ok');
    });
    it('rejects loading or disposed documents before mounting a runner', () => {
        const { document, queue, mount } = setup();
        document.commit('a', true); expect(() => queue.run(() => 1)).toThrow('尚未就绪');
        document.dispose(); expect(() => queue.run(() => 1)).toThrow('尚未就绪');
        expect(mount).not.toHaveBeenCalled();
    });
});
