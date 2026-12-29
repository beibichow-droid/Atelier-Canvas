import { validateKlingMotionVideo } from '../../utils/klingMotionVideoValidation';
/**
 * KlingVideoUploadPanel - Kling O1 视频上传面板
 * 在节点旁边展开，支持上传最多10秒的视频
 */

import React, { useState, useRef, useEffect } from 'react';
import { X, Upload, Video, Play, Pause, Trash2 } from 'lucide-react';
import { promptPublicVideoUrlAfterAllUploadsFailed } from '../../utils/referenceVideoUploadFallback';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface KlingVideoUploadPanelProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: (
        file: File, 
        startTime: number, 
        endTime: number, 
        videoUrl?: string,
        referType?: 'base' | 'feature',
        keepOriginalSound?: 'yes' | 'no'
    ) => void;
    isDark?: boolean;
    maxDuration?: number; // 最大时长（秒），默认10秒
    currentVideoFile?: File | null; // 当前已上传的视频文件
    apiKey?: string; // API Key用于上传
    baseUrl?: string; // API基础URL
    /** 勾选 Cloudinary / OSS 时直传图床，不走 /v1/files */
    useOssForUpload?: boolean;
    /** 分镜节点专用：inline 时面板在节点右侧栏内嵌显示 */
    attachMode?: 'floating' | 'inline';
}

