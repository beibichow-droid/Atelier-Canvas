import { useCallback, useEffect, useState } from 'react';
import type { CanvasNode } from '../../../types';
import type { LightboxItem } from '../../UI/Lightbox';
import { showAppToast } from '../../../utils/appToastBridge';
import { stashUploadLightboxMotion } from '../inputImage/UploadFullscreenView';

export function useCompactMediaResultActions({
    node,
    resultUrl,
    mediaType,
    onDownloadSelected,
    setLightboxItem,
    setLightboxOpen,
}: {
    node: CanvasNode;
    resultUrl: string | null | undefined;
    mediaType: 'image' | 'video';
    onDownloadSelected?: (nodeIds?: string[] | Set<string>) => void | Promise<void>;
    setLightboxItem?: (item: LightboxItem) => void;
    setLightboxOpen?: React.Dispatch<React.SetStateAction<boolean>>;
}) {
    const [previewFailed, setPreviewFailed] = useState(false);
    const [previewNonce, setPreviewNonce] = useState(0);

    useEffect(() => {
        setPreviewFailed(false);
        setPreviewNonce(0);
    }, [resultUrl]);

    const handleDownload = useCallback(
        (e: React.MouseEvent) => {
            e.stopPropagation();
            if (!onDownloadSelected) {
                showAppToast('error', '下载功能暂不可用');
                return;
            }
            void onDownloadSelected([node.id]);
        },
        [onDownloadSelected, node.id],
    );

    const handleFullscreen = useCallback(
        (e: React.MouseEvent) => {
            e.stopPropagation();
            if (!setLightboxItem || !setLightboxOpen || !resultUrl) return;
            if (mediaType === 'image') stashUploadLightboxMotion(node.id);
            setLightboxItem({
                id: node.id,
                url: resultUrl,
                type: mediaType,
                prompt: node.prompt || '',
                title: node.nodeName,
            });
            setLightboxOpen(true);
        },
        [setLightboxItem, setLightboxOpen, resultUrl, mediaType, node.id, node.prompt, node.nodeName],
    );

    return {
        previewFailed,
        previewNonce,
        markPreviewFailed: () => setPreviewFailed(true),
        retryPreview: () => {
            setPreviewFailed(false);
            setPreviewNonce((n) => n + 1);
        },
        handleDownload,
        handleFullscreen,
    };
}
