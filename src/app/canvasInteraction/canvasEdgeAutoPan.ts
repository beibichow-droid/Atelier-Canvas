/** Viewport-edge camera crawl while dragging a node or a live wire. Not used during blank-canvas pan. */

export const EDGE_AUTO_PAN_THRESHOLD_PX = 50;
export const EDGE_AUTO_PAN_MAX_SPEED = 15;
export const EDGE_AUTO_PAN_MIN_SPEED = 3;

export function shouldActivateEdgeAutoPan(params: {
    isDragging: boolean;
    connectingSource: string | null;
    isPanning: boolean;
}): boolean {
    return (params.isDragging || params.connectingSource !== null) && !params.isPanning;
}

export function edgeAutoPanSpeed(distanceToEdge: number): number {
    if (distanceToEdge >= EDGE_AUTO_PAN_THRESHOLD_PX) return 0;
    const ratio = 1 - distanceToEdge / EDGE_AUTO_PAN_THRESHOLD_PX;
    return EDGE_AUTO_PAN_MIN_SPEED + (EDGE_AUTO_PAN_MAX_SPEED - EDGE_AUTO_PAN_MIN_SPEED) * ratio;
}

export function computeEdgeAutoPanDelta(params: {
    mouseX: number;
    mouseY: number;
    windowWidth: number;
    windowHeight: number;
}): { x: number; y: number } | null {
    const distanceToLeft = params.mouseX;
    const distanceToRight = params.windowWidth - params.mouseX;
    const distanceToTop = params.mouseY;
    const distanceToBottom = params.windowHeight - params.mouseY;
    let panX = 0;
    let panY = 0;
    if (distanceToLeft < EDGE_AUTO_PAN_THRESHOLD_PX) {
        panX = edgeAutoPanSpeed(distanceToLeft);
    } else if (distanceToRight < EDGE_AUTO_PAN_THRESHOLD_PX) {
        panX = -edgeAutoPanSpeed(distanceToRight);
    }
    if (distanceToTop < EDGE_AUTO_PAN_THRESHOLD_PX) {
        panY = edgeAutoPanSpeed(distanceToTop);
    } else if (distanceToBottom < EDGE_AUTO_PAN_THRESHOLD_PX) {
        panY = -edgeAutoPanSpeed(distanceToBottom);
    }
    if (panX === 0 && panY === 0) return null;
    return { x: panX, y: panY };
}
