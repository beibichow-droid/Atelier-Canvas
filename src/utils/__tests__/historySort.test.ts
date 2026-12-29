import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import {
    formatHistoryItemDisplayTime,
    getHistoryItemSortTime,
    sortHistoryItemsNewestFirst,
} from '../historySort';
import { packHistoryForClosedPanelMemory } from '../historyListLoadPolicy';

function item(partial: Partial<HistoryItem> & Pick<HistoryItem, 'id'>): HistoryItem {
    return {
        type: 'video',
        url: '',
        time: '10:00:00',
        status: 'completed',
        progress: 100,
        modelName: 'test',
        ...partial,
    };
}

describe('historySort cross-day', () => {
    const todayMorning = new Date(2026, 6, 22, 10, 48, 4).getTime();
    const yesterdayEvening = new Date(2026, 6, 21, 22, 0, 0).getTime();
    const yesterdayMorning = new Date(2026, 6, 21, 10, 48, 0).getTime();
    const now = new Date(2026, 6, 22, 11, 44, 0).getTime();

    it('sorts by absolute date+time, not clock-of-day', () => {
        const items = [
            item({ id: 'old-eve', time: '22:00:00', startTime: yesterdayEvening }),
            item({ id: 'today', time: '10:48:04', startTime: todayMorning, timestamp: todayMorning }),
            item({ id: 'old-am', time: '10:48:00', startTime: yesterdayMorning }),
        ];
        const sorted = sortHistoryItemsNewestFirst(items);
        expect(sorted.map((h) => h.id)).toEqual(['today', 'old-eve', 'old-am']);
    });

    it('does not treat HH:mm:ss-only as today (avoids mixing into clock buckets)', () => {
        const clockOnly = item({ id: 'clock', time: '22:00:00' });
        const today = item({
            id: 'today',
            time: '10:48:04',
            startTime: todayMorning,
            timestamp: todayMorning,
        });
        expect(getHistoryItemSortTime(clockOnly, now)).toBe(0);
        const sorted = sortHistoryItemsNewestFirst([clockOnly, today]);
        expect(sorted[0].id).toBe('today');
        expect(sorted[1].id).toBe('clock');
    });

    it('prefers real startTime over fake today timestamp from old self-heal', () => {
        const fakeTodayTs = new Date(2026, 6, 22, 10, 48, 0).getTime();
        const sorted = sortHistoryItemsNewestFirst([
            item({
                id: 'corrupted',
                time: '10:48:00',
                timestamp: fakeTodayTs,
                startTime: yesterdayMorning,
            }),
            item({ id: 'today', time: '10:48:04', startTime: todayMorning }),
        ]);
        expect(sorted.map((h) => h.id)).toEqual(['today', 'corrupted']);
        expect(getHistoryItemSortTime(sorted[1], now)).toBe(yesterdayMorning);
    });

    it('ignores fake today timestamp when there is no startTime', () => {
        const fakeTodayTs = new Date(2026, 6, 22, 22, 0, 0).getTime();
        const corrupted = item({ id: 'fake', time: '22:00:00', timestamp: fakeTodayTs });
        expect(getHistoryItemSortTime(corrupted, now)).toBe(0);
        const today = item({
            id: 'today',
            time: '10:48:04',
            startTime: todayMorning,
            timestamp: todayMorning,
        });
        expect(sortHistoryItemsNewestFirst([corrupted, today], now)[0].id).toBe('today');
    });

    it('formatHistoryItemDisplayTime shows date when not today', () => {
        expect(
            formatHistoryItemDisplayTime(
                item({ id: 'a', time: '10:48:04', startTime: todayMorning }),
                now
            )
        ).toBe('10:48:04');
        expect(
            formatHistoryItemDisplayTime(
                item({ id: 'b', time: '22:00:00', startTime: yesterdayEvening }),
                now
            )
        ).toBe('07-21 22:00:00');
    });

    it('packHistoryForClosedPanelMemory keeps startTime and timestamp', () => {
        const packed = packHistoryForClosedPanelMemory([
            item({
                id: 'c0',
                time: '10:48:04',
                startTime: todayMorning,
                timestamp: todayMorning,
                _assetId: 'c0',
                prompt: 'p',
            }),
        ]);
        expect(packed[0].startTime).toBe(todayMorning);
        expect(packed[0].timestamp).toBe(todayMorning);
    });
});
