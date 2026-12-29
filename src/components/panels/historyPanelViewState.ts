export type HistoryMediaTypeFilter = 'all' | 'image' | 'video' | 'audio' | '3d';
export interface HistoryScrollPosition {
    id?: string;
    nextId?: string;
    previousId?: string;
    offset: number;
    top: number;
}

export function captureHistoryScroll(items: readonly { id: string }[], top: number, rowOffsets: readonly number[], cols: number): HistoryScrollPosition {
    top = Math.max(0, top);
    if (top <= (rowOffsets[0] ?? 0) || !items.length) return { top, offset: 0 };
    let lo = 0, hi = rowOffsets.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (rowOffsets[mid] <= top) lo = mid + 1;
        else hi = mid;
    }
    const row = Math.max(0, lo - 1);
    const index = Math.min(items.length - 1, row * cols);
    return {
        id: items[index].id,
        nextId: items[index + 1]?.id,
        previousId: items[index - 1]?.id,
        offset: top - rowOffsets[row],
        top,
    };
}

export function restoreHistoryScroll(items: readonly { id: string }[], position: HistoryScrollPosition | undefined, rowOffsets: readonly number[], cols: number): number {
    if (!position) return 0;
    if (!position.id) return position.top;
    for (const id of [position.id, position.nextId, position.previousId]) {
        if (!id) continue;
        const index = items.findIndex(item => item.id === id);
        if (index >= 0) return Math.max(0, rowOffsets[Math.floor(index / cols)] + position.offset);
    }
    return position.top;
}

export type HistoryProjectScope = 'all' | 'project';
interface HistoryPanelViewState {
    filter: HistoryMediaTypeFilter;
    search: string;
    scope: HistoryProjectScope;
    positions: Record<string, HistoryScrollPosition>;
}
const STORAGE_KEY = 'atelier.history-panel-view.v1';
function loadViewState(): HistoryPanelViewState {
    const empty: HistoryPanelViewState = { filter: 'all', search: '', scope: 'all', positions: {} };
    try {
        const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null');
        if (!saved || !['all', 'image', 'video', 'audio', '3d'].includes(saved.filter)) return empty;
        const positions: Record<string, HistoryScrollPosition> = {};
        for (const [key, value] of Object.entries(saved.positions || {}).slice(-24)) {
            const position = value as HistoryScrollPosition;
            if (position && Number.isFinite(position.top) && position.top >= 0 && Number.isFinite(position.offset) &&
                [position.id, position.nextId, position.previousId].every(id => id === undefined || typeof id === 'string')) {
                positions[key] = position;
            }
        }
        return { filter: saved.filter, search: typeof saved.search === 'string' ? saved.search : '', scope: saved.scope === 'project' ? 'project' : 'all', positions };
    } catch { return empty; }
}

// This is UI state only. Media and history records still unload when the panel closes.
export const historyPanelViewState = loadViewState();
export function rememberHistoryScroll(key: string, position: HistoryScrollPosition) {
    delete historyPanelViewState.positions[key];
    historyPanelViewState.positions[key] = position;
    const keys = Object.keys(historyPanelViewState.positions);
    if (keys.length > 24) delete historyPanelViewState.positions[keys[0]];
}
export function persistHistoryPanelView() {
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(historyPanelViewState)); } catch { /* UI state is optional. */ }
}
