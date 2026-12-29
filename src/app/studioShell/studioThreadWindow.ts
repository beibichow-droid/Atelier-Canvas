/** Threads at or below this length render every row; windowing only pays off for long histories. */
export const STUDIO_THREAD_WINDOW_THRESHOLD = 40;
/** Height assumed for rows that have never been mounted. */
export const STUDIO_THREAD_ROW_ESTIMATE = 240;
/** Rows within this distance of the viewport stay mounted, so normal scrolling rarely mounts at the edge. */
export const STUDIO_THREAD_OVERSCAN_PX = 900;

export type StudioThreadSlot = { kind: 'row'; index: number } | { kind: 'gap'; key: string; height: number };

export type StudioThreadWindow = {
    windowed: boolean;
    slots: StudioThreadSlot[];
    /** offsets[i] is the top of row i; offsets[length] is the total height. */
    offsets: number[];
};

/**
 * Picks the rows to mount for a viewport and replaces the rest with spacer gaps of their
 * measured (or estimated) height, so the scroll height stays close to the full thread.
 * `keep` rows stay mounted wherever they are (the streaming reply, a focused row).
 */
export function studioThreadWindow(
    ids: readonly string[],
    heights: ReadonlyMap<string, number>,
    view: { top: number; height: number },
    keep: readonly number[] = [],
): StudioThreadWindow {
    const count = ids.length;
    const offsets = new Array<number>(count + 1);
    offsets[0] = 0;
    for (let index = 0; index < count; index += 1) offsets[index + 1] = offsets[index] + (heights.get(ids[index]) ?? STUDIO_THREAD_ROW_ESTIMATE);
    if (count <= STUDIO_THREAD_WINDOW_THRESHOLD) {
        return { windowed: false, slots: ids.map((_, index) => ({ kind: 'row', index })), offsets };
    }
    const low = view.top - STUDIO_THREAD_OVERSCAN_PX;
    const high = view.top + Math.max(0, view.height) + STUDIO_THREAD_OVERSCAN_PX;
    let start = 0;
    while (start < count - 1 && offsets[start + 1] <= low) start += 1;
    let end = start;
    while (end < count - 1 && offsets[end + 1] < high) end += 1;
    const mounted = new Set<number>();
    for (let index = start; index <= end; index += 1) mounted.add(index);
    for (const index of keep) if (index >= 0 && index < count) mounted.add(index);
    const slots: StudioThreadSlot[] = [];
    let cursor = 0;
    for (const index of [...mounted].sort((a, b) => a - b)) {
        if (index > cursor) slots.push({ kind: 'gap', key: `gap-${cursor}`, height: offsets[index] - offsets[cursor] });
        slots.push({ kind: 'row', index });
        cursor = index + 1;
    }
    if (cursor < count) slots.push({ kind: 'gap', key: `gap-${cursor}`, height: offsets[count] - offsets[cursor] });
    return { windowed: true, slots, offsets };
}
