/**
 * 智适应包边命令式改框。
 * 测到像素 → 立刻改当前节点 DOM + sizeCache + sizeLive → 延迟 setNodes 合并文案/尺寸。
 */
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../types';
import { updateNodeSizeCache } from '../hooks/useEdgeSystem';
import { deferCanvasReactUpdateUntilIdle } from './canvasDragState';
import {
    calcInputImageNodeDisplaySize,
    applyInputImageNodeDisplayFitToNodesList,
    isCanvasMediaDisplayFrameSettled,
} from './imageOptimizer';
import {
    getCanvasNodeSizeLive,
    setCanvasNodeSizeLive,
    settleCanvasNodeSizeLive,
} from './canvasNodeSizeLive';
import { applyCompactGenMediaFitToNodesList } from '../components/nodes/genImageVideo/utils/compactPreviewUtils';

type SetNodes = Dispatch<SetStateAction<CanvasNode[]>>;

const pendingCommitRevision = new Map<string, number>();

function escapeNodeIdForSelector(nodeId: string): string {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
        return CSS.escape(nodeId);
    }
    return nodeId.replace(/["\\]/g, '\\$&');
}

function queryNodeWrapperEl(nodeId: string): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    return document.querySelector(
        `[data-node-id="${escapeNodeIdForSelector(nodeId)}"].node-wrapper`,
    ) as HTMLElement | null;
}

/** 立刻写当前节点外框（不触 React），供包边与纯尺寸 followup 共用 */
export function applyImperativeCanvasNodeFrame(
    nodeId: string,
    width: number,
    height: number,
): boolean {
    if (!(width > 0) || !(height > 0)) return false;
    const el = queryNodeWrapperEl(nodeId);
    if (el) {
        el.style.width = `${width}px`;
        el.style.height = `${height}px`;
    }
    updateNodeSizeCache(nodeId, width, height);
    setCanvasNodeSizeLive(nodeId, width, height);
    return true;
}

function scheduleFitStateCommit(nodeId: string, commit: () => void): void {
    const rev = (pendingCommitRevision.get(nodeId) || 0) + 1;
    pendingCommitRevision.set(nodeId, rev);
    const run = () => {
        if (pendingCommitRevision.get(nodeId) !== rev) return;
        commit();
        settleCanvasNodeSizeLive([nodeId]);
    };
    deferCanvasReactUpdateUntilIdle(run);
}

/**
 * 紧凑绘画/视频包边：DOM 先贴合，再延迟 applyCompactGenMediaFitToNodesList。
 * @returns 是否发起了几何或状态写回（含仅文案）
 */
export function applyCanvasNodeCompactMediaFitLive(opts: {
    nodeId: string;
    mw: number;
    mh: number;
    setNodes: SetNodes;
    currentWidth?: number;
    currentHeight?: number;
    hasCustomSize?: boolean;
    actualSizeLabel?: { w: number; h: number };
}): boolean {
    const {
        nodeId,
        mw,
        mh,
        setNodes,
        currentWidth = 0,
        currentHeight = 0,
        hasCustomSize = false,
        actualSizeLabel,
    } = opts;
    if (!Number.isFinite(mw) || !Number.isFinite(mh) || mw <= 0 || mh <= 0) return false;

    const live = getCanvasNodeSizeLive(nodeId);
    const baseW = live?.width ?? currentWidth;
    const baseH = live?.height ?? currentHeight;

    const fitted = hasCustomSize
        ? { width: baseW, height: baseH }
        : calcInputImageNodeDisplaySize(mw, mh);
    const dimChanged =
        !hasCustomSize &&
        !isCanvasMediaDisplayFrameSettled(baseW, baseH, fitted.width, fitted.height, mw, mh);

    if (dimChanged) {
        applyImperativeCanvasNodeFrame(nodeId, fitted.width, fitted.height);
    }

    // 几何已贴合且无额外分辨率文案时跳过 setNodes，避免轻壳 effect 在松手后反复整树 commit
    if (!dimChanged && !actualSizeLabel) {
        return false;
    }

    scheduleFitStateCommit(nodeId, () => {
        setNodes((prev) =>
            applyCompactGenMediaFitToNodesList(prev, nodeId, mw, mh, {
                actualSizeLabel,
            }),
        );
    });
    return true;
}

/**
 * 图片输入轻壳包边：DOM 先贴合，再延迟 applyInputImageNodeDisplayFitToNodesList。
 */
export function applyCanvasNodeInputImageFitLive(opts: {
    nodeId: string;
    intrinsicW: number;
    intrinsicH: number;
    setNodes: SetNodes;
    currentWidth?: number;
    currentHeight?: number;
    hasCustomSize?: boolean;
}): boolean {
    const {
        nodeId,
        intrinsicW,
        intrinsicH,
        setNodes,
        currentWidth = 0,
        currentHeight = 0,
        hasCustomSize = false,
    } = opts;
    if (
        !Number.isFinite(intrinsicW) ||
        !Number.isFinite(intrinsicH) ||
        intrinsicW <= 0 ||
        intrinsicH <= 0
    ) {
        return false;
    }
    if (hasCustomSize) return false;

    const live = getCanvasNodeSizeLive(nodeId);
    const baseW = live?.width ?? currentWidth;
    const baseH = live?.height ?? currentHeight;

    const fitted = calcInputImageNodeDisplaySize(intrinsicW, intrinsicH);
    if (isCanvasMediaDisplayFrameSettled(baseW, baseH, fitted.width, fitted.height, intrinsicW, intrinsicH)) {
        return false;
    }

    applyImperativeCanvasNodeFrame(nodeId, fitted.width, fitted.height);
    scheduleFitStateCommit(nodeId, () => {
        setNodes((prev) =>
            applyInputImageNodeDisplayFitToNodesList(prev, nodeId, intrinsicW, intrinsicH),
        );
    });
    return true;
}

/**
 * 生成回传纯尺寸 followup：若 patch 含 width/height，立刻命令式改框（不清 live；
 * 由随后的 updateNode / settle 负责收尾）。
 */
export function applyImperativeFrameFromNodePatch(
    nodeId: string,
    patch: Partial<CanvasNode>,
): void {
    const w = Number(patch.width);
    const h = Number(patch.height);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
        applyImperativeCanvasNodeFrame(nodeId, w, h);
    }
}
