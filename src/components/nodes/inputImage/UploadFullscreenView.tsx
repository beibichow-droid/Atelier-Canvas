export type UploadFullscreenRect = {
    left: number;
    top: number;
    width: number;
    height: number;
};

export type UploadLightboxMotion = {
    nodeId: string;
    src: string;
    rect: UploadFullscreenRect;
    backdropBlur?: boolean;
    sourceElement?: HTMLElement;
    /** Natural image/video width÷height so object-cover square thumbnails fly straight to the true final aspect box. */
    naturalAspect?: number;
};

export type LightboxFlip = {
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
};

/** PreviewFrame: cubic-bezier(0.22, 1, 0.36, 1), 380ms in / 280ms out */
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const UPLOAD_LIGHTBOX_MOTION_MS = 380;
export const UPLOAD_LIGHTBOX_EXIT_MS = 280;
export const UPLOAD_LIGHTBOX_MOTION_EASE = EASE;

let pendingNodeId = '';
let pendingAt = 0;
let pendingMotion: UploadLightboxMotion | null | undefined;
let lastMotion: UploadLightboxMotion | null = null;
let lastMotionItemId = '';

export function lightboxNodeIdFromItemId(itemId?: string): string {
    return String(itemId || '').trim().replace(/_lightbox$/, '');
}

function rectFromBox(box: DOMRect): UploadFullscreenRect {
    return { left: box.left, top: box.top, width: box.width, height: box.height };
}

function readNodeMedia(nodeId: string): HTMLImageElement | HTMLVideoElement | null {
    const node = document.querySelector(`[data-node-id="${CSS.escape(nodeId)}"]`);
    if (!node) return null;
    const preferred = node.querySelector(
        '[data-canvas-persistent-media-layer] img, [data-canvas-persistent-media-layer] video, [data-compact-gen-preview] img, [data-input-image-media] img, [data-dense-media-micro-thumb] img',
    );
    if (preferred instanceof HTMLImageElement || preferred instanceof HTMLVideoElement) {
        const box = preferred.getBoundingClientRect();
        if (box.width >= 2 && box.height >= 2) return preferred;
    }
    let best: HTMLImageElement | HTMLVideoElement | null = null;
    let bestArea = 0;
    for (const el of node.querySelectorAll('img, video')) {
        if (!(el instanceof HTMLImageElement || el instanceof HTMLVideoElement)) continue;
        const box = el.getBoundingClientRect();
        const area = box.width * box.height;
        if (area > bestArea && box.width >= 2 && box.height >= 2) {
            best = el;
            bestArea = area;
        }
    }
    return best;
}

function mediaSrc(el: HTMLImageElement | HTMLVideoElement): string {
    if (el instanceof HTMLImageElement) return el.currentSrc || el.src;
    return el.currentSrc || el.poster || el.src;
}

export function measureUploadLightboxMotion(nodeId: string): UploadLightboxMotion | null {
    const media = readNodeMedia(nodeId);
    if (!media) return null;
    const src = mediaSrc(media);
    const box = media.getBoundingClientRect();
    if (!src || box.width < 2 || box.height < 2) return null;
    return { nodeId, src, rect: rectFromBox(box) };
}

export function stashUploadLightboxMotion(nodeId: string, motion?: UploadLightboxMotion | null): void {
    pendingNodeId = nodeId;
    pendingAt = Date.now();
    pendingMotion = motion;
}

export function consumeUploadLightboxMotion(nodeId: string | undefined): UploadLightboxMotion | null {
    const id = String(nodeId || '').trim();
    const target = pendingNodeId;
    const motion = pendingMotion;
    const fresh =
        target &&
        (id === target || id === `${target}_lightbox`) &&
        Date.now() - pendingAt < 4000;
    pendingNodeId = '';
    pendingAt = 0;
    pendingMotion = undefined;
    if (!fresh) return lastMotion?.nodeId === target ? lastMotion : null;
    lastMotion = motion === undefined ? measureUploadLightboxMotion(target) : motion;
    lastMotionItemId = target;
    return lastMotion;
}

export function resolveUploadLightboxMotion(itemId?: string): UploadLightboxMotion | null {
    const consumed = consumeUploadLightboxMotion(itemId);
    if (consumed) return consumed;
    const nodeId = lightboxNodeIdFromItemId(itemId);
    if (!nodeId) return null;
    if (lastMotion && lastMotionItemId === nodeId) {
        if (lastMotion.sourceElement?.isConnected) return lastMotion;
        return lastMotion.nodeId === nodeId ? measureUploadLightboxMotion(nodeId) ?? lastMotion : lastMotion;
    }
    return measureUploadLightboxMotion(nodeId);
}

export function readUploadNodeImageRect(nodeId: string): UploadFullscreenRect | null {
    return measureUploadLightboxMotion(nodeId)?.rect ?? null;
}

export function lightboxContainRect(aspect: number, pad = 24): UploadFullscreenRect {
    const maxW = Math.max(window.innerWidth - pad * 2, 1);
    const maxH = Math.max(window.innerHeight - pad * 2, 1);
    let width = maxW;
    let height = width / Math.max(aspect, 0.01);
    if (height > maxH) {
        height = maxH;
        width = height * aspect;
    }
    return {
        left: (window.innerWidth - width) / 2,
        top: (window.innerHeight - height) / 2,
        width,
        height,
    };
}

export function lightboxFlipFromOrigin(
    origin: UploadFullscreenRect,
    dest: UploadFullscreenRect,
): LightboxFlip {
    return {
        x: origin.left - dest.left,
        y: origin.top - dest.top,
        scaleX: dest.width > 0 ? origin.width / dest.width : 1,
        scaleY: dest.height > 0 ? origin.height / dest.height : 1,
    };
}

export function lightboxFlipCss(flip: LightboxFlip): string {
    return `translate(${flip.x}px, ${flip.y}px) scale(${flip.scaleX}, ${flip.scaleY})`;
}

/** 节点圆角。收回动画的 scale 会把圆角一起缩小，本地半径要按 1/scale 放大，屏幕上才仍是这一圈。 */
export const LIGHTBOX_NODE_CORNER_PX = 16;

export function lightboxFlyLocalRadius(
    expanded: boolean,
    originWidth: number,
    destWidth: number,
    layoutWidth: number,
): number {
    if (expanded) return LIGHTBOX_NODE_CORNER_PX;
    const layout = layoutWidth > 0 ? layoutWidth : originWidth;
    const zoom = layout > 0 && originWidth > 0 ? originWidth / layout : 1;
    const visual = LIGHTBOX_NODE_CORNER_PX * (Number.isFinite(zoom) && zoom > 0 ? zoom : 1);
    const scale = destWidth > 0 ? originWidth / destWidth : 1;
    return scale > 0.001 ? visual / scale : visual;
}
