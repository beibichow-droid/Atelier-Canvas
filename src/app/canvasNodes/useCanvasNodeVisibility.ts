import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CanvasNode } from '../../types';
import type { RenderQuality } from '../../hooks/useVisibleNodes';
import { useVisibleNodes } from '../../hooks/useVisibleNodes';
import { resolveCanvasNodePreloadMarginScreens, reuseIdSet, reuseNodeArray, shouldCullCanvasOffscreen } from './canvasVisibilityHysteresis';
import { getDynamicOverscan } from '../../config';
import { getDeviceTierConfig } from '../../utils/deviceTier';
import { OSS_THUMB_PRELOAD_SCREEN_MARGIN } from '../../utils/ossThumbViewport';
import { getCanvasProjectBootPreloadMargin, useCanvasProjectBootPhase } from '../../utils/canvasProjectBoot';
import { startFrameBudgetScheduler, stopFrameBudgetScheduler, setFrameBudgetGraphSize,
    subscribeFrameBudgetPressure, type FrameBudgetPressure } from '../../utils/frameBudgetScheduler';
import { isCanvasLocalCacheMode, isCanvasOssDisplayMode } from '../../utils/canvasStorageMode';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from '../../utils/mediaHostingOss';
import { setDenseMediaVisibleNodeCount, isDenseMediaOverviewActive, shouldUseDenseMediaMicroThumb } from '../../utils/denseMediaOverview';
import { useCanvasVisibilityHysteresis } from './useCanvasVisibilityHysteresis';
import { retainCanvasViewportMountPolicy } from '../../utils/canvasViewportMountPolicy';

type Options = Omit<Parameters<typeof useVisibleNodes>[0],
    'overscan' | 'preloadMarginScreens' | 'pressureLevel' | 'performanceEpoch'> & {
    loosenOverscan: boolean;
};

const EMPTY_FORCE_INCLUDE_IDS = new Set<string>();

