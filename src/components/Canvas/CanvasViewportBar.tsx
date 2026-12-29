/**
 * 左下角视口条 — 素材库 / 画布色 / 主题 / 导航 / 连接线 / 锁定 / 缩放
 * 极简浮层：无胶囊背景，图标悬停变色
 */

import React, { useRef } from 'react';
import { Sun, Moon, Lock, Unlock, FolderOpen, Map } from 'lucide-react';
import type { Theme } from '../../types';
import { ZoomControl } from '../UI/ZoomControl';
import { CanvasBackgroundColorPicker } from '../UI/CanvasBackgroundColorPicker';
import { toolbarTip, toolbarTipParenOnly } from '../../utils/toolbarTip';
import { CANVAS_CONFIG } from '../../config/canvas';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 两圆角方块 + 正交折线，对应「隐藏/显示连接线」开关 */
function ConnectionLinesIcon({ size = 16, className }: { size?: number; className?: string }) {
    useUiLanguage();
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className={`block shrink-0 ${className ?? ''}`}
            aria-hidden
        >
            <rect x="3.25" y="3.25" width="7.5" height="7.5" rx="1.6" stroke="currentColor" strokeWidth="1.75" />
            <rect x="13.25" y="13.25" width="7.5" height="7.5" rx="1.6" stroke="currentColor" strokeWidth="1.75" />
            <path
                d="M7 10.75V17h6.25"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
}

interface CanvasViewportBarProps {
    isDark: boolean;
    theme: Theme;
    leftOffsetPx?: number;
    zoom: number;
    onZoomChange: (zoom: number) => void;
    isZoomLocked: boolean;
    onZoomLockChange: (locked: boolean) => void;
    onThemeToggle: () => void;
    canvasBackgroundColor: string;
    canvasBackgroundDefaultHex?: string;
    onCanvasBackgroundColorChange: (hex: string) => void;
    materialLibraryOpen?: boolean;
    onToggleMaterialLibrary?: (e?: React.MouseEvent) => void;
    hideConnections?: boolean;
    onToggleConnections?: () => void;
    showCanvasMinimap?: boolean;
    onToggleCanvasMinimap?: () => void;
    /** 嵌入左下坞时由外层负责 fixed / left，本组件仅渲染内容 */
    embedded?: boolean;
}

/** 视口条单行槽位：固定 16×16，flex 居中，消除图标/色圆/文字基线偏差 */
const VIEWPORT_SLOT =
    'flex items-center justify-center w-4 h-4 shrink-0 p-0 m-0 leading-none [line-height:0]';

