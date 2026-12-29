import React, { useEffect, useMemo, useRef, useState } from 'react';
import { preloadLightbox } from '../../../app/LightboxHost';
import { openPhotoCraftNode } from '../../../features/photocraft/session';
import {
    Download,
    Edit3,
    Eraser,
    Expand,
    Film,
    Globe2,
    Grid3X3,
    Highlighter,
    ImageMinus,
    Braces,
    LayoutGrid,
    Layers,
    Lightbulb,
    Loader2,
    ScanFace,
    Sparkles,
    Smile,
    MapPin,
    MoreHorizontal,
    Move,
    PenTool,
    Brush,
    PenLine,
    Scissors,
    SlidersHorizontal,
    Aperture,
    Crop,
    Timer,
    Undo2,
    Images,
    Zap,
    AudioLines,
    ListOrdered,
} from 'lucide-react';
import { FloatingPortalMenu } from '../../UI/FloatingPortalMenu';
import { QuickGridSplitMenuItem } from '../../UI/QuickGridSplitMenuItem';
import { LayerSplitMenuItem } from '../layerSplit/LayerSplitMenuItem';
import { Nb3DenseMenuItem } from './Nb3DenseMenuItem';
import type { Nb3DenseTask } from '../../../utils/nanoBanana3ToolsFal';
import { canvasFloatToolbarBtnClass, canvasFloatToolbarClass, canvasFloatToolbarDividerClass } from '../../../utils/selectionFrameStyles';
import { useApplyCanvasLockedUiScale } from '../../../hooks/useApplyCanvasLockedUiScale';
import { canvasToolbarClearance } from '../../../utils/canvasNodeLabelScale';
import { useNodeToolsOrder } from '../../../hooks/useNodeToolsOrder';
import { applyNodeToolsOrder } from '../../../utils/nodeToolsOrder';
import { NodeToolsOrderModal } from '../../modals/NodeToolsOrderModal';
import { AngleAdjustIcon } from '../multiAngle/AngleAdjustIcon';
import type { GenMediaToolId } from './genMediaToolTypes';
import { CanvasPinTrigger } from '../../Canvas/pin/CanvasPinTrigger';
import { isPinnableNode, parseColorPins } from '../../../utils/canvasColorPins';
import type { CanvasNode } from '../../../types';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


/** 正常缩放的固定间距；缩小时再抬到标题之上 */
const GEN_MEDIA_TOP_TOOLBAR_GAP_PX = 52;
export type { GenMediaToolId } from './genMediaToolTypes';

type GenMediaToolItem = {
    id: GenMediaToolId;
    label: string;
    icon: React.ReactNode;
    /** false = 视频节点隐藏 */
    videoSupported: boolean;
};

