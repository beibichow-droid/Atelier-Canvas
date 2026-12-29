/**
 * 连接线世界坐标折线（Unified GL 用，简化 idle 样式）
 */

import type { CanvasNode, Connection } from '../types';
import { getNodeSizeCache } from '../hooks/useEdgeSystem';
import { buildCubicBezierControlPoints, sampleCubicBezier2D } from './canvasBezierSample';

export interface ConnectionWorldPolyline {
    id: string;
    points: Float32Array;
    color: [number, number, number, number];
}

const CONNECTION_FLOW_STROKE_DARK: [number, number, number, number] = [96 / 255, 165 / 255, 250 / 255, 0.72];
const CONNECTION_FLOW_STROKE_LIGHT: [number, number, number, number] = [37 / 255, 99 / 255, 235 / 255, 0.58];

const CONNECTION_IDLE_STROKE_DARK: [number, number, number, number] = [1, 1, 1, 0.376];
const CONNECTION_IDLE_STROKE_LIGHT: [number, number, number, number] = [24 / 255, 24 / 255, 27 / 255, 0.376];

function connectionColor(
    fromNode: CanvasNode,
    toNode: CanvasNode,
    isDark: boolean,
    opacityScale: number,
): [number, number, number, number] {
    const isFlow = !!(fromNode.isGenerating || toNode.isGenerating);
    const base = isFlow
        ? isDark
            ? CONNECTION_FLOW_STROKE_DARK
            : CONNECTION_FLOW_STROKE_LIGHT
        : isDark
            ? CONNECTION_IDLE_STROKE_DARK
            : CONNECTION_IDLE_STROKE_LIGHT;
    let alpha = base[3] * opacityScale;
    if (isFlow) {
        const pulse = 0.55 + 0.45 * Math.sin(performance.now() * 0.005);
        alpha *= pulse;
    }
    return [base[0], base[1], base[2], alpha];
}

function connectionEndpoints(
    fromNode: CanvasNode,
    toNode: CanvasNode,
): { startX: number; startY: number; endX: number; endY: number } {
    const fromCache = getNodeSizeCache(fromNode.id);
    const toCache = getNodeSizeCache(toNode.id);

    if (fromCache) {
        const startX = fromCache.x + fromCache.width;
        const startY = fromCache.y + fromCache.height / 2;
        if (toCache) {
            return {
                startX,
                startY,
                endX: toCache.x,
                endY: toCache.y + toCache.height / 2,
            };
        }
        return {
            startX,
            startY,
            endX: toNode.x,
            endY: toNode.y + (toNode.height ?? 200) / 2,
        };
    }

    const startX = fromNode.x + (fromNode.width ?? 260);
    const startY = fromNode.y + (fromNode.height ?? 200) / 2;
    if (toCache) {
        return {
            startX,
            startY,
            endX: toCache.x,
            endY: toCache.y + toCache.height / 2,
        };
    }
    return {
        startX,
        startY,
        endX: toNode.x,
        endY: toNode.y + (toNode.height ?? 200) / 2,
    };
}

export function collectConnectionWorldPolylines(
    connections: ReadonlyArray<Connection>,
    nodes: ReadonlyArray<CanvasNode>,
    options: {
        isDark: boolean;
        opacityScale?: number;
        boundsLeft: number;
        boundsTop: number;
        boundsWidth: number;
        boundsHeight: number;
    },
): ConnectionWorldPolyline[] {
    const nodesMap = new Map<string, CanvasNode>();
    for (let i = 0; i < nodes.length; i++) {
        nodesMap.set(nodes[i].id, nodes[i]);
    }

    const scale = options.opacityScale ?? 1;

    const bRight = options.boundsLeft + options.boundsWidth;
    const bBottom = options.boundsTop + options.boundsHeight;
    const out: ConnectionWorldPolyline[] = [];

    for (let i = 0; i < connections.length; i++) {
        const conn = connections[i];
        const fromNode = nodesMap.get(conn.from);
        const toNode = nodesMap.get(conn.to);
        if (!fromNode || !toNode) continue;

        const { startX, startY, endX, endY } = connectionEndpoints(fromNode, toNode);
        const midX = (startX + endX) / 2;
        const midY = (startY + endY) / 2;
        if (
            midX < options.boundsLeft ||
            midX > bRight ||
            midY < options.boundsTop ||
            midY > bBottom
        ) {
            continue;
        }

        const isReverse = conn.from > conn.to;
        const cp = buildCubicBezierControlPoints(startX, startY, endX, endY, isReverse);
        const sampled = sampleCubicBezier2D(
            startX,
            startY,
            cp.x1,
            cp.y1,
            cp.x2,
            cp.y2,
            endX,
            endY,
            18,
        );

        const local = new Float32Array(sampled.length);
        for (let p = 0; p < sampled.length; p += 2) {
            local[p] = sampled[p] - options.boundsLeft;
            local[p + 1] = sampled[p + 1] - options.boundsTop;
        }

        out.push({
            id: conn.id,
            points: local,
            color: connectionColor(fromNode, toNode, options.isDark, scale),
        });
    }

    return out;
}
