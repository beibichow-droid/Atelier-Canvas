import { getStudioView, goStudioCanvas, subscribeStudioShell } from '../../app/studioShell/studioShellStore';

/** 画布、最近打开的工具、灵感。切换条一行只放这三个。 */
export const STUDIO_SWITCH_LIMIT = 3;

export type StudioSwitchSlot = 'canvas' | 'tool' | 'inspiration';

export function studioSwitchSlots(hasTool: boolean, hasInspiration: boolean): StudioSwitchSlot[] {
    const slots: StudioSwitchSlot[] = ['canvas'];
    if (hasTool) slots.push('tool');
    if (hasInspiration) slots.push('inspiration');
    return slots.slice(0, STUDIO_SWITCH_LIMIT);
}

export type InspirationBrowsePlace = {
    anchor: number;
    scrollTop: number;
    model: string;
    source: string;
    tag: string;
    query: string;
    favorites: boolean;
};

const KEY = 'qiaodoumayi_inspiration_browse';
const emptyPlace = (): InspirationBrowsePlace => ({ anchor: 0, scrollTop: 0, model: '', source: '', tag: '', query: '', favorites: false });

function clampCount(value: unknown, max: number): number {
    const next = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(next) || next <= 0) return 0;
    return Math.min(max, Math.floor(next));
}

function asText(value: unknown): string {
    return typeof value === 'string' ? value.slice(0, 500) : '';
}

export function inspirationPageForAnchor(anchor: number, pageSize: number, count: number): number {
    const size = Math.max(1, Math.floor(pageSize) || 1);
    const safeCount = Math.max(0, Math.floor(count) || 0);
    if (!safeCount) return 0;
    const max = Math.max(0, Math.ceil(safeCount / size) - 1);
    return Math.min(max, Math.floor(Math.max(0, anchor) / size));
}

function readStorage(): string | null {
    try {
        return globalThis.sessionStorage?.getItem(KEY) ?? null;
    } catch {
        return null;
    }
}

function writeStorage(raw: string): void {
    try {
        globalThis.sessionStorage?.setItem(KEY, raw);
    } catch {
        /* 会话存储不可用时仍保留内存位置 */
    }
}

function parseStored(raw: string | null): InspirationBrowsePlace {
    if (!raw) return emptyPlace();
    try {
        const data = JSON.parse(raw) as { place?: Partial<InspirationBrowsePlace> };
        const place = data.place;
        return {
            anchor: clampCount(place?.anchor, 100000),
            scrollTop: clampCount(place?.scrollTop, 100000),
            model: asText(place?.model),
            source: asText(place?.source),
            tag: asText(place?.tag),
            query: asText(place?.query),
            favorites: place?.favorites === true,
        };
    } catch {
        return emptyPlace();
    }
}

let loaded = false;
let seen = false;
let place = emptyPlace();
let written = '';
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function ensure(): void {
    if (loaded) return;
    loaded = true;
    place = parseStored(readStorage());
    written = '';
}

function emit(): void {
    listeners.forEach(listener => listener());
}

function persist(): void {
    const raw = JSON.stringify({ place });
    if (raw === written) return;
    written = raw;
    writeStorage(raw);
}

export function subscribeInspirationBrowse(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getInspirationSeen(): boolean {
    ensure();
    return seen;
}

export function getInspirationSeenServer(): boolean {
    return false;
}

export function readInspirationPlace(): InspirationBrowsePlace {
    ensure();
    return { ...place };
}

/** 滚动只改内存并合并写入；不通知切换条。 */
export function rememberInspirationPlace(next: InspirationBrowsePlace): void {
    ensure();
    place = {
        anchor: clampCount(next.anchor, 100000),
        scrollTop: clampCount(next.scrollTop, 100000),
        model: asText(next.model),
        source: asText(next.source),
        tag: asText(next.tag),
        query: asText(next.query),
        favorites: next.favorites === true,
    };
    if (timer != null) return;
    timer = setTimeout(() => {
        timer = null;
        persist();
    }, 250);
}

export function flushInspirationPlace(): void {
    ensure();
    if (timer != null) {
        clearTimeout(timer);
        timer = null;
    }
    persist();
}

export function markInspirationSeen(): void {
    ensure();
    if (seen) return;
    seen = true;
    if (timer != null) {
        clearTimeout(timer);
        timer = null;
    }
    persist();
    emit();
}

/** 关掉灵感切换项；正在看灵感时回到画布。 */
export function closeInspirationBrowse(): void {
    ensure();
    if (!seen) return;
    seen = false;
    if (getStudioView() === 'inspiration') goStudioCanvas();
    emit();
}

function noteStudioView(): void {
    if (seen || getStudioView() !== 'inspiration') return;
    markInspirationSeen();
}

subscribeStudioShell(noteStudioView);

if (typeof window !== 'undefined') window.addEventListener('pagehide', flushInspirationPlace);

export function resetInspirationBrowseForTests(): void {
    if (timer != null) clearTimeout(timer);
    timer = null;
    loaded = true;
    seen = false;
    place = emptyPlace();
    written = '';
    try {
        globalThis.sessionStorage?.removeItem(KEY);
    } catch {
        /* ignore */
    }
    emit();
}

export function reloadInspirationBrowseForTests(): void {
    if (timer != null) clearTimeout(timer);
    timer = null;
    loaded = false;
    seen = false;
    written = '';
    ensure();
    emit();
}