const GEN_MEDIA_TOOL_ITEMS: GenMediaToolItem[] = [
    {
        id: 'jimengInterpolation',
        label: '即梦 CLI 补帧',
        icon: <Film size={14} className="shrink-0" />,
        videoSupported: true,
    },
    {
        id: 'jimengRecreate',
        label: '即梦原片复刻',
        icon: <Sparkles size={14} className="shrink-0" />,
        videoSupported: true,
    },
    {
        id: 'canvas',
        label: '创建画板节点',
        icon: <PenTool size={14} className="shrink-0" />,
        /** 视频节点工具菜单只保留「高亮显示」 */
        videoSupported: false,
    },
    {
        id: 'marker',
        label: '标记模式',
        icon: <MapPin size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'highlight',
        label: '高亮显示',
        icon: <Highlighter size={14} className="shrink-0" />,
        videoSupported: true,
    },
    {
        id: 'videoDepth',
        label: '深度提取',
        icon: <Aperture size={14} className="shrink-0" />,
        videoSupported: true,
    },
    {
        id: 'imageDepth',
        label: '深度提取',
        icon: <Aperture size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'nb3Dense',
        label: '深度/法线图',
        icon: <Aperture size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'videoAspectCrop',
        label: '画幅裁切',
        icon: <Crop size={14} className="shrink-0" />,
        videoSupported: true,
    },
    {
        id: 'videoTrim',
        label: '时长裁切',
        icon: <Timer size={14} className="shrink-0" />,
        videoSupported: true,
    },
    {
        id: 'videoReverse',
        label: '时序倒置',
        icon: <Undo2 size={14} className="shrink-0" />,
        videoSupported: true,
    },
    {
        id: 'videoExtractAudio',
        label: '提取音频',
        icon: <AudioLines size={14} className="shrink-0" />,
        videoSupported: true,
    },
    {
        id: 'videoCompress',
        label: '视频压缩',
        icon: <Zap size={14} className="shrink-0" />,
        videoSupported: true,
    },
    {
        id: 'videoToGif',
        label: '动图导出',
        icon: <Images size={14} className="shrink-0" />,
        videoSupported: true,
    },
    {
        id: 'eraser',
        label: '橡皮擦',
        icon: <Eraser size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'annotation',
        label: '标注工具',
        icon: <Brush size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'smartEdit',
        label: '智能改图',
        icon: <PenLine size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'relight',
        label: '重打光',
        icon: <Lightbulb size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'portraitTexture',
        label: '人像质感调节',
        icon: <ScanFace size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'faceRetouch',
        label: '人像精修',
        icon: <Sparkles size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'moodAdjust',
        label: '情绪调节',
        icon: <Smile size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'colorAdjust',
        label: '调色编辑',
        icon: <SlidersHorizontal size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'lut',
        label: 'LUT 调色',
        icon: <Film size={14} className="shrink-0" />,
        videoSupported: true,
    },
    {
        id: 'panorama',
        label: '360 全景',
        icon: <Globe2 size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'gridSplit',
        label: '宫格切分',
        icon: <Grid3X3 size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'freeSplit',
        label: '自由裁切',
        icon: <Scissors size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'layerSplit',
        label: '图层分解',
        icon: <Layers size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'expand',
        label: '智能扩图',
        icon: <LayoutGrid size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'imageCutout',
        label: '智能抠图',
        icon: <ImageMinus size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'jimengCutout',
        label: '即梦抠图',
        icon: <ImageMinus size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'xianyiRembg',
        label: '智能抠图（鲜艺）',
        icon: <ImageMinus size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'textEdit',
        label: '文字编辑',
        icon: <Edit3 size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'moveObject',
        label: '移动对象',
        icon: <Move size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'imageInfoJson',
        label: '转成 JSON',
        icon: <Braces size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'quickSplit',
        label: '快速切分',
        icon: <Grid3X3 size={14} className="shrink-0" />,
        videoSupported: false,
    },
    {
        id: 'rembg',
        label: '去除背景',
        icon: <ImageMinus size={14} className="shrink-0" />,
        videoSupported: false,
    },
];

export type GenMediaTopToolbarProps = {
    isSelected: boolean;
    isDark: boolean;
    canvasZoomMediaOpacity: number;
    /** 绘画节点：显示角度调整 / 框选裁剪 */
    showImageTools?: boolean;
    /** 视频节点：过滤不支持的工具项 */
    isVideoNode?: boolean;
    isAnglePanelOpen?: boolean;
    onToggleAngle?: () => void;
    isCropSelectMode?: boolean;
    onToggleCrop?: () => void;
    /** 工具菜单：已接业务的项由父级处理；未接项可忽略 */
    onToolSelect?: (id: GenMediaToolId) => void;
    onQuickGridSplit?: (rows: number, columns: number) => void | Promise<void>;
    hasCanvasNode?: boolean;
    isMarkerMode?: boolean;
    isAnnotationOpen?: boolean;
    isHighlighted?: boolean;
    isEraserToolOpen?: boolean;
    isLightPanelOpen?: boolean;
    isPortraitTexturePanelOpen?: boolean;
    isFaceRetouchOpen?: boolean;
    isMoodAdjustPanelOpen?: boolean;
    isColorAdjustPanelOpen?: boolean;
    isLutColorPanelOpen?: boolean;
    isVideoDepthDialogOpen?: boolean;
    isImageDepthProcessing?: boolean;
    isImageCutoutOpen?: boolean;
    isJimengCutoutOpen?: boolean;
    isJimengInterpolationOpen?: boolean;
    isJimengRecreateOpen?: boolean;
    canPromoteSample?: boolean;
    isJimengPromotionOpen?: boolean;
    onTogglePromotion?: () => void;
    isVideoAspectCropOpen?: boolean;
    isVideoTrimOpen?: boolean;
    isVideoReverseOpen?: boolean;
    isVideoExtractAudioOpen?: boolean;
    isVideoCompressOpen?: boolean;
    isVideoToGifOpen?: boolean;
    isPanoramaPanelOpen?: boolean;
    isGridSplitModalOpen?: boolean;
    isFreeSplitModalOpen?: boolean;
    isLayerSplitOpen?: boolean;
    isLayerSplitProcessing?: boolean;
    onLayerSplitCustom?: () => void;
    onLayerSplitExit?: () => void;
    isExpandModalOpen?: boolean;
    isXianyiRembgProcessing?: boolean;
    /** Nano Banana 3 深度/法线图：有回调才显示菜单项 */
    isNb3DenseProcessing?: boolean;
    onNb3DenseRun?: (task: Nb3DenseTask) => void;
    isTextEditPanelOpen?: boolean;
    isMoveObjectPanelOpen?: boolean;
    hasSelfTextEditData?: boolean;
    hasSelfMoveObjectData?: boolean;
    /** 本节点已有标记点：菜单「标记模式」旁显示小蓝点 */
    hasMarkers?: boolean;
    /** 视频节点：自定义截帧 / 首帧 / 末帧 */
    isExtractingFrames?: boolean;
    onExtractFirstLastFrames?: () => void;
    onExtractFirstFrame?: () => void;
    onExtractLastFrame?: () => void;
    onExtractCustomFrames?: () => void;
    /** 按当前节点类型直达图片/视频增强（无二级菜单） */
    onHdUpscale: () => void;
    onDownload: (e: React.MouseEvent) => void;
    onFullscreen: (e: React.MouseEvent) => void;
    node?: CanvasNode;
};

