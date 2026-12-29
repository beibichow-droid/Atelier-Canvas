import { useCallback, useMemo } from 'react';
import { useNodeQueries } from '../../hooks/useNodeQueries';
import { applyReferenceStripOrder } from '../../utils/connectedReferenceStripUtils';
import type { CanvasNodeContentServices } from '../../components/nodes/CanvasNodeContentServices';

// Query ownership stays separate from document mutation and generation commands.
export function useCanvasNodeQueryServices({ connections, nodesMap, dataVersion }: Parameters<typeof useNodeQueries>[0]) {
    const {
        getConnectedVideoInputNode,
        getConnectedVideoAnalyzeNode,
        groupKeyframesByTime,
        getConnectedInputImages: getConnectedInputImagesRaw,
        getConnectedInputItems,
        hasMultiImageSource,
        getConnectedImageForInput,
        getConnectedTextForInput,
        getConnectedDirectorNodes,
    } = useNodeQueries({
        connections,
        nodesMap,
        dataVersion, // 【新增】传递数据版本，强制重新计算
    });

    const getConnectedInputImages = useCallback((nodeId: string) => {
        const raw = getConnectedInputImagesRaw(nodeId);
        const node = nodesMap.get(nodeId);
        const order = (node?.settings?.inputImageOrder as unknown[] | undefined)
            ?.map((item) => String(item || '').trim())
            .filter(Boolean);
        return applyReferenceStripOrder(raw, order);
    }, [getConnectedInputImagesRaw, nodesMap]);


    // 【文字节点】应用 inputItemOrder，支持图片/视频缩略图拖拽调换顺序
    // 换图后旧 URL 失效时仍按原槽位填入新项，避免提示词参考条 1↔2
    // 【P1性能】使用 nodesMap.get 替代 nodes.find
    const getOrderedInputItems = useCallback((nodeId: string): Array<{ url: string; type: 'image' | 'video' | 'audio' }> => {
        const raw = getConnectedInputItems(nodeId);
        const node = nodesMap.get(nodeId);
        const order = (node?.settings?.inputItemOrder as unknown[] | undefined)
            ?.map((item) => String(item || '').trim())
            .filter(Boolean);
        const orderedUrls = applyReferenceStripOrder(
            raw.map(({ url }) => url),
            order,
        );
        if (!order?.length || orderedUrls.length === 0) return raw;
        const buckets = new Map<string, Array<{ url: string; type: 'image' | 'video' | 'audio' }>>();
        raw.forEach((item) => {
            const key = String(item.url || '').trim();
            const bucket = buckets.get(key) ?? [];
            bucket.push(item);
            buckets.set(key, bucket);
        });
        const out: Array<{ url: string; type: 'image' | 'video' | 'audio' }> = [];
        for (const url of orderedUrls) {
            const bucket = buckets.get(url);
            const item = bucket?.shift();
            if (item) out.push(item);
        }
        return out.length > 0 ? out : raw;
    }, [getConnectedInputItems, nodesMap]);

    const connectionServices = useMemo(() => ({
        getConnectedVideoAnalyzeNode, getConnectedInputImages, getConnectedInputItems,
        getOrderedInputItems, getConnectedImageForInput, getConnectedTextForInput,
        getConnectedDirectorNodes, hasMultiImageSource,
    } satisfies CanvasNodeContentServices['connections']), [getConnectedVideoAnalyzeNode, getConnectedInputImages, getConnectedInputItems,
        getOrderedInputItems, getConnectedImageForInput, getConnectedTextForInput,
        getConnectedDirectorNodes, hasMultiImageSource]);
    const videoAnalysis = useMemo(() => ({
        getConnectedVideoInputNode, groupKeyframesByTime,
    }), [getConnectedVideoInputNode, groupKeyframesByTime]);
    return { connections: connectionServices, videoAnalysis };
}
