import type { CanvasNode, HistoryItem } from '../../types';
import type { LightboxItem } from '../../components/UI/Lightbox';
import type { AssetDropBindings, Point } from '../assetDrop/assetDropTypes';
import type { InputImageCanvasDropResult } from '../../utils/inputImageCanvasDrop';

export type MediaDrop = InputImageCanvasDropResult & { history?: HistoryItem | null };
export type MediaSendPorts = Pick<AssetDropBindings, 'document' | 'canvasRef' | 'viewRef' | 'nodesRef' | 'setNodes' | 'setSelectedNodeId' | 'setSelectedNodeIds' | 'generateId'>;
export type MediaSendBindings = MediaSendPorts & {
    lightboxItem: LightboxItem | null;
    setLightboxItem(item: LightboxItem | null): void;
    setLightboxOpen(open: boolean): void;
    setIsCanvasFullscreen(fullscreen: boolean): void;
};
export type MediaSendRequest = {
    urls: string[]; world: Point; history: HistoryItem | null;
    historyItems?: HistoryItem[];
    assetId?: string; sourceNode?: CanvasNode;
};
export interface MediaSendServices {
    history(item: HistoryItem, nodes: CanvasNode[]): Promise<MediaDrop | null>;
    url(url: string, options: { assetId?: string; sourceNode?: CanvasNode }, current: () => boolean): Promise<MediaDrop | null>;
    notifyClosed(): void;
    report(error: unknown): void;
    error(message: string): void;
}
