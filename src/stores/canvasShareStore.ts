/**
 * 画布公开分享轻量全局状态桥。
 * 遵循 Atelier 惯例：当前画布文档通过 ref getter 注册，零画布重渲染开销。
 */

import { useSyncExternalStore } from 'react';
import type { CanvasShareSourceDocument, SharedCanvasSnapshotV1 } from '../utils/canvasShareSnapshot';

export type CanvasShareTab = 'share' | 'open' | 'mine';

export type ActiveSharedCanvasPreview = {
    shareCode: string;
    shareId: string;
    snapshot: SharedCanvasSnapshotV1;
};

type ShareSourceProvider = () => {
    projectId: string | null;
    document: CanvasShareSourceDocument;
};

let sourceProvider: ShareSourceProvider | null = null;
let dialogOpen = false;
let dialogTab: CanvasShareTab = 'share';
let activePreview: ActiveSharedCanvasPreview | null = null;

const listeners = new Set<() => void>();
function emit(): void {
    listeners.forEach((fn) => fn());
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function setCanvasShareSourceProvider(provider: ShareSourceProvider | null): void {
    sourceProvider = provider;
}

export function readCurrentCanvasShareSource(): {
    projectId: string | null;
    document: CanvasShareSourceDocument;
} | null {
    if (!sourceProvider) return null;
    return sourceProvider();
}

export function openCanvasShareDialog(tab?: CanvasShareTab): void {
    if (tab) dialogTab = tab;
    dialogOpen = true;
    emit();
}

export function closeCanvasShareDialog(): void {
    if (!dialogOpen) return;
    dialogOpen = false;
    emit();
}

export function setCanvasShareDialogTab(tab: CanvasShareTab): void {
    if (dialogTab === tab) return;
    dialogTab = tab;
    emit();
}

export function openSharedCanvasPreview(preview: ActiveSharedCanvasPreview): void {
    activePreview = preview;
    dialogOpen = false;
    emit();
}

export function closeSharedCanvasPreview(): void {
    if (!activePreview) return;
    activePreview = null;
    emit();
}

type ShareUiSnapshot = {
    dialogOpen: boolean;
    dialogTab: CanvasShareTab;
    activePreview: ActiveSharedCanvasPreview | null;
};

let uiSnapshot: ShareUiSnapshot = { dialogOpen, dialogTab, activePreview };
function getUiSnapshot(): ShareUiSnapshot {
    if (
        uiSnapshot.dialogOpen !== dialogOpen ||
        uiSnapshot.dialogTab !== dialogTab ||
        uiSnapshot.activePreview !== activePreview
    ) {
        uiSnapshot = { dialogOpen, dialogTab, activePreview };
    }
    return uiSnapshot;
}

export function useCanvasShareUiState(): ShareUiSnapshot {
    return useSyncExternalStore(subscribe, getUiSnapshot, getUiSnapshot);
}
