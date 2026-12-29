import React, { useRef, useState } from 'react';
import {
    Download,
    Expand,
    Highlighter,
    ImageMinus,
    ImagePlus,
    MoreHorizontal,
    PenLine,
    Scissors,
    Wand2,
} from 'lucide-react';
import { FloatingPortalMenu } from '../../UI/FloatingPortalMenu';
import { asElementRef } from '../../../utils/asElementRef';
import { canvasFloatToolbarBtnClass, canvasFloatToolbarClass, canvasFloatToolbarDividerClass } from '../../../utils/selectionFrameStyles';
import { useApplyCanvasLockedUiScale } from '../../../hooks/useApplyCanvasLockedUiScale';
import { AngleAdjustIcon } from '../multiAngle/AngleAdjustIcon';
import { CanvasPinTrigger } from '../../Canvas/pin/CanvasPinTrigger';
import { isPinnableNode, parseColorPins } from '../../../utils/canvasColorPins';
import type { CanvasNode } from '../../../types';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


/** 与上传节点 InputImageTopToolbar 一致：底边距节点顶边固定世界坐标间距 */
const IMAGE_RESULT_TOP_TOOLBAR_GAP_PX = 52;

export function ImageResultTopToolbar({
    node,
    isSelected,
    isDark,
    canvasZoomMediaOpacity,
    isAnglePanelOpen,
    onToggleAngle,
    isCropSelectMode,
    onToggleCrop,
    onEditImage,
    onHdUpscale,
    onReplace,
    onDownload,
    onFullscreen,
    onSmartEdit,
    onRembg,
    isHighlighted,
    onToggleHighlight,
}: {
    node: CanvasNode;
    isSelected: boolean;
    isDark: boolean;
    canvasZoomMediaOpacity: number;
    isAnglePanelOpen: boolean;
    onToggleAngle: () => void;
    isCropSelectMode: boolean;
    onToggleCrop: () => void;
    onEditImage: () => void;
    onHdUpscale: () => void;
    onReplace: () => void;
    onDownload: (e: React.MouseEvent) => void;
    onFullscreen: (e: React.MouseEvent) => void;
    onSmartEdit: () => void;
    onRembg: () => void;
    isHighlighted: boolean;
    onToggleHighlight: () => void;
}) {
    useUiLanguage();
    const zoomCompRef = useRef<HTMLDivElement | null>(null);
    const toolsMenuRef = useRef<HTMLButtonElement | null>(null);
    const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
    useApplyCanvasLockedUiScale(zoomCompRef, '50% 100%', true);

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

    const toolsActive = isToolsMenuOpen || isHighlighted;

    return (
        <div
            className="absolute left-1/2 bottom-full z-[120] -translate-x-1/2 transition-opacity duration-200 ease-out"
            data-image-result-toolbar=""
            data-input-image-toolbar=""
            onDoubleClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
            style={{
                marginBottom: `${IMAGE_RESULT_TOP_TOOLBAR_GAP_PX}px`,
                opacity: canvasZoomMediaOpacity,
                pointerEvents: isSelected ? 'auto' : 'none',
            }}
        >
            <div ref={zoomCompRef} style={{ transition: 'none', willChange: 'transform' }}>
                <div
                    className={`transition-all duration-150 ${
                        isSelected
                            ? 'opacity-100 translate-y-0 scale-100'
                            : 'opacity-0 -translate-y-1 scale-[0.98] pointer-events-none'
                    }`}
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
                            <button
                                type="button"
                                className={btnClass(isAnglePanelOpen)}
                                data-toolbar-active={isAnglePanelOpen ? 'true' : 'false'}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setIsToolsMenuOpen(false);
                                    onToggleAngle();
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
                                    onToggleCrop();
                                }}
                                data-tip={isCropSelectMode ? tUi("退出框选") : tUi("框选裁剪区域")}
                            >
                                <Scissors size={16} />
                            </button>
                            <button
                                type="button"
                                className={btnClass()}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setIsToolsMenuOpen(false);
                                    onEditImage();
                                }}
                                data-tip={tUi("改图")}
                            >
                                <Wand2 size={16} />
                            </button>
                            <div className="relative flex items-center">
                                <button
                                    ref={asElementRef(toolsMenuRef)}
                                    type="button"
                                    className={`relative ${btnClass(toolsActive, toolsActive ? '!text-white' : '')}`}
                                    data-toolbar-active={toolsActive ? 'true' : 'false'}
                                    onClick={(e) => {
                                        e.stopPropagation();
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
                                    dataPortalAttr="data-image-result-tools-menu"
                                    minWidth={136}
                                    className="inline-flex w-max flex-col py-1.5"
                                    zIndex={10200}
                                >
                                    <button
                                        type="button"
                                        className={menuItemClass(false)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            onSmartEdit();
                                        }}
                                    >
                                        <PenLine size={14} className="shrink-0" />
                                        <span>{tUi("智能改图")}</span>
                                    </button>
                                    <button
                                        type="button"
                                        className={menuItemClass(false)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            onRembg();
                                        }}
                                    >
                                        <ImageMinus size={14} className="shrink-0" />
                                        <span>{tUi("去除背景")}</span>
                                    </button>
                                    <button
                                        type="button"
                                        className={menuItemClass(isHighlighted)}
                                        onClick={() => {
                                            setIsToolsMenuOpen(false);
                                            onToggleHighlight();
                                        }}
                                    >
                                        <Highlighter size={14} className="shrink-0" />
                                        <span>{isHighlighted ? tUi("取消高亮") : tUi("高亮显示")}</span>
                                    </button>
                                </FloatingPortalMenu>
                            </div>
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
                            <div data-toolbar-divider="" className={canvasFloatToolbarDividerClass(isDark)} />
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
                                    onReplace();
                                }}
                                data-tip={tUi("替换")}
                            >
                                <ImagePlus size={16} />
                            </button>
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
                                className={btnClass()}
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
        </div>
    );
}
