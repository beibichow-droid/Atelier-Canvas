import React, { useRef } from 'react';
import {
    Scissors,
    Film,
    Loader2,
    MoreHorizontal,
    PenTool,
    MapPin,
    Highlighter,
    Brush,
    PenLine,
    Eraser,
    Lightbulb,
    ScanFace,
    Sparkles,
    Smile,
    SlidersHorizontal,
    Globe2,
    LayoutGrid,
    Grid3X3,
    ImageMinus,
    Edit3,
    Braces,
    Move,
    ImagePlus,
    Download,
    Expand,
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
import { asElementRef } from '../../../utils/asElementRef';
import { canvasFloatToolbarBtnClass, canvasFloatToolbarClass, canvasFloatToolbarDividerClass } from '../../../utils/selectionFrameStyles';
import { useApplyCanvasLockedUiScale } from '../../../hooks/useApplyCanvasLockedUiScale';
import { AngleAdjustIcon } from '../multiAngle/AngleAdjustIcon';
import { DEFAULT_ERASER_SAVE_META } from './inputImageEraserConstants';
import type { InputImageTopToolbarApi } from './inputImageTopToolbarApi';
import { CanvasPinTrigger } from '../../Canvas/pin/CanvasPinTrigger';
import { isPinnableNode, parseColorPins } from '../../../utils/canvasColorPins';
import { openSmartEditFromNode } from '../../../features/smartEdit';
import { openPhotoCraftNode } from '../../../features/photocraft/session';
import { useNodeToolsOrder } from '../../../hooks/useNodeToolsOrder';
import { NodeToolsOrderModal } from '../../modals/NodeToolsOrderModal';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


/** 工具栏底边与节点顶边的固定间距（世界坐标，不随 1/zoom 放大，避免缩小时飘远） */
const INPUT_IMAGE_TOP_TOOLBAR_GAP_PX = 52;


export type InputImageTopToolbarProps = {
    api: InputImageTopToolbarApi;
};

export function InputImageTopToolbar({ api }: InputImageTopToolbarProps) {
    useUiLanguage();
    const zoomCompRef = useRef<HTMLDivElement | null>(null);
    // 与提示词面板一致：scale(1/zoom) 同帧直写；锚点在底边，间距保持默认不偏移
    useApplyCanvasLockedUiScale(zoomCompRef, '50% 100%', true);

    const {
        isToolbarHoveredRef,
        syncSuppressHoverUi,
        isSelected,
        isDark,
        canvasZoomMediaOpacity,
        isAnglePanelOpen,
        setIsAnglePanelOpen,
        isCropSelectMode,
        setIsCropSelectMode,
        isImage,
        isVideo,
        setNodes,
        setConnections,
        generateIdProp,
        isExtractingFrames,
        videoFrameExtractMenuRef,
        isVideoFrameExtractOpen,
        setIsVideoFrameExtractOpen,
        setIsToolsMenuOpen,
        handleExtractFirstLastFrames,
        handleExtractCustomFrames,
        toolsMenuRef,
        isToolsMenuOpen,
        hasCanvasNode,
        isMarkerMode,
        setIsMarkerMode,
        isAnnotationOpen,
        setIsAnnotationOpen,
        isEraserToolOpen,
        setIsEraserToolOpen,
        setEraseError,
        setEraserMaskBlob,
        setEraserSaveMeta,
        setIsEraserPainting,
        isLightPanelOpen,
        setIsLightPanelOpen,
        isPortraitTexturePanelOpen,
        setIsPortraitTexturePanelOpen,
        isFaceRetouchOpen,
        setIsFaceRetouchOpen,
        isMoodAdjustPanelOpen,
        setIsMoodAdjustPanelOpen,
        isColorAdjustPanelOpen,
        setIsColorAdjustPanelOpen,
        setColorAdjustPreviewParams,
        isLutColorPanelOpen,
        setIsLutColorPanelOpen,
        isVideoDepthDialogOpen,
        setIsVideoDepthDialogOpen,
        isImageDepthProcessing,
        handleImageDepth,
        isLocalMattingProcessing,
        handleLocalMatting,
        isImageCutoutOpen,
        setIsImageCutoutOpen,
        isJimengCutoutOpen,
        setIsJimengCutoutOpen,
        isJimengInterpolationOpen,
        setIsJimengInterpolationOpen,
        isJimengRecreateOpen,
        setIsJimengRecreateOpen,
        isVideoAspectCropOpen,
        setIsVideoAspectCropOpen,
        isVideoTrimOpen,
        setIsVideoTrimOpen,
        isVideoReverseOpen,
        setIsVideoReverseOpen,
        isVideoExtractAudioOpen,
        setIsVideoExtractAudioOpen,
        isVideoCompressOpen,
        setIsVideoCompressOpen,
        isVideoToGifOpen,
        setIsVideoToGifOpen,
        isPanoramaPanelOpen,
        setIsPanoramaPanelOpen,
        isGridSplitModalOpen,
        setIsGridSplitModalOpen,
        setGridSplitSourceUrl,
        handleOpenGridSplit,
        handleQuickGridSplit,
        isFreeSplitModalOpen,
        setIsFreeSplitModalOpen,
        setFreeSplitSourceUrl,
        handleOpenFreeSplit,
        isLayerSplitOpen,
        isLayerSplitProcessing,
        onLayerSplitCustom,
        onLayerSplitExit,
        expandModalOpen,
        showExpandTool,
        handleOpenExpand,
        isXianyiRembgProcessing,
        handleRemoveBackgroundXianyi,
        isTextEditPanelOpen,
        setIsTextEditPanelOpen,
        clearTextEditSaved,
        node,
        isMoveObjectPanelOpen,
        setIsMoveObjectPanelOpen,
        ensureRembgLinked,
        ensureImageInfoJsonLinked,
        isHighlighted,
        handleToggleHighlight,
        handleOpenCanvas,
        ensureHdUpscaleLinked,
        handleChangeImage,
        displayContent,
        videoPlaybackSrc,
        handleInputImageDownload,
        handleDoubleClick,
    } = api;

    const { itemKeys: toolOrderKeys, setItemKeys: setToolOrderKeys, orderModalOpen, setOrderModalOpen } =
        useNodeToolsOrder();

    const btnClass = (active = false, extra = '') => canvasFloatToolbarBtnClass(isDark, active, extra);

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

    const toolsActive =
        isToolsMenuOpen ||
        isHighlighted ||
        isVideoDepthDialogOpen ||
        isVideoAspectCropOpen ||
        isVideoTrimOpen ||
        isJimengInterpolationOpen ||
        isJimengRecreateOpen ||
        isVideoReverseOpen ||
        isVideoExtractAudioOpen ||
        isVideoCompressOpen ||
        isVideoToGifOpen ||
        isLutColorPanelOpen ||
        (isImage &&
            (isMarkerMode ||
                isAnnotationOpen ||
                hasCanvasNode ||
                isEraserToolOpen ||
                isLightPanelOpen ||
                isPortraitTexturePanelOpen ||
                isFaceRetouchOpen ||
                isMoodAdjustPanelOpen ||
                isColorAdjustPanelOpen ||
                isLutColorPanelOpen ||
                isPanoramaPanelOpen ||
                isGridSplitModalOpen ||
                isFreeSplitModalOpen ||
                isLayerSplitOpen ||
                isLayerSplitProcessing ||
                expandModalOpen ||
                isTextEditPanelOpen ||
                isMoveObjectPanelOpen ||
                isXianyiRembgProcessing ||
                isImageDepthProcessing ||
                isImageCutoutOpen || isJimengCutoutOpen));

    const closeSiblingPanels = () => {
        setIsAnglePanelOpen(false);
        setIsLightPanelOpen(false);
        setIsMoodAdjustPanelOpen(false);
        setIsMarkerMode(false);
        setIsTextEditPanelOpen(false);
        setIsMoveObjectPanelOpen(false);
        setIsEraserToolOpen(false);
        setIsVideoDepthDialogOpen(false);
        setIsVideoAspectCropOpen(false);
        setIsVideoTrimOpen(false);
        setIsVideoReverseOpen(false);
        setIsVideoExtractAudioOpen(false);
        setIsVideoCompressOpen(false);
        setIsVideoToGifOpen(false);
        setIsImageCutoutOpen(false);
        setIsJimengCutoutOpen(false);
        setIsJimengInterpolationOpen(false);
        setIsJimengRecreateOpen(false);
        setIsFaceRetouchOpen(false);
        onLayerSplitExit();
    };

    const toolOrderStyle = (key: string): React.CSSProperties => {
        const index = toolOrderKeys.indexOf(key);
        return { order: index < 0 ? 999 : index };
    };

    return (
        <div
            className="absolute left-1/2 bottom-full z-[120] -translate-x-1/2 transition-opacity duration-200 ease-out"
            data-input-image-toolbar
            onMouseEnter={() => {
                isToolbarHoveredRef.current = true;
                syncSuppressHoverUi();
            }}
            onMouseLeave={() => {
                isToolbarHoveredRef.current = false;
                syncSuppressHoverUi();
            }}
            onDoubleClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
            style={{
                marginBottom: `${INPUT_IMAGE_TOP_TOOLBAR_GAP_PX}px`,
                opacity: isSelected ? Math.max(canvasZoomMediaOpacity, 1) : canvasZoomMediaOpacity,
                visibility: isSelected ? 'visible' : undefined,
                pointerEvents: isSelected ? 'auto' : 'none',
            }}
        >
            <div ref={zoomCompRef} style={{ transition: 'none', willChange: 'transform' }}>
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
                            {isImage ? (
                            <button
                                type="button"
                                className={btnClass(isAnglePanelOpen)}
                                data-toolbar-active={isAnglePanelOpen ? 'true' : 'false'}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    // 顶栏 stopPropagation 会挡住「点击外部关菜单」，需主动收起工具下拉
                                    setIsToolsMenuOpen(false);
                                    setIsVideoFrameExtractOpen(false);
                                    setIsAnglePanelOpen(!isAnglePanelOpen);
                                    if (!isAnglePanelOpen) {
                                        setIsLightPanelOpen(false);
                                        setIsMoodAdjustPanelOpen(false);
                                        setIsMarkerMode(false);
                                        setIsTextEditPanelOpen(false);
                                        setIsMoveObjectPanelOpen(false);
                                        setIsEraserToolOpen(false);
                                    }
                                }}
                                data-tip={isAnglePanelOpen ? tUi("关闭角度面板") : tUi("角度调整")}
                            >
                                <AngleAdjustIcon size={16} />
                            </button>
                            ) : null}
                            {isImage ? (
                            <button
                                type="button"
                                className={btnClass(isCropSelectMode)}
                                data-toolbar-active={isCropSelectMode ? 'true' : 'false'}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setIsToolsMenuOpen(false);
                                    setIsVideoFrameExtractOpen(false);
                                    setIsCropSelectMode(!isCropSelectMode);
                                    if (!isCropSelectMode) closeSiblingPanels();
                                }}
                                data-tip={isCropSelectMode ? tUi("退出框选") : tUi("框选裁剪区域")}
                            >
                                <Scissors size={16} />
                            </button>
                            ) : null}
                            {isImage ? (
                                <button
                                    type="button"
                                    className={btnClass(false)}
                                    data-toolbar-active="false"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setIsToolsMenuOpen(false);
                                        setIsVideoFrameExtractOpen(false);
                                        openSmartEditFromNode(node);
                                    }}
                                    data-tip={tUi("智能改图")}
                                >
                                    <PenLine size={16} />
                                </button>
                            ) : null}
                            {isImage && <button type="button" className={btnClass(false)} data-toolbar-active="false" aria-label={tUi('在 PS 中编辑')} data-tip={tUi('在 PS 中编辑')} onClick={event => { event.stopPropagation(); setIsToolsMenuOpen(false); openPhotoCraftNode(node); }}><span style={{ fontWeight: 600, fontSize: 12 }}>Ps</span></button>}
                            {isVideo && setNodes && setConnections && generateIdProp && (
                                <div className="relative flex items-center">
                                    <button
                                        ref={asElementRef(videoFrameExtractMenuRef)}
                                        type="button"
                                        className={btnClass(
                                            isVideoFrameExtractOpen || isExtractingFrames,
                                            isExtractingFrames
                                                ? isDark
                                                    ? '!text-zinc-500 !cursor-wait'
                                                    : '!text-zinc-400 !cursor-wait'
                                                : '',
                                        )}
                                        disabled={isExtractingFrames}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if (isExtractingFrames) return;
                                            setIsToolsMenuOpen(false);
                                            setIsVideoFrameExtractOpen((open) => !open);
                                        }}
                                        data-tip={isExtractingFrames ? tUi("提取中…") : tUi("提取视频帧")}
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
                                        dataPortalAttr="data-input-image-video-frame-menu"
                                        minWidth={136}
                                        className="inline-flex w-max flex-col py-1.5"
                                        zIndex={10200}
                                    >
                                        <button type="button" className={menuItemClass(false)} onClick={() => {
                                            setIsVideoFrameExtractOpen(false);
                                            handleExtractCustomFrames();
                                        }}>{tUi("自定义")}</button>
                                        <button
                                            type="button"
                                            className={menuItemClass(false)}
                                            onClick={() => {
                                                setIsVideoFrameExtractOpen(false);
                                                void handleExtractFirstLastFrames();
                                            }}
                                        >
                                            {tUi("提取首尾帧")}</button>
                                    </FloatingPortalMenu>
                                </div>
                            )}
                            <div className="flex items-center">
                            <div className={`relative flex items-center${isVideo ? ' order-2' : ''}`}>
                                <button
                                    ref={asElementRef(toolsMenuRef)}
                                    type="button"
                                    className={`relative ${btnClass(toolsActive, toolsActive ? '!text-white' : '')}`}
                                    data-toolbar-active={toolsActive ? 'true' : 'false'}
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
                                    dataPortalAttr="data-input-image-tools-menu"
                                    minWidth={136}
                                    className="inline-flex max-h-[min(22rem,70vh)] w-max flex-col overflow-y-auto py-1.5 minimal-scrollbar"
                                    zIndex={10200}
                                >
                                    {isImage ? (
                                    <button
                                        type="button"
                                        style={toolOrderStyle('canvas')}
                                        className={menuItemClass(hasCanvasNode)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            handleOpenCanvas();
                                        }}
                                    >
                                        <PenTool size={14} className="shrink-0" />
                                        <span>{hasCanvasNode ? tUi("打开画板节点") : tUi("创建画板节点")}</span>
                                    </button>
                                    ) : null}
                                    {isImage ? (
                                    <button
                                        type="button"
                                        style={toolOrderStyle('marker')}
                                        className={menuItemClass(isMarkerMode)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            const next = !isMarkerMode;
                                            setIsMarkerMode(next);
                                            if (next) {
                                                setIsAnglePanelOpen(false);
                                                setIsLightPanelOpen(false);
                                                setIsTextEditPanelOpen(false);
                                                setIsMoveObjectPanelOpen(false);
                                                setIsEraserToolOpen(false);
                                                setIsAnnotationOpen(false);
                                            }
                                        }}
                                    >
                                        <MapPin size={14} className="shrink-0" />
                                        <span className="flex items-center gap-1.5">
                                            {isMarkerMode ? tUi("退出标记模式") : tUi("标记模式")}
                                            {node.markers && node.markers.length > 0 ? (
                                                <span
                                                    className={`h-1.5 w-1.5 rounded-full ${
                                                        isDark ? 'bg-blue-400' : 'bg-blue-500'
                                                    }`}
                                                    aria-hidden
                                                />
                                            ) : null}
                                        </span>
                                    </button>
                                    ) : null}
                                    <button
                                        type="button"
                                        style={toolOrderStyle('highlight')}
                                        className={menuItemClass(isHighlighted)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            handleToggleHighlight();
                                        }}
                                    >
                                        <Highlighter size={14} className="shrink-0" />
                                        <span>{isHighlighted ? tUi("取消高亮") : tUi("高亮显示")}</span>
                                    </button>
                                    {isVideo ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('videoDepth')}
                                            className={menuItemClass(isVideoDepthDialogOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                if (isVideoDepthDialogOpen) {
                                                    setIsVideoDepthDialogOpen(false);
                                                    return;
                                                }
                                                closeSiblingPanels();
                                                setIsVideoDepthDialogOpen(true);
                                            }}
                                        >
                                            <Aperture size={14} className="shrink-0" />
                                            <span>
                                                {isVideoDepthDialogOpen
                                                    ? tUi("关闭深度提取")
                                                    : tUi("深度提取")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            disabled={isImageDepthProcessing}
                                            style={toolOrderStyle('imageDepth')}
                                            className={menuItemClass(isImageDepthProcessing)}
                                            onClick={() => {
                                                if (isImageDepthProcessing) return;
                                                setIsToolsMenuOpen(false);
                                                setIsImageCutoutOpen(false);
                                                setIsJimengCutoutOpen(false);
                                                void handleImageDepth();
                                            }}
                                        >
                                            {isImageDepthProcessing ? (
                                                <Loader2 size={14} className="shrink-0 animate-spin" />
                                            ) : (
                                                <Aperture size={14} className="shrink-0" />
                                            )}
                                            <span>{isImageDepthProcessing ? tUi("深度提取中…") : tUi("深度提取")}</span>
                                        </button>
                                    ) : null}
                                    {isImage || isVideo ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('videoAspectCrop')}
                                            className={menuItemClass(isVideoAspectCropOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                if (isVideoAspectCropOpen) {
                                                    setIsVideoAspectCropOpen(false);
                                                    return;
                                                }
                                                setIsCropSelectMode(false);
                                                closeSiblingPanels();
                                                setIsVideoAspectCropOpen(true);
                                            }}
                                        >
                                            <Crop size={14} className="shrink-0" />
                                            <span>
                                                {isVideoAspectCropOpen
                                                    ? tUi("关闭画幅裁切")
                                                    : tUi("画幅裁切")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isVideo ? <button type="button" style={toolOrderStyle('jimengInterpolation')}
                                        className={menuItemClass(isJimengInterpolationOpen)} onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            const open = !isJimengInterpolationOpen;
                                            closeSiblingPanels();
                                            setIsJimengInterpolationOpen(open);
                                        }}><Film size={14} className="shrink-0" /><span>{isJimengInterpolationOpen ? tUi('关闭即梦 CLI 补帧') : tUi('即梦 CLI 补帧')}</span></button> : null}
                                    {isVideo ? <button type="button" style={toolOrderStyle('jimengRecreate')}
                                        className={menuItemClass(isJimengRecreateOpen)} onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            const open = !isJimengRecreateOpen;
                                            closeSiblingPanels();
                                            setIsJimengRecreateOpen(open);
                                        }}><Sparkles size={14} className="shrink-0" /><span>{isJimengRecreateOpen ? tUi('关闭即梦原片复刻') : tUi('即梦原片复刻')}</span></button> : null}
                                    {isVideo ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('videoTrim')}
                                            className={menuItemClass(isVideoTrimOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                if (isVideoTrimOpen) {
                                                    setIsVideoTrimOpen(false);
                                                    return;
                                                }
                                                closeSiblingPanels();
                                                setIsVideoTrimOpen(true);
                                            }}
                                        >
                                            <Timer size={14} className="shrink-0" />
                                            <span>
                                                {isVideoTrimOpen
                                                    ? tUi("关闭时长裁切")
                                                    : tUi("时长裁切")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isVideo ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('videoReverse')}
                                            className={menuItemClass(isVideoReverseOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                if (isVideoReverseOpen) {
                                                    setIsVideoReverseOpen(false);
                                                    return;
                                                }
                                                closeSiblingPanels();
                                                setIsVideoReverseOpen(true);
                                            }}
                                        >
                                            <Undo2 size={14} className="shrink-0" />
                                            <span>
                                                {isVideoReverseOpen
                                                    ? tUi("关闭时序倒置")
                                                    : tUi("时序倒置")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isVideo ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('videoExtractAudio')}
                                            className={menuItemClass(isVideoExtractAudioOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                if (isVideoExtractAudioOpen) {
                                                    setIsVideoExtractAudioOpen(false);
                                                    return;
                                                }
                                                closeSiblingPanels();
                                                setIsVideoExtractAudioOpen(true);
                                            }}
                                        >
                                            <AudioLines size={14} className="shrink-0" />
                                            <span>
                                                {isVideoExtractAudioOpen
                                                    ? tUi("关闭提取音频")
                                                    : tUi("提取音频")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isVideo ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('videoCompress')}
                                            className={menuItemClass(isVideoCompressOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                if (isVideoCompressOpen) {
                                                    setIsVideoCompressOpen(false);
                                                    return;
                                                }
                                                closeSiblingPanels();
                                                setIsVideoCompressOpen(true);
                                            }}
                                        >
                                            <Zap size={14} className="shrink-0" />
                                            <span>
                                                {isVideoCompressOpen
                                                    ? tUi("关闭视频压缩")
                                                    : tUi("视频压缩")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isVideo ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('videoToGif')}
                                            className={menuItemClass(isVideoToGifOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                if (isVideoToGifOpen) {
                                                    setIsVideoToGifOpen(false);
                                                    return;
                                                }
                                                closeSiblingPanels();
                                                setIsVideoToGifOpen(true);
                                            }}
                                        >
                                            <Images size={14} className="shrink-0" />
                                            <span>
                                                {isVideoToGifOpen
                                                    ? tUi("关闭动图导出")
                                                    : tUi("动图导出")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                    <button
                                        type="button"
                                        style={toolOrderStyle('eraser')}
                                        className={menuItemClass(isEraserToolOpen)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            const next = !isEraserToolOpen;
                                            setIsEraserToolOpen(next);
                                            if (next) {
                                                setIsMoveObjectPanelOpen(false);
                                                setIsAnnotationOpen(false);
                                                setEraseError(null);
                                                setEraserMaskBlob(null);
                                                setEraserSaveMeta({ ...DEFAULT_ERASER_SAVE_META });
                                            } else {
                                                setIsEraserPainting(false);
                                            }
                                        }}
                                    >
                                        <Eraser size={14} className="shrink-0" />
                                        <span>{isEraserToolOpen ? tUi("关闭橡皮擦") : tUi("橡皮擦")}</span>
                                    </button>
                                    ) : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('annotation')}
                                            className={menuItemClass(isAnnotationOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                const next = !isAnnotationOpen;
                                                setIsAnnotationOpen(next);
                                                if (next) {
                                                    setIsAnglePanelOpen(false);
                                                    setIsLightPanelOpen(false);
                                                    setIsMarkerMode(false);
                                                    setIsTextEditPanelOpen(false);
                                                    setIsMoveObjectPanelOpen(false);
                                                    setIsEraserToolOpen(false);
                                                    setIsColorAdjustPanelOpen(false);
                                                    setIsLutColorPanelOpen(false);
                                                    setIsPanoramaPanelOpen(false);
                                                    setIsGridSplitModalOpen(false);
                                                    setIsFreeSplitModalOpen(false);
                                                }
                                            }}
                                        >
                                            <Brush size={14} className="shrink-0" />
                                            <span>{isAnnotationOpen ? tUi("退出标注工具") : tUi("标注工具")}</span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                    <button
                                        type="button"
                                        style={toolOrderStyle('relight')}
                                        className={menuItemClass(isLightPanelOpen)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            setIsLightPanelOpen(!isLightPanelOpen);
                                            if (!isLightPanelOpen) {
                                                setIsAnglePanelOpen(false);
                                                setIsMoodAdjustPanelOpen(false);
                                                setIsMarkerMode(false);
                                                setIsTextEditPanelOpen(false);
                                                setIsMoveObjectPanelOpen(false);
                                                setIsEraserToolOpen(false);
                                                setIsAnnotationOpen(false);
                                            }
                                        }}
                                    >
                                        <Lightbulb size={14} className="shrink-0" />
                                        <span>{isLightPanelOpen ? tUi("关闭重打光") : tUi("重打光")}</span>
                                    </button>
                                    ) : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('portraitTexture')}
                                            className={menuItemClass(isPortraitTexturePanelOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                const next = !isPortraitTexturePanelOpen;
                                                setIsPortraitTexturePanelOpen(next);
                                                if (next) {
                                                    setIsAnglePanelOpen(false);
                                                    setIsLightPanelOpen(false);
                                                    setIsMoodAdjustPanelOpen(false);
                                                    setIsMarkerMode(false);
                                                    setIsTextEditPanelOpen(false);
                                                    setIsMoveObjectPanelOpen(false);
                                                    setIsEraserToolOpen(false);
                                                    setIsAnnotationOpen(false);
                                                    setIsColorAdjustPanelOpen(false);
                                                    setIsLutColorPanelOpen(false);
                                                    setIsPanoramaPanelOpen(false);
                                                    setIsGridSplitModalOpen(false);
                                                }
                                            }}
                                        >
                                            <ScanFace size={14} className="shrink-0" />
                                            <span>
                                                {isPortraitTexturePanelOpen
                                                    ? tUi("关闭人像质感调节")
                                                    : tUi("人像质感调节")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('faceRetouch')}
                                            className={menuItemClass(isFaceRetouchOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                const next = !isFaceRetouchOpen;
                                                setIsFaceRetouchOpen(next);
                                                if (next) {
                                                    setIsAnglePanelOpen(false);
                                                    setIsLightPanelOpen(false);
                                                    setIsPortraitTexturePanelOpen(false);
                                                    setIsMoodAdjustPanelOpen(false);
                                                    setIsMarkerMode(false);
                                                    setIsTextEditPanelOpen(false);
                                                    setIsMoveObjectPanelOpen(false);
                                                    setIsEraserToolOpen(false);
                                                    setIsAnnotationOpen(false);
                                                    setIsColorAdjustPanelOpen(false);
                                                    setIsLutColorPanelOpen(false);
                                                    setIsPanoramaPanelOpen(false);
                                                    setIsGridSplitModalOpen(false);
                                                }
                                            }}
                                        >
                                            <Sparkles size={14} className="shrink-0" />
                                            <span>{isFaceRetouchOpen ? tUi("关闭人像精修") : tUi("人像精修")}</span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('moodAdjust')}
                                            className={menuItemClass(isMoodAdjustPanelOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                const next = !isMoodAdjustPanelOpen;
                                                setIsMoodAdjustPanelOpen(next);
                                                if (next) {
                                                    setIsAnglePanelOpen(false);
                                                    setIsLightPanelOpen(false);
                                                    setIsMarkerMode(false);
                                                    setIsTextEditPanelOpen(false);
                                                    setIsMoveObjectPanelOpen(false);
                                                    setIsEraserToolOpen(false);
                                                    setIsAnnotationOpen(false);
                                                    setIsColorAdjustPanelOpen(false);
                                                    setIsLutColorPanelOpen(false);
                                                    setIsPanoramaPanelOpen(false);
                                                    setIsGridSplitModalOpen(false);
                                                }
                                            }}
                                        >
                                            <Smile size={14} className="shrink-0" />
                                            <span>
                                                {isMoodAdjustPanelOpen ? tUi("关闭情绪调节") : tUi("情绪调节")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                    <button
                                        type="button"
                                        style={toolOrderStyle('colorAdjust')}
                                        className={menuItemClass(isColorAdjustPanelOpen)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            setIsColorAdjustPanelOpen(!isColorAdjustPanelOpen);
                                            if (!isColorAdjustPanelOpen) {
                                                setIsAnglePanelOpen(false);
                                                setIsLightPanelOpen(false);
                                                setIsMoodAdjustPanelOpen(false);
                                                setIsMarkerMode(false);
                                                setIsTextEditPanelOpen(false);
                                                setIsMoveObjectPanelOpen(false);
                                                setIsEraserToolOpen(false);
                                                setIsLutColorPanelOpen(false);
                                                setIsPanoramaPanelOpen(false);
                                                setIsGridSplitModalOpen(false);
                                            } else {
                                                setColorAdjustPreviewParams(null);
                                            }
                                        }}
                                    >
                                        <SlidersHorizontal size={14} className="shrink-0" />
                                        <span>
                                            {isColorAdjustPanelOpen ? tUi("关闭调色编辑") : tUi("调色编辑")}
                                        </span>
                                    </button>
                                    ) : null}
                                    {(isImage || isVideo) ? (
                                    <button
                                        type="button"
                                        style={toolOrderStyle('lut')}
                                        className={menuItemClass(isLutColorPanelOpen)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            setIsLutColorPanelOpen(!isLutColorPanelOpen);
                                            if (!isLutColorPanelOpen) {
                                                setIsAnglePanelOpen(false);
                                                setIsLightPanelOpen(false);
                                                setIsMoodAdjustPanelOpen(false);
                                                setIsMarkerMode(false);
                                                setIsTextEditPanelOpen(false);
                                                setIsMoveObjectPanelOpen(false);
                                                setIsEraserToolOpen(false);
                                                setIsColorAdjustPanelOpen(false);
                                                setIsPanoramaPanelOpen(false);
                                                setIsGridSplitModalOpen(false);
                                                setColorAdjustPreviewParams(null);
                                                setIsVideoDepthDialogOpen(false);
                                                setIsVideoAspectCropOpen(false);
                                                setIsVideoTrimOpen(false);
                                                setIsVideoReverseOpen(false);
                                                setIsVideoExtractAudioOpen(false);
                                                setIsVideoCompressOpen(false);
                                                setIsVideoToGifOpen(false);
                                                setIsJimengInterpolationOpen(false);
                                                setIsJimengRecreateOpen(false);
                                            }
                                        }}
                                    >
                                        <Film size={14} className="shrink-0" />
                                        <span>
                                            {isLutColorPanelOpen ? tUi("关闭 LUT 调色") : tUi("LUT 调色")}
                                        </span>
                                    </button>
                                    ) : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('panorama')}
                                            className={menuItemClass(isPanoramaPanelOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                setIsPanoramaPanelOpen(!isPanoramaPanelOpen);
                                                if (!isPanoramaPanelOpen) {
                                                    setIsAnglePanelOpen(false);
                                                    setIsLightPanelOpen(false);
                                                    setIsMoodAdjustPanelOpen(false);
                                                    setIsMarkerMode(false);
                                                    setIsTextEditPanelOpen(false);
                                                    setIsMoveObjectPanelOpen(false);
                                                    setIsEraserToolOpen(false);
                                                    setIsColorAdjustPanelOpen(false);
                                                    setIsLutColorPanelOpen(false);
                                                    setColorAdjustPreviewParams(null);
                                                    setIsGridSplitModalOpen(false);
                                                }
                                            }}
                                        >
                                            <Globe2 size={14} className="shrink-0" />
                                            <span>
                                                {isPanoramaPanelOpen ? tUi("关闭 360 全景") : tUi("360 全景")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('gridSplit')}
                                            className={menuItemClass(isGridSplitModalOpen)}
                                            onClick={() => {
                                                if (isGridSplitModalOpen) {
                                                    setIsGridSplitModalOpen(false);
                                                    setGridSplitSourceUrl('');
                                                } else {
                                                    void handleOpenGridSplit();
                                                }
                                            }}
                                        >
                                            <Grid3X3 size={14} className="shrink-0" />
                                            <span>
                                                {isGridSplitModalOpen ? tUi("关闭宫格切分") : tUi("宫格切分")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('freeSplit')}
                                            className={menuItemClass(isFreeSplitModalOpen)}
                                            onClick={() => {
                                                if (isFreeSplitModalOpen) {
                                                    setIsFreeSplitModalOpen(false);
                                                    setFreeSplitSourceUrl('');
                                                } else {
                                                    void handleOpenFreeSplit();
                                                }
                                            }}
                                        >
                                            <Scissors size={14} className="shrink-0" />
                                            <span>
                                                {isFreeSplitModalOpen ? tUi("关闭自由裁切") : tUi("自由裁切")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                        <div style={toolOrderStyle('layerSplit')}>
                                        <LayerSplitMenuItem
                                            isDark={isDark}
                                            active={isLayerSplitOpen}
                                            processing={isLayerSplitProcessing}
                                            menuItemClass={menuItemClass}
                                            onCustom={() => {
                                                setIsToolsMenuOpen(false);
                                                if (isLayerSplitOpen) onLayerSplitExit();
                                                else onLayerSplitCustom();
                                            }}
                                        />
                                        </div>
                                    ) : null}
                                    {showExpandTool ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('expand')}
                                            className={menuItemClass(expandModalOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                handleOpenExpand();
                                            }}
                                        >
                                            <LayoutGrid size={14} className="shrink-0" />
                                            <span>{tUi("智能扩图")}</span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('imageCutout')}
                                            className={menuItemClass(isImageCutoutOpen)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                if (isImageCutoutOpen) {
                                                    setIsImageCutoutOpen(false);
                                                    return;
                                                }
                                                closeSiblingPanels();
                                                setIsImageCutoutOpen(true);
                                            }}
                                        >
                                            <ImageMinus size={14} className="shrink-0" />
                                            <span>{isImageCutoutOpen ? tUi("关闭智能抠图") : tUi("智能抠图")}</span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            disabled={isLocalMattingProcessing}
                                            style={toolOrderStyle('localMatting')}
                                            className={menuItemClass(isLocalMattingProcessing)}
                                            onClick={() => {
                                                if (isLocalMattingProcessing) return;
                                                setIsToolsMenuOpen(false);
                                                closeSiblingPanels();
                                                void handleLocalMatting();
                                            }}
                                        >
                                            <ImageMinus size={14} className="shrink-0" />
                                            <span>{tUi("Apple 抠图")}</span>
                                        </button>
                                    ) : null}
                                    {isImage ? <button type="button" style={toolOrderStyle('jimengCutout')} className={menuItemClass(isJimengCutoutOpen)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            const open = !isJimengCutoutOpen;
                                            closeSiblingPanels();
                                            setIsJimengCutoutOpen(open);
                                        }}><ImageMinus size={14} className="shrink-0" /><span>即梦抠图</span></button> : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            disabled={isXianyiRembgProcessing}
                                            style={toolOrderStyle('xianyiRembg')}
                                            className={menuItemClass(isXianyiRembgProcessing)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                void handleRemoveBackgroundXianyi();
                                            }}
                                        >
                                            {isXianyiRembgProcessing ? (
                                                <Loader2
                                                    size={14}
                                                    className="shrink-0 animate-spin"
                                                />
                                            ) : (
                                                <ImageMinus size={14} className="shrink-0" />
                                            )}
                                            <span>
                                                {isXianyiRembgProcessing
                                                    ? tUi("智能抠图中…")
                                                    : tUi("智能抠图（鲜艺）")}
                                            </span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                    <button
                                        type="button"
                                        style={toolOrderStyle('textEdit')}
                                        className={menuItemClass(isTextEditPanelOpen)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            if (isTextEditPanelOpen) {
                                                clearTextEditSaved();
                                            } else {
                                                setIsAnglePanelOpen(false);
                                                setIsLightPanelOpen(false);
                                                setIsMarkerMode(false);
                                                setIsMoveObjectPanelOpen(false);
                                                setIsEraserToolOpen(false);
                                                setIsTextEditPanelOpen(true);
                                            }
                                        }}
                                    >
                                        <Edit3 size={14} className="shrink-0" />
                                        <span className="flex items-center gap-1.5">
                                            {isTextEditPanelOpen ? tUi("关闭文字编辑") : tUi("文字编辑")}
                                            {node.settings?.textEditData ? (
                                                <span
                                                    className={`h-1.5 w-1.5 rounded-full ${
                                                        isDark ? 'bg-orange-400' : 'bg-orange-500'
                                                    }`}
                                                    aria-hidden
                                                />
                                            ) : null}
                                        </span>
                                    </button>
                                    ) : null}
                                    {isImage ? (
                                    <button
                                        type="button"
                                        style={toolOrderStyle('moveObject')}
                                        className={menuItemClass(isMoveObjectPanelOpen)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            setIsMoveObjectPanelOpen(!isMoveObjectPanelOpen);
                                        }}
                                    >
                                        <Move size={14} className="shrink-0" />
                                        <span className="flex items-center gap-1.5">
                                            {isMoveObjectPanelOpen ? tUi("关闭移动对象") : tUi("移动对象")}
                                            {node.settings?.moveObjectData ? (
                                                <span
                                                    className={`h-1.5 w-1.5 rounded-full ${
                                                        isDark ? 'bg-violet-400' : 'bg-violet-600'
                                                    }`}
                                                    aria-hidden
                                                />
                                            ) : null}
                                        </span>
                                    </button>
                                    ) : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('imageInfoJson')}
                                            className={menuItemClass(false)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                ensureImageInfoJsonLinked();
                                            }}
                                        >
                                            <Braces size={14} className="shrink-0" />
                                            <span>{tUi("转成 JSON")}</span>
                                        </button>
                                    ) : null}
                                    {isImage ? (
                                        <div style={toolOrderStyle('quickSplit')}>
                                        <QuickGridSplitMenuItem
                                            isDark={isDark}
                                            onRequestClose={() => setIsToolsMenuOpen(false)}
                                            onSplit={handleQuickGridSplit}
                                        />
                                        </div>
                                    ) : null}
                                    {isImage ? (
                                        <button
                                            type="button"
                                            style={toolOrderStyle('rembg')}
                                            className={menuItemClass(false)}
                                            onClick={() => {
                                                setIsToolsMenuOpen(false);
                                                ensureRembgLinked();
                                            }}
                                        >
                                            <ImageMinus size={14} className="shrink-0" />
                                            <span>{tUi("去除背景")}</span>
                                        </button>
                                    ) : null}
                                    <button
                                        type="button"
                                        style={{ order: 1000 }}
                                        className={menuItemClass(orderModalOpen)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            setOrderModalOpen(true);
                                        }}
                                    >
                                        <ListOrdered size={14} className="shrink-0" />
                                        <span>{tUi("排列顺序")}</span>
                                    </button>
                                </FloatingPortalMenu>
                            </div>
                            {(isImage || isVideo) &&
                                setNodes &&
                                setConnections &&
                                generateIdProp && (
                                    <div className={isVideo ? 'order-1' : undefined}>
                                    <button
                                        type="button"
                                        className={btnClass()}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsVideoFrameExtractOpen(false);
                                            setIsToolsMenuOpen(false);
                                            ensureHdUpscaleLinked(isVideo ? 'video' : 'image');
                                        }}
                                        data-tip={tUi("高清放大")}
                                    >
                                        <span className="text-xs font-semibold">HD</span>
                                    </button>
                                    </div>
                                )}
                            </div>
                            </div>
                            <div
                                data-toolbar-divider=""
                                className={canvasFloatToolbarDividerClass(isDark)}
                            />
                            <div data-toolbar-island="asset" className="flex items-center">
                            {isPinnableNode(node) && (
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
                                    setIsVideoFrameExtractOpen(false);
                                    handleChangeImage();
                                }}
                                data-tip={tUi("替换")}
                            >
                                <ImagePlus size={16} />
                            </button>
                            {(isImage || isVideo) && (displayContent || videoPlaybackSrc) && (
                                <>
                                    <button
                                        type="button"
                                        className={btnClass()}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsToolsMenuOpen(false);
                                            setIsVideoFrameExtractOpen(false);
                                            void handleInputImageDownload(e);
                                        }}
                                        data-tip={tUi("下载")}
                                    >
                                        <Download size={16} />
                                    </button>
                                    <button
                                        type="button"
                                        data-input-image-open-lightbox
                                        className={btnClass()}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsToolsMenuOpen(false);
                                            setIsVideoFrameExtractOpen(false);
                                            void handleDoubleClick(e);
                                        }}
                                        data-tip={tUi("全屏")}
                                    >
                                        <Expand size={16} />
                                    </button>
                                </>
                            )}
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
