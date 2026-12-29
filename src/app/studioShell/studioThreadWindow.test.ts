import { describe, expect, it } from 'vitest';
import { STUDIO_THREAD_OVERSCAN_PX, STUDIO_THREAD_ROW_ESTIMATE, STUDIO_THREAD_WINDOW_THRESHOLD, studioThreadWindow } from './studioThreadWindow';

const ids = (count: number) => Array.from({ length: count }, (_, index) => `m${index}`);
const rows = (window: ReturnType<typeof studioThreadWindow>) => window.slots.flatMap(slot => slot.kind === 'row' ? [slot.index] : []);
const total = (window: ReturnType<typeof studioThreadWindow>, heights: (index: number) => number) =>
    window.slots.reduce((sum, slot) => sum + (slot.kind === 'gap' ? slot.height : heights(slot.index)), 0);

describe('studio thread window', () => {
    it('mounts every row for short threads', () => {
        const window = studioThreadWindow(ids(STUDIO_THREAD_WINDOW_THRESHOLD), new Map(), { top: 0, height: 800 });
        expect(window.windowed).toBe(false);
        expect(rows(window)).toHaveLength(STUDIO_THREAD_WINDOW_THRESHOLD);
    });

    it('mounts only rows near the viewport and keeps the scroll height of the full thread', () => {
        const list = ids(200);
        const heights = new Map(list.map((id, index) => [id, 100 + (index % 3) * 50]));
        const height = (index: number) => heights.get(list[index])!;
        const view = { top: 10_000, height: 800 };
        const window = studioThreadWindow(list, heights, view, [199]);
        const mounted = rows(window);
        expect(window.windowed).toBe(true);
        expect(mounted.length).toBeLessThan(60);
        // Every row overlapping the viewport plus overscan is mounted.
        for (let index = 0; index < 200; index += 1) {
            const top = window.offsets[index], bottom = window.offsets[index + 1];
            if (bottom > view.top - STUDIO_THREAD_OVERSCAN_PX && top < view.top + view.height + STUDIO_THREAD_OVERSCAN_PX) expect(mounted).toContain(index);
        }
        expect(mounted).toContain(199);
        expect(total(window, height)).toBe(window.offsets[200]);
    });

    it('estimates unmeasured rows and keeps slots in thread order', () => {
        const list = ids(100);
        const window = studioThreadWindow(list, new Map(), { top: 0, height: 600 }, [99]);
        expect(window.offsets[100]).toBe(100 * STUDIO_THREAD_ROW_ESTIMATE);
        const order = rows(window);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        expect(order[0]).toBe(0);
        expect(window.slots.at(-1)).toEqual({ kind: 'row', index: 99 });
    });
});
