import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { thumbnailStore } from '../../utils/thumbnailStore';
import { getCanvasImageLoadingProps } from '../../utils/canvasImageDecodePriority';
import { releaseTransientBlobUrlIfUnprotected } from '../../utils/helpers';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface SmartImageProps {
    src: string | undefined;
    displayWidth: number;      // 实际显示宽度（节点宽度）
    displayHeight: number;     // 实际显示高度（节点高度）
    zoom: number;              // 当前缩放级别
    className?: string;
    alt?: string;
    isDark?: boolean;
    style?: React.CSSProperties;
    objectFit?: 'contain' | 'cover' | 'fill';
    quality?: 'auto' | 'low' | 'medium' | 'high' | 'original';  // 画质控制
    /** 是否在视口内（用于优先级调度） */
    isInViewport?: boolean;
    /** 是否处于交互状态（拖拽/缩放时降低处理优先级） */
    isInteracting?: boolean;
    /** 节点 ID（用于缩略图缓存） */
    nodeId?: string;
    /** 是否启用缩略图系统 */
    enableThumbnails?: boolean;
    /** 【性能优化】是否应该加载内容 */
    shouldLoadContent?: boolean;
    /** 【预览裂开修复】blob URL 失效时尝试重新获取；传入 (invalidUrl) => Promise<newUrl | null> */
    onBlobUrlRecovery?: (invalidUrl: string) => Promise<string | null>;
    /** 未传 onBlobUrlRecovery 时：按 assetId 从 assetStore 回源重建 blob */
    blobRecoveryAssetIds?: string[];
}

type LoadingState = 'skeleton' | 'blur' | 'sharp';

// 【性能优化】质量级别 - 显示用缩略图尽量小
const QUALITY_LEVELS = {
    thumbnail: { maxSize: 128, quality: 0.35 },  // 列表/卡片显示
    preview: { maxSize: 256, quality: 0.55 },    // 节点内预览
    full: { maxSize: 800, quality: 0.75 },       // 高清
    original: { maxSize: Infinity, quality: 1 }  // 原图（仅提交/操作时用）
};

/**
 * 智能图片组件
 * - 根据显示尺寸和zoom自动降采样
 * - 骨架屏 → 模糊预览 → 高清图 渐进加载
 * - 内存优化：使用 Blob URL
 * - 队列控制：限制同时处理的图片数量
 * - 优先级调度：视口内图片优先处理
 * - 缩略图系统：自动生成和使用缩略图
 */
