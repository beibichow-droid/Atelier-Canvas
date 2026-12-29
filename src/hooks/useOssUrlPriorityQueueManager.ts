/**
 * useOssUrlPriorityQueueManager - 管理全局 OSS URL 优先级队列
 * 
 * 职责：
 * 1. 初始化优先级队列（在 App 挂载时）
 * 2. 根据可见节点更新优先级
 * 3. 监听视口变化调整加载策略
 */

import { useEffect, useRef } from 'react';
import { resolveOssPublicUrlForDisplay } from '../utils/ossUrlLocalCache';
import {
    initializeOssUrlPriorityQueue,
    setOssUrlQueueInteractionActive,
    updateOssUrlPriorities,
} from '../utils/ossUrlPriorityQueue';
import { isCanvasOssDisplayMode } from '../utils/canvasStorageMode';
import { isCanvasViewInteracting, subscribeCanvasViewInteracting, subscribeCanvasPanActivity,
    subscribeCanvasZoomActivity } from '../utils/canvasDragState';
import type { CanvasNode } from '../types';

interface UseOssUrlPriorityQueueManagerParams {
    visibleNodeIds: ReadonlySet<string>;
    nodes: CanvasNode[];
    preloadMarginScreens?: number;
}

/**
 * 初始化并管理 OSS URL 优先级队列
 * 应该在 App 组件中调用一次
 */
export function useOssUrlPriorityQueueManager({
    visibleNodeIds,
    nodes,
    preloadMarginScreens = 1.75,
}: UseOssUrlPriorityQueueManagerParams): void {
    const initedRef = useRef(false);

    // 初始化队列（仅一次；本地缓存模式不初始化 OSS 映射队列）
    useEffect(() => {
        if (!isCanvasOssDisplayMode()) return;
        if (!initedRef.current) {
            // 根据设备性能调整并发数
            const deviceTierConfig = (() => {
                const maxConcurrent = window.navigator.hardwareConcurrency || 4;
                // 高性能设备：8 个并发
                if (maxConcurrent >= 8) return 8;
                // 中等性能：4-6 个并发
                if (maxConcurrent >= 4) return 4;
                // 低性能：2 个并发
                return 2;
            })();

            initializeOssUrlPriorityQueue(
                (url, options) =>
                    resolveOssPublicUrlForDisplay(url, {
                        assetId: options?.assetId,
                        skipPersist: options?.skipPersist,
                    }),
                deviceTierConfig
            );
            initedRef.current = true;
        }
    }, []);

    // 根据可见节点更新优先级，并丢掉已卸树节点的 low/deferred 待办
    useEffect(() => {
        if (!isCanvasOssDisplayMode()) return;
        updateOssUrlPriorities(visibleNodeIds);
    }, [visibleNodeIds]);

    useEffect(() => {
        if (!isCanvasOssDisplayMode()) return;
        const sync = () => setOssUrlQueueInteractionActive(isCanvasViewInteracting());
        // 覆盖 skipNotify 直驱路径，并按合并状态处理平移/缩放/拖节点的重叠。
        const cleanup = [subscribeCanvasViewInteracting(sync), subscribeCanvasPanActivity(sync), subscribeCanvasZoomActivity(sync)];
        return () => cleanup.forEach(off => off());
    }, []);
}

export default useOssUrlPriorityQueueManager;
