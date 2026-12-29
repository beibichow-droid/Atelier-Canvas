import type { RenderQuality } from '../hooks/useVisibleNodes';
import type { CanvasNode } from '../types';
import { cropSelectModeNodeIdRef } from './canvasStore';
import { isCanvasLocalCacheMode } from './canvasStorageMode';
import { isCanvasJsIdleSuspended } from './canvasJsSuspend';
import { shouldPreserveAnimatedImageDisplay } from './animatedImageDisplay';
import { getInputImageNodeMediaType } from './canvasNodeThumbUrl';

const LIGHT_THUMB_NODE_TYPES = new Set([
    'input-image',
    'gen-image',
    'gen-video',
    'preview',
    'topaz-upscale',
    'jimeng-super-resolution',
    'fal-rembg',
    'motion-control',
    'virtual-try-on',
    'video-relight',
    'gen-3d',
]);

/** Ctrl+框选多选时保持轻壳的节点类型（与 App inFocus 豁免一致） */
const LIGHT_THUMB_BOX_SELECT_TYPES = new Set([
    'input-image',
    'gen-image',
    'gen-video',
    'preview',
    'topaz-upscale',
    'jimeng-super-resolution',
    'fal-rembg',
    'motion-control',
    'virtual-try-on',
    'video-relight',
    'gen-3d',
]);

export function isLightThumbBoxSelectCandidate(nodeType: string): boolean {
    return LIGHT_THUMB_BOX_SELECT_TYPES.has(nodeType);
}

/**
 * 拖动上传静图/音频时卸掉完整壳。剪切/丢到画布的图选中后会挂上整棵 InputImageNode，
 * 跟手移动时整卡重绘就会掉帧。视频走 isVideoNodeDragLiteShellCandidate；生成图叠卡不走这里。
 */
export function isStillImageDragLiteShellCandidate(node: {
    type: string;
    content?: unknown;
    settings?: Record<string, unknown>;
}): boolean {
    if (node.type !== 'input-image') return false;
    const media = getInputImageNodeMediaType(node as CanvasNode);
    // 音频同样挂 InputImageNode，拖动与点选 defer 与静图对齐；仅视频除外。
    return media !== 'video';
}

/** 拖动绘画节点时卸掉提示词/底栏。封面仍由轻壳画，避免空节点整棵编辑器跟手重绘。 */
export function isGenImageDragLiteShellCandidate(node: { type: string }): boolean {
    return node.type === 'gen-image';
}

/**
 * 完整媒体编辑器（InputImageNode / GenImageVideoNodeInline 等）是否走：
 * 未选中轻壳 → 点选 defer 挂载 → 拖动 lite shell。
 * 覆盖轻壳类型表 + video-input（表外但仍挂完整视频壳）。
 */
export function isFullMediaEditorShellCandidate(node: { type: string; settings?: Record<string, unknown> }): boolean {
    if (node.settings?.layerSplitBoard || node.settings?.imageFusionBoard) return false;
    if (LIGHT_THUMB_NODE_TYPES.has(node.type)) return true;
    // video-input 不在 LIGHT_THUMB 表内，但选中会挂完整播放器，须与 gen-video 同款 defer / 拖动轻壳
    return node.type === 'video-input';
}

/**
 * 点选与拖动的分界（屏像素）。小于该距离只算点击：
 * 不挂 canvas-node-dragging、不进 release-settle。
 * 与紧凑预览「松手开提示词」的 8px 一致，避免手抖既开面板又走拖动收口。
 */
export const NODE_DRAG_ARM_SLOP_PX = 8;

export function shouldBeginNodeDrag(dx: number, dy: number, slopPx = NODE_DRAG_ARM_SLOP_PX): boolean {
    return dx * dx + dy * dy >= slopPx * slopPx;
}

