import type { CanvasNode } from '../../types';

export type ResizeArLockParams = {
    ar: number;
    minDim: number;
    resizeDirection: { horizontal: string; vertical: string };
    shouldLockBottomRight: boolean;
    shouldLockTopRight: boolean;
    fixedBottomY: number;
    fixedRightX: number;
    fixedTopY: number;
    fixedLeftX: number;
    newWidth: number;
    newHeight: number;
    newX: number;
    newY: number;
};

/** Parse node settings labels like 「864×1184」 / 「864 x 1184」. */
export function parseMediaSizeLabel(label: unknown): { w: number; h: number } | null {
    if (typeof label !== 'string') return null;
    const m = label.trim().match(/(\d+)\s*[×x]\s*(\d+)/i);
    if (!m) return null;
    const w = parseInt(m[1], 10);
    const h = parseInt(m[2], 10);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    return { w, h };
}

/** Gen image/video nodes: use previewActualSize / previewSize so resize stays letterboxed. */
export function getGenMediaPixelSize(node: CanvasNode): { w: number; h: number } | null {
    if (node.type !== 'gen-image' && node.type !== 'gen-video') return null;
    const settings = node.settings as Record<string, unknown> | undefined;
    return (
        parseMediaSizeLabel(settings?.previewActualSize) ??
        parseMediaSizeLabel(settings?.previewSize)
    );
}

/** Project mouse extents onto the aspect-ratio diagonal so the active corner tracks the pointer. */
export function projectArSizeFromExtents(tx: number, ty: number, ar: number, minDim: number): { w: number; h: number } {
    const safeAr = Number.isFinite(ar) && ar > 0 ? ar : 1;
    const x = Math.max(0, tx);
    const y = Math.max(0, ty);
    const ar2 = safeAr * safeAr;
    let w = (x * ar2 + y * safeAr) / (ar2 + 1);
    w = Math.max(minDim, w);
    let h = w / safeAr;
    if (h < minDim) {
        h = minDim;
        w = Math.max(minDim, h * safeAr);
    }
    return { w, h };
}

export type NodeResizeDirection = {
    horizontal: 'left' | 'right' | 'none';
    vertical: 'top' | 'bottom' | 'none';
};

export type NodeResizeStartState = {
    x: number;
    y: number;
    width: number;
    height: number;
};

export type NodeResizeFrame = {
    newX: number;
    newY: number;
    newWidth: number;
    newHeight: number;
};

export type NodeResizeGrabState = NodeResizeStartState & {
    grabOffsetX: number;
    grabOffsetY: number;
};

