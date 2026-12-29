import { useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasNode } from '../types';
import { collectOssThumbUrlsFromNode } from '../utils/globalOssMaterial';
import { isCanvasOssDisplayMode } from '../utils/canvasStorageMode';
import {
    buildOssThumbZoneMap,
    reuseOssThumbZoneMap,
    replaceOssThumbPreloadCandidates,
    resetOssThumbPreloadState,
    type OssThumbZone,
    scheduleOssThumbPreloadAfterInteraction,
    setOssThumbPreloadPaused,
} from '../utils/ossThumbViewport';
import {
    getCanvasPanning,
    getCanvasZooming,
    getCanvasGestureReleaseQuietRemaining,
    isCanvasGestureReleaseQuiet,
    subscribeCanvasPanning,
} from '../utils/canvasDragState';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from '../utils/mediaHostingOss';
import {
    isOssCanvasImagePreloadUrl,
    ossCanvasThumbSizingZoom,
    ossThumbDisplayEdge,
    resolveOssCanvasThumbDisplayUrl,
} from '../utils/ossThumbLodUrl';
import { getNodesLayoutSignature } from '../utils/nodesLayoutSignature';

interface ViewState {
    x: number;
    y: number;
    zoom: number;
}

interface UseOssThumbViewportSchedulerParams {
    nodes: CanvasNode[];
    view: ViewState;
    viewportWidth: number;
    viewportHeight: number;
    isCanvasInteracting: boolean;
    forceVisibleNodeIds?: Set<string>;
}

function isViewportInteractingNow(isCanvasInteracting: boolean): boolean {
    return isCanvasInteracting || getCanvasPanning() || getCanvasZooming();
}

/**
 * 计算 OSS 缩略图视口档位，并驱动预加载队列。
 * 平移/缩放中暂停新任务；松手后 visible 立即加载，preload 环带仍延迟。
 */
