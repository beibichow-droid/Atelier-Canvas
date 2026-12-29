import { useEffect, type RefObject } from 'react';
import type { CanvasNode } from '../../types';
import { VIDEO_TIMELINE_FIT_VIEW_EVENT, resolveVideoTimelineFitView, type VideoTimelineFitViewDetail } from '../../components/nodes/videoTimeline/videoTimelineViewportFit';

/** Cache pruning follows committed nodes; event hit testing keeps the existing live ref. */
export function useCanvasViewportLifecycle(_nodes: CanvasNode[], nodesRef: RefObject<CanvasNode[]>, canvasRef: RefObject<HTMLElement>,
    commitView: (view: { x: number; y: number; zoom: number }) => void) {
    useEffect(() => {
        const fit = (event: Event) => {
            const detail = (event as CustomEvent<VideoTimelineFitViewDetail>).detail;
            const node = nodesRef.current?.find(item => item.id === detail?.nodeId);
            const viewport = canvasRef.current?.getBoundingClientRect();
            if (!node || !viewport) return;
            commitView(resolveVideoTimelineFitView({ node, viewportWidth: viewport.width, viewportHeight: viewport.height,
                aspectRatio: detail.aspectRatio, previewWidthRatio: detail.previewWidthRatio }));
        };
        window.addEventListener(VIDEO_TIMELINE_FIT_VIEW_EVENT, fit);
        return () => window.removeEventListener(VIDEO_TIMELINE_FIT_VIEW_EVENT, fit);
    }, [nodesRef, canvasRef, commitView]);
}
