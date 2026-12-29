import { useSyncExternalStore } from 'react';
import type { CanvasNode, HistoryItem } from '../../types';
import type { MaterialLibraryAsset } from '../../config/materialLibrary';
import { setStudioView } from '../../app/studioShell/studioShellStore';
import { motionCanvasAssets, motionHistoryAsset, type MotionAsset } from '../../app/studioShell/studioMotionAssets';

export type PhotoCraftSource = { file: File } | { asset: MotionAsset } | { library: MaterialLibraryAsset };
let pending: { id: number; source: PhotoCraftSource } | null = null;
let sequence = 0;
const listeners = new Set<() => void>();
export function openPhotoCraft(source?: PhotoCraftSource) {
    if (source) { pending = { id: ++sequence, source }; listeners.forEach(listener => listener()); }
    setStudioView('photocraft');
}
export function openPhotoCraftNode(node: CanvasNode) {
    const asset = motionCanvasAssets([node], 'image')[0];
    if (asset) openPhotoCraft({ asset });
}
export function openPhotoCraftHistory(item: HistoryItem) {
    if (item.type === 'image') openPhotoCraft({ asset: motionHistoryAsset(item) });
}
export function clearPhotoCraftSource(id: number) {
    if (pending?.id !== id) return;
    pending = null; listeners.forEach(listener => listener());
}
export function usePhotoCraftSource() {
    return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => pending, () => null);
}
