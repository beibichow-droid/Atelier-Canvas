import { describe, expect, it, vi } from 'vitest';
import { createCanvasBridgeRequestRegistry } from '../canvasAgent/canvasBridgeRequestRegistry';
import type { CanvasBridgeExecutionOutcome } from '../canvasAgent/canvasBridgeExecutionTypes';

describe('canvas bridge request registry', () => {
    it('coalesces duplicate in-flight requests and isolates each consumer receipt', async () => {
        const registry = createCanvasBridgeRequestRegistry(), session = {};
        let finish!: (result: CanvasBridgeExecutionOutcome) => void;
        const execute = vi.fn(() => new Promise<CanvasBridgeExecutionOutcome>((resolve) => { finish = resolve; }));
        const first = registry(session, 'p', 'r', () => true, execute);
        const second = registry(session, 'p', 'r', () => true, execute);
        expect(execute).toHaveBeenCalledOnce();
        finish({ cacheable: true, result: { ok: true, submittedNodeIds: ['node'] } });
        const a = await first, b = await second;
        a.submittedNodeIds!.push('mutated');
        expect(b.submittedNodeIds).toEqual(['node']);
        expect((await registry(session, 'p', 'r', () => true, execute)).submittedNodeIds).toEqual(['node']);
        expect(execute).toHaveBeenCalledOnce();
    });
    it('reserves the request before invoking a synchronously reentrant executor', async () => {
        const registry = createCanvasBridgeRequestRegistry(), session = {}, duplicate = vi.fn();
        let reentrant: ReturnType<typeof registry>;
        const first = registry(session, 'p', 'r', () => true, async () => {
            reentrant = registry(session, 'p', 'r', () => true, duplicate);
            return { cacheable: true, result: { ok: true } };
        });
        expect(await first).toEqual({ ok: true });
        expect(await reentrant!).toEqual({ ok: true });
        expect(duplicate).not.toHaveBeenCalled();
    });
    it('isolates replacement document sessions, even with the same null project ID', async () => {
        const registry = createCanvasBridgeRequestRegistry(), first = {}, second = {};
        const execute = vi.fn(async () => ({ cacheable: true, result: { ok: true } }));
        await registry(first, null, 'same-request', () => true, execute);
        await registry(second, null, 'same-request', () => true, execute);
        expect(execute).toHaveBeenCalledTimes(2);
    });
    it('does not cache expired or retryable outcomes and clears rejected in-flight entries', async () => {
        const registry = createCanvasBridgeRequestRegistry(), session = {};
        const execute = vi.fn(async () => ({ cacheable: true, result: { ok: true } }));
        await registry(session, 'p', 'r', () => false, execute);
        await registry(session, 'p', 'r', () => true, execute);
        expect(execute).toHaveBeenCalledTimes(2);
        const fail = vi.fn(async () => { throw new Error('crash'); });
        expect(await registry(session, 'p', 'failure', () => true, fail)).toMatchObject({ ok: false });
        expect(await registry(session, 'p', 'failure', () => true, fail)).toMatchObject({ ok: false });
        expect(fail).toHaveBeenCalledTimes(2);
    });
    it('does not deduplicate empty request IDs', async () => {
        const registry = createCanvasBridgeRequestRegistry(), session = {};
        const execute = vi.fn(async () => ({ cacheable: true, result: { ok: true } }));
        await Promise.all([registry(session, 'p', '', () => true, execute), registry(session, 'p', '', () => true, execute)]);
        expect(execute).toHaveBeenCalledTimes(2);
    });
    it('retains the 100-receipt FIFO bound per document session', async () => {
        const registry = createCanvasBridgeRequestRegistry(), session = {};
        const execute = vi.fn(async () => ({ cacheable: true, result: { ok: true } }));
        for (let i = 0; i < 101; i++) await registry(session, 'p', String(i), () => true, execute);
        await registry(session, 'p', '100', () => true, execute);
        expect(execute).toHaveBeenCalledTimes(101);
        await registry(session, 'p', '0', () => true, execute);
        expect(execute).toHaveBeenCalledTimes(102);
    });
});
