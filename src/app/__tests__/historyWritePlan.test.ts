import { describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import { planHistoryWrite, type HistoryWritePolicy } from '../history/historyWritePlan';
import { healStaleGeneratingHistoryList, clearStaleHealFinishedAt, unmarkHistoryTaskPollingTerminal } from '../../utils/historyTaskLifecycle';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';

const item = (id: string, extra: Partial<HistoryItem> = {}) => ({ id, type: 'image', status: 'generating', progress: 0, prompt: 'test', ...extra } as HistoryItem);
const policy = (open = true): HistoryWritePolicy => ({ open: () => open, heal: vi.fn(items => items), pack: vi.fn(items => items.slice(0, 1)) });

describe('history write normalization', () => {
    it('leaves a no-op untouched, without healing, packing or runtime work', () => {
        const previous = [item('a')], p = policy(false), result = planHistoryWrite(previous, previous, 'update', p);
        expect(result).toEqual({ next: previous, runtime: [], removed: [], duplicates: [] });
        expect(result.next).toBe(previous); expect(p.heal).not.toHaveBeenCalled(); expect(p.pack).not.toHaveBeenCalled();
    });
    it('routes changed percentages to runtime while preserving the App snapshot identity', () => {
        const a = item('a'), b = item('b'), previous = [a, b], next = [a, { ...b, progress: 60 }], p = policy();
        const result = planHistoryWrite(previous, next, 'update', p);
        expect(result.next).toBe(previous); expect(result.runtime).toEqual([next[1]]); expect(p.heal).not.toHaveBeenCalled();
    });
    it('does not call 100 percent without a result completed', () => {
        const previous = [item('a')], p = { ...policy(), heal: healStaleGeneratingHistoryList };
        const result = planHistoryWrite(previous, [{ ...previous[0], progress: 100 }], 'update', p);
        expect(result.next).toBe(previous); expect(result.runtime[0].status).toBe('generating');
    });
    it('heals a stale generating item even if the only incoming change is its percentage', () => {
        const id = 'write-plan-stale', previous = [item(id, { url: 'https://example.test/result.png', durationMs: 500, generationTime: '500ms' })];
        const result = planHistoryWrite(previous, [{ ...previous[0], progress: 99 }], 'update', { ...policy(), heal: healStaleGeneratingHistoryList });
        expect(result.next[0]).toMatchObject({ status: 'completed', progress: 100, durationMs: 500 });
        expect(result.runtime[0]).toBe(result.next[0]); clearStaleHealFinishedAt(id); unmarkHistoryTaskPollingTerminal(id);
    });
    it.each(['status', 'errorMsg', 'remoteTaskId', 'sourceNodeId'] as const)('publishes and synchronizes a %s change', field => {
        const previous = [item('a')], value = field === 'status' ? 'failed' : 'changed';
        const next = [{ ...previous[0], [field]: value }], result = planHistoryWrite(previous, next, 'update', policy());
        expect(result.next).not.toBe(previous); expect(result.runtime).toEqual(next);
    });
    it('publishes metadata changes without unnecessary runtime notifications', () => {
        const previous = [item('a')], next = [{ ...previous[0], prompt: 'edited', thumbnailUrl: 'thumb' }];
        const result = planHistoryWrite(previous, next, 'update', policy());
        expect(result.next[0]).toBe(next[0]); expect(result.runtime).toEqual([]);
    });
    it('preserves frozen duration and display time across late writes', () => {
        const previous = [item('a', { durationMs: 2500, generationTime: '2.5s' })];
        const result = planHistoryWrite(previous, [item('a', { status: 'completed', durationMs: 9000, generationTime: '9s' })], 'update', policy());
        expect(result.next[0]).toMatchObject({ durationMs: 2500, generationTime: '2.5s', status: 'completed' });
    });
    it('does not clone every unchanged item with a frozen duration', () => {
        const old = item('a', { status: 'completed', durationMs: 5000, generationTime: '5s' });
        const result = planHistoryWrite([old], [old, item('b')], 'update', policy());
        expect(result.next[0]).toBe(old);
    });
    it('keeps the incoming display time when the old frozen numeric duration has none', () => {
        const result = planHistoryWrite([item('a', { durationMs: 2000 })], [item('a', { durationMs: 9000, generationTime: 'formatted' })], 'update', policy());
        expect(result.next[0]).toMatchObject({ durationMs: 2000, generationTime: 'formatted' });
    });
    it('keeps the first duplicate and never reports duplicate filtering as deletion', () => {
        const first = item('a'), previous = [first, { ...first }];
        const result = planHistoryWrite(previous, [...previous], 'update', policy());
        expect(result.next).toEqual([first]); expect(result.duplicates).toEqual(['a']); expect(result.removed).toEqual([]);
    });
    it('collects real removed items only for an open-panel update', () => {
        const a = item('a'), b = item('b');
        expect(planHistoryWrite([a, b], [b], 'update', policy()).removed).toEqual([a]);
        expect(planHistoryWrite([a, b], [b], 'storage', policy()).removed).toEqual([]);
        expect(planHistoryWrite([a, b], [b], 'update', policy(false)).removed).toEqual([]);
    });
    it('does not interpret same-size task replacement as the legacy delete command', () => {
        expect(planHistoryWrite([item('old')], [item('new')], 'update', policy()).removed).toEqual([]);
    });
    it('packs the closed panel but synchronizes all normalized tasks before packing', () => {
        const a = item('a'), b = item('b'), result = planHistoryWrite([], [a, b], 'update', policy(false));
        expect(result.next).toEqual([a]); expect(result.runtime).toEqual([a, b]); expect(result.removed).toEqual([]);
    });
    it('uses the real cold-index policy without dropping generating tasks or marking trimmed records deleted', () => {
        const a = item('a', { status: 'completed' }), b = item('b', { status: 'completed' }), live = item('live');
        const result = planHistoryWrite([a, b, live], [a, b, live], 'update', {
            ...policy(false), pack: items => packHistoryForClosedPanelMemory(items, { maxCompleted: 1 }),
        });
        expect(result.next.map(h => h.id)).toContain('live'); expect(result.next).toHaveLength(2); expect(result.removed).toEqual([]);
    });
});
