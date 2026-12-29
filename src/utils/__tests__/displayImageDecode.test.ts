import { beforeEach, describe, expect, it, vi } from 'vitest';

const workers = vi.hoisted(() => [] as Array<{
    onmessage?: (event: { data: unknown }) => void;
    onerror?: () => void;
    postMessage: ReturnType<typeof vi.fn>;
    terminate: ReturnType<typeof vi.fn>;
}>);

vi.mock('../../workers/thumbnailWorker.ts?worker&inline', () => ({
    default: class {
        onmessage?: (event: { data: unknown }) => void;
        onerror?: () => void;
        postMessage = vi.fn();
        terminate = vi.fn();
        constructor() { workers.push(this); }
    },
}));

async function loadDecoder() {
    return import('../displayImageDecode');
}

function finish(index: number, thumbnailData = 'data:image/png;base64,preview') {
    const worker = workers.at(-1)!;
    const { id } = worker.postMessage.mock.calls[index][0];
    worker.onmessage!({ data: { type: 'result', id, thumbnailData } });
}

beforeEach(() => {
    vi.resetModules();
    workers.length = 0;
});

describe('display image decode memory lifecycle', () => {
    it('bounds source keys as well as previews, preserving recently used entries', async () => {
        const decoder = await loadDecoder();
        const sources = Array.from({ length: 5 }, (_, i) => `data:image/png;base64,${i}${'a'.repeat(17 * 1024 * 1024)}`);
        for (let i = 0; i < 3; i += 1) {
            const pending = decoder.decodeDisplayImageUrl(sources[i]);
            finish(i);
            await pending;
        }
        expect(decoder.peekDisplayDecodeCache(sources[0])).toBeTruthy();
        for (let i = 3; i < sources.length; i += 1) {
            const pending = decoder.decodeDisplayImageUrl(sources[i]);
            finish(i);
            await pending;
        }
        expect(decoder.peekDisplayDecodeCache(sources[1])).toBeNull();
        expect(decoder.peekDisplayDecodeCache(sources[2])).toBeNull();
        expect(decoder.peekDisplayDecodeCache(sources[0])).toBeTruthy();
        expect(decoder.peekDisplayDecodeCache(sources[4])).toBeTruthy();
    });

    it('returns an oversized result without evicting the reusable cache', async () => {
        const decoder = await loadDecoder();
        const small = decoder.decodeDisplayImageUrl('blob:small');
        finish(0);
        await small;
        const source = `data:image/png;base64,${'b'.repeat(65 * 1024 * 1024)}`;
        const large = decoder.decodeDisplayImageUrl(source);
        finish(1, 'large-preview');
        expect(await large).toBe('large-preview');
        expect(decoder.peekDisplayDecodeCache(source)).toBeNull();
        expect(decoder.peekDisplayDecodeCache('blob:small')).toBeTruthy();
    });

    it('shares concurrent decoding and separates dimensions and quality', async () => {
        const decoder = await loadDecoder();
        const first = decoder.decodeDisplayImageUrl('blob:shared');
        const second = decoder.decodeDisplayImageUrl('blob:shared');
        expect(workers[0].postMessage).toHaveBeenCalledTimes(1);
        finish(0, 'shared-preview');
        expect(await Promise.all([first, second])).toEqual(['shared-preview', 'shared-preview']);
        expect(await decoder.decodeDisplayImageUrl('blob:shared')).toBe('shared-preview');
        const resized = decoder.decodeDisplayImageUrl('blob:shared', 128);
        const quality = decoder.decodeDisplayImageUrl('blob:shared', 1600, 0.5);
        expect(workers[0].postMessage).toHaveBeenCalledTimes(3);
        finish(1, 'resized');
        finish(2, 'quality');
        expect(await Promise.all([resized, quality])).toEqual(['resized', 'quality']);
    });

    it('lets active and queued consumers finish after cleanup without refilling caches', async () => {
        const decoder = await loadDecoder();
        const pending = ['blob:a', 'blob:b', 'blob:c'].map(source => decoder.decodeDisplayImageUrl(source));
        expect(workers[0].postMessage).toHaveBeenCalledTimes(2);
        decoder.clearDisplayDecodeCache();
        finish(0); finish(1); finish(2);
        await Promise.all(pending);
        for (const source of ['blob:a', 'blob:b', 'blob:c']) {
            expect(decoder.peekDisplayDecodeCache(source)).toBeNull();
        }
        const retry = decoder.decodeDisplayImageUrl('blob:a');
        finish(3);
        await retry;
        expect(decoder.peekDisplayDecodeCache('blob:a')).toBeTruthy();
    });

    it('releases queued sources on worker failure and creates a fresh worker on retry', async () => {
        const decoder = await loadDecoder();
        const pending = ['blob:a', 'blob:b', 'blob:c'].map(source => decoder.decodeDisplayImageUrl(source));
        const results = Promise.allSettled(pending);
        workers[0].onerror!();
        expect(workers[0].terminate).toHaveBeenCalledOnce();
        expect((await results).every(result => result.status === 'rejected')).toBe(true);
        const retry = decoder.decodeDisplayImageUrl('blob:c');
        expect(workers).toHaveLength(2);
        finish(0, 'recovered');
        expect(await retry).toBe('recovered');
    });

    it('releases an idle worker during cleanup and still permits subsequent decoding', async () => {
        const decoder = await loadDecoder();
        const first = decoder.decodeDisplayImageUrl('blob:a');
        finish(0);
        await first;
        decoder.clearDisplayDecodeCache();
        expect(workers[0].terminate).toHaveBeenCalledOnce();
        const second = decoder.decodeDisplayImageUrl('blob:a');
        expect(workers).toHaveLength(2);
        finish(0);
        await second;
        expect(decoder.peekDisplayDecodeCache('blob:a')).toBeTruthy();
    });
});
