/**
 * 打组标签与画布悬浮提示词面板的避让布局
 */

import type { CanvasNode } from '../types';
import {
    GEN_FLOATING_PROMPT_COLLAPSED_PX,
    GEN_FLOATING_PROMPT_PANEL_WIDTH_PX,
} from '../constants/genPromptComposerLayout';
import { getNodeDimensions } from './groupHelpers';
import {
    FRAME_ABOVE_LABEL_GAP,
    GROUP_FRAME_LABEL_HEIGHT,
    getGroupToolbarZoomCompScale,
} from './selectionFrameStyles';

const FLOATING_PROMPT_HOST_MARGIN_TOP = 12;
/** 底栏 + 内边距 + 引用条等（世界坐标估算） */
const FLOATING_PROMPT_CHROME_BELOW_TEXT_PX = 148;
const GROUP_LABEL_MAX_WIDTH_ESTIMATE = 168;

const FLOATING_PROMPT_NODE_TYPES = new Set([
    'gen-image',
    'gen-video',
    'text-node',
    'gen-speech',
    'gen-music',
]);

function rectsOverlapHorizontally(
    aLeft: number,
    aRight: number,
    bLeft: number,
    bRight: number,
): boolean {
    return aRight > bLeft && aLeft < bRight;
}

function rectsOverlapVertically(aTop: number, aBottom: number, bTop: number, bBottom: number): boolean {
    return aBottom > bTop && aTop < bBottom;
}

/** 节点下方悬浮提示词面板的世界坐标包围盒（含 zoom 反向缩放） */
export function estimateFloatingPromptPanelWorldRect(
    node: CanvasNode,
    zoom: number,
): { x: number; y: number; width: number; height: number } {
    const { width: nodeWidth, height: nodeHeight } = getNodeDimensions(node);
    const scale = getGroupToolbarZoomCompScale(zoom);
    const panelWidth = GEN_FLOATING_PROMPT_PANEL_WIDTH_PX * scale;
    const panelHeight =
        (GEN_FLOATING_PROMPT_COLLAPSED_PX + FLOATING_PROMPT_CHROME_BELOW_TEXT_PX) * scale;
    const x = node.x + nodeWidth / 2 - panelWidth / 2;
    const y = node.y + nodeHeight + FLOATING_PROMPT_HOST_MARGIN_TOP;
    return { x, y, width: panelWidth, height: panelHeight };
}

/**
 * 组名标签锚点 Y（世界坐标）：默认贴在氛围框顶边，若与打开的悬浮提示词面板重叠则上移
 */
export function resolveGroupLabelAnchorY(
    bounds: { x: number; y: number; width: number; height: number },
    nodes: CanvasNode[],
    openPromptNodeIds: ReadonlySet<string> | undefined,
    zoom: number,
): number {
    let anchorY = bounds.y;
    if (!openPromptNodeIds?.size) return anchorY;

    const gap = FRAME_ABOVE_LABEL_GAP;
    const labelHeight = GROUP_FRAME_LABEL_HEIGHT;
    const labelLeft = bounds.x;
    const labelRight = bounds.x + GROUP_LABEL_MAX_WIDTH_ESTIMATE;

    for (const node of nodes) {
        if (!openPromptNodeIds.has(node.id)) continue;
        if (!FLOATING_PROMPT_NODE_TYPES.has(node.type)) continue;

        const rect = estimateFloatingPromptPanelWorldRect(node, zoom);
        if (!rectsOverlapHorizontally(labelLeft, labelRight, rect.x, rect.x + rect.width)) {
            continue;
        }

        const labelBottom = anchorY - gap;
        const labelTop = labelBottom - labelHeight;
        if (
            rectsOverlapVertically(
                labelTop,
                labelBottom,
                rect.y,
                rect.y + rect.height,
            )
        ) {
            anchorY = Math.min(anchorY, rect.y - gap);
        }
    }

    return anchorY;
}
