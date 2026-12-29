import type { CanvasNode } from '../../types';
import { isExpandedCompactResultNode } from '../../utils/compactGenVersions';

/** 分镜/涂鸦/文本/视频/音乐/预览/本地保存等：仅左侧输入小圆点视觉上隐藏，右侧输出「+」仍正常显示；连线命中区域保留 */
export const NODE_TYPES_INPUT_DOT_VISUALLY_HIDDEN = new Set<string>([
    'storyboard-node',
    'storyboard-chart-node',
    'doodle-canvas',
    'text-node',
    'video-input',
    'video-timeline',
    'video-analyze',
    'shot-breakdown',
    'script-parse',
    'gen-music',
    'gen-speech',
    'custom-agent',
    'image-compare',
    'image-tile',
    'rh-app',
    'rh-comfy',
    'inpaint-crop',
    'inpaint-stitch',
    'motion-control',
    'video-relight',
    'preview',
    'local-save',
    'global-perspective',
    'topaz-upscale',
    'jimeng-super-resolution',
    'image-wash',
    'image-upscale',
    'fal-rembg',
    'virtual-try-on',
    'layer-decomposition',
    'table-editor-node',
]);

/** 独立工具节点：不显示左侧输入口与右侧输出「+」，不参与连线 */
export const NODE_TYPES_STANDALONE = new Set<string>(['director-3d', 'previs-stage', 'three-d-studio', 'video-timeline']);

/** 有上游、无下游：不显示右侧输出「+」 */
export const NODE_TYPES_OUTPUT_PLUS_HIDDEN = new Set<string>([
    'image-compare',
    'image-tile',
    'global-perspective',
    'local-save',
    'doodle-canvas',
    'inpaint-stitch',
    'gen-3d',
    'world-3d',
]);

export function hidesInputConnectorDot(nodeType: string): boolean {
    return NODE_TYPES_INPUT_DOT_VISUALLY_HIDDEN.has(nodeType);
}

export function isStandaloneCanvasNode(nodeType: string): boolean {
    return NODE_TYPES_STANDALONE.has(nodeType);
}

export function hidesOutputConnector(nodeType: string): boolean {
    return NODE_TYPES_OUTPUT_PLUS_HIDDEN.has(nodeType) || isStandaloneCanvasNode(nodeType);
}

/** 多图/多视频结果展开态下隐藏节点左右连线「+」，避免悬停展开卡片时两侧加号弹出并与相邻卡片重叠 */
export function hidesSideConnectorsForNode(node: CanvasNode): boolean {
    return isExpandedCompactResultNode(node);
}
