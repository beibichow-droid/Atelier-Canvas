import type { HistoryItem } from '../../../../types';
import type { InputImageCanvasDropResult } from '../../../../utils/inputImageCanvasDrop';
import { readImageDimensions } from '../../../../utils/readImageDimensions';

export type MaterialDropResolver = (assetPath: string, parentPath: string) => Promise<{
    content: string; settingsExtras: Record<string, unknown>;
} | null>;
export type TransferImportIO = {
    history: (item: HistoryItem) => Promise<InputImageCanvasDropResult | null>;
    imageSize: typeof readImageDimensions;
    videoSize: (url: string) => Promise<{ width: number; height: number }>;
};
export const defaultTransferImportIO: TransferImportIO = {
    history: async item => {
        const { resolveHistoryItemForInputImageCanvas } = await import('../../../../utils/inputImageCanvasDrop');
        return resolveHistoryItemForInputImageCanvas(item);
    },
    imageSize: readImageDimensions,
    videoSize: url => new Promise((resolve, reject) => {
        const video = document.createElement('video');
        const finish = (error?: Error) => {
            clearTimeout(timer); video.onloadedmetadata = null; video.onerror = null;
            const size = { width: video.videoWidth, height: video.videoHeight };
            video.removeAttribute('src'); video.load();
            if (error || !size.width || !size.height) reject(error ?? new Error('视频尺寸无效'));
            else resolve(size);
        };
        const timer = setTimeout(() => finish(new Error('视频尺寸读取超时')), 30000);
        video.onloadedmetadata = () => finish(); video.onerror = () => finish(new Error('视频尺寸读取失败'));
        video.preload = 'metadata'; video.muted = true; video.playsInline = true; video.src = url;
    }),
};
