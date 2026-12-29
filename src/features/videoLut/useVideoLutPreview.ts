import { useCallback, useEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import type { Lut3DData } from '../../utils/lut3dCore';
import type { LutColorState } from '../../utils/lutProcessor';
import { showAppToast } from '../../utils/appToastBridge';
import { convertLutVideo, persistAndPlaceLutVideo } from './convertLutVideo';
import { extractLutPreviewFrames } from './extractLutPreviewFrames';

export function useVideoLutPreview(opts: {
    enabled: boolean;
    videoUrl: string;
    sourceNode: CanvasNode;
    nodes?: CanvasNode[];
    generateId?: () => string;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    onApplied?: () => void;
}) {
    const [urls, setUrls] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!opts.enabled) {
            setUrls([]);
            setLoading(false);
            return;
        }
        const live = String(opts.videoUrl || '').trim();
        if (!live) {
            setUrls([]);
            setLoading(false);
            return;
        }
        let cancelled = false;
        setLoading(true);
        void extractLutPreviewFrames(live)
            .then((frames) => {
                if (!cancelled) setUrls(frames);
            })
            .catch((error) => {
                if (!cancelled) {
                    console.warn('[videoLut] 预览帧提取失败:', error);
                    setUrls([]);
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [opts.enabled, opts.videoUrl, opts.sourceNode.id]);

    const apply = useCallback(
        async (state: LutColorState, customLut?: Lut3DData | null) => {
            if (!opts.generateId || !opts.setNodes) {
                throw new Error('当前画布无法创建调色结果节点');
            }
            try {
                showAppToast('info', '正在对视频应用 LUT 调色…');
                const result = await convertLutVideo({
                    videoUrl: opts.videoUrl,
                    sourceNode: opts.sourceNode,
                    state,
                    customLut,
                    onProgress: (progress) => {
                        if (progress.percent === 28 || progress.percent === 88 || progress.percent >= 94) {
                            showAppToast('info', progress.text);
                        }
                    },
                });
                await persistAndPlaceLutVideo({
                    blob: result.blob,
                    fileName: result.fileName,
                    width: result.width,
                    height: result.height,
                    sourceNode: opts.sourceNode,
                    state,
                    nodes: opts.nodes,
                    generateId: opts.generateId,
                    setNodes: opts.setNodes,
                    setSelectedNodeId: opts.setSelectedNodeId,
                });
                showAppToast('success', '已生成 LUT 调色视频');
                opts.onApplied?.();
            } catch (error) {
                const cancelled = Boolean((error as { cancelled?: boolean } | null)?.cancelled);
                if (!cancelled) {
                    const message = error instanceof Error ? error.message : '视频 LUT 调色失败';
                    showAppToast('error', message);
                }
                throw error;
            }
        },
        [
            opts.videoUrl,
            opts.sourceNode,
            opts.nodes,
            opts.generateId,
            opts.setNodes,
            opts.setSelectedNodeId,
            opts.onApplied,
        ],
    );

    return { urls, loading, apply };
}