/** Read the live shell box from transform/size CSS, falling back to document node fields. */
export function readNodeResizeDomBox(
    el: HTMLElement,
    node: Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>,
): NodeResizeStartState {
    const match = el.style.transform.match(/translate3d\(([^,]+)px,\s*([^,]+)px/);
    return {
        x: match ? parseFloat(match[1]) : node.x,
        y: match ? parseFloat(match[2]) : node.y,
        width: parseInt(el.style.width, 10) || el.offsetWidth || node.width,
        height: parseInt(el.style.height, 10) || el.offsetHeight || node.height,
    };
}

/**
 * Outer-arc handles sit off the corner. Record pointer-minus-anchor so the
 * live frame tracks the handle, not the raw cursor.
 */
export function captureNodeResizeGrabState(
    resizeDirection: NodeResizeDirection,
    box: NodeResizeStartState,
    worldX: number,
    worldY: number,
): NodeResizeGrabState {
    let anchorX = box.x;
    let anchorY = box.y;
    if (resizeDirection.horizontal === 'right') anchorX = box.x + box.width;
    else if (resizeDirection.horizontal === 'left') anchorX = box.x;
    else anchorX = worldX;
    if (resizeDirection.vertical === 'bottom') anchorY = box.y + box.height;
    else if (resizeDirection.vertical === 'top') anchorY = box.y;
    else anchorY = worldY;
    return {
        ...box,
        grabOffsetX: resizeDirection.horizontal === 'none' ? 0 : worldX - anchorX,
        grabOffsetY: resizeDirection.vertical === 'none' ? 0 : worldY - anchorY,
    };
}

export function planNodeResizeLiveFrame(params: {
    resizeDirection: NodeResizeDirection;
    grabState: NodeResizeGrabState;
    worldX: number;
    worldY: number;
    node: CanvasNode;
}): NodeResizeFrame {
    return planNodeResizeFrame({
        resizeDirection: params.resizeDirection,
        startState: params.grabState,
        adjX: params.worldX - params.grabState.grabOffsetX,
        adjY: params.worldY - params.grabState.grabOffsetY,
        node: params.node,
    });
}

/** Direct-DOM live resize. Caches / edge refresh stay in the interaction session. */
export function applyNodeResizeLiveDom(el: HTMLElement, frame: NodeResizeFrame): void {
    el.style.width = `${frame.newWidth}px`;
    el.style.height = `${frame.newHeight}px`;
    el.style.transform = `translate3d(${Math.round(frame.newX)}px, ${Math.round(frame.newY)}px, 0)`;
}

const NODE_RESIZE_MIN_SIZE = 250;
const NODE_RESIZE_AR_MIN_DIM = 150;
const INPUT_IMAGE_AUDIO_LOCK_SIZE = { w: 440, h: 96 };

/** Input-image audio strip / explicit imageSize / gen preview pixels. Keep original imageSize regex (strict). */
export function getResizeAspectRatioLockDims(node: CanvasNode): { w: number; h: number } | null {
    if (node.type === 'input-image' && (node.settings as Record<string, unknown> | undefined)?.mediaType === 'audio') {
        return INPUT_IMAGE_AUDIO_LOCK_SIZE;
    }
    if (node.type === 'input-image') {
        // 多图融合画板：拉外框就是改画板比例，自由拉伸，不按快照尺寸锁比例
        if (node.settings?.imageFusionBoard) return null;
        const imgSize = node.settings?.imageSize as string | undefined;
        if (!imgSize || typeof imgSize !== 'string') return null;
        const m = imgSize.match(/^(\d+)[×xX](\d+)$/);
        if (!m) return null;
        const w = parseInt(m[1], 10);
        const h = parseInt(m[2], 10);
        return w > 0 && h > 0 ? { w, h } : null;
    }
    return getGenMediaPixelSize(node);
}

export function planNodeResizeFrame(params: {
    resizeDirection: NodeResizeDirection;
    startState: NodeResizeStartState;
    adjX: number;
    adjY: number;
    node: CanvasNode;
    minSize?: number;
}): NodeResizeFrame {
    const { resizeDirection, startState, adjX, adjY, node } = params;
    const minSize = params.minSize ?? NODE_RESIZE_MIN_SIZE;
    const fixedRightX = startState.x + startState.width;
    const fixedBottomY = startState.y + startState.height;
    const fixedTopY = startState.y;
    const fixedLeftX = startState.x;

    let newX = startState.x;
    let newY = startState.y;
    let newWidth = startState.width;
    let newHeight = startState.height;

    const shouldLockBottomRight =
        (resizeDirection.horizontal === 'left' && resizeDirection.vertical === 'none') ||
        (resizeDirection.horizontal === 'none' && resizeDirection.vertical === 'top') ||
        (resizeDirection.horizontal === 'left' && resizeDirection.vertical === 'top') ||
        (resizeDirection.horizontal === 'right' && resizeDirection.vertical === 'top');

    const shouldLockTopRight =
        resizeDirection.horizontal === 'left' && resizeDirection.vertical === 'bottom';

    if (shouldLockBottomRight) {
        if (resizeDirection.horizontal === 'left') {
            newWidth = Math.max(minSize, fixedRightX - adjX);
            newX = fixedRightX - newWidth;
        } else if (resizeDirection.horizontal === 'right') {
            newWidth = Math.max(minSize, adjX - fixedLeftX);
            newX = fixedLeftX;
        }
        if (resizeDirection.horizontal === 'none') {
            newWidth = startState.width;
            newX = startState.x;
        }
        if (resizeDirection.vertical === 'top') {
            newHeight = Math.max(minSize, fixedBottomY - adjY);
            newY = fixedBottomY - newHeight;
        }
        if (resizeDirection.vertical === 'none') {
            newHeight = startState.height;
            newY = startState.y;
        }
    } else if (shouldLockTopRight) {
        newWidth = Math.max(minSize, fixedRightX - adjX);
        newX = fixedRightX - newWidth;
        newHeight = Math.max(minSize, adjY - fixedTopY);
        newY = fixedTopY;
    } else {
        if (resizeDirection.horizontal === 'right') {
            newWidth = Math.max(minSize, adjX - startState.x);
            newX = startState.x;
        }
        if (resizeDirection.vertical === 'bottom') {
            newHeight = Math.max(minSize, adjY - startState.y);
            newY = startState.y;
        }
    }

    const arLockDims = getResizeAspectRatioLockDims(node);
    if (arLockDims) {
        const locked = applyResizeAspectRatioLock({
            ar: arLockDims.w / arLockDims.h,
            minDim: NODE_RESIZE_AR_MIN_DIM,
            resizeDirection,
            shouldLockBottomRight,
            shouldLockTopRight,
            fixedBottomY,
            fixedRightX,
            fixedTopY,
            fixedLeftX,
            newWidth,
            newHeight,
            newX,
            newY,
        });
        newWidth = locked.newWidth;
        newHeight = locked.newHeight;
        newX = locked.newX;
        newY = locked.newY;
    }

    return { newX, newY, newWidth, newHeight };
}

export function applyResizeAspectRatioLock(p: ResizeArLockParams): { newWidth: number; newHeight: number; newX: number; newY: number } {
    let { newWidth, newHeight, newX, newY } = p;
    const {
        ar,
        minDim,
        resizeDirection,
        shouldLockBottomRight,
        shouldLockTopRight,
        fixedBottomY,
        fixedRightX,
        fixedTopY,
        fixedLeftX,
    } = p;
    if (shouldLockBottomRight) {
        if (resizeDirection.horizontal === 'left' && resizeDirection.vertical === 'none') {
            newHeight = Math.max(minDim, Math.round(newWidth / ar));
            newY = fixedBottomY - newHeight;
        } else if (resizeDirection.vertical === 'top' && resizeDirection.horizontal === 'none') {
            newWidth = Math.max(minDim, Math.round(newHeight * ar));
            newX = fixedRightX - newWidth;
        } else if (resizeDirection.horizontal === 'right' && resizeDirection.vertical === 'top') {
            const { w, h } = projectArSizeFromExtents(newWidth, newHeight, ar, minDim);
            newWidth = w;
            newHeight = h;
            newX = fixedLeftX;
            newY = fixedBottomY - newHeight;
        } else if (resizeDirection.horizontal === 'left' && resizeDirection.vertical === 'top') {
            const { w, h } = projectArSizeFromExtents(newWidth, newHeight, ar, minDim);
            newWidth = w;
            newHeight = h;
            newX = fixedRightX - newWidth;
            newY = fixedBottomY - newHeight;
        } else if (resizeDirection.horizontal === 'left' || resizeDirection.vertical === 'top') {
            newWidth = Math.max(minDim, fixedRightX - newX);
            newHeight = Math.max(minDim, Math.round(newWidth / ar));
            newY = fixedBottomY - newHeight;
            if (resizeDirection.horizontal === 'left') newX = fixedRightX - newWidth;
        }
    } else if (shouldLockTopRight) {
        const { w, h } = projectArSizeFromExtents(newWidth, newHeight, ar, minDim);
        newWidth = w;
        newHeight = h;
        newX = fixedRightX - newWidth;
        newY = fixedTopY;
    } else {
        if (resizeDirection.horizontal !== 'none' && resizeDirection.vertical !== 'none') {
            const { w, h } = projectArSizeFromExtents(newWidth, newHeight, ar, minDim);
            newWidth = w;
            newHeight = h;
            newX = fixedLeftX;
            newY = fixedTopY;
        } else if (resizeDirection.horizontal !== 'none') {
            newHeight = Math.max(minDim, Math.round(newWidth / ar));
            if (resizeDirection.horizontal === 'left') {
                newY = fixedBottomY - newHeight;
            }
        } else if (resizeDirection.vertical !== 'none') {
            newWidth = Math.max(minDim, Math.round(newHeight * ar));
            if (resizeDirection.vertical === 'top') {
                newX = fixedRightX - newWidth;
            }
        }
    }
    return { newWidth, newHeight, newX, newY };
}
