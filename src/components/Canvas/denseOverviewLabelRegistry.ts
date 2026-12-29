/**
 * 远景轻壳节点标题的轻量注册表。
 * 不走 React context/state，缩放/平移/拖动帧零重渲染，仅通知屏幕空间 Canvas 层重绘。
 */
import type { DenseOverviewIconKey } from './denseOverviewLabelIcons';

export interface DenseOverviewLabelEntry {
    id: string;
    x: number;
    y: number;
    width: number;
    label: string;
    iconKey: DenseOverviewIconKey | null;
    isSelected: boolean;
    isDark: boolean;
    hovered?: boolean;
}

export interface DenseOverviewOccluderRect {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
}

type Listener = () => void;

const entries = new Map<string, DenseOverviewLabelEntry>();
const occluders = new Map<string, DenseOverviewOccluderRect>();
const panelHosts = new Set<HTMLElement>();
const listeners = new Set<Listener>();
const panelHostListeners = new Set<Listener>();

let sortedCache: DenseOverviewLabelEntry[] = [];
let sortedDirty = false;
let occluderListCache: DenseOverviewOccluderRect[] = [];
let occluderDirty = false;
let occluderRevision = 0;

function notify(): void {
    listeners.forEach((cb) => cb());
}

function notifyPanelHosts(): void {
    panelHostListeners.forEach((cb) => cb());
}

export function upsertDenseOverviewLabel(entry: Omit<DenseOverviewLabelEntry, 'hovered'>): void {
    const prev = entries.get(entry.id);
    if (
        prev &&
        prev.x === entry.x &&
        prev.y === entry.y &&
        prev.width === entry.width &&
        prev.label === entry.label &&
        prev.iconKey === entry.iconKey &&
        prev.isSelected === entry.isSelected &&
        prev.isDark === entry.isDark
    ) {
        return;
    }
    const orderChanged = !prev || prev.isSelected !== entry.isSelected || prev.y !== entry.y;
    const nextEntry: DenseOverviewLabelEntry = { ...entry, hovered: prev?.hovered ?? false };
    entries.set(entry.id, nextEntry);
    if (orderChanged) {
        sortedDirty = true;
    } else {
        const idx = sortedCache.findIndex((item) => item.id === entry.id);
        if (idx >= 0) sortedCache[idx] = nextEntry;
        else sortedDirty = true;
    }
    notify();
}

export function removeDenseOverviewLabel(id: string): void {
    if (!entries.delete(id)) return;
    sortedDirty = true;
    notify();
}

export function setDenseOverviewLabelHover(id: string, hovered: boolean): void {
    const prev = entries.get(id);
    if (!prev || Boolean(prev.hovered) === hovered) return;
    prev.hovered = hovered;
    notify();
}

export function upsertDenseOverviewOccluder(rect: DenseOverviewOccluderRect): void {
    const prev = occluders.get(rect.id);
    if (
        prev &&
        prev.x === rect.x &&
        prev.y === rect.y &&
        prev.width === rect.width &&
        prev.height === rect.height
    ) {
        return;
    }
    occluders.set(rect.id, rect);
    occluderDirty = true;
    occluderRevision += 1;
    notify();
}

export function removeDenseOverviewOccluder(id: string): void {
    if (!occluders.delete(id)) return;
    occluderDirty = true;
    occluderRevision += 1;
    notify();
}

/** 排序后的扁平数组：未选中先画，选中后画，同级按 y 从上到下（与密集网格压盖一致）。 */
export function getDenseOverviewLabelsSorted(): readonly DenseOverviewLabelEntry[] {
    if (sortedDirty) {
        sortedCache = Array.from(entries.values()).sort((a, b) => {
            if (a.isSelected !== b.isSelected) return a.isSelected ? 1 : -1;
            if (a.y !== b.y) return a.y - b.y;
            return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
        });
        sortedDirty = false;
    }
    return sortedCache;
}

export function getDenseOverviewOccluders(): readonly DenseOverviewOccluderRect[] {
    if (occluderDirty) {
        occluderListCache = Array.from(occluders.values());
        occluderDirty = false;
    }
    return occluderListCache;
}

export function getDenseOverviewOccluder(id: string): DenseOverviewOccluderRect | undefined {
    return occluders.get(id);
}

export function getDenseOverviewOccluderRevision(): number {
    return occluderRevision;
}

export function getDenseOverviewLabelCount(): number {
    return entries.size;
}

export function registerDenseOverviewPanelHost(host: HTMLElement): () => void {
    if (!panelHosts.has(host)) {
        panelHosts.add(host);
        notifyPanelHosts();
    }
    return () => {
        if (panelHosts.delete(host)) notifyPanelHosts();
    };
}

export function getDenseOverviewPanelHosts(): ReadonlySet<HTMLElement> {
    return panelHosts;
}

export function subscribeDenseOverviewPanelHosts(listener: Listener): () => void {
    panelHostListeners.add(listener);
    return () => {
        panelHostListeners.delete(listener);
    };
}

export function subscribeDenseOverviewLabels(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function clearDenseOverviewLabelRegistry(): void {
    entries.clear();
    occluders.clear();
    panelHosts.clear();
    sortedCache = [];
    occluderListCache = [];
    sortedDirty = false;
    occluderDirty = false;
    occluderRevision += 1;
    notify();
    notifyPanelHosts();
}
