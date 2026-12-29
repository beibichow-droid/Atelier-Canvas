import { describe, expect, it, vi } from 'vitest';
import { shareLocalPreviewTask, type SharedLocalPreviewTask } from '../sharedLocalPreviewTask';
import { LocalPreviewWorkQueue } from '../localPreviewWorkQueue';

describe('shared local previews', () => {
    it.each([true, false])('keeps work used by another %s cancellable consumer', async (cancellable) => {
        const tasks = new Map<string, SharedLocalPreviewTask<string>>();
        const first = new AbortController();
        const second = new AbortController();
        let finish!: (value: string) => void;
        let sharedSignal!: AbortSignal;
        const operation = vi.fn((signal: AbortSignal) => {
            sharedSignal = signal;
            return new Promise<string>((resolve) => { finish = resolve; });
        });
        const a = shareLocalPreviewTask(tasks, 'image', operation, first.signal);
        const b = shareLocalPreviewTask(tasks, 'image', operation, cancellable ? second.signal : undefined);
        const rejected = expect(a).rejects.toMatchObject({ name: 'AbortError' });
        await Promise.resolve();
        first.abort();
        await rejected;
        expect(sharedSignal.aborted).toBe(false);
        finish('preview');
        await expect(b).resolves.toBe('preview');
        expect(operation).toHaveBeenCalledTimes(1);
        expect(tasks.size).toBe(0);
    });

    it('drops a pending job when its last consumer leaves, and allows remount', async () => {
        const tasks = new Map<string, SharedLocalPreviewTask<string>>();
        const queue = new LocalPreviewWorkQueue({
            isEnabled: () => true, shouldPause: () => false,
            waitForIdleSlice: async () => {}, minStartGapMs: 0,
        });
        let finish!: () => void;
        const blocker = queue.run(() => new Promise<void>((resolve) => { finish = resolve; }));
        await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
        const work = vi.fn(async () => 'preview');
        const operation = (signal: AbortSignal) => queue.run(work, signal);
        const controller = new AbortController();
        const old = shareLocalPreviewTask(tasks, 'asset', operation, controller.signal);
        const rejected = expect(old).rejects.toMatchObject({ name: 'AbortError' });
        await vi.waitFor(() => expect(queue.getStatus().queued).toBe(1));
        controller.abort();
        await rejected;
        expect(queue.getStatus().queued).toBe(0);
        const fresh = shareLocalPreviewTask(tasks, 'asset', operation);
        finish();
        await blocker;
        await expect(fresh).resolves.toBe('preview');
        expect(work).toHaveBeenCalledTimes(1);
    });

    it('lets started disk work finish even after its last UI consumer leaves', async () => {
        const tasks = new Map<string, SharedLocalPreviewTask<string>>();
        const queue = new LocalPreviewWorkQueue({
            isEnabled: () => true, shouldPause: () => false,
            waitForIdleSlice: async () => {}, minStartGapMs: 0,
        });
        let finish!: () => void;
        const saved = vi.fn();
        const controller = new AbortController();
        const task = shareLocalPreviewTask(tasks, 'active', (signal) => queue.run(async () => {
            await new Promise<void>((resolve) => { finish = resolve; });
            saved();
            return 'saved';
        }, signal), controller.signal);
        const rejected = expect(task).rejects.toMatchObject({ name: 'AbortError' });
        await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
        controller.abort();
        await rejected;
        finish();
        await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
        expect(queue.getStatus()).toEqual({ active: 0, queued: 0 });
    });
});
