import {
    useCallback,
    useState,
    type Dispatch,
    type SetStateAction,
} from 'react';
import type { CanvasNode } from '../../../types';
import { createNode } from '../../../utils/nodeFactory';
import {
    extractFrameBlobFromVideo,
    persistExtractedFrameForInputImage,
    stabilizeBlobUrlForVideoExtraction,
} from '../../../utils/videoFrameExtract';
import {
    getGenNodeOssOriginalUrl,
    getGenNodeOssVideoPlaybackUrl,
} from '../../../utils/globalOssMaterial';
import { showAppToast } from '../../../utils/appToastBridge';
import { isCanvasLocalCacheMode } from '../../../utils/canvasStorageMode';

type UseGenMediaVideoFrameExtractParams = {
    node: CanvasNode;
    livePlaybackUrl: string;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    generateId: () => string;
    nodes?: CanvasNode[];
};

/**
 * 视频节点：提取首帧 / 尾帧 → 旁路 input-image。
 * 优先 OSS 播放源 / convertFileSrc，避免整段视频 blob 复制进堆；
 * 帧图在全局 OSS 下上传图床，否则落本地 asset。
 */
export function useGenMediaVideoFrameExtract({
    node,
    livePlaybackUrl,
    setNodes,
    setSelectedNodeId,
    generateId,
    nodes,
}: UseGenMediaVideoFrameExtractParams) {
    const [isExtractingFrames, setIsExtractingFrames] = useState(false);

    const resolveExtractionSource = useCallback(async (): Promise<{
        url: string;
        revoke: (() => void) | null;
    }> => {
        const ossPlay = getGenNodeOssVideoPlaybackUrl(node);
        if (typeof ossPlay === 'string' && ossPlay.trim() && !/\/thumbnails\//i.test(ossPlay)) {
            return { url: ossPlay.trim(), revoke: null };
        }
        const oss = getGenNodeOssOriginalUrl(node);
        if (typeof oss === 'string' && oss.trim() && !/\/thumbnails\//i.test(oss)) {
            return { url: oss.trim(), revoke: null };
        }

        const sett = (node.settings || {}) as Record<string, unknown>;
        const assetId =
            (typeof sett._contentAssetId === 'string' && sett._contentAssetId.trim()) ||
            (typeof sett._assetId === 'string' && sett._assetId.trim()) ||
            '';
        if (assetId && isCanvasLocalCacheMode()) {
            try {
                const { localCacheManager } = await import('../../../hooks/useCacheDirectory');
                await localCacheManager.ensureRestored();
                const convertSrc = await localCacheManager.getConvertFileSrcForAsset(assetId);
                if (convertSrc) return { url: convertSrc, revoke: null };
            } catch {
                /* fall through */
            }
        }

        const live = String(livePlaybackUrl || '').trim();
        if (!live) throw new Error('无法解析视频地址');
        // 仅会话 blob 才复制稳定 URL；http(s)/asset.localhost 直用，避免整段视频进堆
        return stabilizeBlobUrlForVideoExtraction(live);
    }, [node, livePlaybackUrl]);

    const persistFrameBlob = useCallback(
        async (blob: Blob, label: string): Promise<{ content: string; settings: Record<string, unknown> }> => {
            return persistExtractedFrameForInputImage(blob, label, { sourceNodeId: node.id });
        },
        [node.id],
    );

    const extractFirstLastFrames = useCallback(async () => {
        if (!setNodes || isExtractingFrames) return;
        setIsExtractingFrames(true);
        let revokeStable: (() => void) | null = null;
        try {
            const { url: extractionUrl, revoke } = await resolveExtractionSource();
            revokeStable = revoke;

            const video = document.createElement('video');
            video.muted = true;
            video.playsInline = true;
            video.preload = 'metadata';
            video.crossOrigin = extractionUrl.startsWith('http') ? 'anonymous' : null;
            await new Promise<void>((resolve, reject) => {
                video.onloadedmetadata = () => resolve();
                video.onerror = () => reject(video.error || new Error('视频元数据加载失败'));
                video.src = extractionUrl;
            });
            const duration = video.duration || 0;
            video.removeAttribute('src');
            video.load();
            video.remove();
            const lastTime = Math.max(0, duration - 0.05);

            const [firstBlob, lastBlob] = await Promise.all([
                extractFrameBlobFromVideo(extractionUrl, 0, {
                    preserveOriginal: true,
                    quality: 0.92,
                }),
                extractFrameBlobFromVideo(extractionUrl, lastTime, {
                    preserveOriginal: true,
                    quality: 0.92,
                }),
            ]);

            const [firstPersisted, lastPersisted] = await Promise.all([
                persistFrameBlob(firstBlob, 'first'),
                persistFrameBlob(lastBlob, 'last'),
            ]);

            const nodeW = node.width ?? 300;
            const nodeH = Math.max(120, Math.round((node.height ?? 200) * 0.85));
            const gap = 24;
            const firstId = generateId();
            const lastId = generateId();
            const firstNode = createNode(
                firstId,
                'input-image',
                node.x + nodeW + gap,
                node.y,
                '首帧',
                firstPersisted.settings,
                nodes || [],
            );
            const lastNode = createNode(
                lastId,
                'input-image',
                node.x + nodeW + gap * 2 + nodeW,
                node.y,
                '尾帧',
                lastPersisted.settings,
                nodes || [],
            );
            setNodes((prev) => [
                ...prev,
                { ...firstNode, content: firstPersisted.content, width: nodeW, height: nodeH },
                { ...lastNode, content: lastPersisted.content, width: nodeW, height: nodeH },
            ]);
            setSelectedNodeId?.(firstId);
            showAppToast('success', '已提取首尾帧');
        } catch (e) {
            console.error('[GenMediaVideoFrame] 提取首尾帧失败:', e);
            showAppToast(
                'error',
                e instanceof Error ? e.message : '提取首尾帧失败',
            );
        } finally {
            revokeStable?.();
            setIsExtractingFrames(false);
        }
    }, [
        setNodes,
        isExtractingFrames,
        resolveExtractionSource,
        persistFrameBlob,
        node,
        generateId,
        nodes,
        setSelectedNodeId,
    ]);

    const extractSingleFrame = useCallback(
        async (mode: 'first' | 'last') => {
            if (!setNodes || isExtractingFrames) return;
            setIsExtractingFrames(true);
            let revokeStable: (() => void) | null = null;
            try {
                const { url: extractionUrl, revoke } = await resolveExtractionSource();
                revokeStable = revoke;
                let time = 0;
                if (mode === 'last') {
                    const probe = document.createElement('video');
                    probe.muted = true;
                    probe.playsInline = true;
                    probe.preload = 'metadata';
                    await new Promise<void>((resolve, reject) => {
                        const timer = window.setTimeout(() => reject(new Error('视频元数据加载超时')), 30000);
                        probe.onloadedmetadata = () => {
                            window.clearTimeout(timer);
                            resolve();
                        };
                        probe.onerror = () => {
                            window.clearTimeout(timer);
                            reject(probe.error || new Error('视频元数据加载失败'));
                        };
                        probe.src = extractionUrl;
                    });
                    time = Math.max(0, (probe.duration || 0) - 0.001);
                    probe.removeAttribute('src');
                    probe.load();
                    probe.remove();
                }
                const label = mode === 'first' ? '首帧' : '末帧';
                const frameBlob = await extractFrameBlobFromVideo(extractionUrl, time, {
                    preserveOriginal: true,
                    quality: 0.95,
                });
                const persisted = await persistFrameBlob(frameBlob, mode);
                const nodeW = node.width ?? 300;
                const nodeH = Math.max(120, Math.round((node.height ?? 200) * 0.85));
                const frameId = generateId();
                const frameNode = createNode(
                    frameId,
                    'input-image',
                    node.x + nodeW + 24,
                    node.y,
                    label,
                    persisted.settings,
                    nodes || [],
                );
                setNodes((prev) => [
                    ...prev,
                    { ...frameNode, content: persisted.content, width: nodeW, height: nodeH },
                ]);
                setSelectedNodeId?.(frameId);
                showAppToast('success', `已提取${label}`);
            } catch (e) {
                console.error(`[GenMediaVideoFrame] 提取${mode}帧失败:`, e);
                showAppToast(
                    'error',
                    e instanceof Error ? e.message : '提取视频帧失败',
                );
            } finally {
                revokeStable?.();
                setIsExtractingFrames(false);
            }
        },
        [
            setNodes,
            isExtractingFrames,
            node,
            resolveExtractionSource,
            persistFrameBlob,
            generateId,
            nodes,
            setSelectedNodeId,
        ],
    );

    const extractFirstFrame = useCallback(() => extractSingleFrame('first'), [extractSingleFrame]);
    const extractLastFrame = useCallback(() => extractSingleFrame('last'), [extractSingleFrame]);

    return {
        isExtractingFrames,
        extractFirstLastFrames,
        extractFirstFrame,
        extractLastFrame,
    };
}
