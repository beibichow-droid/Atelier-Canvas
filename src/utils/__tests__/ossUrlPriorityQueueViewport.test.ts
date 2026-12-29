import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const frameBudget = vi.hoisted(() => ({ pressure: 'idle' }));
const panel = vi.hoisted(() => ({ active: false, resume: [] as Array<() => void> }));
vi.mock('../canvasDragState', async original => ({
    ...await original<typeof import('../canvasDragState')>(),
    isCanvasPanelInteracting: () => panel.active,
    awaitCanvasViewportGestureIdle: () => new Promise<void>(resolve => panel.resume.push(resolve)),
}));
vi.mock('../frameBudgetScheduler', () => ({ getFrameBudgetPressure: () => frameBudget.pressure }));

vi.mock('../canvasStorageMode', () => ({
    isCanvasLocalCacheMode: () => false,
}));

vi.mock('../canvasProjectBoot', () => ({
    isCanvasProjectBootOssDeferred: () => false,
}));

import {
    clearOssUrlPriorityQueue,
    enqueueOssUrlMapping,
    getOssUrlQueueStatus,
    initializeOssUrlPriorityQueue,
    setOssUrlQueueInteractionActive,
    updateOssUrlPriorities,
} from '../ossUrlPriorityQueue';

const VIS = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/vis.png';
const GONE = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/gone.png';
const LOW = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/low.png';