/**
 * 绘画 / 视频节点顶部圆弧胶囊工具栏（样式对齐图片输入节点）。
 * 工具菜单：画板 / 标记 / 高亮已接线；其余项暂关闭菜单。
 */
export function GenMediaTopToolbar({
    isSelected,
    isDark,
    canvasZoomMediaOpacity,
    showImageTools = false,
    isVideoNode = false,
    isAnglePanelOpen = false,
    onToggleAngle,
    isCropSelectMode = false,
    onToggleCrop,
    onToolSelect,
    onQuickGridSplit,
    hasCanvasNode = false,
    isMarkerMode = false,
    isAnnotationOpen = false,
    isHighlighted = false,
    isEraserToolOpen = false,
    isLightPanelOpen = false,
    isPortraitTexturePanelOpen = false,
    isFaceRetouchOpen = false,
    isMoodAdjustPanelOpen = false,
    isColorAdjustPanelOpen = false,
    isLutColorPanelOpen = false,
    isVideoDepthDialogOpen = false,
    isImageDepthProcessing = false,
    isImageCutoutOpen = false,
    isJimengCutoutOpen = false,
    isJimengInterpolationOpen = false,
    isJimengRecreateOpen = false,
    canPromoteSample = false,
    isJimengPromotionOpen = false,
    onTogglePromotion,
    isVideoAspectCropOpen = false,
    isVideoTrimOpen = false,
    isVideoReverseOpen = false,
    isVideoExtractAudioOpen = false,
    isVideoCompressOpen = false,
    isVideoToGifOpen = false,
    isPanoramaPanelOpen = false,
    isGridSplitModalOpen = false,
    isFreeSplitModalOpen = false,
    isLayerSplitOpen = false,
    isLayerSplitProcessing = false,
    onLayerSplitCustom,
    onLayerSplitExit,
    isExpandModalOpen = false,
    isXianyiRembgProcessing = false,
    isNb3DenseProcessing = false,
    onNb3DenseRun,
    isTextEditPanelOpen = false,
    isMoveObjectPanelOpen = false,
    hasSelfTextEditData = false,
    hasSelfMoveObjectData = false,
    hasMarkers = false,
    isExtractingFrames = false,
    onExtractFirstLastFrames,
    onExtractFirstFrame,
    onExtractLastFrame,
    onExtractCustomFrames,
    onHdUpscale,
    onDownload,
    onFullscreen,
    node,
}: GenMediaTopToolbarProps) {
    useUiLanguage();
    const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
    const [isVideoFrameExtractOpen, setIsVideoFrameExtractOpen] = useState(false);
    const toolsMenuRef = useRef<HTMLButtonElement | null>(null);
    const videoFrameExtractMenuRef = useRef<HTMLButtonElement | null>(null);
    const zoomCompRef = useRef<HTMLDivElement | null>(null);
    const { itemKeys: toolOrderKeys, setItemKeys: setToolOrderKeys, orderModalOpen, setOrderModalOpen } =
        useNodeToolsOrder();
    // 与提示词面板一致：scale(1/zoom) 同帧直写；锚点留在本节点上方
    useApplyCanvasLockedUiScale(zoomCompRef, '50% 100%', true);

    const visibleToolItems = useMemo(
        () =>
            applyNodeToolsOrder(
                GEN_MEDIA_TOOL_ITEMS.filter((item) => {
                    if (isVideoNode && !item.videoSupported) return false;
                    if (item.id === 'nb3Dense' && !onNb3DenseRun) return false;
                    if (!isVideoNode && item.id === 'jimengInterpolation') return false;
                    if (!isVideoNode && (item.id === 'videoDepth' || item.id === 'videoTrim' || item.id === 'videoReverse' || item.id === 'videoExtractAudio' || item.id === 'videoCompress' || item.id === 'videoToGif')) return false;
                    // 图片节点与上传节点一致：智能改图提到顶栏，不再放进「…」
                    if (item.id === 'smartEdit' && showImageTools) return false;
                    if (item.id === 'quickSplit' && !onQuickGridSplit) return false;
                    if (item.id === 'layerSplit' && !onLayerSplitCustom) return false;
                    return true;
                }).map((item) => ({ ...item, key: item.id })),
                toolOrderKeys,
            ),
        [isVideoNode, showImageTools, onQuickGridSplit, onLayerSplitCustom, toolOrderKeys],
    );
    const showToolsMenuButton = visibleToolItems.length > 0;

    useEffect(() => {
        if (!isSelected && isToolsMenuOpen) setIsToolsMenuOpen(false);
        if (!isSelected && isVideoFrameExtractOpen) setIsVideoFrameExtractOpen(false);
    }, [isSelected, isToolsMenuOpen, isVideoFrameExtractOpen]);

    useEffect(() => {
        if (!isToolsMenuOpen) return;
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target as Node;
            if (
                target instanceof Element &&
                target.closest('[data-gen-media-tools-menu], [data-layer-split-submenu], [data-one-click-layer-panel], .node-dropdown-menu')
            ) {
                return;
            }
            const el = toolsMenuRef.current;
            if (el && !el.contains(target)) {
                setIsToolsMenuOpen(false);
            }
        };
        document.addEventListener('pointerdown', onPointerDown);
        return () => document.removeEventListener('pointerdown', onPointerDown);
    }, [isToolsMenuOpen]);

    useEffect(() => {
        if (!isVideoFrameExtractOpen) return;
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target as Node;
            if (
                target instanceof Element &&
                target.closest('[data-gen-media-video-frame-menu], .node-dropdown-menu')
            ) {
                return;
            }
            const el = videoFrameExtractMenuRef.current;
            if (el && !el.contains(target)) {
                setIsVideoFrameExtractOpen(false);
            }
        };
        document.addEventListener('pointerdown', onPointerDown);
        return () => document.removeEventListener('pointerdown', onPointerDown);
    }, [isVideoFrameExtractOpen]);

    const btnClass = (active = false) => canvasFloatToolbarBtnClass(isDark, active);

    const divider = (
        <div
            data-toolbar-divider=""
            className={canvasFloatToolbarDividerClass(isDark)}
        />
    );

    const menuItemClass = (active = false) =>
        `flex w-full items-center gap-2 whitespace-nowrap px-3.5 py-2 text-left text-xs transition-colors ${
            active
                ? isDark
                    ? 'bg-white/10 text-white'
                    : 'bg-zinc-100 text-zinc-900'
                : isDark
                  ? 'text-zinc-100 hover:bg-white/10'
                  : 'text-zinc-800 hover:bg-zinc-100'
        }`;

    const toolLabel = (item: GenMediaToolItem): string => {
        if (item.id === 'canvas') return hasCanvasNode ? '打开画板节点' : '创建画板节点';
        if (item.id === 'marker') return isMarkerMode ? '退出标记模式' : '标记模式';
        if (item.id === 'annotation') return isAnnotationOpen ? '退出标注工具' : '标注工具';
        if (item.id === 'smartEdit') return '智能改图';
        if (item.id === 'highlight') return isHighlighted ? '取消高亮' : '高亮显示';
        if (item.id === 'eraser') return isEraserToolOpen ? '关闭橡皮擦' : '橡皮擦';
        if (item.id === 'relight') return isLightPanelOpen ? '关闭重打光' : '重打光';
        if (item.id === 'portraitTexture') return isPortraitTexturePanelOpen ? '关闭人像质感调节' : '人像质感调节';
        if (item.id === 'faceRetouch') return isFaceRetouchOpen ? '关闭人像精修' : '人像精修';
        if (item.id === 'moodAdjust') return isMoodAdjustPanelOpen ? '关闭情绪调节' : '情绪调节';
        if (item.id === 'colorAdjust') return isColorAdjustPanelOpen ? '关闭调色编辑' : '调色编辑';
        if (item.id === 'lut') return isLutColorPanelOpen ? '关闭 LUT 调色' : 'LUT 调色';
        if (item.id === 'videoDepth') return isVideoDepthDialogOpen ? '关闭深度提取' : '深度提取';
        if (item.id === 'imageDepth') return isImageDepthProcessing ? '深度提取中…' : '深度提取';
        if (item.id === 'imageCutout') return isImageCutoutOpen ? '关闭智能抠图' : '智能抠图';
        if (item.id === 'jimengCutout') return isJimengCutoutOpen ? '关闭即梦抠图' : '即梦抠图';
        if (item.id === 'jimengInterpolation') return isJimengInterpolationOpen ? '关闭即梦 CLI 补帧' : '即梦 CLI 补帧';
        if (item.id === 'jimengRecreate') return isJimengRecreateOpen ? '关闭即梦原片复刻' : '即梦原片复刻';
        if (item.id === 'videoAspectCrop') return isVideoAspectCropOpen ? '关闭画幅裁切' : '画幅裁切';
        if (item.id === 'videoTrim') return isVideoTrimOpen ? '关闭时长裁切' : '时长裁切';
        if (item.id === 'videoReverse') return isVideoReverseOpen ? '关闭时序倒置' : '时序倒置';
        if (item.id === 'videoExtractAudio') return isVideoExtractAudioOpen ? '关闭提取音频' : '提取音频';
        if (item.id === 'videoCompress') return isVideoCompressOpen ? '关闭视频压缩' : '视频压缩';
        if (item.id === 'videoToGif') return isVideoToGifOpen ? '关闭动图导出' : '动图导出';
        if (item.id === 'panorama') return isPanoramaPanelOpen ? '关闭 360 全景' : '360 全景';
        if (item.id === 'gridSplit') return isGridSplitModalOpen ? '关闭宫格切分' : '宫格切分';
        if (item.id === 'freeSplit') return isFreeSplitModalOpen ? '关闭自由裁切' : '自由裁切';
        if (item.id === 'layerSplit') {
            if (isLayerSplitProcessing) return '图层分解中…';
            return isLayerSplitOpen ? '关闭图层分解' : '图层分解';
        }
        if (item.id === 'expand') return isExpandModalOpen ? '关闭智能扩图' : '智能扩图';
        if (item.id === 'xianyiRembg') {
            return isXianyiRembgProcessing ? '抠图中…' : '智能抠图（鲜艺）';
        }
        if (item.id === 'textEdit') return isTextEditPanelOpen ? '关闭文字编辑' : '文字编辑';
        if (item.id === 'moveObject') return isMoveObjectPanelOpen ? '关闭移动对象' : '移动对象';
        if (item.id === 'rembg') return '去除背景';
        return item.label;
    };

    const toolActive = (id: GenMediaToolId): boolean => {
        if (id === 'canvas') return hasCanvasNode;
        if (id === 'marker') return isMarkerMode;
        if (id === 'annotation') return isAnnotationOpen;
        if (id === 'highlight') return isHighlighted;
        if (id === 'eraser') return isEraserToolOpen;
        if (id === 'relight') return isLightPanelOpen;
        if (id === 'portraitTexture') return isPortraitTexturePanelOpen;
        if (id === 'faceRetouch') return isFaceRetouchOpen;
        if (id === 'moodAdjust') return isMoodAdjustPanelOpen;
        if (id === 'colorAdjust') return isColorAdjustPanelOpen;
        if (id === 'lut') return isLutColorPanelOpen;
        if (id === 'videoDepth') return isVideoDepthDialogOpen;
        if (id === 'imageDepth') return isImageDepthProcessing;
        if (id === 'imageCutout') return isImageCutoutOpen;
        if (id === 'jimengCutout') return isJimengCutoutOpen;
        if (id === 'jimengInterpolation') return isJimengInterpolationOpen;
        if (id === 'jimengRecreate') return isJimengRecreateOpen;
        if (id === 'videoAspectCrop') return isVideoAspectCropOpen;
        if (id === 'videoTrim') return isVideoTrimOpen;
        if (id === 'videoReverse') return isVideoReverseOpen;
        if (id === 'videoExtractAudio') return isVideoExtractAudioOpen;
        if (id === 'videoCompress') return isVideoCompressOpen;
        if (id === 'videoToGif') return isVideoToGifOpen;
        if (id === 'panorama') return isPanoramaPanelOpen;
        if (id === 'gridSplit') return isGridSplitModalOpen;
        if (id === 'freeSplit') return isFreeSplitModalOpen;
        if (id === 'layerSplit') return isLayerSplitOpen || isLayerSplitProcessing;
        if (id === 'expand') return isExpandModalOpen;
        if (id === 'xianyiRembg') return isXianyiRembgProcessing;
        if (id === 'nb3Dense') return isNb3DenseProcessing;
        if (id === 'textEdit') return isTextEditPanelOpen;
        if (id === 'moveObject') return isMoveObjectPanelOpen;
        return false;
    };

    return (
        <div
            className="absolute left-1/2 bottom-full z-[120] -translate-x-1/2 transition-opacity duration-200 ease-out"
            data-gen-media-toolbar
            onDoubleClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
            style={{
                marginBottom: canvasToolbarClearance(GEN_MEDIA_TOP_TOOLBAR_GAP_PX),
                opacity: canvasZoomMediaOpacity,
                pointerEvents: isSelected ? 'auto' : 'none',
            }}
        >
            <div
                ref={zoomCompRef}
                style={{ transition: 'none', willChange: 'transform' }}
            >
                <div
                    className={isSelected ? 'canvas-top-toolbar-enter' : 'canvas-top-toolbar-exit pointer-events-none'}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                <div
                    data-canvas-pin-toolbar=""
                    data-canvas-float-toolbar=""
                    className={canvasFloatToolbarClass(isDark)}
                >
                    <div className="flex items-center">
                        <div data-toolbar-island="primary" className="flex items-center">
                        {isVideoNode && canPromoteSample && (
                            <button type="button" className={btnClass(isJimengPromotionOpen)} aria-label="样片转正"
                                data-toolbar-active={isJimengPromotionOpen ? 'true' : 'false'} data-tip="样片转正"
                                onClick={e => {
                                    e.stopPropagation(); setIsToolsMenuOpen(false); setIsVideoFrameExtractOpen(false);
                                    onTogglePromotion?.();
                                }}>
                                <Sparkles size={16} /><span className="ml-1 whitespace-nowrap text-xs">样片转正</span>
                            </button>
                        )}
                        {showImageTools && (
                            <>
                                <button
                                    type="button"
                                    className={btnClass(isAnglePanelOpen)}
                                    data-toolbar-active={isAnglePanelOpen ? 'true' : 'false'}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setIsToolsMenuOpen(false);
                                        setIsVideoFrameExtractOpen(false);
                                        onToggleAngle?.();
                                    }}
                                    data-tip={isAnglePanelOpen ? tUi("关闭角度面板") : tUi("角度调整")}
                                >
                                    <AngleAdjustIcon size={16} />
                                </button>
                                <button
                                    type="button"
                                    className={btnClass(isCropSelectMode)}
                                    data-toolbar-active={isCropSelectMode ? 'true' : 'false'}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setIsToolsMenuOpen(false);
                                        setIsVideoFrameExtractOpen(false);
                                        onToggleCrop?.();
                                    }}
                                    data-tip={isCropSelectMode ? tUi("退出框选") : tUi("框选裁剪区域")}
                                >
                                    <Scissors size={16} />
                                </button>
                                <button
                                    type="button"
                                    className={btnClass(false)}
                                    data-toolbar-active="false"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setIsToolsMenuOpen(false);
                                        setIsVideoFrameExtractOpen(false);
                                        onToolSelect?.('smartEdit');
                                    }}
                                    data-tip={tUi("智能改图")}
                                >
                                    <PenLine size={16} />
                                </button>
                                {node && <button type="button" className={btnClass(false)} data-toolbar-active="false" aria-label={tUi('在 PS 中编辑')} data-tip={tUi('在 PS 中编辑')} onClick={event => { event.stopPropagation(); setIsToolsMenuOpen(false); openPhotoCraftNode(node); }}><span style={{ fontWeight: 600, fontSize: 12 }}>Ps</span></button>}
                            </>
                        )}
                        {isVideoNode &&
                        (onExtractFirstFrame ||
                            onExtractLastFrame ||
                            onExtractFirstLastFrames || onExtractCustomFrames) ? (
                            <div className="relative flex items-center">
                                <button
                                    ref={videoFrameExtractMenuRef}
                                    type="button"
                                    className={btnClass(isVideoFrameExtractOpen || isExtractingFrames)}
                                    data-toolbar-active={
                                        isVideoFrameExtractOpen || isExtractingFrames
                                            ? 'true'
                                            : 'false'
                                    }
                                    disabled={isExtractingFrames}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (isExtractingFrames) return;
                                        setIsToolsMenuOpen(false);
                                        setIsVideoFrameExtractOpen((open) => !open);
                                    }}
                                    data-tip={
                                        isExtractingFrames ? tUi("提取中…") : tUi("截取画面")
                                    }
                                >
                                    {isExtractingFrames ? (
                                        <Loader2 size={16} className="animate-spin" />
                                    ) : (
                                        <Film size={16} />
                                    )}
                                </button>
                                <FloatingPortalMenu
                                    open={isVideoFrameExtractOpen && !isExtractingFrames}
                                    anchorRef={videoFrameExtractMenuRef}
                                    isDark={isDark}
                                    placement="below"
                                    align="center"
                                    gap={6}
                                    dataPortalAttr="data-gen-media-video-frame-menu"
                                    minWidth={136}
                                    className="inline-flex w-max flex-col py-1.5"
                                    zIndex={10200}
                                >
                                    {onExtractCustomFrames ? (
                                        <button type="button" className={menuItemClass(false)} onClick={(e) => {
                                            e.stopPropagation();
                                            setIsVideoFrameExtractOpen(false);
                                            onExtractCustomFrames();
                                        }}>{tUi("自定义")}</button>
                                    ) : null}
                                    {onExtractFirstFrame ? (
                                        <button
                                            type="button"
                                            className={menuItemClass(false)}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setIsVideoFrameExtractOpen(false);
                                                onExtractFirstFrame();
                                            }}
                                        >
                                            {tUi("截取首帧")}</button>
                                    ) : null}
                                    {onExtractLastFrame ? (
                                        <button
                                            type="button"
                                            className={menuItemClass(false)}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setIsVideoFrameExtractOpen(false);
                                                onExtractLastFrame();
                                            }}
                                        >
                                            {tUi("截取末帧")}</button>
                                    ) : null}
                                    {onExtractFirstLastFrames ? (
                                        <button
                                            type="button"
                                            className={menuItemClass(false)}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setIsVideoFrameExtractOpen(false);
                                                onExtractFirstLastFrames();
                                            }}
                                        >
                                            {tUi("截取首尾帧")}</button>
                                    ) : null}
                                </FloatingPortalMenu>
                            </div>
                        ) : null}
                        <div className="flex items-center">
                        {showToolsMenuButton && (
                            <div className={`relative flex items-center${isVideoNode ? ' order-2' : ''}`}>
                                <button
                                    ref={toolsMenuRef}
                                    type="button"
                                    className={`relative ${btnClass(isToolsMenuOpen)}`}
                                    data-toolbar-active={isToolsMenuOpen ? 'true' : 'false'}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setIsVideoFrameExtractOpen(false);
                                        setIsToolsMenuOpen((open) => !open);
                                    }}
                                    data-tip={tUi("工具")}
                                >
                                    <MoreHorizontal size={16} />
                                </button>
                                <FloatingPortalMenu
                                    open={isToolsMenuOpen}
                                    anchorRef={toolsMenuRef}
                                    isDark={isDark}
                                    placement="below"
                                    align="center"
                                    gap={6}
                                    dataPortalAttr="data-gen-media-tools-menu"
                                    minWidth={136}
                                    className="inline-flex max-h-[min(22rem,70vh)] w-max flex-col overflow-y-auto py-1.5 minimal-scrollbar"
                                    zIndex={10200}
                                >
                                    {visibleToolItems.map((item) => (
                                        <React.Fragment key={item.id}>
                                            {item.id === 'quickSplit' && onQuickGridSplit ? (
                                                <QuickGridSplitMenuItem
                                                    isDark={isDark}
                                                    onRequestClose={() => setIsToolsMenuOpen(false)}
                                                    onSplit={onQuickGridSplit}
                                                />
                                            ) : item.id === 'nb3Dense' && onNb3DenseRun ? (
                                                <Nb3DenseMenuItem
                                                    processing={isNb3DenseProcessing}
                                                    menuItemClass={menuItemClass}
                                                    onRun={(task) => {
                                                        setIsToolsMenuOpen(false);
                                                        onNb3DenseRun(task);
                                                    }}
                                                />
                                            ) : item.id === 'layerSplit' && onLayerSplitCustom ? (
                                                <LayerSplitMenuItem
                                                    isDark={isDark}
                                                    active={isLayerSplitOpen}
                                                    processing={isLayerSplitProcessing}
                                                    menuItemClass={menuItemClass}
                                                    onCustom={() => {
                                                        setIsToolsMenuOpen(false);
                                                        if (isLayerSplitOpen) onLayerSplitExit?.();
                                                        else onLayerSplitCustom();
                                                    }}
                                                />
                                            ) : (
                                                <button
                                                    type="button"
                                                    disabled={
                                                        (item.id === 'xianyiRembg' &&
                                                            isXianyiRembgProcessing) ||
                                                        (item.id === 'imageDepth' &&
                                                            isImageDepthProcessing)
                                                    }
                                                    className={`${menuItemClass(toolActive(item.id))} disabled:opacity-60`}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setIsToolsMenuOpen(false);
                                                        onToolSelect?.(item.id);
                                                    }}
                                                >
                                                    {(item.id === 'xianyiRembg' &&
                                                        isXianyiRembgProcessing) ||
                                                    (item.id === 'imageDepth' &&
                                                        isImageDepthProcessing) ? (
                                                        <Loader2
                                                            size={14}
                                                            className="shrink-0 animate-spin"
                                                        />
                                                    ) : (
                                                        item.icon
                                                    )}
                                                    <span className="flex items-center gap-1.5">
                                                        {toolLabel(item)}
                                                        {item.id === 'marker' && hasMarkers ? (
                                                            <span
                                                                className={`h-1.5 w-1.5 rounded-full ${
                                                                    isDark
                                                                        ? 'bg-blue-400'
                                                                        : 'bg-blue-500'
                                                                }`}
                                                                aria-hidden
                                                            />
                                                        ) : null}
                                                        {item.id === 'textEdit' &&
                                                        hasSelfTextEditData ? (
                                                            <span
                                                                className={`h-1.5 w-1.5 rounded-full ${
                                                                    isDark
                                                                        ? 'bg-blue-400'
                                                                        : 'bg-blue-500'
                                                                }`}
                                                                aria-hidden
                                                            />
                                                        ) : null}
                                                        {item.id === 'moveObject' &&
                                                        hasSelfMoveObjectData ? (
                                                            <span
                                                                className={`h-1.5 w-1.5 rounded-full ${
                                                                    isDark
                                                                        ? 'bg-blue-400'
                                                                        : 'bg-blue-500'
                                                                }`}
                                                                aria-hidden
                                                            />
                                                        ) : null}
                                                    </span>
                                                </button>
                                            )}
                                        </React.Fragment>
                                    ))}
                                    <button
                                        type="button"
                                        className={menuItemClass(orderModalOpen)}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsToolsMenuOpen(false);
                                            setOrderModalOpen(true);
                                        }}
                                    >
                                        <ListOrdered size={14} className="shrink-0" />
                                        <span>{tUi("排列顺序")}</span>
                                    </button>
                                </FloatingPortalMenu>
                            </div>
                        )}
                        <div className={isVideoNode ? 'order-1' : undefined}>
                        <button
                            type="button"
                            className={btnClass()}
                            onClick={(e) => {
                                e.stopPropagation();
                                setIsToolsMenuOpen(false);
                                onHdUpscale();
                            }}
                            data-tip={tUi("高清放大")}
                        >
                            <span className="text-xs font-semibold">HD</span>
                        </button>
                        </div>
                        </div>
                        </div>
                        {divider}
                        <div data-toolbar-island="asset" className="flex items-center">
                        {node && isPinnableNode(node) && (
                            <CanvasPinTrigger
                                nodeIds={[node.id]}
                                pins={parseColorPins(node)}
                                isDark={isDark}
                                size="compact"
                            />
                        )}
                        <button
                            type="button"
                            className={btnClass()}
                            onClick={(e) => {
                                e.stopPropagation();
                                setIsToolsMenuOpen(false);
                                onDownload(e);
                            }}
                            data-tip={tUi("下载")}
                        >
                            <Download size={16} />
                        </button>
                        <button
                            type="button"
                            data-gen-media-open-lightbox
                            className={btnClass()}
                            onPointerEnter={preloadLightbox}
                            onFocus={preloadLightbox}
                            onClick={(e) => {
                                e.stopPropagation();
                                setIsToolsMenuOpen(false);
                                onFullscreen(e);
                            }}
                            data-tip={tUi("全屏")}
                        >
                            <Expand size={16} />
                        </button>
                        </div>
                    </div>
                </div>
            </div>
            </div>
            <NodeToolsOrderModal
                isOpen={orderModalOpen}
                onClose={() => setOrderModalOpen(false)}
                isDark={isDark}
                itemKeys={toolOrderKeys}
                onSaved={setToolOrderKeys}
            />
        </div>
    );
}
