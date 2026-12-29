import { useSyncExternalStore } from 'react';
import { PIN_LOCATE_HIGHLIGHT_MS, type PinColorId } from '../utils/canvasColorPins';

type Listener = () => void;

export type CanvasPinFilterState = {
    filteredGroupId: PinColorId | null;
    groupNames: Partial<Record<PinColorId, string>>;
    locatedObjectId: string | null;
};

const listeners = new Set<Listener>();

let state: CanvasPinFilterState = {
    filteredGroupId: null,
    groupNames: {},
    locatedObjectId: null,
};

let locateTimer: ReturnType<typeof setTimeout> | null = null;

function emit(): void {
    listeners.forEach((listener) => listener());
}

function subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function writeCanvasFilterAttr(groupId: PinColorId | null): void {
    if (typeof document === 'undefined') return;
    const root = document.getElementById('canvas-bg');
    if (!root) return;
    if (groupId) root.setAttribute('data-pin-filter', groupId);
    else root.removeAttribute('data-pin-filter');
}

export function getCanvasPinFilterState(): CanvasPinFilterState {
    return state;
}

export function getCanvasPinFilteredGroupId(): PinColorId | null {
    return state.filteredGroupId;
}

export function setCanvasPinGroupOpen(groupId: PinColorId, open: boolean): void {
    const nextId = open
        ? groupId
        : state.filteredGroupId === groupId
          ? null
          : state.filteredGroupId;
    if (nextId === state.filteredGroupId) return;
    state = { ...state, filteredGroupId: nextId };
    writeCanvasFilterAttr(nextId);
    emit();
}

export function toggleCanvasPinGroup(groupId: PinColorId): void {
    setCanvasPinGroupOpen(groupId, state.filteredGroupId !== groupId);
}

export function clearCanvasPinFilter(): void {
    if (state.filteredGroupId == null) return;
    state = { ...state, filteredGroupId: null };
    writeCanvasFilterAttr(null);
    emit();
}

export function focusLocatedPinNode(nodeId: string): void {
    const id = String(nodeId ?? '').trim();
    if (!id) return;
    if (locateTimer != null) {
        clearTimeout(locateTimer);
        locateTimer = null;
    }
    if (state.locatedObjectId !== id) {
        state = { ...state, locatedObjectId: id };
        emit();
    }
    locateTimer = setTimeout(() => {
        locateTimer = null;
        if (state.locatedObjectId !== id) return;
        state = { ...state, locatedObjectId: null };
        emit();
    }, PIN_LOCATE_HIGHLIGHT_MS);
}

export function getCanvasPinLocatedObjectId(): string | null {
    return state.locatedObjectId;
}

export function useCanvasPinLocatedObjectId(): string | null {
    return useSyncExternalStore(subscribe, getCanvasPinLocatedObjectId, getCanvasPinLocatedObjectId);
}

export function setCanvasPinGroupName(groupId: PinColorId, name: string): void {
    const trimmed = name.trim();
    const next = { ...state.groupNames };
    if (trimmed) next[groupId] = trimmed;
    else delete next[groupId];
    state = { ...state, groupNames: next };
    emit();
}

export function loadCanvasPinGroupNames(names: Partial<Record<PinColorId, string>> | null | undefined): void {
    const next: Partial<Record<PinColorId, string>> = {};
    if (names) {
        for (const [key, value] of Object.entries(names)) {
            if (typeof value === 'string' && value.trim()) {
                next[key as PinColorId] = value.trim();
            }
        }
    }
    state = { ...state, groupNames: next };
    emit();
}

export function resetCanvasPinStore(): void {
    if (locateTimer != null) {
        clearTimeout(locateTimer);
        locateTimer = null;
    }
    state = { filteredGroupId: null, groupNames: {}, locatedObjectId: null };
    writeCanvasFilterAttr(null);
    emit();
    setCanvasPinGroupsVisible(false);
}

export function useCanvasPinFilterState(): CanvasPinFilterState {
    return useSyncExternalStore(subscribe, getCanvasPinFilterState, getCanvasPinFilterState);
}

export function useCanvasPinFilteredGroupId(): PinColorId | null {
    return useSyncExternalStore(subscribe, getCanvasPinFilteredGroupId, getCanvasPinFilteredGroupId);
}

export function subscribeCanvasPinFilter(listener: Listener): () => void {
    return subscribe(listener);
}

export function syncCanvasPinFilterDom(): void {
    writeCanvasFilterAttr(state.filteredGroupId);
}

let pinGroupsVisible = false;
const visibilityListeners = new Set<Listener>();

function emitVisibility(): void {
    visibilityListeners.forEach((listener) => listener());
}

export function setCanvasPinGroupsVisible(visible: boolean): void {
    if (pinGroupsVisible === visible) return;
    pinGroupsVisible = visible;
    emitVisibility();
}

export function getCanvasPinGroupsVisible(): boolean {
    return pinGroupsVisible;
}

export function subscribeCanvasPinGroupsVisible(listener: Listener): () => void {
    visibilityListeners.add(listener);
    return () => visibilityListeners.delete(listener);
}

export function useCanvasPinGroupsVisible(): boolean {
    return useSyncExternalStore(
        subscribeCanvasPinGroupsVisible,
        getCanvasPinGroupsVisible,
        getCanvasPinGroupsVisible,
    );
}
