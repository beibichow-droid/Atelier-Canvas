import React, { useState, useRef, useEffect } from 'react';
import { X, Play, Pause } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface AudioSegmentSelectorProps {
    audioFile: File;
    isOpen: boolean;
    onClose: () => void;
    onConfirm: (startTime: number, endTime: number) => void;
    isDark?: boolean;
    minDuration?: number; // 最小时长（秒）
    maxDuration?: number; // 最大时长（秒）
}

export const AudioSegmentSelector: React.FC<AudioSegmentSelectorProps> = ({
    audioFile,
    isOpen,
    onClose,
    onConfirm,
    isDark = false,
    minDuration = 3,
    maxDuration = 15
}) => {
    useUiLanguage();
    const [audioDuration, setAudioDuration] = useState<number>(0);
    const [currentTime, setCurrentTime] = useState<number>(0);
    const [isPlaying, setIsPlaying] = useState<boolean>(false);
    const [startTime, setStartTime] = useState<number>(0);
    const [endTime, setEndTime] = useState<number>(0);
    const [isDragging, setIsDragging] = useState<'start' | 'end' | null>(null);
    
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const waveformRef = useRef<HTMLDivElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    // 初始化音频
    useEffect(() => {
        if (!audioFile || !isOpen) return;

        const audio = new Audio();
        const url = URL.createObjectURL(audioFile);
        audio.src = url;
        audio.preload = 'metadata';

        audio.onloadedmetadata = () => {
            const duration = audio.duration;
            setAudioDuration(duration);
            // 默认选择前maxDuration秒，如果音频总时长小于maxDuration，则选择全部
            const defaultEnd = Math.min(duration, maxDuration);
            setStartTime(0);
            setEndTime(defaultEnd);
        };

        audioRef.current = audio;

        return () => {
            URL.revokeObjectURL(url);
            if (audioRef.current) {
                audioRef.current.pause();
                audioRef.current = null;
            }
        };
    }, [audioFile, isOpen, maxDuration]);

    // 播放控制
    useEffect(() => {
        if (!audioRef.current) return;

        const audio = audioRef.current;
        
        const updateTime = () => {
            const currentAudioTime = audio.currentTime;
            setCurrentTime(currentAudioTime);
            
            // 如果播放超出结束时间，暂停并回到开始位置
            if (currentAudioTime >= endTime) {
                audio.pause();
                setIsPlaying(false);
                audio.currentTime = startTime;
                setCurrentTime(startTime);
            }
        };

        if (isPlaying) {
            audio.currentTime = Math.max(startTime, currentTime); // 从当前位置或开始位置播放
            audio.play();
            const interval = setInterval(updateTime, 50); // 更频繁的更新以获得更流畅的指针
            return () => clearInterval(interval);
        } else {
            audio.pause();
            // 暂停时保持当前位置
        }
    }, [isPlaying, startTime, endTime]); // 移除 currentTime 依赖，避免循环

    // 处理播放/暂停
    const handlePlayPause = () => {
        if (!audioRef.current) return;
        
        if (isPlaying) {
            // 暂停时保持当前位置
            audioRef.current.pause();
        } else {
            // 如果当前位置不在选中区域内，从开始位置播放
            if (currentTime < startTime || currentTime >= endTime) {
                audioRef.current.currentTime = startTime;
                setCurrentTime(startTime);
            }
            audioRef.current.play();
        }
        setIsPlaying(!isPlaying);
    };

    // 格式化时间显示
    const formatTime = (seconds: number): string => {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    };

    // 计算波形位置
    const getPosition = (time: number): number => {
        if (!audioDuration) return 0;
        return (time / audioDuration) * 100;
    };

    // 从位置计算时间
    const getTimeFromPosition = (percent: number): number => {
        if (!audioDuration) return 0;
        return (percent / 100) * audioDuration;
    };

    // 处理波形点击
    const handleWaveformClick = (e: React.MouseEvent<HTMLDivElement>) => {
        if (!waveformRef.current || !audioDuration) return;
        
        const rect = waveformRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const percent = (x / rect.width) * 100;
        const time = getTimeFromPosition(percent);
        
        // 判断点击位置更靠近哪个手柄
        const distToStart = Math.abs(time - startTime);
        const distToEnd = Math.abs(time - endTime);
        
        if (distToStart < distToEnd) {
            // 调整开始时间
            const newStart = Math.max(0, Math.min(time, endTime - minDuration));
            setStartTime(newStart);
        } else {
            // 调整结束时间
            const newEnd = Math.min(audioDuration, Math.max(time, startTime + minDuration));
            setEndTime(newEnd);
        }
    };

    // 处理拖拽开始
    const handleDragStart = (type: 'start' | 'end', e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(type);
    };

    // 处理拖拽
    useEffect(() => {
        if (!isDragging || !waveformRef.current || !audioDuration) return;

        const handleMouseMove = (e: MouseEvent) => {
            const rect = waveformRef.current!.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const percent = Math.max(0, Math.min(100, (x / rect.width) * 100));
            const time = getTimeFromPosition(percent);

            if (isDragging === 'start') {
                const newStart = Math.max(0, Math.min(time, endTime - minDuration));
                setStartTime(newStart);
                // 更新播放位置
                if (audioRef.current && !isPlaying) {
                    audioRef.current.currentTime = newStart;
                    setCurrentTime(newStart);
                }
            } else {
                const newEnd = Math.min(audioDuration, Math.max(time, startTime + minDuration));
                setEndTime(newEnd);
            }
        };

        const handleMouseUp = () => {
            setIsDragging(null);
        };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);

        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isDragging, audioDuration, startTime, endTime, minDuration, isPlaying]);

    // 确认选择
    const handleConfirm = () => {
        const selectedDuration = endTime - startTime;
        if (selectedDuration < minDuration || selectedDuration > maxDuration) {
            alert(tUi("选择的音频片段时长必须在 {0}-{1}秒之间", minDuration, maxDuration));
            return;
        }
        onConfirm(startTime, endTime);
        onClose();
    };

    if (!isOpen) return null;

    const selectedDuration = endTime - startTime;

    return (
        <>
            {/* 半透明背景遮罩 */}
            <div 
                className="fixed inset-0 z-[100]"
                style={{ backgroundColor: 'rgba(0, 0, 0, 0.3)' }}
                onClick={onClose}
            />
            
            {/* 选择器面板 - 紧贴节点右侧 */}
            <div
                ref={containerRef}
                className={`absolute top-0 left-full ml-4 z-[101] w-[420px] rounded-lg shadow-2xl border ${
                    isDark 
                        ? 'bg-[#18181b] border-zinc-700' 
                        : 'bg-white border-zinc-200'
                }`}
                style={{ pointerEvents: 'auto' }}
                onClick={(e) => e.stopPropagation()}
            >
                {/* 头部 */}
                <div className={`flex items-center justify-between px-3 py-2 border-b ${
                    isDark ? 'border-zinc-700' : 'border-zinc-200'
                }`}>
                    <h3 className={`text-sm font-semibold ${
                        isDark ? 'text-zinc-200' : 'text-zinc-800'
                    }`}>
                        {tUi("选择片段")}</h3>
                    <button
                        onClick={onClose}
                        className={`p-1 rounded hover:bg-zinc-800 transition-colors ${
                            isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-600 hover:text-zinc-800'
                        }`}
                    >
                        <X size={16} />
                    </button>
                </div>

                {/* 内容 */}
                <div className="p-3">
                    <p className={`text-xs mb-2 ${
                        isDark ? 'text-zinc-400' : 'text-zinc-600'
                    }`}>
                        {tUi("请选取 ")}{minDuration}s - {maxDuration}{tUi("s 内的音频内容。")}</p>

                    {/* 播放控制和时间显示 */}
                    <div className="flex items-center gap-2 mb-2">
                        <button
                            onClick={handlePlayPause}
                            className={`p-1.5 rounded-full transition-colors ${
                                isDark 
                                    ? 'bg-purple-600 hover:bg-purple-500 text-white' 
                                    : 'bg-purple-500 hover:bg-purple-600 text-white'
                            }`}
                        >
                            {isPlaying ? <Pause size={12} /> : <Play size={12} className="ml-0.5" />}
                        </button>
                        <div className="flex-1">
                            <div className={`text-xs font-mono ${
                                isDark ? 'text-zinc-300' : 'text-zinc-700'
                            }`}>
                                {formatTime(currentTime)} / {formatTime(audioDuration)}
                            </div>
                            <div className={`text-xs ${
                                isDark ? 'text-zinc-400' : 'text-zinc-600'
                            }`}>
                                {tUi("已选: ")}{selectedDuration.toFixed(1)}s
                                {selectedDuration >= minDuration && selectedDuration <= maxDuration ? (
                                    <span className="text-green-500 ml-1">✓</span>
                                ) : (
                                    <span className="text-red-500 ml-1">✗</span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* 波形图 - 减少高度 */}
                    <div
                        ref={waveformRef}
                        className={`relative h-20 rounded-lg mb-2 cursor-pointer overflow-hidden ${
                            isDark ? 'bg-zinc-900' : 'bg-zinc-100'
                        }`}
                        onClick={handleWaveformClick}
                    >
                        {/* 背景波形（模拟） */}
                        <div className="absolute inset-0 flex items-center px-1">
                            <svg width="100%" height="100%" className="absolute inset-0">
                                {Array.from({ length: 120 }).map((_, i) => {
                                    const x = (i / 120) * 100;
                                    const height = Math.random() * 50 + 10;
                                    const isInSelection = 
                                        x >= getPosition(startTime) && x <= getPosition(endTime);
                                    return (
                                        <rect
                                            key={i}
                                            x={`${x}%`}
                                            y={`${50 - height / 2}%`}
                                            width="0.7%"
                                            height={`${height}%`}
                                            fill={isInSelection 
                                                ? (isDark ? '#a855f7' : '#9333ea')
                                                : (isDark ? '#52525b' : '#a1a1aa')
                                            }
                                            opacity={isInSelection ? 0.8 : 0.3}
                                        />
                                    );
                                })}
                            </svg>
                        </div>

                        {/* 选中区域高亮 */}
                        <div
                            className="absolute top-0 bottom-0 bg-purple-500/10 pointer-events-none"
                            style={{
                                left: `${getPosition(startTime)}%`,
                                width: `${getPosition(endTime) - getPosition(startTime)}%`
                            }}
                        />

                        {/* 播放指针 - 始终显示当前位置 */}
                        {currentTime >= startTime && currentTime <= endTime && (
                            <div
                                className={`absolute top-0 bottom-0 w-0.5 shadow-lg pointer-events-none z-20 ${
                                    isPlaying ? 'bg-white' : 'bg-yellow-400'
                                }`}
                                style={{ left: `${getPosition(currentTime)}%` }}
                            >
                                <div className={`absolute -top-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full shadow-lg ${
                                    isPlaying ? 'bg-white' : 'bg-yellow-400'
                                }`} />
                            </div>
                        )}

                        {/* 开始手柄 */}
                        <div
                            className={`absolute top-0 bottom-0 w-0.5 cursor-ew-resize z-30 group ${
                                isDark ? 'bg-purple-400' : 'bg-purple-500'
                            }`}
                            style={{ left: `${getPosition(startTime)}%` }}
                            onMouseDown={(e) => handleDragStart('start', e)}
                        >
                            <div className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-6 rounded ${
                                isDark ? 'bg-purple-400' : 'bg-purple-500'
                            } group-hover:scale-110 transition-transform shadow-lg`}>
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <div className="w-0.5 h-3 bg-white/80 rounded" />
                                </div>
                            </div>
                            <div className={`absolute -bottom-5 left-1/2 -translate-x-1/2 text-xs font-mono whitespace-nowrap ${
                                isDark ? 'text-purple-300' : 'text-purple-600'
                            }`}>
                                {formatTime(startTime)}
                            </div>
                        </div>

                        {/* 结束手柄 */}
                        <div
                            className={`absolute top-0 bottom-0 w-0.5 cursor-ew-resize z-30 group ${
                                isDark ? 'bg-purple-400' : 'bg-purple-500'
                            }`}
                            style={{ left: `${getPosition(endTime)}%` }}
                            onMouseDown={(e) => handleDragStart('end', e)}
                        >
                            <div className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-6 rounded ${
                                isDark ? 'bg-purple-400' : 'bg-purple-500'
                            } group-hover:scale-110 transition-transform shadow-lg`}>
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <div className="w-0.5 h-3 bg-white/80 rounded" />
                                </div>
                            </div>
                            <div className={`absolute -bottom-5 left-1/2 -translate-x-1/2 text-xs font-mono whitespace-nowrap ${
                                isDark ? 'text-purple-300' : 'text-purple-600'
                            }`}>
                                {formatTime(endTime)}
                            </div>
                        </div>
                    </div>

                    {/* 时间范围显示 */}
                    <div className={`text-xs text-center mb-2 ${
                        isDark ? 'text-zinc-400' : 'text-zinc-600'
                    }`}>
                        {tUi("开始: ")}{formatTime(startTime)}{tUi(" | 结束: ")}{formatTime(endTime)}{tUi(" | 时长: ")}{selectedDuration.toFixed(1)}s
                    </div>
                </div>

                {/* 底部按钮 */}
                <div className={`flex justify-end gap-2 px-3 py-2 border-t ${
                    isDark ? 'border-zinc-700' : 'border-zinc-200'
                }`}>
                    <button
                        onClick={onClose}
                        className={`px-3 py-1 rounded text-xs transition-colors ${
                            isDark 
                                ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300' 
                                : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                        }`}
                    >
                        {tUi("取消")}</button>
                    <button
                        onClick={handleConfirm}
                        disabled={selectedDuration < minDuration || selectedDuration > maxDuration}
                        className={`px-3 py-1 rounded text-xs transition-colors ${
                            selectedDuration >= minDuration && selectedDuration <= maxDuration
                                ? 'bg-blue-600 hover:bg-blue-500 text-white'
                                : 'bg-zinc-400 text-zinc-200 cursor-not-allowed'
                        }`}
                    >
                        {tUi("确认")}</button>
                </div>
            </div>
        </>
    );
};