export const KlingVideoUploadPanel: React.FC<KlingVideoUploadPanelProps> = ({
    isOpen,
    onClose,
    onConfirm,
    isDark = false,
    maxDuration = 10,
    currentVideoFile = null,
    apiKey,
    baseUrl,
    useOssForUpload = false,
    attachMode = 'floating'
}) => {
    useUiLanguage();
    const [selectedFile, setSelectedFile] = useState<File | null>(currentVideoFile);
    const [videoDuration, setVideoDuration] = useState<number>(0);
    const [currentTime, setCurrentTime] = useState<number>(0);
    const [isPlaying, setIsPlaying] = useState<boolean>(false);
    const [startTime, setStartTime] = useState<number>(0);
    const [endTime, setEndTime] = useState<number>(0);
    const [isDragging, setIsDragging] = useState<'start' | 'end' | null>(null);
    const [dragStartOffset, setDragStartOffset] = useState<number>(0);
    const [framePreview, setFramePreview] = useState<string[]>([]);
    const [uploadError, setUploadError] = useState<string>('');
    const [isUploading, setIsUploading] = useState<boolean>(false);
    const [uploadProgress, setUploadProgress] = useState<string>('');
    const [referType, setReferType] = useState<'base' | 'feature'>('base'); // 视频类型
    const [keepOriginalSound, setKeepOriginalSound] = useState<'yes' | 'no'>('yes'); // 是否保留原声
    const [isDropZoneDragging, setIsDropZoneDragging] = useState<boolean>(false); // 【新增】拖放区域拖拽状态
    
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const timelineRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    // 初始化视频
    useEffect(() => {
        if (!selectedFile || !isOpen) return;

        const video = videoRef.current;
        if (!video) return;

        const url = URL.createObjectURL(selectedFile);
        video.onloadedmetadata = () => {
            const duration = video.duration;
            setVideoDuration(duration);
            
            // 默认选择整个视频（因为已经验证过时长在3-10秒之间）
            setStartTime(0);
            setEndTime(duration);
            
            // 生成帧预览
            generateFramePreview(video, duration);
            
            setUploadError('');
        };
        video.onerror = () => {
            setUploadError('无法读取视频信息，请更换 MP4/MOV 文件');
        };

        video.preload = 'metadata';
        video.src = url;
        video.load();

        return () => {
            URL.revokeObjectURL(url);
            if (video) {
                video.pause();
                video.src = '';
            }
        };
    }, [selectedFile, isOpen, maxDuration]);

    // 生成视频帧预览
    const generateFramePreview = async (video: HTMLVideoElement, duration: number) => {
        const frames: string[] = [];
        const frameCount = 10;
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

    // 处理文件选择
    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        
        await processVideoFile(file);
    };
    
    // 【新增】处理视频文件（统一处理逻辑）
    const processVideoFile = async (file: File) => {
        try {
            await validateKlingMotionVideo(file);
            setSelectedFile(file); setUploadError(''); setIsPlaying(false); setCurrentTime(0);
        } catch (error) {
            setUploadError(error instanceof Error ? error.message : '视频文件验证失败');
        }
    };
    // 【新增】处理拖放事件
    const handleDrop = async (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDropZoneDragging(false);
        
        // 【新增】优先检查是否是从生成历史拖入的数据
        const jsonData = e.dataTransfer.getData('application/json');
        if (jsonData) {
            try {
                const data = JSON.parse(jsonData);
                if (data.type === 'history-item' && data.item) {
                    console.log('[Kling Video] History item dropped:', data.item);
                    
                    // 检查是否是视频类型
                    if (data.item.type !== 'video') {
                        setUploadError('只支持拖入视频，不支持图片或音频');
                        return;
                    }
                    
                    setIsUploading(true);
                    setUploadProgress('正在处理视频...');
                    setUploadError('');
                    
                    try {
                        // 从 URL 获取视频数据
                        const response = await fetch(data.item.url);
                        const blob = await response.blob();
                        
                        // 创建 File 对象
                        const fileName = `history-${Date.now()}.mp4`;
                        const file = new File([blob], fileName, { type: blob.type || 'video/mp4' });
                        
                        // 处理视频文件（验证和设置）
                        await processVideoFile(file);
                        
                        setUploadProgress('');
                    } catch (error) {
                        console.error('[Kling Video] 处理历史视频失败:', error);
                        setUploadError(`视频处理失败: ${error instanceof Error ? error.message : String(error)}`);
                        setUploadProgress('');
                    } finally {
                        setIsUploading(false);
                    }
                    
                    return;
                }
            } catch (error) {
                console.error('[Kling Video] Failed to parse history item data:', error);
                // 继续处理文件拖放
            }
        }
        
        // 处理从桌面拖入的文件
        const file = e.dataTransfer.files[0];
        if (file) {
            await processVideoFile(file);
        }
    };
    
    // 【新增】处理拖拽进入
    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDropZoneDragging(true);
    };
    
    // 【新增】处理拖拽离开
    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDropZoneDragging(false);
    };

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
        const ms = Math.floor((seconds % 1) * 10);
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${ms}`;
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
            const newStart = Math.max(0, Math.min(time, endTime - 3));
            setStartTime(newStart);
        } else {
            const newEnd = Math.min(videoDuration, Math.max(time, startTime + 3));
            setEndTime(newEnd);
        }
    };

    // 处理滑竿拖拽开始
    const handleDragStart = (type: 'start' | 'end', e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        
        if (!timelineRef.current) return;
        
        setIsDragging(type);
        
        const rect = timelineRef.current.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mousePercent = (mouseX / rect.width) * 100;
        const handlePercent = getPosition(type === 'start' ? startTime : endTime);
        setDragStartOffset(mousePercent - handlePercent);
        
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'ew-resize';
    };

    // 处理滑竿拖拽
    useEffect(() => {
        if (!isDragging || !timelineRef.current || !videoDuration) return;

        const handleMouseMove = (e: MouseEvent) => {
            e.preventDefault();
            
            const rect = timelineRef.current!.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mousePercent = (mouseX / rect.width) * 100;
            
            const percent = Math.max(0, Math.min(100, mousePercent - dragStartOffset));
            const time = getTimeFromPosition(percent);

            if (isDragging === 'start') {
                const newStart = Math.max(0, Math.min(time, endTime - 3));
                setStartTime(newStart);
            } else {
                const newEnd = Math.min(videoDuration, Math.max(time, startTime + 3));
                setEndTime(newEnd);
            }
        };

        const handleMouseUp = () => {
            setIsDragging(null);
            setDragStartOffset(0);
            document.body.style.userSelect = '';
            document.body.style.cursor = '';
        };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);

        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isDragging, dragStartOffset, videoDuration, startTime, endTime]);

    // 处理删除视频
    const handleRemoveVideo = () => {
        setSelectedFile(null);
        setVideoDuration(0);
        setCurrentTime(0);
        setIsPlaying(false);
        setStartTime(0);
        setEndTime(0);
        setFramePreview([]);
        setUploadError('');
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    // 确认上传
    const handleConfirm = async () => {
        if (!selectedFile) {
            setUploadError('请先选择视频文件');
            return;
        }
        
        const selectedDuration = endTime - startTime;
        if (selectedDuration < 3) {
            setUploadError('选择的视频片段至少需要 3秒');
            return;
        }
        
        if (selectedDuration > maxDuration) {
            setUploadError(`选择的视频片段不能超过 ${maxDuration}秒`);
            return;
        }
        
        // 上传视频文件
        if (useOssForUpload) {
            try {
                setIsUploading(true);
                setUploadProgress('正在上传至图床...');
                setUploadError('');

                const { uploadKlingPanelFileToMediaHosting } = await import('../../utils/agentAliyunOssMedia');
                const videoUrl = await uploadKlingPanelFileToMediaHosting(selectedFile, 'video');

                console.log('[KlingVideoUpload] 图床上传成功:', videoUrl);
                setUploadProgress('上传成功！');
                onConfirm(selectedFile, startTime, endTime, videoUrl, referType, keepOriginalSound);
                onClose();
            } catch (error: unknown) {
                console.error('[KlingVideoUpload] 图床上传失败:', error);
                setUploadError(error instanceof Error ? error.message : '图床上传失败');
            } finally {
                setIsUploading(false);
                setUploadProgress('');
            }
        } else if (apiKey && baseUrl) {
            try {
                setIsUploading(true);
                setUploadProgress('正在上传视频...');
                setUploadError('');
                
                const formData = new FormData();
                formData.append('file', selectedFile);
                
                const uploadUrl = `${baseUrl}/v1/files`;
                console.log('[KlingVideoUpload] 上传视频到:', uploadUrl);
                
                const response = await fetch(uploadUrl, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                    },
                    body: formData
                });
                
                if (!response.ok) {
                    const errorText = await response.text();
                    throw new Error(`上传失败: ${response.status} ${errorText}`);
                }
                
                const data = await response.json();
                console.log('[KlingVideoUpload] 上传成功，完整响应:', data);
                
                // 构建视频URL - 优先使用 url 字段
                let videoUrl = data.url || data.file_url || data.download_url;
                
                console.log('[KlingVideoUpload] 提取的URL字段:', {
                    url: data.url,
                    file_url: data.file_url,
                    download_url: data.download_url,
                    finalUrl: videoUrl
                });
                
                if (!videoUrl && data.id) {
                    videoUrl = `${baseUrl}/v1/files/${data.id}`;
                    console.log('[KlingVideoUpload] 使用ID构建URL:', videoUrl);
                }
                
                if (!videoUrl) {
                    throw new Error('未能获取视频URL');
                }
                
                console.log('[KlingVideoUpload] 最终视频URL:', videoUrl);
                setUploadProgress('上传成功！');
                
                // 传递文件、片段信息和URL
                console.log('[KlingVideoUpload] 调用onConfirm，参数:', {
                    fileName: selectedFile.name,
                    startTime,
                    endTime,
                    videoUrl,
                    referType,
                    keepOriginalSound
                });
                onConfirm(selectedFile, startTime, endTime, videoUrl, referType, keepOriginalSound);
                onClose();
                
            } catch (error: any) {
                console.error('[KlingVideoUpload] 上传失败:', error);
                try {
                    const publicUrl = await promptPublicVideoUrlAfterAllUploadsFailed(
                        error instanceof Error ? error : new Error(String(error?.message || '视频上传失败'))
                    );
                    setUploadProgress('已使用公网视频链接');
                    onConfirm(selectedFile, startTime, endTime, publicUrl, referType, keepOriginalSound);
                    onClose();
                } catch (e2) {
                    setUploadError(e2 instanceof Error ? e2.message : '视频上传失败');
                } finally {
                    setIsUploading(false);
                    setUploadProgress('');
                }
            }
        } else {
            // 没有API配置，直接传递文件信息
            onConfirm(selectedFile, startTime, endTime, undefined, referType, keepOriginalSound);
            onClose();
        }
    };

    if (!isOpen) return null;

    const selectedDuration = endTime - startTime;

    const isInline = attachMode === 'inline';

    return (
        <>
            {!isInline && (
                <div 
                    className="fixed inset-0 z-[100]"
                    data-kling-overlay-backdrop
                    style={{ backgroundColor: 'rgba(0, 0, 0, 0.3)' }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={onClose}
                />
            )}
            
            {/* 上传面板 - 浮动时紧贴节点右侧，inline 时内嵌在右侧栏 */}
            <div
                ref={containerRef}
                data-gen-model-overlay-panel
                className={`z-[1000] rounded-lg shadow-2xl border ${
                    isInline ? 'w-full' : 'absolute top-0 left-full ml-4 w-[480px]'
                } ${
                    isDark 
                        ? 'bg-zinc-900 border-white/30' 
                        : 'bg-white border-zinc-200'
                }`}
                style={{ pointerEvents: 'auto' }}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
            >
                {/* 头部 - 已移除 */}

                {/* 内容 */}
                <div className="p-4 pt-4">
                    {!selectedFile ? (
                        /* 上传区域 - 极简样式 */
                        <>
                            <div
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                }}
                                onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    fileInputRef.current?.click();
                                }}
                                onDragEnter={handleDragOver}
                                onDrop={handleDrop}
                                onDragOver={handleDragOver}
                                onDragLeave={handleDragLeave}
                                className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-colors ${
                                    isDropZoneDragging
                                        ? isDark
                                            ? 'border-white/50 bg-white/5'
                                            : 'border-blue-500 bg-blue-50'
                                        : isDark 
                                            ? 'border-white/30 hover:border-white/50 bg-transparent' 
                                            : 'border-zinc-300 hover:border-zinc-400 bg-zinc-50'
                                }`}
                            >
                                <div className="flex flex-col items-center gap-3">
                                    <div className={`p-4 rounded-full ${
                                        isDark ? 'bg-transparent' : 'bg-blue-50'
                                    }`}>
                                        <Upload size={32} className={isDark ? 'text-white/60' : 'text-blue-500'} />
                                    </div>
                                    <div>
                                        <p className={`text-sm font-medium mb-1 ${
                                            isDark ? 'text-white' : 'text-zinc-800'
                                        }`}>
                                            {tUi("点击或拖拽上传视频")}</p>
                                        <p className={`text-xs ${
                                            isDark ? 'text-white/50' : 'text-zinc-600'
                                        }`}>
                                            {tUi("仅支持 MP4/MOV 格式，3-10秒，720-2160px，最大 20MB")}</p>
                                    </div>
                                </div>
                            </div>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept=".mp4,.mov,video/mp4,video/quicktime"
                                onChange={handleFileSelect}
                                className="hidden"
                            />
                            {uploadError && (
                                <div className={`text-xs p-2 rounded mt-3 ${
                                    isDark 
                                        ? 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20' 
                                        : 'bg-yellow-50 text-yellow-700 border border-yellow-200'
                                }`}>
                                    {uploadError}
                                </div>
                            )}
                            {isUploading && uploadProgress && (
                                <div className={`text-xs p-2 rounded mt-3 text-center ${
                                    isDark 
                                        ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' 
                                        : 'bg-blue-50 text-blue-700 border border-blue-200'
                                }`}>
                                    {uploadProgress}
                                </div>
                            )}
                        </>
                    ) : (
                        /* 视频预览和编辑区域 */
                        <>
                            {/* 视频信息和删除按钮 */}
                            <div className="flex items-center justify-between mb-3">
                                <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                    <p className="font-medium truncate max-w-[300px]">{selectedFile.name}</p>
                                    <p className="mt-0.5">
                                        {tUi("时长: ")}{formatTime(videoDuration)}{tUi(" | 大小: ")}{(selectedFile.size / 1024 / 1024).toFixed(2)} MB
                                    </p>
                                </div>
                                <button
                                    onClick={handleRemoveVideo}
                                    className={`p-2 rounded transition-colors ${
                                        isDark 
                                            ? 'hover:bg-red-500/10 text-red-400' 
                                            : 'hover:bg-red-50 text-red-500'
                                    }`}
                                    title={tUi("删除视频")}
                                >
                                    <Trash2 size={16} />
                                </button>
                            </div>

                            {/* 视频预览窗口 */}
                            <div className={`mb-3 rounded-lg overflow-hidden border ${
                                isDark ? 'border-zinc-700 bg-zinc-900' : 'border-zinc-200 bg-zinc-100'
                            }`}>
                                <video
                                    ref={videoRef}
                                    className="w-full h-auto"
                                    style={{ maxHeight: '240px' }}
                                />
                            </div>

                            {/* 播放控制 */}
                            <div className="flex items-center gap-3 mb-3">
                                <button
                                    onClick={handlePlayPause}
                                    className={`p-2 rounded-full transition-colors ${
                                        isDark 
                                            ? 'bg-blue-600 hover:bg-blue-500 text-white' 
                                            : 'bg-blue-500 hover:bg-blue-600 text-white'
                                    }`}
                                >
                                    {isPlaying ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}
                                </button>
                                <div className="flex-1">
                                    <div className={`text-xs font-mono ${
                                        isDark ? 'text-zinc-300' : 'text-zinc-700'
                                    }`}>
                                        {formatTime(currentTime)} / {formatTime(videoDuration)}
                                    </div>
                                    <div className={`text-xs mt-0.5 ${
                                        isDark ? 'text-zinc-400' : 'text-zinc-600'
                                    }`}>
                                        {tUi("已选: ")}{selectedDuration.toFixed(1)}s
                                        {selectedDuration >= 3 && selectedDuration <= maxDuration ? (
                                            <span className="text-green-500 ml-1">✓</span>
                                        ) : (
                                            <span className="text-red-500 ml-1">{tUi("需要 3-")}{maxDuration}s</span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* 视频帧预览时间轴 */}
                            <div
                                ref={timelineRef}
                                className={`relative rounded-lg mb-3 cursor-pointer overflow-hidden ${
                                    isDark ? 'bg-zinc-900' : 'bg-zinc-100'
                                }`}
                                style={{ height: '80px' }}
                                onClick={handleTimelineClick}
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

                                {/* 播放指针 */}
                                {currentTime >= startTime && currentTime <= endTime && (
                                    <div
                                        className="absolute top-0 bottom-0 w-0.5 bg-white shadow-lg pointer-events-none z-20"
                                        style={{ left: `${getPosition(currentTime)}%` }}
                                    >
                                        <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-white shadow-lg" />
                                    </div>
                                )}

                                {/* 开始手柄 */}
                                <div
                                    className="absolute top-0 bottom-0 w-1 bg-blue-500 cursor-ew-resize z-30 hover:w-1.5 transition-all"
                                    style={{ left: `${getPosition(startTime)}%` }}
                                    onMouseDown={(e) => handleDragStart('start', e)}
                                >
                                    <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-xs font-mono whitespace-nowrap text-blue-500">
                                        {formatTime(startTime)}
                                    </div>
                                </div>

                                {/* 结束手柄 */}
                                <div
                                    className="absolute top-0 bottom-0 w-1 bg-blue-500 cursor-ew-resize z-30 hover:w-1.5 transition-all"
                                    style={{ left: `${getPosition(endTime)}%` }}
                                    onMouseDown={(e) => handleDragStart('end', e)}
                                >
                                    <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-xs font-mono whitespace-nowrap text-blue-500">
                                        {formatTime(endTime)}
                                    </div>
                                </div>
                            </div>

                            {/* 提示信息 */}
                            <div className={`text-xs text-center mb-3 ${
                                isDark ? 'text-zinc-400' : 'text-zinc-600'
                            }`}>
                                {tUi("拖动时间轴两端调整视频片段，需选择 3-")}{maxDuration}{tUi("秒")}</div>

                            {/* 视频选项 */}
                            <div className={`space-y-2 mb-3 p-3 rounded-lg border ${
                                isDark ? 'bg-zinc-900/30 border-zinc-700' : 'bg-zinc-50 border-zinc-200'
                            }`}>
                                {/* 视频类型选择 */}
                                <div className="flex items-center justify-between">
                                    <span className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                        {tUi("视频类型")}</span>
                                    <div className="flex items-center gap-3">
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="radio"
                                                name="referType"
                                                value="base"
                                                checked={referType === 'base'}
                                                onChange={(e) => setReferType('base')}
                                                className="w-3.5 h-3.5 cursor-pointer"
                                            />
                                            <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                                {tUi("待编辑视频")}</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="radio"
                                                name="referType"
                                                value="feature"
                                                checked={referType === 'feature'}
                                                onChange={(e) => setReferType('feature')}
                                                className="w-3.5 h-3.5 cursor-pointer"
                                            />
                                            <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                                {tUi("特征参考视频")}</span>
                                        </label>
                                    </div>
                                </div>

                                {/* 保留原声选择 */}
                                <div className="flex items-center justify-between">
                                    <span className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                        {tUi("保留原声")}</span>
                                    <div className="flex items-center gap-3">
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="radio"
                                                name="keepOriginalSound"
                                                value="yes"
                                                checked={keepOriginalSound === 'yes'}
                                                onChange={(e) => setKeepOriginalSound('yes')}
                                                className="w-3.5 h-3.5 cursor-pointer"
                                            />
                                            <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                                {tUi("是")}</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="radio"
                                                name="keepOriginalSound"
                                                value="no"
                                                checked={keepOriginalSound === 'no'}
                                                onChange={(e) => setKeepOriginalSound('no')}
                                                className="w-3.5 h-3.5 cursor-pointer"
                                            />
                                            <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                                {tUi("否")}</span>
                                        </label>
                                    </div>
                                </div>
                            </div>

                            {/* 错误提示 */}
                            {uploadError && (
                                <div className={`text-xs p-2 rounded mb-3 ${
                                    isDark 
                                        ? 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20' 
                                        : 'bg-yellow-50 text-yellow-700 border border-yellow-200'
                                }`}>
                                    {uploadError}
                                </div>
                            )}
                            
                            {/* 上传进度 */}
                            {isUploading && uploadProgress && (
                                <div className={`text-xs p-2 rounded mb-3 text-center ${
                                    isDark 
                                        ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' 
                                        : 'bg-blue-50 text-blue-700 border border-blue-200'
                                }`}>
                                    {uploadProgress}
                                </div>
                            )}
                        </>
                    )}
                </div>

                {/* 底部按钮 */}
                <div className={`flex justify-end gap-2 px-4 py-3 border-t ${
                    isDark ? 'border-white/30' : 'border-zinc-200'
                }`}>
                    <button
                        onClick={onClose}
                        disabled={isUploading}
                        className={`px-4 py-2 rounded text-sm transition-colors border ${
                            isUploading
                                ? isDark
                                    ? 'bg-transparent border-white/20 text-white/50 cursor-not-allowed'
                                    : 'bg-zinc-400 text-zinc-200 cursor-not-allowed border-transparent'
                                : isDark 
                                    ? 'bg-transparent border-white/30 hover:bg-white/5 text-white' 
                                    : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border-transparent'
                        }`}
                    >
                        {tUi("取消")}</button>
                    {selectedFile && (
                        <button
                            onClick={handleConfirm}
                            disabled={!selectedFile || selectedDuration < 3 || selectedDuration > maxDuration || isUploading}
                            className={`px-4 py-2 rounded text-sm transition-colors border ${
                                selectedFile && selectedDuration >= 3 && selectedDuration <= maxDuration && !isUploading
                                    ? isDark
                                        ? 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                                        : 'bg-blue-600 hover:bg-blue-500 text-white border-transparent'
                                    : isDark
                                        ? 'bg-transparent border-white/20 text-white/50 cursor-not-allowed'
                                        : 'bg-zinc-400 text-zinc-200 cursor-not-allowed border-transparent'
                            }`}
                        >
                            {isUploading ? tUi("上传中...") : tUi("确认上传")}
                        </button>
                    )}
                </div>
            </div>
        </>
    );
};