export const CanvasViewportBar: React.FC<CanvasViewportBarProps> = ({
    isDark,
    theme,
    leftOffsetPx = 16,
    zoom,
    onZoomChange,
    isZoomLocked,
    onZoomLockChange,
    onThemeToggle,
    canvasBackgroundColor,
    canvasBackgroundDefaultHex,
    onCanvasBackgroundColorChange,
    materialLibraryOpen = false,
    onToggleMaterialLibrary,
    hideConnections = false,
    onToggleConnections,
    showCanvasMinimap = false,
    onToggleCanvasMinimap,
    embedded = false,
}) => {
    useUiLanguage();
    const barRef = useRef<HTMLDivElement>(null);

    const iconColor = isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-800';
    const iconBtnBase = `${VIEWPORT_SLOT} border-0 bg-transparent cursor-pointer transition-colors duration-200 ${iconColor}`;

    const barInner = (
            <div
                ref={barRef}
                className="grid grid-flow-col auto-cols-max items-center gap-x-2 h-4 leading-none"
            >
                {onToggleMaterialLibrary && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onToggleMaterialLibrary(e);
                        }}
                        className={`${VIEWPORT_SLOT} border-0 bg-transparent cursor-pointer transition-colors duration-200 ${
                            materialLibraryOpen
                                ? isDark
                                    ? 'text-blue-400'
                                    : 'text-blue-600'
                                : iconColor
                        }`}
                        data-tip={tUi("素材库")}
                        data-toolbar-active={materialLibraryOpen ? 'true' : 'false'}
                        aria-pressed={materialLibraryOpen}
                        aria-label={tUi("素材库")}
                    >
                        <FolderOpen size={16} strokeWidth={1.75} className="block shrink-0" />
                    </button>
                )}

                <CanvasBackgroundColorPicker
                    isDark={isDark}
                    theme={theme}
                    canvasBackgroundColor={canvasBackgroundColor}
                    canvasBackgroundDefaultHex={canvasBackgroundDefaultHex}
                    onCanvasBackgroundColorChange={onCanvasBackgroundColorChange}
                    placement="above"
                    dataTip={toolbarTip('画布背景色（圆点网格不变，仅底层颜色；按当前明暗主题分别记忆）')}
                />

                <button
                    type="button"
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onThemeToggle();
                    }}
                    className={iconBtnBase}
                    data-tip={tUi("切换明暗主题")}
                >
                    {theme === 'dark' ? (
                        <Sun size={16} strokeWidth={1.75} className="block shrink-0 text-amber-400" />
                    ) : (
                        <Moon size={16} strokeWidth={1.75} className="block shrink-0 text-blue-500" />
                    )}
                </button>

                {onToggleCanvasMinimap && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onToggleCanvasMinimap();
                        }}
                        className={`${VIEWPORT_SLOT} border-0 bg-transparent cursor-pointer transition-colors duration-200 ${
                            showCanvasMinimap
                                ? isDark
                                    ? 'text-blue-400'
                                    : 'text-blue-600'
                                : iconColor
                        }`}
                        data-tip={showCanvasMinimap ? tUi("收起画布导航") : tUi("展开画布导航")}
                        data-toolbar-active={showCanvasMinimap ? 'true' : 'false'}
                        aria-label={showCanvasMinimap ? tUi("收起画布导航") : tUi("展开画布导航")}
                        aria-pressed={showCanvasMinimap}
                    >
                        <Map size={16} strokeWidth={1.75} className="block shrink-0" />
                    </button>
                )}

                {onToggleConnections && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onToggleConnections();
                        }}
                        className={`${VIEWPORT_SLOT} border-0 bg-transparent cursor-pointer transition-colors duration-200 ${
                            hideConnections
                                ? isDark
                                    ? 'text-amber-400'
                                    : 'text-amber-500'
                                : iconColor
                        }`}
                        data-tip={hideConnections ? tUi("显示连接线") : tUi("隐藏连接线")}
                        data-toolbar-active={hideConnections ? 'true' : 'false'}
                        aria-pressed={hideConnections}
                    >
                        <ConnectionLinesIcon
                            size={16}
                            className={hideConnections ? (isDark ? 'text-amber-400' : 'text-amber-500') : undefined}
                        />
                    </button>
                )}

                <button
                    type="button"
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onZoomLockChange(!isZoomLocked);
                    }}
                    className={`${iconBtnBase} ${isZoomLocked ? (isDark ? 'text-blue-400' : 'text-blue-600') : ''}`}
                    data-tip={
                        isZoomLocked
                            ? tUi("解锁缩放")
                            : toolbarTipParenOnly('锁定缩放（锁定后滚轮上下浏览画布）')
                    }
                >
                    {isZoomLocked ? (
                        <Lock size={16} strokeWidth={1.75} className="block shrink-0" />
                    ) : (
                        <Unlock size={16} strokeWidth={1.75} className="block shrink-0" />
                    )}
                </button>

                <div
                    className={`w-px h-3 shrink-0 ${isDark ? 'bg-zinc-600' : 'bg-zinc-300'}`}
                    aria-hidden
                />

                <ZoomControl
                    zoom={zoom}
                    onZoomChange={onZoomChange}
                    isDark={isDark}
                    minZoom={CANVAS_CONFIG.MIN_ZOOM}
                    maxZoom={CANVAS_CONFIG.MAX_ZOOM}
                    expandPlacement="above-self"
                    minimal
                    expandAnchorRef={barRef}
                    repositionKey={leftOffsetPx}
                    showLock={false}
                    useFastTooltip
                />
            </div>
    );

    if (embedded) {
        return (
            <div
                className={`pointer-events-auto canvas-viewport-bar-fast-tooltip ${
                    isDark ? 'canvas-viewport-bar-fast-tooltip--dark' : 'canvas-viewport-bar-fast-tooltip--light'
                }`}
                data-canvas-viewport-bar="true"
            >
                {barInner}
            </div>
        );
    }

    return (
        <div
            className={`fixed bottom-4 z-[120] pointer-events-auto canvas-viewport-bar-fast-tooltip ${
                isDark ? 'canvas-viewport-bar-fast-tooltip--dark' : 'canvas-viewport-bar-fast-tooltip--light'
            }`}
            style={{ left: leftOffsetPx }}
            data-canvas-viewport-bar="true"
        >
            {barInner}
        </div>
    );
};