export function useOssThumbViewportScheduler({
    nodes,
    view,
    viewportWidth,
    viewportHeight,
    isCanvasInteracting,
    forceVisibleNodeIds,
}: UseOssThumbViewportSchedulerParams): Map<string, OssThumbZone> {
    const [configEpoch, setConfigEpoch] = useState(0);
    const enabled = isCanvasOssDisplayMode();
    useEffect(() => {
        const sync = () => setConfigEpoch(value => value + 1);
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
    }, []);
    const nodesRef = useRef(nodes);
    nodesRef.current = nodes;

    const nodesOssLayoutSig = useMemo(
        // 原位回填第一张结果也会改变 off 档位；普通进度变化仍复用几何计算。
        // collectOssThumbUrlsFromNode 按节点缓存；id 直接拼接，避免整表 JSON.stringify。
        () => {
            let ids = '';
            for (const node of nodes) {
                if (collectOssThumbUrlsFromNode(node).length > 0) ids += `${node.id}|`;
            }
            return `${getNodesLayoutSignature(nodes)}|${ids}`;
        },
        [nodes],
    );

    // 选区切换不改变视口分区，不应重新解析全部节点的素材地址。
    const viewportZoneMap = useMemo(
        () => !enabled ? new Map<string, OssThumbZone>() : buildOssThumbZoneMap(
            nodesRef.current, view, viewportWidth, viewportHeight,
        ),
        [nodesOssLayoutSig, view.x, view.y, view.zoom, viewportWidth, viewportHeight, configEpoch, enabled],
    );
    const previousZoneMap = useRef(new Map<string, OssThumbZone>());
    const zoneMap = useMemo(
        () => {
            let next = viewportZoneMap;
            for (const id of forceVisibleNodeIds ?? []) {
                const zone = viewportZoneMap.get(id);
                if (zone !== 'far' && zone !== 'preload') continue;
                if (next === viewportZoneMap) next = new Map(viewportZoneMap);
                next.set(id, 'visible');
            }
            previousZoneMap.current = reuseOssThumbZoneMap(previousZoneMap.current, next);
            return previousZoneMap.current;
        },
        [viewportZoneMap, forceVisibleNodeIds],
    );

    const heldOssEdgesRef = useRef(new Map<string, number>());
    const wasInteractingRef = useRef(isViewportInteractingNow(isCanvasInteracting));
    const isCanvasInteractingRef = useRef(isCanvasInteracting);
    isCanvasInteractingRef.current = isCanvasInteracting;
    const latestZoomRef = useRef(view.zoom);
    latestZoomRef.current = view.zoom;
    /** 仅在缩放档位跨越时重建候选队列，避免连续滚轮每帧全量遍历节点。 */
    const sizingZoomBand = ossCanvasThumbSizingZoom(view.zoom);
    /** 松手静默窗口计时：窗口结束后重跑 updatePause 恢复泵（visible 缩略图延迟一小拍，错开起手帧） */
    const releaseQuietTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // 先替换候选再恢复泵，避免松手时抢先启动旧区域的待办。
    useEffect(() => {
        if (!enabled) { resetOssThumbPreloadState(); return; }
        if (isViewportInteractingNow(isCanvasInteractingRef.current) || isCanvasGestureReleaseQuiet()) {
            setOssThumbPreloadPaused(true);
        }
        const zoom = latestZoomRef.current;
        const visible: string[] = [], preload: string[] = [];
        const seen = new Set<string>();
        for (const node of nodesRef.current) {
            const zone = zoneMap.get(node.id);
            const destination = zone === 'visible' ? visible : zone === 'preload' ? preload : null;
            if (!destination) continue;
            const held = heldOssEdgesRef.current.get(node.id);
            const next = ossThumbDisplayEdge(zoom, node.width, node.height, undefined, held);
            heldOssEdgesRef.current.set(node.id, next);
            seen.add(node.id);
            for (const url of collectOssThumbUrlsFromNode(node)) {
                if (isOssCanvasImagePreloadUrl(url)) destination.push(resolveOssCanvasThumbDisplayUrl(url, zoom,
                    { worldWidth: node.width, worldHeight: node.height }, undefined, held));
            }
        }
        for (const id of heldOssEdgesRef.current.keys()) {
            if (!seen.has(id)) heldOssEdgesRef.current.delete(id);
        }
        replaceOssThumbPreloadCandidates({ visible, preload });
    }, [enabled, configEpoch, nodesOssLayoutSig, zoneMap, sizingZoomBand, isCanvasInteracting]);

    useEffect(() => {
        if (!enabled) return;

        const updatePause = () => {
            if (releaseQuietTimerRef.current != null) {
                clearTimeout(releaseQuietTimerRef.current);
                releaseQuietTimerRef.current = null;
            }
            const interacting = isViewportInteractingNow(isCanvasInteractingRef.current);
            if (interacting) {
                setOssThumbPreloadPaused(true);
                wasInteractingRef.current = true;
                return;
            }
            // 松手静默窗口：保持暂停直到窗口结束，避免可见缩略图解码与「马上再拖」起手帧抢主线程
            if (isCanvasGestureReleaseQuiet()) {
                setOssThumbPreloadPaused(true);
                releaseQuietTimerRef.current = setTimeout(
                    () => updatePause(),
                    getCanvasGestureReleaseQuietRemaining() + 8,
                );
                return;
            }
            if (wasInteractingRef.current) {
                wasInteractingRef.current = false;
                scheduleOssThumbPreloadAfterInteraction();
            } else {
                setOssThumbPreloadPaused(false);
            }
        };

        updatePause();
        const unsubscribe = subscribeCanvasPanning(() => updatePause());
        return () => {
            unsubscribe();
            if (releaseQuietTimerRef.current != null) {
                clearTimeout(releaseQuietTimerRef.current);
                releaseQuietTimerRef.current = null;
            }
        };
    }, [enabled, isCanvasInteracting]);

    useEffect(() => () => resetOssThumbPreloadState(), []);

    return zoneMap;
}
