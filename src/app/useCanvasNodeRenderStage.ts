import { startTransition, useEffect, useRef, useState } from 'react';
import type { CanvasNodeRenderStage } from '../components/Canvas/resolveCanvasNodeRenderQuality';
import { CANVAS_ZOOM_VIEW_COMMIT_MS } from './canvasInteraction/canvasPanPolicy';
import {
    getCanvasPanning,
    getCanvasZooming,
    isCanvasViewInteracting,
    subscribeCanvasPanActivity,
    subscribeCanvasViewInteracting,
    subscribeCanvasZoomActivity,
} from '../utils/canvasDragState';

interface UseCanvasNodeRenderStageOptions {
    nodeCount: number;
    localCacheNodeDragActive: boolean;
    isDragging: boolean;
    dragNodeId: string | null;
    resizingNodeId: string | null;
    connectingSource: string | null;
    connectingTarget: string | null;
}

interface QualityStageTimers {
    medium: number | null;
    high: number | null;
}

export interface CanvasNodeRenderStageSchedule {
    mediumDelay: number;
    highDelay: number | null;
}

export function getCanvasNodeRenderStageSchedule(
    nodeCount: number,
    options?: { afterZoom?: boolean },
): CanvasNodeRenderStageSchedule {
    const extra = options?.afterZoom ? CANVAS_ZOOM_VIEW_COMMIT_MS : 0;
    return {
        mediumDelay: (nodeCount > 100 ? 200 : 300) + extra,
        // Do not pass Infinity to setTimeout: browsers coerce an overflowing
        // delay and may run it immediately, defeating the intended medium cap.
        highDelay: nodeCount > 15 ? null : 800 + extra,
    };
}

/** Keeps whole-node-tree quality commits away from active gesture frames. */
export function useCanvasNodeRenderStage({
    nodeCount,
    localCacheNodeDragActive,
    isDragging,
    dragNodeId,
    resizingNodeId,
    connectingSource,
    connectingTarget,
}: UseCanvasNodeRenderStageOptions): CanvasNodeRenderStage {
    const [nodeRenderStage, setNodeRenderStage] = useState<CanvasNodeRenderStage>('low');
    const qualityStageTimersRef = useRef<QualityStageTimers>({ medium: null, high: null });
    const shouldDegradeNodeRenderStage =
        (!localCacheNodeDragActive && isDragging) ||
        (!localCacheNodeDragActive && !!dragNodeId) ||
        !!resizingNodeId;

    const clearQualityStageTimers = () => {
        if (qualityStageTimersRef.current.medium != null) {
            window.clearTimeout(qualityStageTimersRef.current.medium);
            qualityStageTimersRef.current.medium = null;
        }
        if (qualityStageTimersRef.current.high != null) {
            window.clearTimeout(qualityStageTimersRef.current.high);
            qualityStageTimersRef.current.high = null;
        }
    };

    useEffect(() => {
        clearQualityStageTimers();
        if (shouldDegradeNodeRenderStage) {
            startTransition(() => setNodeRenderStage('low'));
            return;
        }
        const schedule = getCanvasNodeRenderStageSchedule(nodeCount);
        qualityStageTimersRef.current.medium = window.setTimeout(() => {
            setNodeRenderStage('medium');
            qualityStageTimersRef.current.medium = null;
        }, schedule.mediumDelay);
        if (schedule.highDelay != null) {
            qualityStageTimersRef.current.high = window.setTimeout(() => {
                setNodeRenderStage('high-inview');
                qualityStageTimersRef.current.high = null;
            }, schedule.highDelay);
        }
        return clearQualityStageTimers;
    }, [shouldDegradeNodeRenderStage, nodeCount]);

    const shouldDegradeRef = useRef(shouldDegradeNodeRenderStage);
    shouldDegradeRef.current = shouldDegradeNodeRenderStage;
    const nodeCountRef = useRef(nodeCount);
    nodeCountRef.current = nodeCount;

    useEffect(() => {
        const rescheduleQualityStageAfterGesture = (afterZoom = false) => {
            if (getCanvasPanning() || getCanvasZooming() || isCanvasViewInteracting()) return;
            clearQualityStageTimers();
            if (shouldDegradeRef.current) {
                startTransition(() => setNodeRenderStage('low'));
                return;
            }
            const schedule = getCanvasNodeRenderStageSchedule(nodeCountRef.current, { afterZoom });
            qualityStageTimersRef.current.medium = window.setTimeout(() => {
                setNodeRenderStage('medium');
                qualityStageTimersRef.current.medium = null;
            }, schedule.mediumDelay);
            if (schedule.highDelay != null) {
                qualityStageTimersRef.current.high = window.setTimeout(() => {
                    setNodeRenderStage('high-inview');
                    qualityStageTimersRef.current.high = null;
                }, schedule.highDelay);
            }
        };
        const onPanOrViewState = (active: boolean) => {
            if (active) clearQualityStageTimers();
            else rescheduleQualityStageAfterGesture(false);
        };
        const onZoomState = (active: boolean) => {
            if (active) clearQualityStageTimers();
            else rescheduleQualityStageAfterGesture(true);
        };
        const unsubscribePan = subscribeCanvasPanActivity(onPanOrViewState);
        const unsubscribeZoom = subscribeCanvasZoomActivity(onZoomState);
        const unsubscribeViewInteraction = subscribeCanvasViewInteracting(onPanOrViewState);
        return () => {
            unsubscribePan();
            unsubscribeZoom();
            unsubscribeViewInteraction();
            clearQualityStageTimers();
        };
    }, []);

    return nodeRenderStage;
}
