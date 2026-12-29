import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { isGeneratingHistoryProgressOnlyUpdate } from '../historyProgressCommitPolicy';

function historyItem(overrides: Partial<HistoryItem> = {}): HistoryItem {
    return {
        id: 'task-1',
        type: 'image',
        url: '',
        time: '12:00:00',
        status: 'generating',
        progress: 10,
        sourceNodeId: 'node-1',
        remoteTaskId: 'remote-1',
        ...overrides,
    } as HistoryItem;
}

describe('history progress commit policy', () => {
    it('accepts an immutable progress-only update for a generating task', () => {
        const previous = [historyItem(), historyItem({ id: 'task-2', sourceNodeId: 'node-2' })];
        const next = [
            { ...previous[0], progress: 42 },
            previous[1],
        ];

        expect(isGeneratingHistoryProgressOnlyUpdate(previous, next)).toBe(true);
    });

    it('rejects lifecycle, metadata, ordering, and terminal progress changes', () => {
        const item = historyItem();

        expect(
            isGeneratingHistoryProgressOnlyUpdate([item], [{ ...item, status: 'completed', progress: 100 }]),
        ).toBe(false);
        expect(
            isGeneratingHistoryProgressOnlyUpdate([item], [{ ...item, progress: 20, remoteTaskId: 'remote-2' }]),
        ).toBe(false);
        expect(
            isGeneratingHistoryProgressOnlyUpdate(
                [item, historyItem({ id: 'task-2' })],
                [historyItem({ id: 'task-2' }), { ...item, progress: 20 }],
            ),
        ).toBe(false);
        const completed = historyItem({ status: 'completed', progress: 90 });
        expect(
            isGeneratingHistoryProgressOnlyUpdate([completed], [{ ...completed, progress: 100 }]),
        ).toBe(false);
    });

    it('rejects recreated items when progress did not actually change', () => {
        const item = historyItem();
        expect(isGeneratingHistoryProgressOnlyUpdate([item], [{ ...item }])).toBe(false);
    });
});
