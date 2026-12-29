import { useSyncExternalStore } from 'react';
import type { ThreedMeta, ThreeDResourceKind, ThreeDSourceKind } from './threeDModel';
import { isThreedMeta } from './threeDModel';

export const OVERLAY_STATE_KEY = 'qiaodoumayiThreeDOverlay';

export interface StudioEntry {
    kind: 'studio';
    studioNodeId: string;
    sourceNodeId: string;
    sourceKind: ThreeDSourceKind;
    sourceSnapshot: ThreedMeta;
    title: string;
    createdAt?: number;
}

export interface PanoramaEntry {
    kind: 'panorama-preview';
    sourceNodeId: string;
    src: string;
    title: string;
    createdAt?: number;
}

export interface AssetPreviewEntry {
    kind: 'asset-preview';
    sourceNodeId: string;
    resourceKind: ThreeDResourceKind;
    sourceKind: 'world-object' | 'world-scene';
    sourceMeta: ThreedMeta;
    title: string;
    canCreateStudio: boolean;
    createdAt?: number;
}

export type ThreeDEntry = StudioEntry | PanoramaEntry | AssetPreviewEntry;

export interface OverlaySession {
    canvasPath: string;
    entry: ThreeDEntry;
    sessionId: string;
}

interface OverlayState {
    isOpen: boolean;
    entry: ThreeDEntry | null;
    epoch: number;
}

const listeners = new Set<() => void>();

let state: OverlayState = {
    isOpen: false,
    entry: null,
    epoch: 0,
};

function emit() {
    for (const listener of listeners) listener();
}

export function makeSessionId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function isValidEntry(value: unknown): value is ThreeDEntry {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const entry = value as Record<string, unknown>;
    if (typeof entry.sourceNodeId !== 'string' || typeof entry.title !== 'string') return false;
    if (entry.kind === 'studio') {
        return (
            typeof entry.studioNodeId === 'string' &&
            entry.sourceSnapshot !== null &&
            typeof entry.sourceSnapshot === 'object' &&
            !Array.isArray(entry.sourceSnapshot)
        );
    }
    if (entry.kind === 'panorama-preview') return typeof entry.src === 'string';
    if (entry.kind !== 'asset-preview') return false;
    return (
        (entry.resourceKind === 'object' || entry.resourceKind === 'scene') &&
        (entry.sourceKind === 'world-object' || entry.sourceKind === 'world-scene') &&
        typeof entry.canCreateStudio === 'boolean' &&
        isThreedMeta(entry.sourceMeta)
    );
}

export function makeStudioEntry(input: Omit<StudioEntry, 'kind' | 'title'> & { title?: string }): StudioEntry {
    return {
        kind: 'studio',
        studioNodeId: input.studioNodeId,
        sourceNodeId: input.sourceNodeId,
        sourceKind: input.sourceKind,
        sourceSnapshot: input.sourceSnapshot,
        title: input.title?.trim() || input.sourceSnapshot.display_name?.trim() || '3D Studio',
        ...(input.createdAt !== undefined ? { createdAt: input.createdAt } : {}),
    };
}

export function makePanoramaEntry(input: Omit<PanoramaEntry, 'kind'>): PanoramaEntry {
    return { kind: 'panorama-preview', ...input };
}

export function makeAssetPreviewEntry(
    input: Omit<AssetPreviewEntry, 'kind' | 'sourceKind' | 'canCreateStudio'> & { canCreateStudio?: boolean },
): AssetPreviewEntry {
    return {
        kind: 'asset-preview',
        sourceNodeId: input.sourceNodeId,
        resourceKind: input.resourceKind,
        sourceKind: input.resourceKind === 'object' ? 'world-object' : 'world-scene',
        sourceMeta: input.sourceMeta,
        title: input.title,
        canCreateStudio: input.canCreateStudio ?? true,
        ...(input.createdAt !== undefined ? { createdAt: input.createdAt } : {}),
    };
}

export function makeEntryFromMeta(input: {
    sourceKind: ThreeDSourceKind;
    sourceMeta: ThreedMeta;
    sourceNodeId: string;
    title?: string;
    canCreateStudio?: boolean;
    createdAt?: number;
}): ThreeDEntry | null {
    const title = input.title ?? input.sourceMeta.display_name ?? '3D';
    if (input.sourceKind === 'panorama') {
        const src = input.sourceMeta.pano_url;
        return src ? makePanoramaEntry({ sourceNodeId: input.sourceNodeId, src, title, createdAt: input.createdAt }) : null;
    }
    return makeAssetPreviewEntry({
        sourceNodeId: input.sourceNodeId,
        resourceKind: input.sourceKind === 'world-object' ? 'object' : 'scene',
        sourceMeta: input.sourceMeta,
        title,
        canCreateStudio: input.canCreateStudio,
        createdAt: input.createdAt,
    });
}

export function readOverlaySession(historyState: unknown, pathname: string): OverlaySession | null {
    if (historyState === null || typeof historyState !== 'object' || Array.isArray(historyState)) return null;
    const raw = (historyState as Record<string, unknown>)[OVERLAY_STATE_KEY];
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const session = raw as Record<string, unknown>;
    if (session.canvasPath !== pathname || typeof session.sessionId !== 'string' || !isValidEntry(session.entry)) {
        return null;
    }
    return session as unknown as OverlaySession;
}

function writeHistoryState(historyState: unknown, session: OverlaySession | null) {
    const base =
        historyState !== null && typeof historyState === 'object' && !Array.isArray(historyState)
            ? { ...(historyState as object) }
            : {};
    if (!session) {
        delete (base as Record<string, unknown>)[OVERLAY_STATE_KEY];
        return base;
    }
    return { ...base, [OVERLAY_STATE_KEY]: session };
}

function getSnapshot() {
    return state;
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function getThreeDOverlayState() {
    return state;
}

export function openThreeDOverlay(entry: ThreeDEntry) {
    state = { isOpen: true, entry, epoch: state.epoch + 1 };
    emit();
}

export function startClosingThreeDOverlay() {
    if (!state.isOpen) return;
    state = { ...state, isOpen: false };
    emit();
}

export function closeThreeDOverlay() {
    if (!state.isOpen && !state.entry) return;
    state = { isOpen: false, entry: null, epoch: state.epoch };
    emit();
}

export function replaceThreeDOverlayEntry(entry: ThreeDEntry) {
    state = { isOpen: true, entry, epoch: state.epoch };
    emit();
}

export function useThreeDOverlayStore() {
    return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function pushOverlayHistory(session: OverlaySession) {
    const next = writeHistoryState(window.history.state, session);
    window.history.pushState(next, '', window.location.href);
}

export function replaceOverlayHistory(session: OverlaySession) {
    const next = writeHistoryState(window.history.state, session);
    window.history.replaceState(next, '', window.location.href);
}

export function clearOverlayHistory(sessionId?: string) {
    const current = readOverlaySession(window.history.state, window.location.pathname);
    if (!current) return;
    if (sessionId && current.sessionId !== sessionId) return;
    window.history.replaceState(writeHistoryState(window.history.state, null), '', window.location.href);
}