/**
 * 单节点拖动是否把已经挂上的完整编辑器换成轻壳。
 * 拖动前已经是完整壳：留着，提示词由 .node-dragging-self 藏掉。
 * 起手卸掉、松手再装回会掉帧，节点盒子也会跳。
 * Alt 复制首帧就是拖动中，editorMountedBeforeDrag 为 false，仍走轻壳。
 */
export function shouldSwapMountedEditorForDragLiteShell(
    isNodeDragging: boolean,
    dragLiteShellCandidate: boolean,
    editorMountedBeforeDrag: boolean,
): boolean {
    return isNodeDragging && dragLiteShellCandidate && !editorMountedBeforeDrag;
}

export type FullMediaEditorPresentation = 'mount' | 'defer' | 'light';

/**
 * 选中后的完整壳晚一帧再挂，避免和点选当帧的连线聚焦、样式重算叠在一起。
 * 拖动中若壳已经挂上则保持 mount，不要为了轻壳拆掉再装回。
 */
export function resolveFullMediaEditorPresentation(input: {
    editorInFocus: boolean;
    isBoxSelectMulti: boolean;
    dragSwapsToLightShell: boolean;
    latched: boolean;
}): FullMediaEditorPresentation {
    if (!input.editorInFocus || input.isBoxSelectMulti || input.dragSwapsToLightShell) {
        return 'light';
    }
    return input.latched ? 'mount' : 'defer';
}

/** 拖动时卸播放器、只挂封面轻壳。图片叠卡不走这条，避免空背板盖黑。 */
export function isVideoNodeDragLiteShellCandidate(node: {
    type: string;
    content?: unknown;
    settings?: Record<string, unknown>;
}): boolean {
    if (node.type === 'gen-video' || node.type === 'video-input') return true;
    if (node.type === 'topaz-upscale') {
        return (node.settings as { superResMode?: string } | undefined)?.superResMode === 'video';
    }
    if (node.type === 'input-image') {
        return getInputImageNodeMediaType(node as CanvasNode) === 'video';
    }
    return false;
}

export type CanvasMediaNodeFocusOptions = {
    boxSelectLightShell?: boolean;
    selectedNodeIds?: ReadonlySet<string>;
    genPromptPanelOpen?: boolean;
};

/** 与 App.tsx 本地缓存 localInFocus 一致：主选中 / 提示词面板 / 多选集 */
export function isCanvasMediaNodeInFocus(
    nodeId: string,
    selectedNodeId: string | null | undefined,
    options?: CanvasMediaNodeFocusOptions,
): boolean {
    if (options?.boxSelectLightShell) return false;
    if (selectedNodeId === nodeId) return true;
    if (options?.genPromptPanelOpen) return true;
    if (options?.selectedNodeIds?.has(nodeId)) return true;
    return false;
}

/**
 * 是否对该节点使用 Canvas*Thumb 轻壳（不挂载万行 InputImageNode / GenImageVideoNodeInline）。
 * - low：屏外/远景，始终轻壳（选中除外）
 * - low/medium：屏内未选中时走 Canvas*Thumb 轻壳（本地缓存读 WebP 缩略图，OSS 读公网缩略图）
 * - high：完整节点（选中、或用户放大到高画质档位）
 * 生成中未选中节点同样可走轻壳；选中 / 提示词打开 / 工具态 / 扩图仍保持完整壳。
 * @param boxSelectLightShell Ctrl+框选多选：忽略主选中，避免 Alt 复制/拖动升完整壳
 */