/** 统一管理节点可见性、质量调度和性能预设失效。 */
export function useCanvasNodeVisibility({ nodes, view, viewportWidth, viewportHeight,
    forceIncludeNodeIds = EMPTY_FORCE_INCLUDE_IDS, loosenOverscan, connectionCount = 0 }: Options) {
    const nodeCount = nodes.length;
    const effectiveOverscan = getDynamicOverscan(nodeCount, loosenOverscan);
    const [performanceEpoch, setPerformanceEpoch] = useState(0);
    useEffect(() => {
        const handlePresetChange = () => setPerformanceEpoch((version) => version + 1);
        window.addEventListener('performancePresetChanged', handlePresetChange);
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, handlePresetChange);
        return () => {
            window.removeEventListener('performancePresetChanged', handlePresetChange);
            window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, handlePresetChange);
        };
    }, []);
    // 【帧预算】启动调度器：根据实测帧时间在交互期把 medium/部分 high 降为 low
    // - 不动坐标系 / DPR / CSS zoom（避开 6/8 已拆除的 1K/2K 渲染预算路径）
    // - 仅交互期采样 rAF，空闲态零开销；节点 >= 40 或连线 >= 60 时启用
    const [framePressure, setFramePressure] = useState<FrameBudgetPressure>('idle');
    useEffect(() => {
        startFrameBudgetScheduler();
        const unsub = subscribeFrameBudgetPressure(setFramePressure);
        return () => {
            unsub();
            stopFrameBudgetScheduler();
        };
    }, []);
    useEffect(() => {
        setFrameBudgetGraphSize(nodeCount, connectionCount);
    }, [nodeCount, connectionCount]);

    const canvasProjectBootActive = useCanvasProjectBootPhase();

    // 挂载环带：远缩 / 超大项目仍严格当前窗；其余留约 1/4 屏邻节点，
    // 平移冻裁切时入屏媒体已经在树上，避免松手整批解码掉帧。
    const tierPreloadCap = getDeviceTierConfig().preloadMarginScreens;
    const staticPreloadMarginScreens = resolveCanvasNodePreloadMarginScreens(
        nodeCount,
        view.zoom,
        tierPreloadCap,
        OSS_THUMB_PRELOAD_SCREEN_MARGIN,
    );

    // 平移/拖拽期间仍保留环带策略（配合 view 冻结），避免边缘节点起手被裁掉
    const nodePreloadMarginScreens = getCanvasProjectBootPreloadMargin(staticPreloadMarginScreens);

    const cullOffscreen = shouldCullCanvasOffscreen(nodeCount, {
        connectionCount,
        ossMode: isCanvasOssDisplayMode(),
        localCacheMode: isCanvasLocalCacheMode(),
    });
    const rawVisibility = useVisibleNodes({
        nodes,
        view: view,
        viewportWidth: viewportWidth,
        viewportHeight: viewportHeight,
        overscan: effectiveOverscan,
        preloadMarginScreens: nodePreloadMarginScreens,
        forceIncludeNodeIds,
        performanceEpoch,
        connectionCount,
        pressureLevel: framePressure,
    });
    const liveNodeIdsRef = useRef<Set<string>>(new Set());
    const prevVisibleNodesRef = useRef<CanvasNode[]>([]);
    const liveNodeIds = useMemo(() => {
        const ids = new Set<string>();
        for (const node of nodes) ids.add(node.id);
        liveNodeIdsRef.current = reuseIdSet(liveNodeIdsRef.current, ids);
        return liveNodeIdsRef.current;
    }, [nodes]);
    const visibleNodeIds = useCanvasVisibilityHysteresis(
        rawVisibility.visibleNodeIds,
        forceIncludeNodeIds,
        liveNodeIds,
        nodeCount,
        cullOffscreen,
    );
    useLayoutEffect(() => {
        retainCanvasViewportMountPolicy(visibleNodeIds);
    }, [visibleNodeIds]);
    const { visibleNodes, nodeQualityMap } = useMemo(() => {
        if (visibleNodeIds === rawVisibility.visibleNodeIds) {
            const reused = reuseNodeArray(prevVisibleNodesRef.current, rawVisibility.visibleNodes);
            prevVisibleNodesRef.current = reused;
            return {
                visibleNodes: reused,
                nodeQualityMap: rawVisibility.nodeQualityMap,
            };
        }
        const quality = new Map<string, RenderQuality>(rawVisibility.nodeQualityMap);
        const list: CanvasNode[] = [];
        for (const node of nodes) {
            if (!visibleNodeIds.has(node.id)) continue;
            list.push(node);
            if (!quality.has(node.id)) quality.set(node.id, 'low');
        }
        const reused = reuseNodeArray(prevVisibleNodesRef.current, list);
        prevVisibleNodesRef.current = reused;
        return {
            visibleNodes: reused,
            nodeQualityMap: quality,
        };
    }, [nodes, visibleNodeIds, rawVisibility.visibleNodes, rawVisibility.visibleNodeIds, rawVisibility.nodeQualityMap]);

    // 密集远距 LOD / 色块代理：同步当前窗口可见数（勿在 length 变更 cleanup 里清 0，避免闪回真图）
    useEffect(() => {
        setDenseMediaVisibleNodeCount(visibleNodes.length);
    }, [visibleNodes.length]);
    useEffect(() => {
        return () => {
            setDenseMediaVisibleNodeCount(0);
        };
    }, []);

    const denseLodRef = useRef({ overview: false, micro: false });
    const denseMediaOverviewActive = isDenseMediaOverviewActive(
        view.zoom,
        visibleNodes.length,
        denseLodRef.current.overview,
    );
    const denseMediaMicroActive = shouldUseDenseMediaMicroThumb(
        view.zoom,
        visibleNodes.length,
        denseLodRef.current.micro,
    );
    denseLodRef.current = {
        overview: denseMediaOverviewActive,
        micro: denseMediaMicroActive,
    };

    return { visibleNodes, visibleNodeIds, nodeQualityMap, canvasProjectBootActive,
        denseMediaOverviewActive, denseMediaMicroActive, framePressure, nodePreloadMarginScreens };
}
