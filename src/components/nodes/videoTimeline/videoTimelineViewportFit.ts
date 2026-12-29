export const VIDEO_TIMELINE_FIT_VIEW_EVENT = 'qdm-video-timeline-fit-view';

export interface VideoTimelineFitViewDetail {
    nodeId: string;
    aspectRatio: number;
    previewWidthRatio: number;
}

interface ResolveVideoTimelineFitViewInput {
    node: { x: number; y: number; width: number; height: number };
    viewportWidth: number;
    viewportHeight: number;
    aspectRatio: number;
    previewWidthRatio: number;
}

export function requestVideoTimelineFitView(detail: VideoTimelineFitViewDetail): void {
    window.dispatchEvent(new CustomEvent<VideoTimelineFitViewDetail>(VIDEO_TIMELINE_FIT_VIEW_EVENT, { detail }));
}

export function resolveVideoTimelineFitView({
    node,
    viewportWidth,
    viewportHeight,
    aspectRatio,
    previewWidthRatio,
}: ResolveVideoTimelineFitViewInput): { x: number; y: number; zoom: number } {
    const safeAspect = Math.max(0.1, aspectRatio || 16 / 9);
    const safePreviewRatio = Math.max(0.25, Math.min(1, previewWidthRatio || 0.78));
    const previewWidth = node.width * safePreviewRatio;
    const previewHeight = previewWidth / safeAspect;
    const workspaceTop = node.y - previewHeight - 12;
    const workspaceHeight = previewHeight + 12 + node.height;
    const workspaceCenterX = node.x + node.width / 2;
    const workspaceCenterY = workspaceTop + workspaceHeight / 2;
    const zoom = Math.max(
        0.05,
        Math.min(
            1,
            (Math.max(1, viewportWidth) * 0.82) / Math.max(1, node.width),
            (Math.max(1, viewportHeight) * 0.82) / Math.max(1, workspaceHeight),
        ),
    );

    return {
        x: viewportWidth / 2 - workspaceCenterX * zoom,
        y: viewportHeight / 2 - workspaceCenterY * zoom,
        zoom,
    };
}
