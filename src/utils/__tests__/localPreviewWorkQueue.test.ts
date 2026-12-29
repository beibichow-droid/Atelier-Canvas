import { describe, expect, it, vi } from 'vitest';
import { LocalPreviewWorkQueue } from '../localPreviewWorkQueue';

describe('LocalPreviewWorkQueue', () => {
    it('bypasses scheduling outside local-cache mode', async () => {
        const waitForIdleSlice = vi.fn(async () => undefined);
        const operation = vi.fn(async () => 'ok');
        const queue = new LocalPreviewWorkQueue({
            isEnabled: () => false,
            waitForIdleSlice,
        });

        await expect(queue.run(operation)).resolves.toBe('ok');
        expect(operation).toHaveBeenCalledTimes(1);
        expect(waitForIdleSlice).not.toHaveBeenCalled();
    });

    it('runs local preview work one at a time and gives each task an idle slice', async () => {
        const idleResolvers: Array<() => void> = [];
        const releases: Array<() => void> = [];
        let active = 0;
        let maxActive = 0;
        const queue = new LocalPreviewWorkQueue({
            isEnabled: () => true,
            shouldPause: () => false,
            waitForGestureIdle: async () => undefined,
            waitForIdleSlice: () => new Promise<void>((resolve) => idleResolvers.push(resolve)),
            minStartGapMs: 0,
        });
        const operation = async () => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            await new Promise<void>((resolve) => releases.push(resolve));
            active -= 1;
        };

        const first = queue.run(operation);
        const second = queue.run(operation);
        await vi.waitFor(() => expect(idleResolvers).toHaveLength(1));
        expect(queue.getStatus()).toEqual({ active: 1, queued: 1 });

        idleResolvers.shift()?.();
        await vi.waitFor(() => expect(releases).toHaveLength(1));
        releases.shift()?.();

        await vi.waitFor(() => expect(idleResolvers).toHaveLength(1));
        idleResolvers.shift()?.();
        await vi.waitFor(() => expect(releases).toHaveLength(1));
        releases.shift()?.();

        await Promise.all([first, second]);
        expect(maxActive).toBe(1);
        expect(queue.getStatus()).toEqual({ active: 0, queued: 0 });
    });

    it('does not start local work while a canvas gesture is active', async () => {
        vi.useFakeTimers();
        let interacting = true;
        try {
            const operation = vi.fn(async () => undefined);
            const waitForIdleSlice = vi.fn(async () => undefined);
            const queue = new LocalPreviewWorkQueue({
                isEnabled: () => true,
                shouldPause: () => interacting,
                waitForGestureIdle: async () => undefined,
                waitForIdleSlice,
                minStartGapMs: 0,
                pauseRetryMs: 40,
            });
            const run = queue.run(operation);

            await vi.advanceTimersByTimeAsync(120);
            expect(operation).not.toHaveBeenCalled();
            expect(waitForIdleSlice).not.toHaveBeenCalled();

            interacting = false;
            await vi.advanceTimersByTimeAsync(40);
            await run;
            expect(waitForIdleSlice).toHaveBeenCalledTimes(1);
            expect(operation).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('rechecks a gesture that starts while waiting for the idle slice', async () => {
        let interacting = false;
        let releaseIdle!: () => void;
        let releaseGesture!: () => void;
        const operation = vi.fn(async () => 'preview');
        const queue = new LocalPreviewWorkQueue({
            isEnabled: () => true,
            shouldPause: () => interacting,
            waitForIdleSlice: () => new Promise<void>((resolve) => { releaseIdle = resolve; }),
            waitForGestureIdle: () => new Promise<void>((resolve) => { releaseGesture = resolve; }),
            minStartGapMs: 0,
        });
        const task = queue.run(operation);
        interacting = true;
        releaseIdle();
        await Promise.resolve();
        await Promise.resolve();
        expect(operation).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(releaseGesture).toBeTypeOf('function'));
        interacting = false;
        releaseGesture();
        await Promise.resolve();
        await Promise.resolve();
        releaseIdle();
        await expect(task).resolves.toBe('preview');
    });

    it('starts local work after maxWait even if the canvas gesture never ends', async () => {
        vi.useFakeTimers();
        try {
            const operation = vi.fn(async () => undefined);
            const queue = new LocalPreviewWorkQueue({
                isEnabled: () => true,
                shouldPause: () => true,
                waitForGestureIdle: () => new Promise<void>(() => {}),
                waitForIdleSlice: async () => undefined,
                minStartGapMs: 0,
                pauseRetryMs: 40,
                maxWaitMs: 120,
            });
            const run = queue.run(operation);
            await vi.advanceTimersByTimeAsync(80);
            expect(operation).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(200);
            await run;
            expect(operation).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('cancels an obsolete preview while waiting for an idle slice', async () => {
        let releaseIdle!: () => void;
        const queue = new LocalPreviewWorkQueue({
            isEnabled: () => true,
            shouldPause: () => false,
            waitForIdleSlice: () => new Promise<void>((resolve) => { releaseIdle = resolve; }),
            minStartGapMs: 0,
        });
        const controller = new AbortController();
        const operation = vi.fn(async () => 'obsolete');
        const task = queue.run(operation, controller.signal);
        const rejected = expect(task).rejects.toMatchObject({ name: 'AbortError' });
        controller.abort();
        await rejected;
        releaseIdle();
        await vi.waitFor(() => expect(queue.getStatus()).toEqual({ active: 0, queued: 0 }));
        expect(operation).not.toHaveBeenCalled();
    });
});

    it('starts higher-priority preview work before earlier low-priority work', async () => {
        const idleResolvers: Array<() => void> = [];
        const order: string[] = [];
        let releaseBlock!: () => void;
        const queue = new LocalPreviewWorkQueue({
            isEnabled: () => true,
            shouldPause: () => false,
            waitForGestureIdle: async () => undefined,
            waitForIdleSlice: () => new Promise<void>((resolve) => idleResolvers.push(resolve)),
            minStartGapMs: 0,
        });
        // 先占住并发槽，再入队低/高优，验证排队重排（已开工任务不抢占）
        const block = queue.run(() => new Promise<void>((r) => { releaseBlock = r; }));
        await vi.waitFor(() => expect(idleResolvers).toHaveLength(1));
        idleResolvers.shift()?.();
        await vi.waitFor(() => expect(releaseBlock).toBeTypeOf('function'));
        const low = queue.run(async () => { order.push('low'); }, undefined, 0);
        const high = queue.run(async () => { order.push('high'); }, undefined, 10);
        releaseBlock();
        await block;
        await vi.waitFor(() => expect(idleResolvers).toHaveLength(1));
        idleResolvers.shift()?.();
        await high;
        await vi.waitFor(() => expect(idleResolvers).toHaveLength(1));
        idleResolvers.shift()?.();
        await low;
        expect(order).toEqual(['high', 'low']);
    });

