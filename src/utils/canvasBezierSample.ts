/** 三次贝塞尔采样（世界坐标连线 GL 用） */

import { getCubicBezierControlOffset } from './connectionPathConfig';

export function sampleCubicBezier2D(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
    segments = 20,
): Float32Array {
    const count = segments + 1;
    const out = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
        const t = i / segments;
        const u = 1 - t;
        const tt = t * t;
        const uu = u * u;
        const uuu = uu * u;
        const ttt = tt * t;
        out[i * 2] = uuu * x0 + 3 * uu * t * x1 + 3 * u * tt * x2 + ttt * x3;
        out[i * 2 + 1] = uuu * y0 + 3 * uu * t * y1 + 3 * u * tt * y2 + ttt * y3;
    }
    return out;
}

export function buildCubicBezierControlPoints(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    isReverse = false,
): { x1: number; y1: number; x2: number; y2: number } {
    const cpOffset = getCubicBezierControlOffset(endX - startX);
    if (isReverse) {
        return {
            x1: startX - cpOffset,
            y1: startY,
            x2: endX + cpOffset,
            y2: endY,
        };
    }
    return {
        x1: startX + cpOffset,
        y1: startY,
        x2: endX - cpOffset,
        y2: endY,
    };
}