export function shouldUseCanvasLightThumb(
    displayQuality: RenderQuality | string,
    node: {
        id: string;
        type: string;
        content?: unknown;
        nodeName?: string;
        isGenerating?: boolean;
        settings?: Record<string, unknown>;
        previewMjImages?: unknown[];
    },
    selectedNodeId: string | null | undefined,
    boxSelectLightShell = false,
    focusEditActiveSourceNodeId: string | null | undefined = null,
    focusOptions?: CanvasMediaNodeFocusOptions,
): boolean {
    if (!LIGHT_THUMB_NODE_TYPES.has(node.type)) return false;
    const sett = node.settings as Record<string, unknown> | undefined;
    if (sett?.layerSplitBoard || sett?.imageFusionBoard) return false;
    if (sett?.editImageToolActive) return false;
    if (sett?.eraserToolActive) return false;
    /** 重打光实时预览画在完整壳上，轻壳缩略图会把它盖住 */
    if (sett?.relightToolActive) return false;
    /** 文字编辑侧栏打开：须保持完整节点，否则点画布取消选中会卸掉侧栏 */
    if (sett?.textEditToolActive) return false;
    /** 画幅裁切 / 框选裁剪打开：点空白不降轻壳，否则裁切面板会随完整壳卸载 */
    if (cropSelectModeNodeIdRef.current === node.id) return false;
    /** 智能扩图进行中：须保持 Full 节点，否则 ExpandModal 随 InputImageNode 卸载且 _expandSourceHidden 残留致节点不可见 */
    if (sett?._expandSourceHidden) return false;
    /** 展开宫格看图：点空白也不降轻壳，只有点收起按钮才关。拖动仍走轻壳。 */
    if (sett?.compactResultsExpanded === true && !boxSelectLightShell) return false;
    /** 分镜/多图预览平时保留完整壳；框选/手势轻壳只露首图，避免拖画布时解码整宫格。 */
    if (
        !boxSelectLightShell &&
        node.type === 'preview' &&
        Array.isArray(node.previewMjImages) &&
        node.previewMjImages.length > 1
    ) {
        return false;
    }
    /** GIF / 动态 WebP：轻壳只绑静态缩略图，必须升完整壳才能播动画 */
    if (
        !boxSelectLightShell &&
        node.type === 'input-image' &&
        shouldPreserveAnimatedImageDisplay(node)
    ) {
        return false;
    }
    /** 扩图/擦除/改图预览生成中：保持完整壳，展示源图占位 + 进度，而非上传空态轻壳 */
    if (
        (node as { _expandPending?: boolean })._expandPending ||
        sett?._expandPending === true
    ) {
        return false;
    }
    /**
     * 扩图/擦除下游空结果窗：保持完整壳，避免轻壳误显示「选择文件」上传空态。
     * （轻壳 CanvasMediaThumbShell 也会按 emptyHint 兜底，这里优先完整壳文案一致）
     */
    if (
        node.type === 'input-image' &&
        !(node as { content?: string }).content &&
        (sett?._expandResultNode === true ||
            sett?._eraseResultNode === true ||
            String((node as { nodeName?: string }).nodeName || '').includes('智能扩图') ||
            String((node as { nodeName?: string }).nodeName || '').includes('智能擦除'))
    ) {
        return false;
    }
    /** 焦点编辑选源：须保持完整节点并加载原图，便于点选细节 */
    if (focusEditActiveSourceNodeId === node.id) return false;
    /**
     * 深度闲置挂起：即使选中也退回轻壳，拆掉完整节点 Fiber / 解码缓冲。
     * 须在 inFocus 判定之前，否则选中节点无法降载。
     * 工具 / 扩图等豁免已在上方处理。
     */
    if (isCanvasJsIdleSuspended()) return true;
    /** 框选/拖动手势轻壳：不看画质档，选中也卸完整播放器。 */
    if (boxSelectLightShell) return true;
    if (
        isCanvasMediaNodeInFocus(node.id, selectedNodeId, {
            boxSelectLightShell,
            selectedNodeIds: focusOptions?.selectedNodeIds,
            genPromptPanelOpen: focusOptions?.genPromptPanelOpen,
        })
    ) {
        return false;
    }
    if (isCanvasLocalCacheMode()) {
        return displayQuality !== 'high';
    }
    if (displayQuality === 'low' || displayQuality === 'medium') return true;
    return false;
}
