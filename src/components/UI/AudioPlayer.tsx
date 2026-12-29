import React, { useRef, useState, useEffect } from 'react';
import { Play, Pause, Download, Volume2, VolumeX } from 'lucide-react';
import { probeAudioDurationSeconds, readAudioElementDurationSeconds } from '../../utils/inputImageAudioStrip';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface AudioPlayerProps {
    audioUrl: string;
    isDark: boolean;
    title?: string;
    onDownload?: () => void | Promise<void>;
    /** 转为 MP3 并下载（RH Comfy 等回传的 wav/ogg 可转为 mp3） */
    onDownloadAsMp3?: () => void;
    className?: string;
    initialDuration?: number; // 初始时长（秒），用于在音频元数据加载前显示
    /** 探测/播放得到总时长后回写历史 */
    onDurationResolved?: (seconds: number) => void;
    showToast?: (message: string, type: 'success' | 'error') => void; // Toast 通知回调
    variant?: 'default' | 'compact' | 'card';
}

export const AudioPlayer: React.FC<AudioPlayerProps> = ({
    audioUrl,
    isDark,
    title,
    onDownload,
    onDownloadAsMp3,
    className = '',
    initialDuration,
    onDurationResolved,
    showToast,
    variant = 'default'
}) => {
    useUiLanguage();
    const audioRef = useRef<HTMLAudioElement>(null);
    const onDurationResolvedRef = useRef(onDurationResolved);
    onDurationResolvedRef.current = onDurationResolved;
    const lastReportedDurationRef = useRef(initialDuration || 0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(initialDuration || 0);
    const [volume, setVolume] = useState(1);
    const [isMuted, setIsMuted] = useState(false);

    const applyDuration = (seconds: number) => {
        if (!Number.isFinite(seconds) || seconds <= 0) return;
        setDuration((prev) => Math.max(prev, seconds));
    };

    useEffect(() => {
        if (duration > lastReportedDurationRef.current) {
            lastReportedDurationRef.current = duration;
            onDurationResolvedRef.current?.(duration);
        }
    }, [duration]);

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio || !audioUrl?.trim()) return;

        const updateTime = () => {
            setCurrentTime(audio.currentTime);
            const fromEl = readAudioElementDurationSeconds(audio);
            if (fromEl && fromEl > 0) applyDuration(fromEl);
        };
        const updateDuration = () => {
            const fromEl = readAudioElementDurationSeconds(audio);
            if (fromEl && fromEl > 0) {
                applyDuration(fromEl);
                return;
            }
            if (initialDuration && initialDuration > 0) {
                applyDuration(initialDuration);
            }
        };
        const handleEnded = () => {
            setIsPlaying(false);
            const finalT = audio.currentTime;
            if (finalT > 0) applyDuration(finalT);
        };
        const handleError = (e: Event) => {
            if (audioUrl?.trim()) {
                console.error('[AudioPlayer] Audio load error:', e);
            }
            setIsPlaying(false);
        };
        const handleCanPlay = () => {
            updateDuration();
        };
        const handleLoadedMetadata = () => {
            updateDuration();
        };

        audio.addEventListener('timeupdate', updateTime);
        audio.addEventListener('loadedmetadata', handleLoadedMetadata);
        audio.addEventListener('durationchange', updateDuration);
        audio.addEventListener('progress', updateDuration);
        audio.addEventListener('ended', handleEnded);
        audio.addEventListener('error', handleError);
        audio.addEventListener('canplay', handleCanPlay);
        
        if (initialDuration && initialDuration > 0) {
            applyDuration(initialDuration);
        }
        updateDuration();

        // 支持多种音频格式
        const audioFormats = ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'webm'];
        const urlExtension = audioUrl.split('.').pop()?.toLowerCase() || '';
        
        // 如果URL没有扩展名或扩展名不在支持列表中，尝试加载
        if (!urlExtension || !audioFormats.includes(urlExtension)) {
            // 让浏览器自动处理格式
            audio.load();
        }

        return () => {
            audio.removeEventListener('timeupdate', updateTime);
            audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
            audio.removeEventListener('durationchange', updateDuration);
            audio.removeEventListener('progress', updateDuration);
            audio.removeEventListener('ended', handleEnded);
            audio.removeEventListener('error', handleError);
            audio.removeEventListener('canplay', handleCanPlay);
        };
    }, [audioUrl, initialDuration]);

    useEffect(() => {
        if (initialDuration && initialDuration > 0) {
            setDuration(initialDuration);
            return;
        }
        if (!/^https?:\/\//i.test(audioUrl)) return;
        let cancelled = false;
        void probeAudioDurationSeconds(audioUrl).then((d) => {
            if (!cancelled && d && d > 0) applyDuration(d);
        });
        return () => {
            cancelled = true;
        };
    }, [audioUrl, initialDuration]);

    const togglePlay = () => {
        const audio = audioRef.current;
        if (!audio) return;

        if (isPlaying) {
            audio.pause();
        } else {
            audio.play();
        }
        setIsPlaying(!isPlaying);
    };

    const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
        const audio = audioRef.current;
        if (!audio) return;
        const newTime = parseFloat(e.target.value);
        audio.currentTime = newTime;
        setCurrentTime(newTime);
    };

    const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const audio = audioRef.current;
        if (!audio) return;
        const newVolume = parseFloat(e.target.value);
        audio.volume = newVolume;
        setVolume(newVolume);
        setIsMuted(newVolume === 0);
    };

    const toggleMute = () => {
        const audio = audioRef.current;
        if (!audio) return;
        if (isMuted) {
            audio.volume = volume || 0.5;
            setIsMuted(false);
        } else {
            audio.volume = 0;
            setIsMuted(true);
        }
    };

    const formatTime = (seconds: number): string => {
        if (isNaN(seconds) || !isFinite(seconds) || seconds < 0) return '0:00';
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    const progress = duration > 0 ? (currentTime / duration) * 100 : 0;
    const currentVolumePercent = (isMuted ? 0 : volume) * 100;
    const waveBars = [3, 6, 4, 8, 5, 7, 3, 6, 4];

    const handleDownloadClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.stopPropagation();

        // 如果提供了自定义下载回调，优先使用
        if (onDownload) {
            try {
                await onDownload();
                if (showToast) {
                    showToast('音频下载成功', 'success');
                }
            } catch (error) {
                console.error('[AudioPlayer] Download failed:', error);
                if (showToast) {
                    showToast('音频下载失败', 'error');
                }
            }
            return;
        }

        if (!audioUrl) return;

        try {
            const response = await fetch(audioUrl, {
                method: 'GET',
                mode: 'cors',
            });
            if (!response.ok) {
                throw new Error('下载失败');
            }

            const blob = await response.blob();
            const blobUrl = URL.createObjectURL(blob);
            const fileName = `${title || 'audio'}.${audioUrl.split('.').pop()?.split('?')[0] || 'mp3'}`;
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = fileName;
            link.style.display = 'none';

            document.body.appendChild(link);
            link.click();

            setTimeout(() => {
                document.body.removeChild(link);
                URL.revokeObjectURL(blobUrl);
            }, 100);
        } catch (error) {
            console.error('[AudioPlayer] Fetch download failed:', error);
            if (showToast) {
                showToast('音频下载失败，请右键播放器另存为', 'error');
            }
        }
    };

    const audioEl = (
            <audio 
                ref={audioRef} 
                src={audioUrl?.trim() ? audioUrl : undefined} 
                preload="metadata"
                crossOrigin="anonymous"
            >
                <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tUi("您的浏览器不支持音频播放")}</p>
            </audio>
    );

    if (variant === 'card') {
        return (
            <div
                className={`group/audio-card relative flex h-full min-h-[120px] w-full items-center justify-center ${className}`}
                onClick={(e) => e.stopPropagation()}
            >
                {audioEl}
                <div
                    className={`relative flex h-full w-full items-center justify-center ${
                        isDark ? 'bg-[#2a2a2a]' : 'bg-zinc-200'
                    }`}
                >
                    <div className="flex h-6 items-end gap-0.5 opacity-40" aria-hidden>
                        {waveBars.map((h, i) => (
                            <div
                                key={i}
                                className={`w-0.5 rounded-full ${isDark ? 'bg-white/50' : 'bg-zinc-500'}`}
                                style={{ height: `${h * 3}px` }}
                            />
                        ))}
                    </div>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            togglePlay();
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`absolute flex h-9 w-9 items-center justify-center rounded-full transition-opacity ${
                            isPlaying
                                ? 'opacity-100'
                                : 'pointer-events-none opacity-0 group-hover/audio-card:pointer-events-auto group-hover/audio-card:opacity-100 group-focus-within/audio-card:pointer-events-auto group-focus-within/audio-card:opacity-100'
                        } ${
                            isDark
                                ? 'bg-[#e5e5e5] text-[#1a1a1a] hover:bg-white'
                                : 'bg-zinc-900 text-white hover:bg-black'
                        }`}
                        title={isPlaying ? tUi("暂停") : tUi("播放")}
                        aria-label={isPlaying ? 'pause' : 'play'}
                    >
                        {isPlaying ? (
                            <Pause size={16} fill="currentColor" />
                        ) : (
                            <Play size={16} className="ml-0.5" fill="currentColor" />
                        )}
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div 
            className={`flex flex-col gap-2 ${className}`}
            onDoubleClick={(e) => {
                // 阻止双击事件冒泡，防止触发节点的双击全屏
                e.stopPropagation();
            }}
            onClick={(e) => {
                // 阻止单击事件冒泡（除了播放器控件）
                // 只有在点击容器本身时才阻止，子元素的事件已经处理
                if (e.target === e.currentTarget) {
                    e.stopPropagation();
                }
            }}
        >
            {audioEl}
            
            {title && (
                <div className={`text-xs font-medium truncate ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                    {title}
                </div>
            )}

            <div
                className={`group flex items-center ${variant === 'compact' ? 'gap-1 p-1.5' : 'gap-1.5 p-2'} rounded-lg border ${
                    isDark ? 'bg-zinc-800/50 border-zinc-700' : 'bg-zinc-50 border-zinc-200'
                }`}
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
            >
                {/* 播放/暂停按钮 */}
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        togglePlay();
                    }}
                    onMouseDown={(e) => {
                        e.stopPropagation();
                    }}
                    className={`${variant === 'compact' ? 'p-1' : 'p-1.5'} rounded transition-colors ${
                        isDark 
                            ? 'hover:bg-zinc-700 text-zinc-300' 
                            : 'hover:bg-zinc-200 text-zinc-600'
                    }`}
                    title={isPlaying ? tUi("暂停") : tUi("播放")}
                >
                    {isPlaying ? <Pause size={variant === 'compact' ? 14 : 16} /> : <Play size={variant === 'compact' ? 14 : 16} />}
                </button>

                {/* 进度条 */}
                <div className="flex-1 flex items-center gap-1.5 min-w-0">
                    <span className={`${variant === 'compact' ? 'text-[9px]' : 'text-[10px]'} font-mono shrink-0 text-right ${
                        isDark ? 'text-zinc-400' : 'text-zinc-500'
                    }`} style={{ minWidth: '32px', maxWidth: '40px' }}>
                        {formatTime(currentTime)}
                    </span>
                    <input
                        type="range"
                        min="0"
                        max={duration || 0}
                        value={currentTime}
                        onChange={handleSeek}
                        className={`flex-1 min-w-0 appearance-none cursor-pointer ${variant === 'compact' ? 'audio-slider-compact' : 'audio-slider'}`}
                        style={{
                            background: `linear-gradient(to right, ${
                                isDark ? '#3b82f6' : '#2563eb'
                            } 0%, ${
                                isDark ? '#3b82f6' : '#2563eb'
                            } ${progress}%, ${
                                isDark ? '#27272a' : '#e4e4e7'
                            } ${progress}%, ${
                                isDark ? '#27272a' : '#e4e4e7'
                            } 100%)`
                        }}
                    />
                    <span className={`${variant === 'compact' ? 'text-[9px]' : 'text-[10px]'} font-mono shrink-0 ${
                        isDark ? 'text-zinc-400' : 'text-zinc-500'
                    }`} style={{ minWidth: '32px', maxWidth: '40px' }}>
                        {formatTime(duration)}
                    </span>
                </div>

                {/* 音量控制 */}
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            toggleMute();
                        }}
                        onMouseDown={(e) => {
                            e.stopPropagation();
                        }}
                        className={`${variant === 'compact' ? 'p-1' : 'p-1'} rounded transition-colors ${
                            isDark
                                ? `${isMuted ? 'bg-blue-600/30 text-blue-300' : 'text-zinc-300'} hover:bg-zinc-700`
                                : `${isMuted ? 'bg-blue-100 text-blue-700' : 'text-zinc-600'} hover:bg-zinc-200`
                        }`}
                        title={isMuted ? tUi("取消静音") : tUi("静音")}
                        aria-pressed={isMuted}
                    >
                        {isMuted ? <VolumeX size={variant === 'compact' ? 13 : 14} /> : <Volume2 size={variant === 'compact' ? 13 : 14} />}
                    </button>
                    {variant !== 'compact' && (
                        <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.1"
                            value={isMuted ? 0 : volume}
                            onChange={handleVolumeChange}
                            className="w-12 appearance-none cursor-pointer audio-slider shrink-0"
                            style={{
                                background: `linear-gradient(to right, ${
                                    isDark ? '#3b82f6' : '#2563eb'
                                } 0%, ${
                                    isDark ? '#3b82f6' : '#2563eb'
                                } ${currentVolumePercent}%, ${
                                    isDark ? '#27272a' : '#e4e4e7'
                                } ${currentVolumePercent}%, ${
                                    isDark ? '#27272a' : '#e4e4e7'
                                } 100%)`
                            }}
                        />
                    )}
                </div>

                {/* 下载按钮 - 阻止页面导航 */}
                <button
                    type="button"
                    onClick={handleDownloadClick}
                    onMouseDown={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className={`${variant === 'compact' ? 'p-1 opacity-0 group-hover:opacity-100' : 'p-1.5 opacity-100'} rounded transition-colors audio-player-download inline-flex items-center justify-center ${
                        isDark 
                            ? 'hover:bg-zinc-700 text-zinc-300 hover:text-white' 
                            : 'hover:bg-zinc-200 text-zinc-600 hover:text-zinc-900'
                    }`}
                    title={tUi("下载音频")}
                    style={{ cursor: 'pointer' }}
                >
                    <Download size={variant === 'compact' ? 14 : 16} />
                </button>
                {onDownloadAsMp3 && variant !== 'compact' && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onDownloadAsMp3();
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className={`p-1.5 rounded transition-colors inline-flex items-center justify-center text-xs ${
                            isDark 
                                ? 'hover:bg-zinc-700 text-zinc-300 hover:text-white' 
                                : 'hover:bg-zinc-200 text-zinc-600 hover:text-zinc-900'
                        }`}
                        title={tUi("转为 MP3 并下载")}
                        style={{ cursor: 'pointer' }}
                    >
                        MP3
                    </button>
                )}
            </div>
        </div>
    );
};