export const SmartImage: React.FC<SmartImageProps> = ({
    src,
    displayWidth,
    displayHeight,
    zoom,
    className = '',
    alt = '',
    isDark = false,
    style,
    objectFit = 'contain',
    quality = 'auto',
    isInViewport = true,
    isInteracting = false,
    nodeId,
    enableThumbnails = true,
    shouldLoadContent = true,
    onBlobUrlRecovery,
    blobRecoveryAssetIds
}) => {
    useUiLanguage();
    // 先直接显示 src，避免黑屏；后台再可选做缩略以省内存
    const [fullUrl, setFullUrl] = useState<string | null>(() => {
        // 【立即显示优化】初始化时立即设置src，避免黑屏
        return src || null;
    });
    const [error, setError] = useState(false);
    
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const blobUrlsRef = useRef<string[]>([]);
    const processingRef = useRef(false);
    const componentIdRef = useRef(`img-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`);
    
    // 计算处理优先级（视口内 + 非交互状态 = 高优先级）
    const priority = useMemo(() => {
        let p = 0;
        if (isInViewport) p += 10;
        if (!isInteracting) p += 5;
        if (zoom > 0.5) p += 3;
        return p;
    }, [isInViewport, isInteracting, zoom]);
    
    // 计算实际需要的图片尺寸。【防抖】使用离散 zoom 档位，减少缩放时的重渲染
    const zoomBracket = useMemo(() => {
        if (zoom < 0.25) return 0.2;
        if (zoom < 0.5) return 0.4;
        if (zoom < 0.8) return 0.6;
        if (zoom < 1.2) return 1;
        if (zoom < 1.8) return 1.5;
        return 2;
    }, [zoom]);
    
    const targetSize = useMemo(() => {
        if (!shouldLoadContent) return null;
        
        if (quality !== 'auto') {
            switch (quality) {
                case 'low': return QUALITY_LEVELS.thumbnail;
                case 'medium': return QUALITY_LEVELS.preview;
                case 'high': return QUALITY_LEVELS.full;
                case 'original': return QUALITY_LEVELS.original;
            }
        }
        
        const actualWidth = displayWidth * zoomBracket;
        const actualHeight = displayHeight * zoomBracket;
        const maxDimension = Math.max(actualWidth, actualHeight);
        
        // 【性能优化】显示用缩略图尽量小，降低内存
        if (maxDimension <= 128) {
            return { maxSize: 128, quality: 0.35, useCached: true } as any;
        }
        if (maxDimension <= 256) {
            return { maxSize: 256, quality: 0.55, useCached: true } as any;
        }
        if (maxDimension <= 512) {
            return { maxSize: 512, quality: 0.65, useCached: true } as any;
        }
        if (maxDimension <= 1024) {
            return { maxSize: 1024, quality: 0.72, useCached: true } as any;
        }
        // 显示用统一不超 1024，减轻内存与风扇
        if (maxDimension < 100) return QUALITY_LEVELS.thumbnail;
        if (maxDimension < 280) return QUALITY_LEVELS.preview;
        if (maxDimension < 700) return QUALITY_LEVELS.full;
        return { maxSize: 1024, quality: 0.72, useCached: true } as any;
    }, [displayWidth, displayHeight, zoomBracket, quality, shouldLoadContent]);
    
    // 判断是否需要高画质（用于CSS渲染优化）
    const isHighQuality = quality === 'original' || quality === 'high' || zoom >= 1.3;
    
    // 清理 Blob URLs
    const cleanupBlobUrls = useCallback(() => {
        blobUrlsRef.current.forEach(url => {
            if (url.startsWith('blob:')) {
                URL.revokeObjectURL(url);
            }
        });
        blobUrlsRef.current = [];
    }, []);
    
    /** 【内存】记录降采样产生的 blob URL；挂载期只增不减（卸载才 revoke），加上限逐出最旧（仍在 DOM 渲染的跳过） */
    const pushTrackedBlobUrl = useCallback((url: string) => {
        blobUrlsRef.current.push(url);
        if (blobUrlsRef.current.length > 40) {
            const oldest = blobUrlsRef.current.shift();
            if (oldest && oldest.startsWith('blob:')) {
                releaseTransientBlobUrlIfUnprotected(oldest);
            }
        }
    }, []);
    
    // 【性能优化】组件卸载时清理资源
    useEffect(() => {
        return () => {
            cleanupBlobUrls();
        };
    }, [cleanupBlobUrls]);
    
    // 降采样图片
    const resizeImage = useCallback(async (
        imageSrc: string, 
        maxSize: number, 
        quality: number
    ): Promise<string> => {
        return new Promise((resolve, reject) => {
            const img = new Image();
            // 【修复】移除 crossOrigin 设置，避免 CORS 错误
            // img.crossOrigin = 'anonymous';
            
            img.onload = () => {
                try {
                    // 计算缩放后的尺寸
                    let width = img.naturalWidth;
                    let height = img.naturalHeight;
                    
                    if (width > maxSize || height > maxSize) {
                        const ratio = Math.min(maxSize / width, maxSize / height);
                        width = Math.round(width * ratio);
                        height = Math.round(height * ratio);
                    }
                    
                    // 使用 canvas 进行降采样
                    if (!canvasRef.current) {
                        canvasRef.current = document.createElement('canvas');
                    }
                    const canvas = canvasRef.current;
                    canvas.width = width;
                    canvas.height = height;
                    
                    const ctx = canvas.getContext('2d', { 
                        alpha: true,
                        willReadFrequently: false 
                    });
                    
                    if (!ctx) {
                        resolve(imageSrc);
                        return;
                    }
                    
                    // 启用图像平滑
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'high';
                    ctx.drawImage(img, 0, 0, width, height);
                    
                    // 转换为 Blob
                    canvas.toBlob(
                        (blob) => {
                            if (blob) {
                                const url = URL.createObjectURL(blob);
                                pushTrackedBlobUrl(url);
                                resolve(url);
                            } else {
                                resolve(imageSrc);
                            }
                        },
                        'image/jpeg',
                        quality
                    );
                } catch (err) {
                    // 【修复】静默处理错误，不输出到控制台
                    resolve(imageSrc);
                }
            };
            
            img.onerror = () => {
                // 【修复】静默处理错误，直接返回原图
                resolve(imageSrc);
            };
            
            img.src = imageSrc;
        });
    }, []);
    
    // 【内存优化】严禁用原图做 img src，避免浏览器解码大图占用内存。只显示压缩后的缩略图
    useEffect(() => {
        if (!src || !shouldLoadContent) {
            setFullUrl(null);
            return;
        }
        if (!targetSize) {
            setFullUrl(null);
            return;
        }
        
        const isOriginal = targetSize.maxSize === Infinity || targetSize.quality >= 1;
        const isSmall = typeof src === 'string' && src.startsWith('data:') && src.length < 80 * 1024; // <80KB 可视为小图
        
        if (isOriginal && isSmall) {
            setFullUrl(src);
            return;
        }
        // 大图严禁用原图做 src，用 1024 档位作为显示（双击/提交时再取原图）
        const displayTarget = isOriginal && !isSmall
            ? { maxSize: 1024, quality: 0.72, useCached: true }
            : targetSize;
        
        let cancelled = false;
        
        const loadOptimized = async () => {
            if (!nodeId || !(displayTarget as any).useCached) {
                const url = await resizeImage(src, displayTarget.maxSize, (displayTarget as any).quality ?? 0.78);
                if (!cancelled) {
                    setFullUrl(url);
                    // 【性能修复】禁用媒体资源注册
                    // if (nodeId && url.startsWith('blob:')) {
                    //     mediaResourceRegistry.registerBlobUrl(nodeId, url);
                    // }
                }
                return;
            }
            
            try {
                // 尝试从缓存加载最匹配的缩略图
                const cachedThumbnail = await thumbnailStore.getBestMatchThumbnail(nodeId, displayTarget.maxSize);
                
                if (cachedThumbnail && !cancelled) {
                    // 使用缓存的缩略图
                    setFullUrl(cachedThumbnail);
                    // 【性能修复】禁用媒体资源注册
                    // if (nodeId && cachedThumbnail.startsWith('blob:')) {
                    //     mediaResourceRegistry.registerBlobUrl(nodeId, cachedThumbnail);
                    // }
                } else {
                    // 缓存未命中，实时生成并缓存
                    const url = await resizeImage(src, displayTarget.maxSize, (displayTarget as any).quality ?? 0.78);
                    if (!cancelled) {
                        setFullUrl(url);
                        // 【性能修复】禁用媒体资源注册
                        // if (nodeId && url.startsWith('blob:')) {
                        //     mediaResourceRegistry.registerBlobUrl(nodeId, url);
                        // }
                        // 【深度优化】后台生成并缓存标准化尺寸（不阻塞显示）
                        if (nodeId && src.startsWith('data:image')) {
                            thumbnailStore.generateAndStoreStandardSizes(nodeId, src).catch(() => {});
                        }
                    }
                }
            } catch (error) {
                const url = await resizeImage(src, displayTarget.maxSize, (displayTarget as any).quality ?? 0.78);
                if (!cancelled) {
                    setFullUrl(url);
                    // 【性能修复】禁用媒体资源注册
                    // if (nodeId && url.startsWith('blob:')) {
                    //     mediaResourceRegistry.registerBlobUrl(nodeId, url);
                    // }
                }
            }
        };
        
        loadOptimized();
        
        return () => { cancelled = true; };
    }, [src, targetSize, shouldLoadContent, resizeImage, nodeId]);
    
    // 组件卸载时清理
    useEffect(() => {
        return () => {
            cleanupBlobUrls();
        };
    }, [cleanupBlobUrls]);

    const imgLoadingProps = useMemo(
        () => getCanvasImageLoadingProps(isInViewport && !isInteracting),
        [isInViewport, isInteracting],
    );
    return (
        <div 
            className={`relative overflow-hidden ${className}`}
            style={{ 
                width: '100%', 
                height: '100%',
                ...style 
            }}
        >
            {/* 【修改】直接显示清晰图片，移除骨架屏和模糊预览 */}
            {fullUrl ? (
                <img
                    src={fullUrl}
                    alt={alt}
                    className="absolute inset-0 w-full h-full"
                    style={{
                        objectFit,
                        // 【修改】始终使用高质量渲染
                        imageRendering: 'auto',
                        WebkitFontSmoothing: 'auto',
                    }}
                    draggable={false}
                    {...imgLoadingProps}
                    onError={() => {
                        if (src?.startsWith('blob:') && onBlobUrlRecovery) {
                            onBlobUrlRecovery(src).then((newUrl) => {
                                if (newUrl) {
                                    setFullUrl(newUrl);
                                    setError(false);
                                } else {
                                    setError(true);
                                }
                            }).catch(() => setError(true));
                        } else if (src?.startsWith('blob:') && blobRecoveryAssetIds?.length) {
                            import('../../utils/helpers').then(({ recoverDeadBlobUrl }) =>
                                recoverDeadBlobUrl(src, blobRecoveryAssetIds)
                            ).then((newUrl) => {
                                if (newUrl) {
                                    setFullUrl(newUrl);
                                    setError(false);
                                } else {
                                    setError(true);
                                }
                            }).catch(() => setError(true));
                        } else {
                            setError(true);
                        }
                    }}
                    onDoubleClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        e.nativeEvent.stopImmediatePropagation();
                    }}
                />
            ) : error ? (
                <div 
                    className="flex items-center justify-center"
                    style={{ 
                        width: '100%', 
                        height: '100%',
                        backgroundColor: isDark ? '#27272a' : '#e4e4e7',
                    }}
                >
                    <span className={`text-xs ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {tUi("加载失败")}</span>
                </div>
            ) : null}
        </div>
    );
};

// 添加 shimmer 动画的 CSS（可以放到全局样式中）
const shimmerStyles = `
@keyframes shimmer {
    0% { background-position: -200% 0; }
    100% { background-position: 200% 0; }
}
`;

// 注入样式
if (typeof document !== 'undefined') {
    const styleId = 'smart-image-styles';
    if (!document.getElementById(styleId)) {
        const styleEl = document.createElement('style');
        styleEl.id = styleId;
        styleEl.textContent = shimmerStyles;
        document.head.appendChild(styleEl);
    }
}

export default SmartImage;
