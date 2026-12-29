/**
 * VideoSegmentSelector - 视频片段选择器组件
 * 参考 FloatingAudioSegmentSelector 实现
 * 用于 Kling O1 视频输入的裁剪功能
 */

import React, { useState, useRef, useEffect } from 'react';
import { X, Play, Pause } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface VideoSegmentSelectorProps {
    videoFile: File;
    isOpen: boolean;
    onClose: () => void;
    onConfirm: (startTime: number, endTime: number) => void;
    isDark?: boolean;
    minDuration?: number; // 默认 3 秒
    maxDuration?: number; // 默认 10 秒
    // 视频节点的位置和尺寸信息（世界坐标）
    nodeX: number;
    nodeY: number;
    nodeWidth: number;
    nodeHeight: number;
    // 视口信息
    viewX: number;
    viewY: number;
    zoom: number;
    // 画布容器的引用，用于获取画布的屏幕位置
    canvasRef?: React.RefObject<HTMLDivElement>;
    // 拖动回调 - 当选择器被拖动时，同步移动视频节点
    onDrag?: (deltaX: number, deltaY: number) => void;
}

export const VideoSegmentSelector: React.FC<VideoSegmentSelectorProps> = ({
    videoFile,
    isOpen,
    onClose,
    onConfirm,
    isDark = false,
    minDuration = 3,
    maxDuration = 10,
    nodeX,
    nodeY,
    nodeWidth,
    nodeHeight,
    viewX,
    viewY,
    zoom,
    canvasRef,
    onDrag
}) => {
    useUiLanguage();
    const [videoDuration, setVideoDuration] = useState<number>(0);
    const [currentTime, setCurrentTime] = useState<number>(0);
    const [isPlaying, setIsPlaying] = useState<boolean>(false);
    const [startTime, setStartTime] = useState<number>(0);
    const [endTime, setEndTime] = useState<number>(0);
    const [isDragging, setIsDragging] = useState<'start' | 'end' | null>(null);
    const [dragStartOffset, setDragStartOffset] = useState<number>(0);
    
    // 窗口拖动状态
    const [isWindowDragging, setIsWindowDragging] = useState<boolean>(false);
    const [windowDragStart, setWindowDragStart] = useState<{ x: number; y: number } | null>(null);
    
    // 视频帧预览数据
    const [framePreview, setFramePreview] = useState<string[]>([]);
    
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const timelineRef = useRef<HTMLDivElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const headerRef = useRef<HTMLDivElement>(null);

    // 计算对话框的屏幕位置
    const [position, setPosition] = useState({ x: 0, y: 0 });
    
    useEffect(() => {
        if (!canvasRef?.current || !isOpen) return;
        
        const updatePosition = () => {
            const canvasRect = canvasRef.current!.getBoundingClientRect();
            
            // 节点在屏幕上的位置（世界坐标转屏幕坐标）
            const nodeScreenX = canvasRect.left + (nodeX * zoom + viewX);
            const nodeScreenY = canvasRect.top + (nodeY * zoom + viewY);
            const nodeScreenWidth = nodeWidth * zoom;
            const nodeScreenHeight = nodeHeight * zoom;
            
            // 对话框尺寸
            const dialogWidth = 450;
            const dialogHeight = 400;
            
            // 优先在节点右侧显示，如果空间不够则显示在左侧
            const gap = 16;
            const rightSpace = window.innerWidth - (nodeScreenX + nodeScreenWidth + gap);
            const leftSpace = nodeScreenX - gap;
            
            let x: number;
            if (rightSpace >= dialogWidth) {
                // 右侧有足够空间
                x = nodeScreenX + nodeScreenWidth + gap;
            } else if (leftSpace >= dialogWidth) {
                // 左侧有足够空间
                x = nodeScreenX - dialogWidth - gap;
            } else {
                // 两侧都不够，居中显示
                x = Math.max(gap, (window.innerWidth - dialogWidth) / 2);
            }
            
            // 垂直方向：尽量与节点顶部对齐，但确保不超出屏幕
            let y = nodeScreenY;
            if (y + dialogHeight > window.innerHeight - gap) {
                y = Math.max(gap, window.innerHeight - dialogHeight - gap);
            }
            if (y < gap) {
                y = gap;
            }
            
            setPosition({ x, y });
        };
        
        updatePosition();
        
        // 监听窗口大小变化和滚动
        window.addEventListener('resize', updatePosition);
        window.addEventListener('scroll', updatePosition, true);
        
        return () => {
            window.removeEventListener('resize', updatePosition);
            window.removeEventListener('scroll', updatePosition, true);
        };
    }, [canvasRef, nodeX, nodeY, nodeWidth, nodeHeight, viewX, viewY, zoom, isOpen]);

    // 初始化视频
    useEffect(() => {
        if (!videoFile || !isOpen) return;

        const video = videoRef.current;
        if (!video) return;

        const url = URL.createObjectURL(videoFile);
        video.src = url;
        video.preload = 'metadata';

        video.onloadedmetadata = () => {
            const duration = video.duration;
            setVideoDuration(duration);
            const defaultEnd = Math.min(duration, maxDuration);
            setStartTime(0);
            setEndTime(defaultEnd);
            
            // 生成帧预览
            generateFramePreview(video, duration);
        };

        return () => {
            URL.revokeObjectURL(url);
            if (video) {
                video.pause();
                video.src = '';
            }
        };
    }, [videoFile, isOpen, maxDuration]);

    // 生成视频帧预览
    const generateFramePreview = async (video: HTMLVideoElement, duration: number) => {
        const frames: string[] = [];
        const frameCount = 10; // 生成 10 帧预览
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        
        if (!ctx) return;
        
        canvas.width = 160;
        canvas.height = 90;
        
        for (let i = 0; i < frameCount; i++) {
            const time = (duration / frameCount) * i;
            video.currentTime = time;
            
            await new Promise<void>((resolve) => {
                video.onseeked = () => {
                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                    frames.push(canvas.toDataURL('image/jpeg', 0.7));
                    resolve();
                };
            });
        }
        
        setFramePreview(frames);
    };

    // 播放控制
    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        
        const updateTime = () => {
            if (video.currentTime >= endTime) {
                video.pause();
                setIsPlaying(false);
                setCurrentTime(startTime);
                video.currentTime = startTime;
            } else {
                setCurrentTime(video.currentTime);
            }
        };

        if (isPlaying) {
            video.currentTime = startTime;
            video.play().catch(err => console.error('播放失败:', err));
            const interval = setInterval(updateTime, 100);
            return () => clearInterval(interval);
        } else {
            video.pause();
        }
    }, [isPlaying, startTime, endTime]);

    // 处理播放/暂停
    const handlePlayPause = () => {
        const video = videoRef.current;
        if (!video) return;
        
        if (isPlaying) {
            video.pause();
        } else {
            video.currentTime = startTime;
            video.play().catch(err => console.error('播放失败:', err));
        }
        setIsPlaying(!isPlaying);
    };

    // 格式化时间显示
    const formatTime = (seconds: number): string => {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    };

    // 计算时间轴位置
    const getPosition = (time: number): number => {
        if (!videoDuration) return 0;
        return (time / videoDuration) * 100;
    };

    // 从位置计算时间
    const getTimeFromPosition = (percent: number): number => {
        if (!videoDuration) return 0;
        return (percent / 100) * videoDuration;
    };

    // 处理时间轴点击
    const handleTimelineClick = (e: React.MouseEvent<HTMLDivElement>) => {
        if (!timelineRef.current || !videoDuration) return;
        
        const rect = timelineRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const percent = (x / rect.width) * 100;
        const time = getTimeFromPosition(percent);
        
        const distToStart = Math.abs(time - startTime);
        const distToEnd = Math.abs(time - endTime);
        
        if (distToStart < distToEnd) {
            const newStart = Math.max(0, Math.min(time, endTime - minDuration));
            setStartTime(newStart);
        } else {
            const newEnd = Math.min(videoDuration, Math.max(time, startTime + minDuration));
            setEndTime(newEnd);
        }
    };

    // 处理滑竿拖拽开始
    const handleDragStart = (type: 'start' | 'end', e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        
        if (e.nativeEvent) {
            e.nativeEvent.stopImmediatePropagation();
        }
        
        if (!timelineRef.current) return;
        
        setIsDragging(type);
        
        const rect = timelineRef.current.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mousePercent = (mouseX / rect.width) * 100;
        const handlePercent = getPosition(type === 'start' ? startTime : endTime);
        setDragStartOffset(mousePercent - handlePercent);
        
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'ew-resize';
        document.body.setAttribute('data-dragging-video-slider', 'true');
    };

    // 处理滑竿拖拽
    useEffect(() => {
        if (!isDragging || !timelineRef.current || !videoDuration) return;

        const handleMouseMove = (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            
            const rect = timelineRef.current!.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mousePercent = (mouseX / rect.width) * 100;
            
            const percent = Math.max(0, Math.min(100, mousePercent - dragStartOffset));
            const time = getTimeFromPosition(percent);

            if (isDragging === 'start') {
                const newStart = Math.max(0, Math.min(time, endTime - minDuration));
                setStartTime(newStart);
            } else {
                const newEnd = Math.min(videoDuration, Math.max(time, startTime + minDuration));
                setEndTime(newEnd);
            }
        };

        const handleMouseUp = (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            setIsDragging(null);
            setDragStartOffset(0);
            
            document.body.style.userSelect = '';
            document.body.style.cursor = '';
            document.body.removeAttribute('data-dragging-video-slider');
        };

        window.addEventListener('mousemove', handleMouseMove, true);
        window.addEventListener('mouseup', handleMouseUp, true);

        return () => {
            window.removeEventListener('mousemove', handleMouseMove, true);
            window.removeEventListener('mouseup', handleMouseUp, true);
        };
    }, [isDragging, dragStartOffset, videoDuration, startTime, endTime, minDuration]);

    // 处理窗口拖动开始
    const handleWindowDragStart = (e: React.MouseEvent) => {
        if (e.target !== headerRef.current && !headerRef.current?.contains(e.target as Node)) {
            return;
        }
        
        e.preventDefault();
        e.stopPropagation();
        setIsWindowDragging(true);
        setWindowDragStart({ x: e.clientX, y: e.clientY });
    };

    // 处理窗口拖动
    useEffect(() => {
        if (!isWindowDragging || !windowDragStart) return;

        const handleMouseMove = (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            
            const pixelDeltaX = e.clientX - windowDragStart.x;
            const pixelDeltaY = e.clientY - windowDragStart.y;
            
            const deltaX = pixelDeltaX / zoom;
            const deltaY = pixelDeltaY / zoom;
            
            if (onDrag) {
                onDrag(deltaX, deltaY);
            }
            
            setWindowDragStart({ x: e.clientX, y: e.clientY });
        };

        const handleMouseUp = (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            setIsWindowDragging(false);
            setWindowDragStart(null);
        };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);

        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isWindowDragging, windowDragStart, zoom, onDrag]);

    // 确认选择
    const handleConfirm = () => {
        const selectedDuration = endTime - startTime;
        if (selectedDuration < minDuration || selectedDuration > maxDuration) {
            alert(tUi("选择的视频片段时长必须在 {0}-{1}秒之间", minDuration, maxDuration));
            return;
        }
        onConfirm(startTime, endTime);
        onClose();
    };

    if (!isOpen) return null;

    const selectedDuration = endTime - startTime;

    return (
        <div
            ref={containerRef}
            className={`fixed rounded-lg shadow-2xl border ${
                isDark 
                    ? 'bg-[#18181b] border-zinc-700' 
                    : 'bg-white border-zinc-200'
            }`}
            style={{
                left: `${position.x}px`,
                top: `${position.y}px`,
                width: '450px',
                maxHeight: '90vh',
                zIndex: 2000,
                cursor: isWindowDragging ? 'grabbing' : 'default',
                pointerEvents: 'auto'
            }}
        >
            {/* 头部 - 可拖动区域 */}
            <div 
                ref={headerRef}
                className={`flex items-center justify-between p-4 border-b cursor-move ${
                    isDark ? 'border-zinc-700' : 'border-zinc-200'
                }`}
                onMouseDown={handleWindowDragStart}
            >
                <h3 className={`text-lg font-semibold ${
                    isDark ? 'text-zinc-200' : 'text-zinc-800'
                }`}>
                    {tUi("选择视频片段")}</h3>
                <button
                    onClick={onClose}
                    className={`p-1 rounded hover:bg-zinc-800 transition-colors ${
                        isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-600 hover:text-zinc-800'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <X size={20} />
                </button>
            </div>

            {/* 内容 */}
            <div 
                className="p-6" 
                onMouseDown={(e) => e.stopPropagation()}
            >
                <p className={`text-sm mb-4 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tUi("请选取 ")}{minDuration}s - {maxDuration}{tUi("s 内的视频内容。")}</p>

                {/* 视频预览窗口 */}
                <div className={`mb-4 rounded-lg overflow-hidden border ${
                    isDark ? 'border-zinc-700 bg-zinc-900' : 'border-zinc-200 bg-zinc-100'
                }`}>
                    <video
                        ref={(el) => {
                            if (el && videoRef.current !== el) {
                                videoRef.current = el;
                            }
                        }}
                        className="w-full h-auto"
                        style={{ maxHeight: '300px' }}
                        onMouseDown={(e) => e.stopPropagation()}
                    />
                </div>

                {/* 播放控制 */}
                <div className="flex items-center gap-3 mb-4">
                    <button
                        onClick={handlePlayPause}
                        className={`p-2 rounded-full transition-colors ${
                            isDark 
                                ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200' 
                                : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        {isPlaying ? <Pause size={16} /> : <Play size={16} />}
                    </button>
                    <span className={`text-sm font-mono ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                        {formatTime(currentTime)} / {formatTime(videoDuration)}
                    </span>
                    <span className={`text-sm ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        {tUi("已选择: ")}{formatTime(selectedDuration)}
                    </span>
                </div>

                {/* 视频帧预览时间轴 */}
                <div
                    ref={timelineRef}
                    className={`relative rounded-lg mb-4 cursor-pointer overflow-hidden ${
                        isDark ? 'bg-zinc-900' : 'bg-zinc-100'
                    }`}
                    style={{ height: '96px' }}
                    onClick={handleTimelineClick}
                    onMouseDown={(e) => {
                        e.stopPropagation();
                        e.nativeEvent.stopImmediatePropagation();
                    }}
                >
                    {/* 背景帧预览 */}
                    <div className="absolute inset-0 flex">
                        {framePreview.map((frame, i) => (
                            <div 
                                key={i} 
                                className="flex-1 h-full"
                                style={{
                                    backgroundImage: `url(${frame})`,
                                    backgroundSize: 'cover',
                                    backgroundPosition: 'center'
                                }}
                            />
                        ))}
                    </div>

                    {/* 选中区域 */}
                    <div
                        className="absolute top-0 bottom-0 bg-blue-500/30 border-l-2 border-r-2 border-blue-500 pointer-events-none"
                        style={{
                            left: `${getPosition(startTime)}%`,
                            width: `${getPosition(endTime) - getPosition(startTime)}%`
                        }}
                    />

                    {/* 开始手柄 */}
                    <div
                        className="absolute top-0 bottom-0 bg-white cursor-ew-resize z-10 hover:w-2 transition-all"
                        style={{ 
                            left: `${getPosition(startTime)}%`,
                            width: '2px',
                            pointerEvents: 'auto'
                        }}
                        onMouseDown={(e) => {
                            e.stopPropagation();
                            if (e.nativeEvent) {
                                e.nativeEvent.stopImmediatePropagation();
                            }
                            handleDragStart('start', e);
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (e.nativeEvent) {
                                e.nativeEvent.stopImmediatePropagation();
                            }
                        }}
                    />

                    {/* 结束手柄 */}
                    <div
                        className="absolute top-0 bottom-0 bg-white cursor-ew-resize z-10 hover:w-2 transition-all"
                        style={{ 
                            left: `${getPosition(endTime)}%`,
                            width: '2px',
                            pointerEvents: 'auto'
                        }}
                        onMouseDown={(e) => {
                            e.stopPropagation();
                            if (e.nativeEvent) {
                                e.nativeEvent.stopImmediatePropagation();
                            }
                            handleDragStart('end', e);
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (e.nativeEvent) {
                                e.nativeEvent.stopImmediatePropagation();
                            }
                        }}
                    />
                </div>

                {/* 时间范围显示 */}
                <div className={`text-xs mb-4 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tUi("开始: ")}{formatTime(startTime)}{tUi(" | 结束: ")}{formatTime(endTime)}{tUi(" | 时长: ")}{selectedDuration.toFixed(1)}s
                    {selectedDuration < minDuration || selectedDuration > maxDuration ? (
                        <span className="text-red-500 ml-2">
                            {tUi("(必须在 ")}{minDuration}-{maxDuration}{tUi("s 之间)")}</span>
                    ) : (
                        <span className="text-green-500 ml-2">✓</span>
                    )}
                </div>
            </div>

            {/* 底部按钮 */}
            <div className={`flex justify-end gap-3 p-4 border-t ${isDark ? 'border-zinc-700' : 'border-zinc-200'}`}>
                <button
                    onClick={onClose}
                    className={`px-4 py-2 rounded text-sm transition-colors ${
                        isDark 
                            ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300' 
                            : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {tUi("取消")}</button>
                <button
                    onClick={handleConfirm}
                    disabled={selectedDuration < minDuration || selectedDuration > maxDuration}
                    className={`px-4 py-2 rounded text-sm transition-colors ${
                        selectedDuration >= minDuration && selectedDuration <= maxDuration
                            ? 'bg-blue-600 hover:bg-blue-500 text-white'
                            : 'bg-zinc-400 text-zinc-200 cursor-not-allowed'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {tUi("确认")}</button>
            </div>
        </div>
    );
};
