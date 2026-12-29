import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../globalOssMaterial', () => ({
    isGlobalOssUploadEnabled: () => true,
    collectOssThumbUrlsFromNode: () => [],
}));

vi.mock('../ossThumbLodUrl', () => ({
    mapUrlsToOssThumbLod: (urls: string[]) => urls,
}));

vi.mock('../canvasDragState', () => ({
    isCanvasGenerationBurst: () => false,
}));

import {
    OSS_THUMB_RING_SETTLE_MS,
    enqueueOssThumbPreload,
    getOssThumbViewportAudit,
    isOssThumbRingDeferredForTests,
    replaceOssThumbPreloadCandidates,
    resetOssThumbPreloadState,
    scheduleOssThumbPreloadAfterInteraction,
    setOssThumbPreloadPaused,
} from '../ossThumbViewport';

const VISIBLE = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/visible.webp';
const RING = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/ring.webp';

describe('oss thumb settle split', () => {
    const started: string[] = [];

    beforeEach(() => {
        started.length = 0;
        vi.useFakeTimers();
        vi.stubGlobal(
            'Image',
            class FakeImage {
                decoding = '';
                onload: (() => void) | null = null;
                onerror: (() => void) | null = null;
                set src(value: string) {
                    started.push(value);
                }
                removeAttribute() { /* abort */ }
            },
        );
        resetOssThumbPreloadState();
    });

    afterEach(() => {
        resetOssThumbPreloadState();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('does not start new loads while paused', () => {
        setOssThumbPreloadPaused(true);
        enqueueOssThumbPreload([VISIBLE], { priority: 'visible' });
        enqueueOssThumbPreload([RING], { priority: 'preload' });
        expect(started).toEqual([]);
    });

    it('starts visible thumbs right after pan, keeps ring deferred', () => {
        setOssThumbPreloadPaused(true);
        enqueueOssThumbPreload([VISIBLE], { priority: 'visible' });
        enqueueOssThumbPreload([RING], { priority: 'preload' });
        scheduleOssThumbPreloadAfterInteraction();
        expect(isOssThumbRingDeferredForTests()).toBe(true);
        // urgent pump 同步启动 visible（原始行为）
        expect(started).toEqual([VISIBLE]);

        vi.advanceTimersByTime(OSS_THUMB_RING_SETTLE_MS - 1);
        expect(started).toEqual([VISIBLE]);

        vi.advanceTimersByTime(1);
        vi.runOnlyPendingTimers();
        expect(started).toEqual([VISIBLE, RING]);
        expect(isOssThumbRingDeferredForTests()).toBe(false);
    });

    it('cancels the ring timer if panning starts again', () => {
        setOssThumbPreloadPaused(true);
        enqueueOssThumbPreload([VISIBLE], { priority: 'visible' });
        enqueueOssThumbPreload([RING], { priority: 'preload' });
        scheduleOssThumbPreloadAfterInteraction();
        expect(started).toEqual([VISIBLE]);

        setOssThumbPreloadPaused(true);
        vi.advanceTimersByTime(OSS_THUMB_RING_SETTLE_MS + 50);
        expect(started).toEqual([VISIBLE]);
    });

    it('aborts far inflight thumbs after settle, but not while panning', () => {
        replaceOssThumbPreloadCandidates({ visible: [VISIBLE], preload: [RING] });
        expect(started).toEqual([VISIBLE, RING]);
        expect(getOssThumbViewportAudit().inflightUrls).toBe(2);

        setOssThumbPreloadPaused(true);
        replaceOssThumbPreloadCandidates({ visible: [VISIBLE], preload: [] });
        expect(getOssThumbViewportAudit().inflightUrls).toBe(2);

        setOssThumbPreloadPaused(false);
        expect(getOssThumbViewportAudit().inflightUrls).toBe(1);
    });
});
