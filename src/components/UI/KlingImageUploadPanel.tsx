/**
 * KlingImageUploadPanel - 可灵 O1 图片上传面板
 * 用于上传图片并在提示词中插入 <<<image_X>>> 标记
 */

import React, { useState, useRef } from 'react';
import { X, Upload, Trash2, Loader2, ImagePlus } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface KlingImageUploadPanelProps {
    isOpen: boolean;
    isDark: boolean;
    currentImages: Array<{ url: string; file: File }>;
    onClose: () => void;
    onConfirm: (images: Array<{ url: string; file: File }>) => void;
    onChange?: (images: Array<{ url: string; file: File }>) => void; // 【新增】实时更新回调
    apiKey: string;
    baseUrl: string;
    maxImages?: number; // 最大图片数量
    /** 勾选 Cloudinary / OSS 时直传图床，不走 /v1/files */
    useOssForUpload?: boolean;
    /** 分镜节点专用：inline 时面板在节点右侧栏内嵌显示 */
    attachMode?: 'floating' | 'inline';
}

export const KlingImageUploadPanel: React.FC<KlingImageUploadPanelProps> = ({
    isOpen,
    isDark,
    currentImages,
    onClose,
    onConfirm,
    onChange, // 【新增】实时更新回调
    apiKey,
    baseUrl,
    maxImages = 7,
    useOssForUpload = false,
    attachMode = 'floating'
}) => {
    useUiLanguage();
    const [images, setImages] = useState<Array<{ url: string; file: File }>>(currentImages);
    const [uploading, setUploading] = useState(false);
    const [uploadProgress, setUploadProgress] = useState<string>('');
    const [isDragging, setIsDragging] = useState(false); // 【新增】拖拽状态
    const fileInputRef = useRef<HTMLInputElement>(null);

    if (!isOpen) return null;

    const uploadSingleImage = async (file: File): Promise<string> => {
        if (useOssForUpload) {
            const { uploadKlingPanelFileToMediaHosting } = await import('../../utils/agentAliyunOssMedia');
            return uploadKlingPanelFileToMediaHosting(file, 'image');
        }

        const formData = new FormData();
        formData.append('file', file);

        const response = await fetch(`${baseUrl}/v1/files`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`
            },
            body: formData
        });

        if (!response.ok) {
            throw new Error(`上传失败: ${response.statusText}`);
        }

        const data = await response.json();
        console.log('[Kling Image] 图片上传成功:', data);

        if (data.url) return data.url;
        if (data.data && data.data.url) return data.data.url;
        console.warn('[Kling Image] 响应中没有 URL，使用 filename:', data.filename);
        return data.filename || '';
    };

    const handleFileSelect = async (files: FileList | null) => {
        if (!files || files.length === 0) return;

        const fileArray = Array.from(files);
        
        // 检查是否超过最大数量
        if (images.length + fileArray.length > maxImages) {
            alert(tUi("最多支持上传 {0} 张图片，当前已有 {1} 张", maxImages, images.length));
            return;
        }

        setUploading(true);
        setUploadProgress(`正在上传 0/${fileArray.length} 张图片...`);

        try {
            const uploadedImages: Array<{ url: string; file: File }> = [];

            for (let i = 0; i < fileArray.length; i++) {
                const file = fileArray[i];
                setUploadProgress(`正在上传 ${i + 1}/${fileArray.length} 张图片...`);

                const imageUrl = await uploadSingleImage(file);

                if (imageUrl) {
                    uploadedImages.push({ url: imageUrl, file });
                }
            }

            setImages([...images, ...uploadedImages]);
            setUploadProgress('');
            
            // 【新增】实时更新回调
            if (onChange) {
                onChange([...images, ...uploadedImages]);
            }
        } catch (error) {
            console.error('[Kling Image] 上传失败:', error);
            alert(tUi("图片上传失败: {0}", error instanceof Error ? error.message : String(error)));
            setUploadProgress('');
        } finally {
            setUploading(false);
        }
    };
    
    // 【新增】处理拖放事件
    const handleDrop = async (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
        
        if (uploading) return;
        
        // 【新增】优先检查是否是从生成历史拖入的数据
        const jsonData = e.dataTransfer.getData('application/json');
        if (jsonData) {
            try {
                const data = JSON.parse(jsonData);
                if (data.type === 'history-item' && data.item) {
                    console.log('[Kling Image] History item dropped:', data.item);
                    
                    // 检查是否是图片类型
                    if (data.item.type !== 'image') {
                        alert(tUi("只支持拖入图片，不支持视频或音频"));
                        return;
                    }
                    
                    // 检查是否超过最大数量
                    if (images.length >= maxImages) {
                        alert(tUi("最多支持上传 {0} 张图片", maxImages));
                        return;
                    }
                    
                    setUploading(true);
                    setUploadProgress('正在处理图片...');
                    
                    try {
                        // 从 URL 获取图片数据
                        const response = await fetch(data.item.url);
                        const blob = await response.blob();
                        
                        // 创建 File 对象
                        const fileName = `history-${Date.now()}.png`;
                        const file = new File([blob], fileName, { type: blob.type || 'image/png' });

                        const imageUrl = await uploadSingleImage(file);

                        if (imageUrl) {
                            const newImages = [...images, { url: imageUrl, file }];
                            setImages(newImages);
                            
                            // 【新增】实时更新回调
                            if (onChange) {
                                onChange(newImages);
                            }
                        }
                        
                        setUploadProgress('');
                    } catch (error) {
                        console.error('[Kling Image] 处理历史图片失败:', error);
                        alert(tUi("图片处理失败: {0}", error instanceof Error ? error.message : String(error)));
                        setUploadProgress('');
                    } finally {
                        setUploading(false);
                    }
                    
                    return;
                }
            } catch (error) {
                console.error('[Kling Image] Failed to parse history item data:', error);
                // 继续处理文件拖放
            }
        }
        
        // 处理从桌面拖入的文件
        const files = e.dataTransfer.files;
        if (files && files.length > 0) {
            await handleFileSelect(files);
        }
    };
    
    // 【新增】处理拖拽进入
    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (!uploading) {
            setIsDragging(true);
        }
    };
    
    // 【新增】处理拖拽离开
    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
    };

    const handleRemoveImage = (index: number) => {
        const newImages = images.filter((_, i) => i !== index);
        setImages(newImages);
        
        // 【新增】实时更新回调
        if (onChange) {
            onChange(newImages);
        }
    };

    const handleConfirm = () => {
        onConfirm(images);
        onClose();
    };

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
            
            {/* 图片上传面板 - 浮动时紧贴节点右侧，inline 时内嵌在右侧栏 */}
            <div
                data-gen-model-overlay-panel
                className={`rounded-lg shadow-2xl border ${
                    isInline ? 'w-full' : 'absolute top-0 left-full ml-4'
                } ${
                    isDark 
                        ? 'bg-zinc-900 border-white/30' 
                        : 'bg-white border-zinc-200'
                }`}
                style={{
                    width: '420px',
                    maxHeight: '90vh',
                    zIndex: 1000,
                    pointerEvents: 'auto'
                }}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
            >
                {/* 头部 - 已移除 */}

                {/* 内容区域 */}
                <div className="p-4 pt-4 space-y-4 overflow-y-auto minimal-scrollbar" style={{ maxHeight: 'calc(90vh - 100px)' }}>
                    {/* 上传区域 */}
                    <div
                        onClick={() => !uploading && fileInputRef.current?.click()}
                        onDrop={handleDrop}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        className={`border-2 border-dashed rounded-lg p-6 cursor-pointer transition-colors ${
                            uploading
                                ? 'opacity-50 cursor-not-allowed'
                                : isDragging
                                    ? isDark
                                        ? 'border-white/50 bg-white/5'
                                        : 'border-blue-500 bg-blue-50'
                                    : isDark
                                        ? 'border-white/20 hover:border-white/40 bg-transparent'
                                        : 'border-zinc-300 hover:border-blue-500 bg-zinc-50'
                        }`}
                    >
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            multiple
                            style={{ display: 'none' }}
                            onChange={(e) => handleFileSelect(e.target.files)}
                            disabled={uploading}
                        />
                        <div className="flex flex-col items-center gap-2">
                            {uploading ? (
                                <>
                                    <Loader2 size={32} className={`animate-spin ${isDark ? 'text-white' : 'text-blue-500'}`} />
                                    <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                        {uploadProgress}
                                    </p>
                                </>
                            ) : (
                                <>
                                    <Upload size={32} className={isDark ? 'text-white/60' : 'text-zinc-400'} />
                                    <p className={`text-xs ${isDark ? 'text-white/70' : 'text-zinc-600'}`}>
                                        {tUi("点击或拖拽上传图片")}</p>
                                    <p className={`text-[10px] ${isDark ? 'text-white/50' : 'text-zinc-400'}`}>
                                        {tUi("支持 JPG、PNG、WebP 等格式，最多 ")}{maxImages}{tUi(" 张")}</p>
                                </>
                            )}
                        </div>
                    </div>

                    {/* 已上传图片列表 */}
                    {images.length > 0 && (
                        <div className="space-y-2">
                            <p className={`text-xs font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                {tUi("已上传图片 (")}{images.length})
                            </p>
                            <div className="grid grid-cols-3 gap-2">
                                {images.map((img, index) => (
                                    <div
                                        key={index}
                                        className={`relative aspect-square rounded-lg overflow-hidden border ${
                                            isDark ? 'border-white/30' : 'border-zinc-200'
                                        }`}
                                    >
                                        <img
                                            src={img.url}
                                            alt={tUi("图片 {0}", index + 1)}
                                            className="w-full h-full object-cover"
                                        />
                                        <div className="absolute inset-0 bg-black/50 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center">
                                            <button
                                                onClick={() => handleRemoveImage(index)}
                                                className="p-1.5 rounded-full bg-red-500 text-white hover:bg-red-600 transition-colors"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                        <div className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-[9px] bg-black/60 text-white">
                                            {index + 1}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* 提示信息 - 极简样式 */}
                    <div className={`text-[10px] space-y-1 ${
                        isDark ? 'text-white/50' : 'text-zinc-500'
                    }`}>
                        <p>{useOssForUpload ? tUi("图片将自动上传至图床（Cloudinary / OSS）") : tUi("图片将自动上传到服务器")}</p>
                        <p>{tUi("确认后会在提示词中插入 ")}{'<<<image_1>>>'}, {'<<<image_2>>>'}{tUi(" 等标记")}</p>
                        <p>{tUi("图片、视频、主体总数不能超过 ")}{maxImages}{tUi(" 个")}</p>
                    </div>
                </div>

                {/* 底部按钮 */}
                <div className={`flex justify-end gap-2 p-3 pt-2 border-t ${
                    isDark ? 'border-white/30' : 'border-zinc-200'
                }`}>
                    <button
                        onClick={onClose}
                        className={`px-3 py-1.5 rounded text-xs transition-colors border ${
                            isDark 
                                ? 'bg-transparent border-white/30 hover:bg-white/5 text-white' 
                                : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border-transparent'
                        }`}
                    >
                        {tUi("取消")}</button>
                    <button
                        onClick={handleConfirm}
                        disabled={images.length === 0}
                        className={`px-4 py-1.5 rounded text-xs transition-colors border ${
                            images.length === 0
                                ? isDark
                                    ? 'bg-transparent border-white/20 text-white/50 cursor-not-allowed'
                                    : 'bg-zinc-600 text-zinc-400 cursor-not-allowed border-transparent'
                                : isDark
                                    ? 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                                    : 'bg-blue-600 hover:bg-blue-500 text-white border-transparent'
                        }`}
                    >
                        {tUi("确认 (")}{images.length})
                    </button>
                </div>
            </div>
        </>
    );
};
