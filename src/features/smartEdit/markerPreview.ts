import type { SmartEditMarker } from './types';

export const MARKER_PREVIEW_WIDTH = 320;
export const MARKER_PREVIEW_HEIGHT = 180;
const ASPECT = MARKER_PREVIEW_WIDTH / MARKER_PREVIEW_HEIGHT;
const BOX_FIT_WIDTH = 272;
const BOX_FIT_HEIGHT = 132;

export type PreviewRect = { x: number; y: number; width: number; height: number };
export type PreviewFrame = { source: PreviewRect; target: PreviewRect };
export type PreviewMarkerLayout =
    | { mode: 'point'; point: { x: number; y: number } }
    | { mode: 'box'; bounds: PreviewRect; pinPoint: { x: number; y: number } };

function clamp(value: number, lo: number, hi: number): number {
    return Math.min(hi, Math.max(lo, value));
}

function sizeOf(source: { width: number; height: number }): { width: number; height: number } {
    return { width: Math.max(1, source.width), height: Math.max(1, source.height) };
}

function fit(src: { width: number; height: number }): PreviewRect {
    const scale = Math.min(MARKER_PREVIEW_WIDTH / src.width, MARKER_PREVIEW_HEIGHT / src.height);
    const width = src.width * scale;
    const height = src.height * scale;
    return {
        width,
        height,
        x: (MARKER_PREVIEW_WIDTH - width) / 2,
        y: (MARKER_PREVIEW_HEIGHT - height) / 2,
    };
}

export function projectPoint(
    point: { x: number; y: number },
    frame: PreviewFrame,
): { x: number; y: number } {
    return {
        x: frame.target.x + ((point.x - frame.source.x) / frame.source.width) * frame.target.width,
        y: frame.target.y + ((point.y - frame.source.y) / frame.source.height) * frame.target.height,
    };
}

export function isPointMarker(marker: Pick<SmartEditMarker, 'mode' | 'width' | 'height'>): boolean {
    return marker.mode === 'point' || marker.width <= 0 || marker.height <= 0;
}

export function computePreviewFrame(
    marker: Pick<SmartEditMarker, 'mode' | 'x' | 'y' | 'width' | 'height'>,
    source: { width: number; height: number },
    zoomed: boolean,
): PreviewFrame {
    const sourceSize = sizeOf(source);
    if (!zoomed) {
        return { source: { x: 0, y: 0, ...sourceSize }, target: fit(sourceSize) };
    }
    if (isPointMarker(marker)) {
        let width = Math.min(MARKER_PREVIEW_WIDTH, sourceSize.width);
        let height = Math.min(MARKER_PREVIEW_HEIGHT, sourceSize.height);
        if (width / height > ASPECT) width = height * ASPECT;
        else height = width / ASPECT;
        return {
            source: {
                width: Math.max(1, width),
                height: Math.max(1, height),
                x: clamp(marker.x - width / 2, 0, sourceSize.width - width),
                y: clamp(marker.y - height / 2, 0, sourceSize.height - height),
            },
            target: { x: 0, y: 0, width: MARKER_PREVIEW_WIDTH, height: MARKER_PREVIEW_HEIGHT },
        };
    }
    const scale = Math.min(
        BOX_FIT_WIDTH / Math.max(1, marker.width),
        BOX_FIT_HEIGHT / Math.max(1, marker.height),
    );
    const need = { width: MARKER_PREVIEW_WIDTH / scale, height: MARKER_PREVIEW_HEIGHT / scale };
    const width = Math.min(Math.max(1, need.width), sourceSize.width);
    const height = Math.min(Math.max(1, need.height), sourceSize.height);
    const cx = marker.x + marker.width / 2;
    const cy = marker.y + marker.height / 2;
    return {
        source: {
            width,
            height,
            x: clamp(cx - width / 2, 0, sourceSize.width - width),
            y: clamp(cy - height / 2, 0, sourceSize.height - height),
        },
        target: fit({ width, height }),
    };
}

export function computePreviewMarkerLayout(
    marker: Pick<SmartEditMarker, 'mode' | 'x' | 'y' | 'width' | 'height'>,
    frame: PreviewFrame,
): PreviewMarkerLayout {
    if (isPointMarker(marker)) {
        return { mode: 'point', point: projectPoint({ x: marker.x, y: marker.y }, frame) };
    }
    const tl = projectPoint({ x: marker.x, y: marker.y }, frame);
    const br = projectPoint({ x: marker.x + marker.width, y: marker.y + marker.height }, frame);
    return {
        mode: 'box',
        bounds: { x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y },
        pinPoint: br,
    };
}
