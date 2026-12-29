import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, HistoryItem } from '../../types';
import type { LightboxItem } from '../../components/UI/Lightbox';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';

export type LightboxResolution = { url: string; item: HistoryItem };
export interface LightboxRecoveryBindings {
    document: GenerationDocumentSession;
    item: LightboxItem | null; open: boolean; nodes: CanvasNode[]; history: HistoryItem[];
    setItem: Dispatch<SetStateAction<LightboxItem | null>>;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
}
export interface LightboxRecoveryServices {
    resolve(item: HistoryItem, nodes: CanvasNode[]): Promise<LightboxResolution | null>;
    now(): number;
    schedule(callback: () => void, delay: number): ReturnType<typeof setTimeout>;
    clear(timer: ReturnType<typeof setTimeout>): void;
    report(error: unknown): void;
}
/** Only media identity invalidates in-flight IO; progress and node array replacement do not. */
export function lightboxRecoveryKey(item: LightboxItem | null) {
    if (!item) return '';
    return JSON.stringify([item.id, item.type, item.url, item.originalUrl, item._ossRemoteUrl, item._ossThumbnailUrl,
        item._assetId, item._mjAssetIds, item.mjImages, item.selectedMjImageIndex, item.sourceNodeId,
        item._globalOssUrlOnly, item.ossUploaded, item.preferDisplayUrls]);
}
