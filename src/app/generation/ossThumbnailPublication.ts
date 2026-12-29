import type { CanvasNode, HistoryItem } from '../../types';
import type { Dispatch, SetStateAction } from 'react';
import type { OssImageDisplayReadyPartial } from '../../utils/globalOssMaterial';
import { OSS_URL_ONLY_MODE_KEY } from '../../utils/ossNodeSettingsKeys';
import { isOssThumbnailDisplayUrl } from '../../utils/ossThumbnailDisplayUrl';
export { isOssThumbnailDisplayUrl } from '../../utils/ossThumbnailDisplayUrl';

/**
 * HTTPS is not a thumbnail guarantee. OSS canvas presentation waits for its display URL.
 * Local cache never paints CDN originals, so it keeps the generating shell until the disk preview is ready
 * instead of ending the task on an undisplayable remote URL (gray block).
 */
export function shouldDeferImageResultPresentation(oss: boolean, local: boolean, inline: boolean) {
    return oss || inline || local;
}

export function createOssThumbnailPublication(ports: {
    taskId: string;
    nodeId: string;
    /** 本次发布是否还接受。不要把文档租约/节点 epoch 传进来，否则付费历史会被一起丢掉。 */
    valid: () => boolean;
    enqueue: (key: object, callback: () => void) => void;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    /** 画布写回完全依赖传入 setter 的身份；历史不走这支闸门。 */
    updateNode: (id: string, patch: Partial<CanvasNode>) => void;
}) {
    const key = {};
    let scheduled = false, finalized = false;
    return {
        finish() { finalized = true; },
        displayReady(partial: OssImageDisplayReadyPartial) {
            const url = String(partial.displayUrl || '').trim();
            const thumbnail = isOssThumbnailDisplayUrl(url);
            if ((partial.index ?? 0) !== 0 || !thumbnail || scheduled || finalized || !ports.valid()) return;
            scheduled = true;
            const size = Number(partial.imageWidth) > 0 && Number(partial.imageHeight) > 0
                ? `${partial.imageWidth}×${partial.imageHeight}` : undefined;
            // Ordered behind earlier terminal-history patches. History is accepted before node painting.
            ports.enqueue(key, () => {
                if (finalized || !ports.valid()) return;
                ports.setHistory(previous => {
                    if (!ports.valid()) return previous;
                    return previous.map(item => String(item.id) === ports.taskId ? {
                        ...item, status: 'generating', progress: 99, url, thumbnailUrl: url,
                        _ossThumbnailUrl: url,
                        _globalOssUrlOnly: true, ossUploaded: false,
                        // Thumbnail exists; do not claim that original upload has completed yet.
                    } : item);
                });
                ports.updateNode(ports.nodeId, {
                    isGenerating: true, content: url, thumbnailUrl: url, _contentAssetId: undefined,
                    settings: {
                        isGenerating: true, progress: 99, error: null,
                        [OSS_URL_ONLY_MODE_KEY]: true, _ossThumbnailUrl: url,
                        _canvasDisplayPreviewUrl: url, _pendingRemoteResultUrl: undefined,
                        disableThumbnailCreationOnImport: true,
                        ...(size ? { previewActualSize: size, previewSize: size, imageSize: size } : {}),
                    },
                });
            });
        },
    };
}
