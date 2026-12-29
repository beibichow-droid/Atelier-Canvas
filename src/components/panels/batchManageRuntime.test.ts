import { describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import { createBatchMediaQueue, formatMaterialDuration, indexBatchAssetOwners, matchesBatchLibraryFilters, readBatchCatalogPages, type BatchItemResolvePatch } from './batchManageRuntime';

vi.mock('../../utils/yieldToMain', () => ({ yieldToMain: vi.fn(async () => {}) }));

const item = (id: string, fields: Partial<HistoryItem> = {}): HistoryItem => ({
    id, type: 'image', url: `https://example.test/${id}.png`, time: '', modelName: 'test', status: 'completed', progress: 100, ...fields,
});
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

describe('material filter metadata', () => {
    const now = Date.UTC(2026, 9, 27);
    it('combines model, age and actual media ratio', () => {
        const h = item('a', { modelName: 'model', timestamp: now - 3 * 86400000, width: 1920, height: 1080 });
        expect(matchesBatchLibraryFilters(h, 'model', 7, '16:9', now)).toBe(true);
        expect(matchesBatchLibraryFilters(h, 'different', 7, '16:9', now)).toBe(false);
        expect(matchesBatchLibraryFilters(h, 'model', 1, '16:9', now)).toBe(false);
        expect(matchesBatchLibraryFilters(h, 'model', 7, '9:16', now)).toBe(false);
    });
    it('does not treat audio or unknown dimensions as a square image', () => {
        for (const h of [item('a'), item('b', { ratio: 'auto' }), item('c', { type: 'audio', ratio: '1:1' })]) {
            expect(matchesBatchLibraryFilters(h, '', 0, '1:1', now)).toBe(false);
        }
        expect(matchesBatchLibraryFilters(item('mj', { mjRatio: '16:9', mjImages: ['one', 'two'] }), '', 0, '16:9', now)).toBe(true);
    });
    it('shows only a known media duration, never the generation time', () => {
        expect(formatMaterialDuration(75.8)).toBe('1:15');
        for (const n of [undefined, 0, -1, NaN, Infinity]) expect(formatMaterialDuration(n)).toBe('');
    });
});

describe('material catalog paging', () => {
    it('publishes the first page before the last page and keeps old searchable items', async () => {
        let finish!: (page: { items: HistoryItem[]; offset: number; limit: number; hasMore: boolean }) => void;
        const load = vi.fn(async (offset: number) => offset === 0
            ? { items: [item('recent')], offset: 0, limit: 500, hasMore: true }
            : new Promise<{ items: HistoryItem[]; offset: number; limit: number; hasMore: boolean }>(resolve => { finish = resolve; }));
        const publish = vi.fn();
        const result = readBatchCatalogPages(load, publish, () => true);
        await settle();
        expect(publish).toHaveBeenCalledTimes(1);
        expect(publish.mock.calls[0][1]).toBe(true);
        finish({ items: [item('old', { prompt: 'old searchable material' })], offset: 500, limit: 500, hasMore: false });
        await result;
        expect(publish.mock.calls[1][0].items[0].prompt).toBe('old searchable material');
        expect(publish.mock.calls[1][1]).toBe(false);
    });

    it('advances by SQL offsets even when a page is filtered empty', async () => {
        const load = vi.fn(async (offset: number) => ({ items: [], offset, limit: 500, hasMore: offset < 1000 }));
        await readBatchCatalogPages(load, () => {}, () => true);
        expect(load.mock.calls.map(([offset]) => offset)).toEqual([0, 500, 1000]);
    });

    it('does not publish a page from a closed library or previous storage mode', async () => {
        let current = true;
        const publish = vi.fn();
        await readBatchCatalogPages(async () => {
            current = false;
            return { items: [item('stale')], offset: 0, limit: 500, hasMore: true };
        }, publish, () => current);
        expect(publish).not.toHaveBeenCalled();
    });

    it('propagates page failures instead of calling a partial catalog complete', async () => {
        await expect(readBatchCatalogPages(async () => { throw Error('disk read'); }, vi.fn(), () => true)).rejects.toThrow('disk read');
    });
});

describe('material media refresh', () => {
    it('maps shared, MJ, audio and thumbnail assets to only their actual owners', () => {
        const a = item('a', { _assetId: 'shared', _mjAssetIds: ['mj-1', 'mj-2'] });
        const b = item('b', { _assetId: 'shared', _audioAssetId: 'speech' });
        const c = item('c');
        const owners = indexBatchAssetOwners([a, b, c]);
        expect(owners.get('shared')).toEqual([a, b]);
        expect(owners.get('preview_mj-2')).toEqual([a]);
        expect(owners.get('speech_thumbnail')).toEqual([b]);
        expect(owners.get(a.url)).toEqual([a]);
        expect(owners.get('unrelated')).toBeUndefined();
    });

    it('reuses resolved covers and refreshes only the updated item', async () => {
        const resolve = vi.fn(async (h: HistoryItem) => ({ main: h.url }));
        const apply = vi.fn();
        const queue = createBatchMediaQueue(resolve, apply, vi.fn());
        const a = item('a'), b = item('b');
        queue.request(a); queue.request(b); await settle();
        queue.request(a); queue.request(b); queue.refresh(item('unvisited')); await settle();
        expect(resolve).toHaveBeenCalledTimes(2);
        queue.refresh(a); await settle();
        expect(resolve.mock.calls.map(([h]) => h.id)).toEqual(['a', 'b', 'a']);
        expect(apply).toHaveBeenCalledTimes(3);
    });

    it('resolves a new result for the same task without manual refresh', async () => {
        const resolve = vi.fn(async (h: HistoryItem) => ({ main: h.url }));
        const queue = createBatchMediaQueue(resolve, vi.fn(), vi.fn());
        queue.request(item('a', { status: 'generating', url: '' })); await settle();
        queue.request(item('a')); await settle();
        expect(resolve).toHaveBeenCalledTimes(2);
    });

    it('bounds concurrency, coalesces refreshes, and discards old work after closing', async () => {
        const finishes: Array<(patch: BatchItemResolvePatch) => void> = [];
        const resolve = vi.fn(() => new Promise<BatchItemResolvePatch>(done => finishes.push(done)));
        const apply = vi.fn();
        const queue = createBatchMediaQueue(resolve, apply, vi.fn());
        for (let i = 0; i < 30; i++) queue.request(item(String(i)));
        expect(resolve).toHaveBeenCalledTimes(10);
        queue.refresh(item('0')); queue.refresh(item('0'));
        finishes[0]({ main: 'old' }); await settle();
        expect(resolve).toHaveBeenCalledTimes(11);
        queue.reset();
        queue.request(item('new'));
        for (const done of finishes.slice(1, 11)) done({ main: 'stale' });
        await settle();
        expect(apply.mock.calls.map(([id]) => id)).toEqual(['0']);
        expect(resolve).toHaveBeenCalledTimes(12);
        finishes[11]({ main: 'new' }); await settle();
        expect(apply).toHaveBeenLastCalledWith('new', { main: 'new' });
    });

    it('releases the queue after a failure and allows a retry', async () => {
        const resolve = vi.fn().mockRejectedValueOnce(Error('missing')).mockResolvedValue({ main: 'ready' });
        const error = vi.fn(), apply = vi.fn();
        const queue = createBatchMediaQueue(resolve, apply, error);
        queue.request(item('a')); await settle();
        queue.request(item('a')); await settle();
        expect(error).toHaveBeenCalledTimes(1);
        expect(apply).toHaveBeenCalledWith('a', { main: 'ready' });
    });
});
