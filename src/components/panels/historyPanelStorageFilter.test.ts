import { beforeEach, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';

const state = vi.hoisted(() => ({ epoch: 0, hosts: [] as string[], filter: vi.fn() }));
vi.mock('../../utils/globalOssMaterial', () => ({ filterHistoryByCurrentStorageMode: state.filter }));
vi.mock('../../utils/mediaHostingOss', () => ({
    getOssConfigEpoch: () => state.epoch,
    getKnownQiniuCdnDomainHosts: () => [...state.hosts],
}));
import { createHistoryPanelStorageFilter } from './historyPanelStorageFilter';

const item = (id: string) => ({ id, type: 'image', status: 'completed' } as HistoryItem);
beforeEach(() => {
    state.epoch = 0; state.hosts = []; state.filter.mockReset();
    state.filter.mockImplementation((items: HistoryItem[]) => items);
});

it('classifies only new/replaced records when a generation arrives in a large history', () => {
    const filter = createHistoryPanelStorageFilter(), history = Array.from({ length: 1000 }, (_, i) => item(String(i)));
    expect(filter(history)).toEqual(history); expect(state.filter).toHaveBeenCalledTimes(1000);
    state.filter.mockClear();
    const added = item('new'), changed = { ...history[0], status: 'failed' as const };
    const next = [added, changed, ...history.slice(1)];
    expect(filter(next)).toEqual(next); expect(state.filter).toHaveBeenCalledTimes(2);
    expect(filter(next.slice(1))).toEqual(next.slice(1)); expect(state.filter).toHaveBeenCalledTimes(2);
});

it('reuses both hidden and normalized records without mutating the input', () => {
    const filter = createHistoryPanelStorageFilter(), hidden = item('hidden'), original = item('original');
    const healed = { ...original, _assetId: 'local' };
    state.filter.mockImplementation(([entry]: HistoryItem[]) => entry === hidden ? [] : [healed]);
    expect(filter([hidden, original])).toEqual([healed]);
    expect(filter([hidden, original])[0]).toBe(healed);
    expect(state.filter).toHaveBeenCalledTimes(2); expect(original._assetId).toBeUndefined();
});

it.each(['settings', 'cdn'] as const)('rechecks cached records after %s changes', change => {
    const filter = createHistoryPanelStorageFilter(), record = item('same');
    state.filter.mockReturnValue([]); expect(filter([record])).toEqual([]);
    if (change === 'settings') state.epoch++; else state.hosts = ['new-cdn.example'];
    state.filter.mockReturnValue([record]); expect(filter([record])).toEqual([record]);
    expect(state.filter).toHaveBeenCalledTimes(2);
});