describe('oss url queue viewport + interaction', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        frameBudget.pressure = 'idle';
        setOssUrlQueueInteractionActive(false);
        clearOssUrlPriorityQueue();
    });

    beforeEach(() => {
        panel.active = false; panel.resume = [];
        frameBudget.pressure = 'idle';
        setOssUrlQueueInteractionActive(false);
        clearOssUrlPriorityQueue();
    });

    it('keeps cached covers available while deferring new mappings during sidebar scroll', async () => {
        const resolve = vi.fn(async (url: string) => `${url}?mapped`);
        initializeOssUrlPriorityQueue(resolve, 4);
        await enqueueOssUrlMapping(VIS, 'cached', 'high');
        panel.active = true;
        await expect(enqueueOssUrlMapping(VIS, 'cached-again', 'high')).resolves.toContain('mapped');
        const pending = enqueueOssUrlMapping(GONE, 'new', 'high');
        expect(resolve).toHaveBeenCalledOnce(); expect(panel.resume).toHaveLength(1);
        panel.active = false; panel.resume.shift()?.();
        await expect(pending).resolves.toContain('mapped'); expect(resolve).toHaveBeenCalledTimes(2);
    });

    it('cancels the deferred resume when the queue is cleared', async () => {
        const resolve = vi.fn(async (url: string) => url);
        initializeOssUrlPriorityQueue(resolve, 4); panel.active = true;
        const pending = enqueueOssUrlMapping(VIS, 'new', 'high');
        const rejected = expect(pending).rejects.toThrow('OSS URL queue cleared');
        clearOssUrlPriorityQueue(); panel.active = false; panel.resume.shift()?.();
        await rejected; expect(resolve).not.toHaveBeenCalled();
    });

    it.each([1, 2])('isolates old results after clear with a concurrency cap of %i', async (cap) => {
        const finish: Array<(result: string) => void> = [];
        const resolve = vi.fn(() => new Promise<string>(done => finish.push(done)));
        initializeOssUrlPriorityQueue(resolve, cap);

        const previous = enqueueOssUrlMapping(VIS, 'old-project', 'high');
        const cleared = expect(previous).rejects.toThrow('OSS URL queue cleared');
        clearOssUrlPriorityQueue();
        const current = enqueueOssUrlMapping(VIS, 'new-project', 'high');
        const startedBeforeOldFinished = resolve.mock.calls.length;
        finish[0](`${VIS}?old`);
        await cleared;
        await new Promise<void>(done => setTimeout(done, 0));

        const statusAfterOldFinished = getOssUrlQueueStatus();
        finish[1](`${VIS}?new`);
        expect(startedBeforeOldFinished).toBe(cap);
        expect(resolve).toHaveBeenCalledTimes(2);
        expect(statusAfterOldFinished).toMatchObject({ inflightCount: 1, completedCount: 0 });
        await expect(current).resolves.toBe(`${VIS}?new`);
    });

    it.each([false, true])('retries a mapping after a failure (rejected: %s)', async (reject) => {
        const resolve = vi.fn<() => Promise<string | null>>().mockResolvedValue(`${VIS}?mapped`);
        if (reject) resolve.mockRejectedValueOnce(new Error('connection reset'));
        else resolve.mockResolvedValueOnce(null);
        initializeOssUrlPriorityQueue(resolve, 2);

        const first = enqueueOssUrlMapping(VIS, 'first', 'high');
        if (reject) await expect(first).rejects.toThrow('connection reset');
        else await expect(first).resolves.toBeNull();
        await expect(enqueueOssUrlMapping(VIS, 'retry', 'high')).resolves.toBe(`${VIS}?mapped`);
        expect(resolve).toHaveBeenCalledTimes(2);
    });

    it.each([0, 150])('keeps configured concurrency for %d ms resource waits', async (duration) => {
        let now = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => now);
        initializeOssUrlPriorityQueue(async url => { now += duration; return url; }, 4);
        for (let i = 0; i < 30; i++) {
            await enqueueOssUrlMapping(VIS.replace('vis.png', `latency-${i}.png`), `n-${i}`, 'high');
        }
        expect(getOssUrlQueueStatus()).toMatchObject({ maxConcurrent: 4, effectiveMaxConcurrent: 4,
            successfulResolveCount: 30, averageResolveMs: duration });
    });

    it('uses actual frame pressure, preserves inflight work and resumes the queue after interaction', async () => {
        const releases: Array<() => void> = [];
        const started: string[] = [];
        initializeOssUrlPriorityQueue(url => new Promise(resolve => {
            started.push(url); releases.push(() => resolve(url));
        }), 4);
        frameBudget.pressure = 'critical';
        setOssUrlQueueInteractionActive(true);
        const first = enqueueOssUrlMapping(VIS, 'a', 'high');
        const second = enqueueOssUrlMapping(GONE, 'b', 'high');
        const low = enqueueOssUrlMapping(LOW, 'c', 'low');
        expect(started).toEqual([VIS]);
        expect(getOssUrlQueueStatus().effectiveMaxConcurrent).toBe(1);
        releases[0](); await first;
        await Promise.resolve(); await Promise.resolve();
        expect(started).toEqual([VIS, GONE]);
        frameBudget.pressure = 'idle';
        setOssUrlQueueInteractionActive(false);
        expect(started).toEqual([VIS, GONE, LOW]);
        expect(getOssUrlQueueStatus().effectiveMaxConcurrent).toBe(4);
        releases[1](); releases[2]();
        await Promise.all([second, low]);
    });

    it('drops queued low/deferred for unmounted nodes and keeps showing the direct url', async () => {
        let release!: (value: string) => void;
        const blocker = new Promise<string>((resolve) => {
            release = resolve;
        });
        initializeOssUrlPriorityQueue(async (url) => {
            if (url.includes('vis.png')) return blocker.then(() => `${url}?mapped`);
            return `${url}?mapped`;
        }, 1);

        const visible = enqueueOssUrlMapping(VIS, 'vis', 'high');
        const gone = enqueueOssUrlMapping(GONE, 'gone', 'low');
        await Promise.resolve();

        expect(getOssUrlQueueStatus().queuedCount).toBe(1);
        updateOssUrlPriorities(new Set(['vis']));
        await expect(gone).resolves.toBe(GONE);
        expect(getOssUrlQueueStatus().queuedCount).toBe(0);

        release(`${VIS}?mapped`);
        await expect(visible).resolves.toContain('mapped');
    });

    it('does not start low tasks while interacting, then resumes', async () => {
        const started: string[] = [];
        initializeOssUrlPriorityQueue(async (url) => {
            started.push(url);
            return `${url}?mapped`;
        }, 4);
        setOssUrlQueueInteractionActive(true);

        const low = enqueueOssUrlMapping(LOW, 'edge', 'low');
        const high = enqueueOssUrlMapping(VIS, 'vis', 'high');
        await high;

        expect(started).toEqual([VIS]);
        expect(getOssUrlQueueStatus().queuedCount).toBe(1);

        setOssUrlQueueInteractionActive(false);
        await low;
        expect(started).toEqual([VIS, LOW]);
    });
});
