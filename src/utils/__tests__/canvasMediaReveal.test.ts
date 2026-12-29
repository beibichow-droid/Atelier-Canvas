import { beforeEach, describe, expect, it } from 'vitest';
import {
    getCanvasMediaRevealStyle,
    hasCanvasGenerationResultArrived,
    isSameCanvasMediaSrc,
    pickCanvasGenerationOverlaySrc,
    beginQiaodoumayiOverlayRun,
    requestQiaodoumayiOverlayDismiss,
    runAfterCanvasImageDecoded,
    shouldReleaseQiaodoumayiOverlayAfterStop,
    shouldSkipCanvasLazyDualBuffer,
    QIAODOUMAYI_OVERLAY_IN_MS,
    QIAODOUMAYI_OVERLAY_OUT_MS,
} from '../canvasMediaReveal';
import {
    CANVAS_IMAGE_DECODE_CONCURRENCY,
    getCanvasImageDecodeGateStats,
    resetCanvasImageDecodeGateForTests,
} from '../canvasImageDecodeGate';
import { rememberCanvasNodeMediaSrc } from '../canvasNodeMediaMemory';
import { beginCanvasProjectBoot, endCanvasProjectBoot } from '../canvasProjectBoot';

describe('getCanvasMediaRevealStyle', () => {
    it('uses frosted light-shell while generating', () => {
        const style = getCanvasMediaRevealStyle({
            phase: 'idle',
            replacing: false,
            generatingShell: true,
        });
        expect(style.filter).toBe('blur(14px)');
        expect(style.transform).toBe('scale(1.1)');
        expect(style.transition).toContain('1600ms');
    });

    it('resets instantly when replacing', () => {
        const style = getCanvasMediaRevealStyle({
            phase: 'idle',
            replacing: true,
            generatingShell: false,
        });
        expect(style.opacity).toBe(0);
        expect(style.filter).toBe('blur(36px)');
        expect(style.transition).toBe('none');
    });

    it('reveals over 2000ms expo-out', () => {
        const style = getCanvasMediaRevealStyle({
            phase: 'revealing',
            replacing: false,
            generatingShell: false,
        });
        expect(style.filter).toBe('blur(0px)');
        expect(style.transform).toBe('scale(1)');
        expect(style.transition).toContain('2000ms');
        expect(style.transition).toContain('cubic-bezier(0.16, 1, 0.3, 1)');
    });

    it('skips playable video urls so overlay never loops the result clip', () => {
        expect(
            pickCanvasGenerationOverlaySrc({
                id: 'video-overlay-1',
                content: 'https://cdn.example/videos/result.mp4',
                videoPosterUrl: 'https://cdn.example/thumbnails/result.webp',
            }),
        ).toBe('https://cdn.example/thumbnails/result.webp');
        expect(
            pickCanvasGenerationOverlaySrc({
                id: 'video-overlay-2',
                content: 'https://cdn.example/videos/result.mp4',
            }),
        ).toBeUndefined();
    });

    it('prefers remembered light-shell url for overlay', () => {
        rememberCanvasNodeMediaSrc('overlay-1', 'https://cdn.example/thumbnails/a.webp');
        expect(
            pickCanvasGenerationOverlaySrc({
                id: 'overlay-1',
                content: 'https://cdn.example/images/original.png',
                thumbnailUrl: 'https://cdn.example/thumbnails/a.webp',
            }),
        ).toBe('https://cdn.example/thumbnails/a.webp');
    });

    it('treats LOD / original path variants as the same media', () => {
        expect(
            isSameCanvasMediaSrc(
                'https://cdn.example/thumbnails/a.webp?x-oss-process=image/resize,w_256',
                'https://cdn.example/thumbnails/a.webp',
            ),
        ).toBe(true);
        expect(
            isSameCanvasMediaSrc(
                'https://cdn.example/images/a.webp',
                'https://cdn.example/thumbnails/a.webp',
            ),
        ).toBe(true);
        expect(
            isSameCanvasMediaSrc(
                'https://cdn.example/thumbnails/a.webp',
                'https://cdn.example/thumbnails/b.webp',
            ),
        ).toBe(false);
    });

    it('keeps qiaodomayi overlay fade timings', () => {
        expect(QIAODOUMAYI_OVERLAY_IN_MS).toBe(1600);
        expect(QIAODOUMAYI_OVERLAY_OUT_MS).toBe(1400);
    });

    it('ignores empty dismiss targets so decode-ready can close the overlay later', () => {
        expect(() => beginQiaodoumayiOverlayRun('')).not.toThrow();
        expect(() => requestQiaodoumayiOverlayDismiss('')).not.toThrow();
        expect(() => requestQiaodoumayiOverlayDismiss()).not.toThrow();
    });
});

