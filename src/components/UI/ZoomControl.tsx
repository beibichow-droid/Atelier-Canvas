/**
 * 缩放控制组件
 * 平时显示简洁样式，双击弹出完整控制面板
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ZoomIn, ZoomOut, X, Lock, Unlock } from 'lucide-react';
import { CANVAS_CONFIG } from '../../config/canvas';

interface ZoomControlProps {
    zoom: number;
    onZoomChange: (zoom: number) => void;
    isDark?: boolean;
    minZoom?: number;
    maxZoom?: number;
    isZoomLocked?: boolean;
    onZoomLockChange?: (locked: boolean) => void;
    useFastTooltip?: boolean;
    /** 极简百分比文字样式（无 hover 底色） */
    minimal?: boolean;
    /** 展开面板相对锚点位置 */
    expandPlacement?: 'default' | 'above-self';
    /** 展开面板锚点（视口条整行容器） */
    expandAnchorRef?: React.RefObject<HTMLElement | null>;
    /** 侧栏开合等变化时触发重算面板位置 */
    repositionKey?: number | string;
    /** 是否显示锁定按钮（视口条锁定独立显示时为 false） */
    showLock?: boolean;
}

export const ZoomControl: React.FC<ZoomControlProps> = ({
    zoom,
    onZoomChange,
    isDark = true,
    minZoom = CANVAS_CONFIG.MIN_ZOOM,
    maxZoom = CANVAS_CONFIG.MAX_ZOOM,
    isZoomLocked = false,
    onZoomLockChange,
    useFastTooltip = false,
    minimal = false,
    expandPlacement = 'default',
    expandAnchorRef,
    repositionKey,
    showLock = true,
}) => {
    const tipProps = (tip: string) => (useFastTooltip ? { 'data-tip': tip } : { title: tip });
    const [isExpanded, setIsExpanded] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [inputValue, setInputValue] = useState(Math.round(zoom * 100).toString());
    const [isDragging, setIsDragging] = useState(false);
    const [expandedPanelStyle, setExpandedPanelStyle] = useState<React.CSSProperties>({});
    const sliderRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const expandedPanelRef = useRef<HTMLDivElement>(null);

    const useFixedExpandPanel = expandPlacement === 'above-self' && !!expandAnchorRef;

    const zoomToSlider = (z: number) => {
        return ((Math.log(z) - Math.log(minZoom)) / (Math.log(maxZoom) - Math.log(minZoom))) * 100;
    };

    const sliderToZoom = useCallback(
        (position: number) => {
            const ratio = position / 100;
            return Math.exp(Math.log(minZoom) + ratio * (Math.log(maxZoom) - Math.log(minZoom)));
        },
        [minZoom, maxZoom],
    );

    const sliderPosition = zoomToSlider(zoom);

    const updateExpandedPanelPosition = useCallback(() => {
        if (!useFixedExpandPanel) return;
        const anchor = expandAnchorRef?.current ?? containerRef.current;
        if (!anchor) return;
        const rect = anchor.getBoundingClientRect();
        setExpandedPanelStyle({
            position: 'fixed',
            left: Math.max(8, rect.left),
            bottom: window.innerHeight - rect.top + 8,
            minWidth: 220,
            zIndex: 210,
        });
    }, [useFixedExpandPanel, expandAnchorRef]);

    useEffect(() => {
        if (!isExpanded || !useFixedExpandPanel) return;
        updateExpandedPanelPosition();
        window.addEventListener('resize', updateExpandedPanelPosition);
        return () => window.removeEventListener('resize', updateExpandedPanelPosition);
    }, [isExpanded, useFixedExpandPanel, updateExpandedPanelPosition, repositionKey]);

    useEffect(() => {
        if (!isExpanded) return;

        const handleClickOutside = (e: MouseEvent) => {
            const target = e.target as Node;
            if (containerRef.current?.contains(target)) return;
            if (expandedPanelRef.current?.contains(target)) return;
            setIsExpanded(false);
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isExpanded]);

    useEffect(() => {
        if (!isDragging) return;

        const handleMouseMove = (e: MouseEvent) => {
            if (!sliderRef.current) return;

            const rect = sliderRef.current.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const percentage = Math.max(0, Math.min(100, (x / rect.width) * 100));
            const newZoom = sliderToZoom(percentage);

            onZoomChange(Math.round(newZoom * 100) / 100);
        };

        const handleMouseUp = () => {
            setIsDragging(false);
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);

        return () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isDragging, onZoomChange, sliderToZoom]);

    const handleSliderChange = (e: React.MouseEvent) => {
        if (!sliderRef.current) return;

        const rect = sliderRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const percentage = Math.max(0, Math.min(100, (x / rect.width) * 100));
        const newZoom = sliderToZoom(percentage);

        onZoomChange(Math.round(newZoom * 100) / 100);
    };

    const expandedPanelClassName = `flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border shadow-lg transition-all ${
        isDark ? 'bg-zinc-900/95 border-zinc-700 text-zinc-300' : 'bg-white/95 border-zinc-200 text-zinc-700'
    }`;

    const expandedPanel = (
        <div
            ref={expandedPanelRef}
            className={expandedPanelClassName}
            style={
                useFixedExpandPanel
                    ? expandedPanelStyle
                    : { minWidth: '220px', top: '60px', right: '16px', position: 'fixed', zIndex: 50 }
            }
        >
            <button
                onClick={() => {
                    const newZoom = Math.max(minZoom, zoom / 1.2);
                    onZoomChange(Math.round(newZoom * 100) / 100);
                }}
                className={`p-0.5 rounded transition-colors flex-shrink-0 ${
                    isDark
                        ? 'hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                        : 'hover:bg-zinc-200 text-zinc-500 hover:text-zinc-800'
                }`}
                {...tipProps('缩小')}
            >
                <ZoomOut size={14} />
            </button>

            <div
                ref={sliderRef}
                className={`flex-1 h-1 rounded-full cursor-pointer relative group ${
                    isDark ? 'bg-zinc-700' : 'bg-zinc-300'
                }`}
                onMouseDown={(e) => {
                    setIsDragging(true);
                    handleSliderChange(e);
                }}
                style={{ minWidth: '60px' }}
            >
                <div
                    className={`h-full rounded-full transition-all ${isDark ? 'bg-blue-600' : 'bg-blue-500'}`}
                    style={{ width: `${sliderPosition}%` }}
                />
                <div
                    className={`absolute top-1/2 -translate-y-1/2 w-2 h-2 rounded-full transition-all ${
                        isDark ? 'bg-blue-500 group-hover:bg-blue-400' : 'bg-blue-400 group-hover:bg-blue-500'
                    }`}
                    style={{ left: `${sliderPosition}%`, transform: 'translate(-50%, -50%)' }}
                />
            </div>

            <div
                className={`w-10 text-center text-xs font-medium cursor-pointer rounded px-1.5 py-0.5 transition-colors flex-shrink-0 ${
                    isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-200 text-zinc-700'
                }`}
                onDoubleClick={() => {
                    setIsEditing(true);
                    setInputValue(Math.round(zoom * 100).toString());
                    setTimeout(() => {
                        inputRef.current?.select();
                    }, 0);
                }}
                {...tipProps('双击输入自定义缩放比例')}
            >
                {isEditing ? (
                    <input
                        ref={inputRef}
                        type="number"
                        value={inputValue}
                        onChange={(e) => setInputValue(e.target.value)}
                        onBlur={() => {
                            const value = parseInt(inputValue, 10);
                            if (!isNaN(value) && value >= minZoom * 100 && value <= maxZoom * 100) {
                                onZoomChange(value / 100);
                            }
                            setIsEditing(false);
                        }}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                const value = parseInt(inputValue, 10);
                                if (!isNaN(value) && value >= minZoom * 100 && value <= maxZoom * 100) {
                                    onZoomChange(value / 100);
                                }
                                setIsEditing(false);
                            } else if (e.key === 'Escape') {
                                setIsEditing(false);
                            }
                        }}
                        min={Math.round(minZoom * 100)}
                        max={Math.round(maxZoom * 100)}
                        className={`w-full text-center text-xs font-medium rounded px-0.5 py-0.5 ${
                            isDark
                                ? 'bg-zinc-800 border border-blue-500 text-white'
                                : 'bg-white border border-blue-400 text-black'
                        }`}
                    />
                ) : (
                    `${Math.round(zoom * 100)}%`
                )}
            </div>

            <button
                onClick={() => {
                    const newZoom = Math.min(maxZoom, zoom * 1.2);
                    onZoomChange(Math.round(newZoom * 100) / 100);
                }}
                className={`p-0.5 rounded transition-colors flex-shrink-0 ${
                    isDark
                        ? 'hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                        : 'hover:bg-zinc-200 text-zinc-500 hover:text-zinc-800'
                }`}
                {...tipProps('放大')}
            >
                <ZoomIn size={14} />
            </button>

            <button
                onClick={() => setIsExpanded(false)}
                className={`p-0.5 rounded transition-colors flex-shrink-0 ${
                    isDark
                        ? 'hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                        : 'hover:bg-zinc-200 text-zinc-500 hover:text-zinc-800'
                }`}
                {...tipProps('关闭')}
            >
                <X size={14} />
            </button>
        </div>
    );

    const percentClassName = minimal
        ? `inline-flex items-center justify-center h-4 px-0 m-0 p-0 border-0 bg-transparent text-xs font-medium tabular-nums leading-none cursor-pointer transition-colors duration-200 shrink-0 ${
              isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-800'
          }`
        : `text-xs font-medium cursor-pointer rounded px-2 py-0.5 transition-colors ${
              isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-200 text-zinc-700'
          }`;

    return (
        <div ref={containerRef} className={`relative flex items-center justify-center h-4 ${minimal ? '' : 'gap-1'}`}>
            {showLock && onZoomLockChange && (
                <button
                    onClick={() => {
                        onZoomLockChange(!isZoomLocked);
                    }}
                    className={`p-0.5 rounded transition-colors ${
                        isZoomLocked
                            ? isDark
                                ? 'bg-blue-600/20 text-blue-400 hover:bg-blue-600/30'
                                : 'bg-blue-100 text-blue-600 hover:bg-blue-200'
                            : isDark
                              ? 'hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                              : 'hover:bg-zinc-200 text-zinc-500 hover:text-zinc-800'
                    }`}
                    {...tipProps(
                        isZoomLocked ? '解锁缩放' : '锁定缩放（锁定后滚轮上下浏览画布）',
                    )}
                >
                    {isZoomLocked ? <Lock size={13} /> : <Unlock size={13} />}
                </button>
            )}

            {!isExpanded ? (
                <div
                    className={percentClassName}
                    onDoubleClick={() => {
                        setIsExpanded(true);
                        if (useFixedExpandPanel) {
                            requestAnimationFrame(updateExpandedPanelPosition);
                        }
                    }}
                    {...tipProps('双击打开缩放控制面板')}
                >
                    {Math.round(zoom * 100)}%
                </div>
            ) : useFixedExpandPanel ? (
                createPortal(expandedPanel, document.body)
            ) : (
                expandedPanel
            )}
        </div>
    );
};
