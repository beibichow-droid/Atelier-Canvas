/**
 * 画布涂鸦 / 文本批注 / Canvas Agent 用到的"顶层纯类型 + 纯函数"集合。
 *
 * 这些定义原本写在 src/App.tsx 顶部，但它们和 React 渲染/作用域完全无关，
 * 仅依赖入参，因此抽到这里以减小 App.tsx 体量；行为与原实现完全一致。
 */
import type React from 'react';

// ============================================================================
// 类型
// ============================================================================

export type CanvasTextFontFamily = 'sans' | 'serif' | 'mono' | 'script';

export interface CanvasTextBox {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    text: string;
    fontSize: number;
    color: string;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    fontFamily?: CanvasTextFontFamily;
    align: 'left' | 'center' | 'right';
}

export interface CanvasDoodleStroke {
    id: string;
    points: { x: number; y: number }[];
    color: string;
    width: number;
}

export interface DoodleInputPoint {
    x: number;
    y: number;
    pressure: number;
}

export type { CanvasAgentAction } from './canvasAgent/canvasAgentActionRuntime';

// ============================================================================
// 文本字体
// ============================================================================

export const getCanvasTextFontFamily = (family?: CanvasTextFontFamily): string => {
    switch (family) {
        case 'serif':
            return 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif';
        case 'mono':
            return 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';
        case 'script':
            return '"Comic Sans MS", "Chalkboard SE", "Comic Neue", cursive';
        case 'sans':
        default:
            return 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
    }
};

// ============================================================================
// 涂鸦路径与笔压
// ============================================================================

/** 手绘路径平滑（二次贝塞尔 + 圆角衔接），观感更接近参考图的圆润笔迹 */
export const canvasDoodlePointsToSmoothPath = (
    points: { x: number; y: number }[],
): string => {
    const n = points.length;
    if (n === 0) return '';
    if (n === 1) return `M ${points[0].x} ${points[0].y}`;
    if (n === 2) {
        return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
    }
    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < n - 2; i++) {
        const p1 = points[i + 1];
        const p2 = points[i + 2];
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2;
        d += ` Q ${p1.x} ${p1.y} ${mx} ${my}`;
    }
    const last = points[n - 1];
    d += ` L ${last.x} ${last.y}`;
    return d;
};

/** 仅数位笔用笔压；鼠标 / 触摸等一律视为无压感（固定线宽） */
export const getPenPressure = (
    ev: MouseEvent | PointerEvent | React.MouseEvent,
): number => {
    const native = ('nativeEvent' in ev ? ev.nativeEvent : ev) as MouseEvent | PointerEvent;
    if ('pointerType' in native) {
        if (native.pointerType === 'pen' && typeof native.pressure === 'number') {
            return Math.max(0.05, Math.min(1, native.pressure));
        }
        return 1;
    }
    return 1;
};

export const DOODLE_PRESSURE_EPS = 0.001;

export function doodleInputHasPenPressure(inputPts: DoodleInputPoint[]): boolean {
    return inputPts.some((p) => Math.abs(p.pressure - 1) > DOODLE_PRESSURE_EPS);
}

/** 轻压更细、重压更粗；1 为原始粗细 */
export const pressureToWidthMultiplier = (pressure: number): number => {
    const p = Math.max(0.05, Math.min(1, pressure));
    return 0.2 + p * 1.6;
};

/**
 * 画笔落笔结果（与预览一致）：无压感为单条平滑笔划；有压感为与提交逻辑相同的分段重叠笔划。
 */
export function buildDoodleBrushStrokesFromInput(
    inputPts: DoodleInputPoint[],
    strokeColor: string,
    strokeW: number,
): CanvasDoodleStroke[] {
    const pts = inputPts.map((p) => ({ x: p.x, y: p.y }));
    if (pts.length < 2) return [];

    if (!doodleInputHasPenPressure(inputPts)) {
        return [{ id: '', points: pts, color: strokeColor, width: strokeW }];
    }

    const pressuredSegments: CanvasDoodleStroke[] = [];
    const segmentStep = 6;
    const segmentWindow = 18;
    for (let i = 0; i < inputPts.length - 1; i += segmentStep) {
        const start = Math.max(0, i - 1);
        const end = Math.min(inputPts.length - 1, i + segmentWindow - 1);
        const segmentInput = inputPts.slice(start, end + 1);
        if (segmentInput.length < 2) continue;

        const segmentPressure = segmentInput.reduce((sum, p) => sum + p.pressure, 0) / segmentInput.length;
        const p0 = segmentInput[0];
        const p1 = segmentInput[segmentInput.length - 1];
        if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 0.01) continue;

        const segWidth = Math.max(0.6, strokeW * pressureToWidthMultiplier(segmentPressure));
        pressuredSegments.push({
            id: '',
            points: segmentInput.map((p) => ({ x: p.x, y: p.y })),
            color: strokeColor,
            width: segWidth,
        });
    }
    if (pressuredSegments.length > 0) {
        return pressuredSegments;
    }
    return [{ id: '', points: pts, color: strokeColor, width: strokeW }];
}
