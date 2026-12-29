import { afterEach, describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import {
    lookupHistoryOssRemoteByThumbnailStem,
    mergeExtraHistoryItemsForOssLookup,
    resolveGlobalOssThumbnailToOriginalUrl,
    setLiveHistoryListForOssLookup,
} from '../globalOssMaterial';
import { extractOssMaterialLogicalNameKey, extractOssMaterialObjectStem } from '../globalOssUploadDedup';

const ORIGINAL =
    'https://qiaodoumayijiang.online/canvas-materials/images/1788014873350-1rnaytk0-363311-22-4axuntws4_0.png';
const TRUNCATED_THUMB =
    'https://qiaodoumayijiang.online/canvas-materials/thumbnails/1788014873350';
const FULL_THUMB =
    'https://qiaodoumayijiang.online/canvas-materials/thumbnails/1788014873350-1rnaytk0-363311-22-4axuntws4_0.webp';
const LIST_COVER_OTHER_RANDOM =
    'https://qiaodoumayijiang.online/canvas-materials/thumbnails/1788014873350-9oz1wbnr-363311-22-4axuntws4_0-list.jpg';
const OTHER_ORIGINAL =
    'https://qiaodoumayijiang.online/canvas-materials/images/1788014873350-other-slot_1.png';

function historyItem(overrides: Partial<HistoryItem> = {}): HistoryItem {
    return {
        id: 'hist-1',
        type: 'image',
        time: new Date().toISOString(),
        prompt: '参考图',
        model: 'test',
        url: FULL_THUMB,
        thumbnailUrl: FULL_THUMB,
        originalUrl: ORIGINAL,
        _ossRemoteUrl: ORIGINAL,
        _ossThumbnailUrl: FULL_THUMB,
        ossUploaded: true,
        _globalOssUrlOnly: true,
        ...overrides,
    } as HistoryItem;
}

afterEach(() => {
    setLiveHistoryListForOssLookup(null);
});

describe('OSS thumbnail stem → original lookup', () => {
    it('extracts stem from truncated thumbnails URL without extension', () => {
        expect(extractOssMaterialObjectStem(TRUNCATED_THUMB)).toBe('1788014873350');
        expect(extractOssMaterialObjectStem(ORIGINAL)).toBe(
            '1788014873350-1rnaytk0-363311-22-4axuntws4_0',
        );
        expect(extractOssMaterialLogicalNameKey(ORIGINAL)).toBe('363311-22-4axuntws4_0');
        expect(extractOssMaterialLogicalNameKey(LIST_COVER_OTHER_RANDOM)).toBe(
            '363311-22-4axuntws4_0',
        );
    });

    it('maps truncated thumbnails/timestamp to the unique history original', () => {
        const items = [historyItem()];
        expect(lookupHistoryOssRemoteByThumbnailStem(TRUNCATED_THUMB, items)).toBe(ORIGINAL);
        expect(lookupHistoryOssRemoteByThumbnailStem(FULL_THUMB, items)).toBe(ORIGINAL);
    });

    it('does not guess when two originals share the same timestamp prefix', () => {
        const items = [
            historyItem(),
            historyItem({
                id: 'hist-2',
                originalUrl: OTHER_ORIGINAL,
                _ossRemoteUrl: OTHER_ORIGINAL,
                url: 'https://qiaodoumayijiang.online/canvas-materials/thumbnails/1788014873350-other-slot_1.webp',
                thumbnailUrl:
                    'https://qiaodoumayijiang.online/canvas-materials/thumbnails/1788014873350-other-slot_1.webp',
            }),
        ];
        expect(lookupHistoryOssRemoteByThumbnailStem(TRUNCATED_THUMB, items)).toBeNull();
        expect(
            lookupHistoryOssRemoteByThumbnailStem(
                'https://qiaodoumayijiang.online/canvas-materials/thumbnails/1788014873350-other-slot_1.webp',
                items,
            ),
        ).toBe(OTHER_ORIGINAL);
    });

    it('maps list.jpg with a different object random to the paired history original', () => {
        const items = [
            historyItem({
                url: LIST_COVER_OTHER_RANDOM,
                thumbnailUrl: LIST_COVER_OTHER_RANDOM,
                _ossThumbnailUrl: LIST_COVER_OTHER_RANDOM,
            }),
        ];
        expect(lookupHistoryOssRemoteByThumbnailStem(LIST_COVER_OTHER_RANDOM, items)).toBe(
            ORIGINAL,
        );
        expect(
            lookupHistoryOssRemoteByThumbnailStem(
                LIST_COVER_OTHER_RANDOM.replace(/\.jpg$/i, '.webp'),
                items,
            ),
        ).toBe(ORIGINAL);
    });

    it('maps canvas list.jpg to original via shared logical name when history thumbnail differs', () => {
        const items = [historyItem()];
        expect(lookupHistoryOssRemoteByThumbnailStem(LIST_COVER_OTHER_RANDOM, items)).toBe(
            ORIGINAL,
        );
        mergeExtraHistoryItemsForOssLookup(items);
        expect(resolveGlobalOssThumbnailToOriginalUrl(LIST_COVER_OTHER_RANDOM)).toBe(ORIGINAL);
    });

    it('resolveGlobalOssThumbnailToOriginalUrl uses live history for truncated thumbs', () => {
        setLiveHistoryListForOssLookup([historyItem()]);
        expect(resolveGlobalOssThumbnailToOriginalUrl(TRUNCATED_THUMB)).toBe(ORIGINAL);
    });
});
