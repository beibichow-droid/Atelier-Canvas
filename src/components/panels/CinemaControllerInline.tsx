/**
 * CinemaControllerInline - 可拖拽可缩放的浮动窗口版专业摄像机配置面板
 */

import React, { memo, useState, useRef, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Camera, Aperture, Focus, GripHorizontal } from 'lucide-react';
import { CAMERAS, LENSES, FOCAL_LENGTHS, APERTURES, buildCinemaPrompt } from './CinemaController';
import type { CinemaConfig } from './CinemaController';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CinemaControllerInlineProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    cinemaConfig: CinemaConfig;
    onConfigChange: (config: CinemaConfig) => void;
    nodeWidth: number;
}

const CinemaControllerInlineComponent: React.FC<CinemaControllerInlineProps> = ({
    isOpen,
    onClose,
    isDark,
    cinemaConfig,
    onConfigChange,
    nodeWidth
}) => {
    useUiLanguage();
    // 窗口位置和大小状态
    const [position, setPosition] = useState({ x: window.innerWidth / 2 - 200, y: 100 });
    const [size, setSize] = useState({ width: 400, height: 520 });
    const [isDragging, setIsDragging] = useState(false);
    const [isResizing, setIsResizing] = useState(false);
    const dragStartRef = useRef({ x: 0, y: 0, posX: 0, posY: 0 });
    const resizeStartRef = useRef({ x: 0, y: 0, width: 0, height: 0 });

    // 拖拽处理
    const handleDragStart = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        setIsDragging(true);
        dragStartRef.current = {
            x: e.clientX,
            y: e.clientY,
            posX: position.x,
            posY: position.y
        };
    }, [position]);

    const handleDragMove = useCallback((e: MouseEvent) => {
        if (!isDragging) return;
        const dx = e.clientX - dragStartRef.current.x;
        const dy = e.clientY - dragStartRef.current.y;
        setPosition({
            x: dragStartRef.current.posX + dx,
            y: dragStartRef.current.posY + dy
        });
    }, [isDragging]);

    const handleDragEnd = useCallback(() => {
        setIsDragging(false);
    }, []);

    // 缩放处理
    const handleResizeStart = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsResizing(true);
        resizeStartRef.current = {
            x: e.clientX,
            y: e.clientY,
            width: size.width,
            height: size.height
        };
    }, [size]);

    const handleResizeMove = useCallback((e: MouseEvent) => {
        if (!isResizing) return;
        const dx = e.clientX - resizeStartRef.current.x;
        const dy = e.clientY - resizeStartRef.current.y;
        setSize({
            width: Math.max(320, resizeStartRef.current.width + dx),
            height: Math.max(400, resizeStartRef.current.height + dy)
        });
    }, [isResizing]);

    const handleResizeEnd = useCallback(() => {
        setIsResizing(false);
    }, []);

    // 全局鼠标事件监听
    useEffect(() => {
        if (isDragging) {
            window.addEventListener('mousemove', handleDragMove);
            window.addEventListener('mouseup', handleDragEnd);
            return () => {
                window.removeEventListener('mousemove', handleDragMove);
                window.removeEventListener('mouseup', handleDragEnd);
            };
        }
    }, [isDragging, handleDragMove, handleDragEnd]);

    useEffect(() => {
        if (isResizing) {
            window.addEventListener('mousemove', handleResizeMove);
            window.addEventListener('mouseup', handleResizeEnd);
            return () => {
                window.removeEventListener('mousemove', handleResizeMove);
                window.removeEventListener('mouseup', handleResizeEnd);
            };
        }
    }, [isResizing, handleResizeMove, handleResizeEnd]);

    if (!isOpen) return null;

    const selectedCamera = CAMERAS.find(c => c.id === cinemaConfig.cameraId);
    const selectedLens = LENSES.find(l => l.id === cinemaConfig.lensId);
    const selectedFocalLength = FOCAL_LENGTHS.find(f => f.id === cinemaConfig.focalLengthId);
    const selectedAperture = APERTURES.find(a => a.id === cinemaConfig.apertureId);

    const handleCameraSelect = (cameraId: string) => {
        onConfigChange({
            ...cinemaConfig,
            cameraId: cinemaConfig.cameraId === cameraId ? null : cameraId
        });
    };

    const handleLensSelect = (lensId: string) => {
        onConfigChange({
            ...cinemaConfig,
            lensId: cinemaConfig.lensId === lensId ? null : lensId
        });
    };

    const handleFocalLengthSelect = (focalLengthId: string) => {
        onConfigChange({
            ...cinemaConfig,
            focalLengthId: cinemaConfig.focalLengthId === focalLengthId ? null : focalLengthId
        });
    };

    const handleApertureSelect = (apertureId: string) => {
        onConfigChange({
            ...cinemaConfig,
            apertureId: cinemaConfig.apertureId === apertureId ? null : apertureId
        });
    };

    // 使用 Portal 渲染到 body，实现真正的浮动窗口
    return createPortal(
        <div
            className="fixed z-[9999] bg-zinc-900/95 backdrop-blur-xl rounded-xl border border-zinc-700/50 shadow-2xl overflow-hidden flex flex-col"
            style={{
                left: `${position.x}px`,
                top: `${position.y}px`,
                width: `${size.width}px`,
                height: `${size.height}px`,
                transform: 'none',
                transformOrigin: 'unset',
                zoom: 1,
            }}
            onMouseDown={(e) => e.stopPropagation()}
        >
            {/* 头部 - 可拖拽区域 */}
            <div 
                className="flex items-center justify-between px-3 py-2.5 border-b border-zinc-700/50 cursor-move select-none"
                onMouseDown={handleDragStart}
            >
                <div className="flex items-center gap-2">
                    <GripHorizontal size={14} className="text-zinc-500" />
                    <Camera size={14} className="text-blue-400" />
                    <span className="text-white font-medium text-sm">{tUi("专业摄像机配置")}</span>
                </div>
                <button
                    onClick={onClose}
                    onMouseDown={(e) => e.stopPropagation()}
                    className="p-1 rounded hover:bg-zinc-700/50 text-zinc-400 hover:text-white transition-colors"
                >
                    <X size={14} />
                </button>
            </div>

            {/* 当前选择预览 */}
            <div className="px-3 py-2 bg-zinc-800/50 border-b border-zinc-700/30">
                <div className="flex items-center gap-2 text-[11px] flex-wrap">
                    <span className="text-zinc-500">{tUi("配置:")}</span>
                    <div className="flex items-center gap-1">
                        <Camera size={10} className="text-blue-400" />
                        <span className={selectedCamera ? 'text-white' : 'text-zinc-500'}>
                            {selectedCamera?.name || tUi("无")}
                        </span>
                    </div>
                    <span className="text-zinc-600">+</span>
                    <div className="flex items-center gap-1">
                        <Aperture size={10} className="text-purple-400" />
                        <span className={selectedLens ? 'text-white' : 'text-zinc-500'}>
                            {selectedLens?.name || tUi("无")}
                        </span>
                    </div>
                    <span className="text-zinc-600">+</span>
                    <div className="flex items-center gap-1">
                        <Focus size={10} className="text-green-400" />
                        <span className={selectedFocalLength ? 'text-white' : 'text-zinc-500'}>
                            {selectedFocalLength ? `${selectedFocalLength.value}mm` : tUi("无")}
                        </span>
                    </div>
                    <span className="text-zinc-600">+</span>
                    <div className="flex items-center gap-1">
                        <Aperture size={10} className="text-orange-400" />
                        <span className={selectedAperture ? 'text-white' : 'text-zinc-500'}>
                            {selectedAperture?.value || tUi("无")}
                        </span>
                    </div>
                </div>
            </div>

            {/* 滚动内容区 */}
            <div className="flex-1 overflow-y-auto p-3 space-y-4 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
                {/* 摄像机区 */}
                <div>
                    <div className="flex items-center gap-1.5 mb-2">
                        <Camera size={12} className="text-blue-400" />
                        <span className="text-white font-medium text-xs">{tUi("摄像机")}</span>
                        <span className="text-zinc-500 text-[10px]">({CAMERAS.length})</span>
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-1.5 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
                        {CAMERAS.map(camera => (
                            <div
                                key={camera.id}
                                onClick={() => handleCameraSelect(camera.id)}
                                className={`flex-shrink-0 w-20 cursor-pointer rounded-lg overflow-hidden border-2 transition-all duration-150 ${
                                    cinemaConfig.cameraId === camera.id
                                        ? 'border-blue-500 ring-1 ring-blue-500/30'
                                        : 'border-zinc-700/50 hover:border-zinc-600'
                                }`}
                            >
                                <div className="w-20 h-20 bg-zinc-800 flex items-center justify-center overflow-hidden">
                                    <img
                                        src={`/cinema/${camera.image}`}
                                        alt={tUi(camera.name)}
                                        className="w-full h-full object-cover"
                                        onError={(e) => {
                                            (e.target as HTMLImageElement).style.display = 'none';
                                        }}
                                    />
                                </div>
                                <div className="p-1.5 bg-zinc-800/80 text-center">
                                    <span className="text-white text-[10px] font-medium">{tUi(camera.name)}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* 镜头区 */}
                <div>
                    <div className="flex items-center gap-1.5 mb-2">
                        <Aperture size={12} className="text-purple-400" />
                        <span className="text-white font-medium text-xs">{tUi("镜头")}</span>
                        <span className="text-zinc-500 text-[10px]">({LENSES.length})</span>
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-1.5 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
                        {LENSES.map(lens => (
                            <div
                                key={lens.id}
                                onClick={() => handleLensSelect(lens.id)}
                                className={`flex-shrink-0 w-[72px] cursor-pointer rounded-lg overflow-hidden border-2 transition-all duration-150 ${
                                    cinemaConfig.lensId === lens.id
                                        ? 'border-purple-500 ring-1 ring-purple-500/30'
                                        : 'border-zinc-700/50 hover:border-zinc-600'
                                }`}
                            >
                                <div className="w-[72px] h-[72px] bg-zinc-800 flex items-center justify-center overflow-hidden">
                                    <img
                                        src={`/cinema/${lens.image}`}
                                        alt={lens.name}
                                        className="w-full h-full object-cover"
                                        onError={(e) => {
                                            (e.target as HTMLImageElement).style.display = 'none';
                                        }}
                                    />
                                </div>
                                <div className="p-1 bg-zinc-800/80 text-center">
                                    <span className="text-white text-[9px] font-medium block leading-tight">{lens.name}</span>
                                    <span className="text-zinc-400 text-[8px] block leading-tight">{tUi(lens.characteristics)}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* 焦段区 */}
                <div>
                    <div className="flex items-center gap-1.5 mb-2">
                        <Focus size={12} className="text-green-400" />
                        <span className="text-white font-medium text-xs">{tUi("焦段")}</span>
                        <span className="text-zinc-500 text-[10px]">({FOCAL_LENGTHS.length})</span>
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-1.5 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
                        {FOCAL_LENGTHS.map(fl => (
                            <div
                                key={fl.id}
                                onClick={() => handleFocalLengthSelect(fl.id)}
                                className={`flex-shrink-0 w-14 h-14 cursor-pointer rounded-lg border-2 transition-all duration-150 flex flex-col items-center justify-center ${
                                    cinemaConfig.focalLengthId === fl.id
                                        ? 'border-green-500 ring-1 ring-green-500/30 bg-green-500/10'
                                        : 'border-zinc-700/50 hover:border-zinc-600 bg-zinc-800/50'
                                }`}
                            >
                                <span className={`text-lg font-bold ${
                                    cinemaConfig.focalLengthId === fl.id ? 'text-green-400' : 'text-white'
                                }`}>
                                    {fl.value}
                                </span>
                                <span className="text-zinc-500 text-[8px]">mm</span>
                            </div>
                        ))}
                    </div>
                </div>

                {/* 光圈区 - 与画布逻辑一致 */}
                <div>
                    <div className="flex items-center gap-1.5 mb-2">
                        <Aperture size={12} className="text-orange-400" />
                        <span className="text-white font-medium text-xs">{tUi("光圈")}</span>
                        <span className="text-zinc-500 text-[10px]">({APERTURES.length})</span>
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-1.5 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
                        {APERTURES.map(aperture => (
                            <div
                                key={aperture.id}
                                onClick={() => handleApertureSelect(aperture.id)}
                                className={`flex-shrink-0 w-[72px] cursor-pointer rounded-lg overflow-hidden border-2 transition-all duration-150 ${
                                    cinemaConfig.apertureId === aperture.id
                                        ? 'border-orange-500 ring-1 ring-orange-500/30'
                                        : 'border-zinc-700/50 hover:border-zinc-600'
                                }`}
                            >
                                <div className="w-[72px] h-[72px] bg-zinc-800 flex items-center justify-center overflow-hidden">
                                    <img
                                        src={`/cinema/${aperture.image}`}
                                        alt={aperture.value}
                                        className="w-full h-full object-cover"
                                        onError={(e) => {
                                            (e.target as HTMLImageElement).style.display = 'none';
                                        }}
                                    />
                                </div>
                                <div className="p-1 bg-zinc-800/80 text-center">
                                    <span className="text-white text-[9px] font-medium block">{aperture.value}</span>
                                    <span className="text-zinc-400 text-[8px] block">{tUi(aperture.name)}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* 生成的提示词预览 - 与画布一致：相机+镜头+焦段+光圈 */}
                {(cinemaConfig.cameraId || cinemaConfig.lensId || cinemaConfig.focalLengthId || cinemaConfig.apertureId) && (
                    <div className="p-2 bg-zinc-800/50 rounded-lg border border-zinc-700/30">
                        <div className="text-zinc-400 text-[10px] mb-1">{tUi("提示词补充:")}</div>
                        <div className="text-blue-300 text-[10px] font-mono leading-relaxed">
                            {buildCinemaPrompt(cinemaConfig)}
                        </div>
                    </div>
                )}
            </div>

            {/* 底部操作栏 */}
            <div className="px-3 py-2 border-t border-zinc-700/50 flex justify-between items-center">
                <button
                    onClick={() => onConfigChange({ cameraId: null, lensId: null, focalLengthId: null, apertureId: null })}
                    className="px-2 py-1 text-[11px] text-zinc-400 hover:text-white transition-colors"
                >
                    {tUi("清空")}</button>
                <button
                    onClick={onClose}
                    className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium rounded-lg transition-colors"
                >
                    {tUi("确认")}</button>
            </div>
            
            {/* 右下角缩放手柄 */}
            <div
                className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize"
                onMouseDown={handleResizeStart}
            >
                <svg className="w-full h-full text-zinc-600" viewBox="0 0 16 16">
                    <path d="M14 14L8 14L14 8L14 14Z" fill="currentColor" />
                </svg>
            </div>
        </div>,
        document.body
    );
};

export const CinemaControllerInline = memo(CinemaControllerInlineComponent);

export default CinemaControllerInline;