describe('shouldReleaseQiaodoumayiOverlayAfterStop', () => {
    it('keeps the overlay while a task is still running', () => {
        expect(shouldReleaseQiaodoumayiOverlayAfterStop({
            running: true,
            runtimeStatus: 'failed',
            hasNodeError: true,
        })).toBe(false);
    });

    it('drops the overlay as soon as the task completes', () => {
        expect(shouldReleaseQiaodoumayiOverlayAfterStop({
            running: false,
            runtimeStatus: 'completed',
            hasNodeError: false,
        })).toBe(true);
        expect(shouldReleaseQiaodoumayiOverlayAfterStop({
            running: false,
            runtimeStatus: 'generating',
            hasNodeError: true,
        })).toBe(false);
    });

    it('drops the overlay as soon as the task fails', () => {
        expect(shouldReleaseQiaodoumayiOverlayAfterStop({
            running: false,
            runtimeStatus: 'failed',
            hasNodeError: false,
        })).toBe(true);
        expect(shouldReleaseQiaodoumayiOverlayAfterStop({
            running: false,
            runtimeStatus: 'idle',
            hasNodeError: true,
        })).toBe(true);
    });
});

describe('hasCanvasGenerationResultArrived', () => {
    it('treats empty start + new image as arrived', () => {
        expect(
            hasCanvasGenerationResultArrived('', 'https://cdn.example/thumbnails/result.webp'),
        ).toBe(true);
    });

    it('ignores LOD variants of the same image', () => {
        expect(
            hasCanvasGenerationResultArrived(
                'https://cdn.example/thumbnails/a.webp',
                'https://cdn.example/images/a.webp?x-oss-process=image/resize,w_256',
            ),
        ).toBe(false);
    });

    it('detects a different result while generating', () => {
        expect(
            hasCanvasGenerationResultArrived(
                'https://cdn.example/thumbnails/old.webp',
                'https://cdn.example/thumbnails/new.webp',
            ),
        ).toBe(true);
    });
});

describe('runAfterCanvasImageDecoded', () => {
    beforeEach(() => {
        resetCanvasImageDecodeGateForTests();
    });

    it('waits for decode before continuing', async () => {
        let resolveDecode!: () => void;
        const image = {
            decode: () => new Promise<void>((resolve) => {
                resolveDecode = resolve;
            }),
        };
        let called = false;
        runAfterCanvasImageDecoded(image, () => {
            called = true;
        });
        expect(called).toBe(false);
        resolveDecode();
        await Promise.resolve();
        expect(called).toBe(true);
    });

    it('continues immediately when decode is missing', () => {
        let called = false;
        runAfterCanvasImageDecoded({} as HTMLImageElement, () => {
            called = true;
        });
        expect(called).toBe(true);
    });

    it('does not continue after cancel', async () => {
        let resolveDecode!: () => void;
        const image = {
            decode: () => new Promise<void>((resolve) => {
                resolveDecode = resolve;
            }),
        };
        let called = false;
        const cancel = runAfterCanvasImageDecoded(image, () => {
            called = true;
        });
        cancel();
        resolveDecode();
        await Promise.resolve();
        expect(called).toBe(false);
    });

    it('queues decode beyond global concurrency', async () => {
        resetCanvasImageDecodeGateForTests();
        const resolvers: Array<() => void> = [];
        const makeImage = () => ({
            decode: () => new Promise<void>((resolve) => {
                resolvers.push(resolve);
            }),
        });
        const called: boolean[] = [];
        const cancels: Array<() => void> = [];
        const total = CANVAS_IMAGE_DECODE_CONCURRENCY + 2;
        for (let i = 0; i < total; i++) {
            called[i] = false;
            cancels.push(runAfterCanvasImageDecoded(makeImage(), () => {
                called[i] = true;
            }));
        }
        await Promise.resolve();
        expect(resolvers.length).toBe(CANVAS_IMAGE_DECODE_CONCURRENCY);
        expect(getCanvasImageDecodeGateStats().queued).toBe(2);
        // 完成一个槽位后，排队者进入 decode
        resolvers[0]();
        await Promise.resolve();
        await Promise.resolve();
        expect(called[0]).toBe(true);
        expect(resolvers.length).toBe(CANVAS_IMAGE_DECODE_CONCURRENCY + 1);
        cancels.forEach((c) => c());
        resetCanvasImageDecodeGateForTests();
    });
});

describe('shouldSkipCanvasLazyDualBuffer', () => {
    beforeEach(() => {
        endCanvasProjectBoot();
    });

    it('skips dual buffer during project boot', () => {
        beginCanvasProjectBoot(10, { ossMode: false });
        expect(shouldSkipCanvasLazyDualBuffer(1)).toBe(true);
        endCanvasProjectBoot();
        expect(shouldSkipCanvasLazyDualBuffer(1)).toBe(false);
    });

    it('skips dual buffer at far / micro zoom', () => {
        expect(shouldSkipCanvasLazyDualBuffer(0.2)).toBe(true);
        expect(shouldSkipCanvasLazyDualBuffer(0.6)).toBe(true);
        expect(shouldSkipCanvasLazyDualBuffer(1.2)).toBe(false);
    });
});
