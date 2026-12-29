import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { flushSync } from 'react-dom';
import type { CanvasNode } from '../../../types';
import type { CropRect } from '../../../utils/helpers';
import {
    executeFreeSplitToNodes,
    executeGridSplitToNodes,
    executeQuickGridSplitToNodes,
} from '../../../utils/inputImageGridSplitActions';
import { resolveGenMediaToolOriginalUrl } from './resolveGenMediaToolOriginalUrl';
import { getGenNodeOssOriginalUrl } from '../../../utils/globalOssMaterial';
import { showAppToast } from '../../../utils/appToastBridge';

export type GenMediaSplitToolExcept = 'gridSplit' | 'freeSplit';

type UseGenMediaSplitToolsParams = {
    node: CanvasNode;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    nodes?: CanvasNode[];
    generateId: () => string;
    liveDisplayUrl: string;
    naturalSize?: { width: number; height: number } | null;
    /** 打开切分时关闭其它互斥工具 */
    onOpenTool: (tool: GenMediaSplitToolExcept) => void;
};

/**
 * 绘画节点：宫格切分 / 自由裁切。
 * 弹窗 lazy 挂载；源图优先 OSS 原图 / resolveGenMediaToolOriginalUrl。
 */
export function useGenMediaSplitTools({
    node,
    updateNode,
    setNodes,
    nodes,
    generateId,
    liveDisplayUrl,
    naturalSize,
    onOpenTool,
}: UseGenMediaSplitToolsParams) {
    const [isGridSplitModalOpen, setIsGridSplitModalOpen] = useState(false);
    const [gridSplitSourceUrl, setGridSplitSourceUrl] = useState('');
    const [isFreeSplitModalOpen, setIsFreeSplitModalOpen] = useState(false);
    const [freeSplitSourceUrl, setFreeSplitSourceUrl] = useState('');

    const anySplitToolOpen = isGridSplitModalOpen || isFreeSplitModalOpen;

    /** 平移时保持完整壳，避免弹窗打开期间节点被降 low 卸载 */
    useEffect(() => {
        const sett = (node.settings || {}) as Record<string, unknown>;
        const isOn = Boolean(sett.splitToolActive);
        if (anySplitToolOpen && !isOn) {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    splitToolActive: true,
                    suppressHoverUi: true,
                },
            });
        } else if (!anySplitToolOpen && isOn) {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    splitToolActive: undefined,
                    suppressHoverUi: undefined,
                },
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [anySplitToolOpen, node.id]);

    const closeAllSplitTools = useCallback(() => {
        setIsGridSplitModalOpen(false);
        setGridSplitSourceUrl('');
        setIsFreeSplitModalOpen(false);
        setFreeSplitSourceUrl('');
    }, []);

    const resolveSplitSourceUrl = useCallback(async (): Promise<string> => {
        const oss = getGenNodeOssOriginalUrl(node);
        if (typeof oss === 'string' && oss.trim() && !/\/thumbnails\//i.test(oss)) {
            return oss.trim();
        }
        try {
            const resolved = await resolveGenMediaToolOriginalUrl(node, liveDisplayUrl);
            const url = String(resolved.url || '').trim();
            if (url) return url;
        } catch {
            /* fall through */
        }
        return String(liveDisplayUrl || '').trim();
    }, [node, liveDisplayUrl]);

    const openGridSplit = useCallback(async () => {
        onOpenTool('gridSplit');
        setIsFreeSplitModalOpen(false);
        setFreeSplitSourceUrl('');

        // 秒开：先用可用 URL，再换原图
        const oss = getGenNodeOssOriginalUrl(node);
        const ossOk =
            typeof oss === 'string' && oss.trim() && !/\/thumbnails\//i.test(oss)
                ? oss.trim()
                : '';
        const quick = ossOk || liveDisplayUrl || '';
        if (quick && !quick.startsWith('content_ref:')) {
            setGridSplitSourceUrl(quick);
            flushSync(() => setIsGridSplitModalOpen(true));
        }

        const imageUrl = await resolveSplitSourceUrl();
        if (!imageUrl) {
            if (!quick || quick.startsWith('content_ref:')) {
                showAppToast('error', '无法解析图片地址');
            }
            return;
        }
        setGridSplitSourceUrl(imageUrl);
        flushSync(() => setIsGridSplitModalOpen(true));
    }, [onOpenTool, node, liveDisplayUrl, resolveSplitSourceUrl]);

    const openFreeSplit = useCallback(async () => {
        onOpenTool('freeSplit');
        setIsGridSplitModalOpen(false);
        setGridSplitSourceUrl('');

        // 秒开优先 OSS 原图，避免先闪缩略图；再异步 resolve 兜底
        const oss = getGenNodeOssOriginalUrl(node);
        const ossOk =
            typeof oss === 'string' && oss.trim() && !/\/thumbnails\//i.test(oss)
                ? oss.trim()
                : '';
        const quick = ossOk || liveDisplayUrl || '';
        if (quick && !quick.startsWith('content_ref:')) {
            setFreeSplitSourceUrl(quick);
            flushSync(() => setIsFreeSplitModalOpen(true));
        }

        const imageUrl = await resolveSplitSourceUrl();
        if (!imageUrl) {
            if (!quick || quick.startsWith('content_ref:')) {
                showAppToast('error', '无法解析图片地址');
            }
            return;
        }
        setFreeSplitSourceUrl(imageUrl);
        flushSync(() => setIsFreeSplitModalOpen(true));
    }, [onOpenTool, node, liveDisplayUrl, resolveSplitSourceUrl]);

    const handleGridSplitConfirm = useCallback(
        async (regions: CropRect[]) => {
            if (!gridSplitSourceUrl || regions.length === 0 || !setNodes) return;
            try {
                await executeGridSplitToNodes({
                    imageUrl: gridSplitSourceUrl,
                    sourceNode: node,
                    regions,
                    nodes: nodes ?? [node],
                    setNodes,
                    generateId,
                });
                setIsGridSplitModalOpen(false);
                setGridSplitSourceUrl('');
                showAppToast('success', `已切分 ${regions.length} 张图片`);
            } catch (e) {
                console.error('[GenMediaSplit] 宫格切分失败:', e);
                showAppToast('error', '宫格切分失败，请重试');
            }
        },
        [gridSplitSourceUrl, node, nodes, setNodes, generateId],
    );

    const handleFreeSplitConfirm = useCallback(
        async (regions: CropRect[]) => {
            if (!freeSplitSourceUrl || regions.length === 0 || !setNodes) return;
            try {
                await executeFreeSplitToNodes({
                    imageUrl: freeSplitSourceUrl,
                    sourceNode: node,
                    regions,
                    nodes: nodes ?? [node],
                    setNodes,
                    generateId,
                });
                setIsFreeSplitModalOpen(false);
                setFreeSplitSourceUrl('');
                showAppToast('success', `已切分 ${regions.length} 张图片`);
            } catch (e) {
                console.error('[GenMediaSplit] 自由裁切失败:', e);
                showAppToast('error', '自由裁切失败，请重试');
            }
        },
        [freeSplitSourceUrl, node, nodes, setNodes, generateId],
    );

    const quickGridSplit = useCallback(
        async (rows: number, columns: number) => {
            if (!setNodes) return;
            onOpenTool('gridSplit');
            try {
                const count = await executeQuickGridSplitToNodes({
                    imageUrl: liveDisplayUrl,
                    sourceNode: node,
                    rows,
                    columns,
                    nodes: nodes ?? [node],
                    setNodes,
                    generateId,
                    naturalSize,
                });
                showAppToast('success', `已按 ${rows}×${columns} 快速切分 ${count} 张图片`);
            } catch (error) {
                console.error('[GenMediaSplit] 快速切分失败:', error);
                showAppToast('error', '快速切分失败，请重试');
            }
        },
        [
            generateId,
            liveDisplayUrl,
            naturalSize?.height,
            naturalSize?.width,
            node,
            nodes,
            onOpenTool,
            setNodes,
        ],
    );

    return {
        isGridSplitModalOpen,
        gridSplitSourceUrl,
        isFreeSplitModalOpen,
        freeSplitSourceUrl,
        anySplitToolOpen,
        closeAllSplitTools,
        openGridSplit,
        quickGridSplit,
        openFreeSplit,
        handleGridSplitConfirm,
        handleFreeSplitConfirm,
        setIsGridSplitModalOpen,
        setIsFreeSplitModalOpen,
        setGridSplitSourceUrl,
        setFreeSplitSourceUrl,
    };
}
