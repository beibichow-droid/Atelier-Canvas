import { describe, expect, it } from 'vitest';
import { captureHistoryScroll, restoreHistoryScroll } from './historyPanelViewState';

const items = Array.from({ length: 100 }, (_, index) => ({ id: String(index) }));
function offsets(list: typeof items, cols = 1) {
    let top = 8;
    return Array.from({ length: Math.ceil(list.length / cols) }, (_, row) => {
        const offset = top;
        top += Math.max(...list.slice(row * cols, (row + 1) * cols).map(item => item.id === '2' ? 216 : 200)) + 8;
        return offset;
    });
}
describe('history browsing position with original card layout', () => {
    it('restores the record and within-row offset after reopen and prepend', () => {
        const layout = offsets(items), top = layout[20] + 27;
        const saved = captureHistoryScroll(items, top, layout, 1);
        expect(restoreHistoryScroll(items, saved, layout, 1)).toBe(top);
        const next = [{ id: 'new' }, ...items];
        expect(restoreHistoryScroll(next, saved, offsets(next), 1)).toBe(top + 208);
    });
    it('keeps the latest records visible when already at the top', () => {
        const saved = captureHistoryScroll(items, 0, offsets(items), 1);
        const next = [{ id: 'new' }, ...items];
        expect(restoreHistoryScroll(next, saved, offsets(next), 1)).toBe(0);
    });
    it('uses the next or previous surviving record when the anchor is deleted', () => {
        const layout = offsets(items), saved = captureHistoryScroll(items, layout[20] + 9, layout, 1);
        const next = items.filter(item => item.id !== '20');
        expect(restoreHistoryScroll(next, saved, offsets(next), 1)).toBe(saved.top);
        const previous = items.filter(item => !['20', '21'].includes(item.id));
        expect(restoreHistoryScroll(previous, saved, offsets(previous), 1)).toBe(saved.top - 208);
    });
    it('retains the desired offset until delayed pages arrive', () => {
        const saved = captureHistoryScroll(items, 18000, offsets(items), 1), partial = items.slice(0, 10);
        expect(restoreHistoryScroll(partial, saved, offsets(partial), 1)).toBe(18000);
        expect(restoreHistoryScroll(items, saved, offsets(items), 1)).toBe(18000);
    });
    it('only reads adjacent record IDs during scroll', () => {
        let reads = 0;
        const list = new Proxy(items, { get(target, key, receiver) {
            if (/^\d+$/.test(String(key))) reads++;
            return Reflect.get(target, key, receiver);
        } });
        captureHistoryScroll(list, 6000, offsets(items), 1);
        expect(reads).toBeLessThanOrEqual(3);
    });
    it('handles mixed heights, empty filters and a changed column count', () => {
        const layout = offsets(items, 2), saved = captureHistoryScroll(items, layout[10] + 32, layout, 2);
        expect(saved.id).toBe('20');
        expect(restoreHistoryScroll(items, saved, offsets(items), 1)).toBe(offsets(items)[20] + 32);
        expect(captureHistoryScroll([], 0, [], 1)).toEqual({ top: 0, offset: 0 });
        expect(restoreHistoryScroll([], saved, [], 1)).toBe(saved.top);
    });
});
