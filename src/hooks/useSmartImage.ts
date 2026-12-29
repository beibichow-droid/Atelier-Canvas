/**
 * useSmartImage - 智能图片加载 Hook
 * 
 * 功能：
 * 1. 根据缩放级别自动选择合适的图片质量
 * 2. 自动生成和缓存缩略图
 * 3. 视口外图片延迟加载
 * 4. 内存优化
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { thumbnailStore } from '../utils/thumbnailStore';

interface UseSmartImageOptions {
    /** 图片源 */
    src: string | undefined;
    /** 节点 ID（用于缓存） */
    nodeId: string;
    /** 当前缩放级别 */
    zoom: number;
    /** 是否在视口内 */
    isInViewport?: boolean;
    /** 是否正在交互（拖拽/缩放） */
    isInteracting?: boolean;
    /** 是否启用缩略图系统 */
    enableThumbnails?: boolean;
}

interface UseSmartImageResult {
    /** 当前应该显示的图片 URL */
    displayUrl: string | undefined;
    /** 是否正在加载 */
    isLoading: boolean;
    /** 当前使用的质量级别 */
    quality: 'thumbnail' | 'preview' | 'original';
    /** 是否有缩略图可用 */
    hasThumbnail: boolean;
    /** 是否有预览图可用 */
    hasPreview: boolean;
}

// 缩放级别阈值
const ZOOM_THRESHOLDS = {
    THUMBNAIL: 0.3,  // zoom < 0.3 使用缩略图
    PREVIEW: 0.8,    // 0.3 <= zoom < 0.8 使用预览图
};

// 防抖延迟
const DEBOUNCE_DELAY = {
    VIEWPORT_ENTER: 0,     // 进入视口后立即加载（修复粘贴/导入延迟）
    ZOOM_CHANGE: 50,       // 缩放变化后延迟切换质量（降低延迟）
};

export function useSmartImage({
    src,
    nodeId,
    zoom,
    isInViewport = true,
    isInteracting = false,
    enableThumbnails = true,
}: UseSmartImageOptions): UseSmartImageResult {
    const [displayUrl, setDisplayUrl] = useState<string | undefined>(undefined);
    const [isLoading, setIsLoading] = useState(false);
    const [quality, setQuality] = useState<'thumbnail' | 'preview' | 'original'>('original');
    const [hasThumbnail, setHasThumbnail] = useState(false);
    const [hasPreview, setHasPreview] = useState(false);
    
    const mountedRef = useRef(true);
    const lastSrcRef = useRef<string | undefined>(undefined);
    const loadingTimerRef = useRef<number | null>(null);
    const thumbnailGeneratedRef = useRef(false);
    
    // 确定目标质量级别
    const getTargetQuality = useCallback((): 'thumbnail' | 'preview' | 'original' => {
        if (!enableThumbnails) return 'original';
        
        // 交互时使用较低质量
        if (isInteracting && zoom < ZOOM_THRESHOLDS.PREVIEW) {
            return zoom < ZOOM_THRESHOLDS.THUMBNAIL ? 'thumbnail' : 'preview';
        }
        
        if (zoom < ZOOM_THRESHOLDS.THUMBNAIL) return 'thumbnail';
        if (zoom < ZOOM_THRESHOLDS.PREVIEW) return 'preview';
        return 'original';
    }, [zoom, isInteracting, enableThumbnails]);
    
    // 生成缩略图（首次加载时）
    useEffect(() => {
        if (!src || !enableThumbnails || thumbnailGeneratedRef.current) return;
        if (!src.startsWith('data:image')) return;
        
        // 检查是否已有缩略图
        if (thumbnailStore.hasThumbnail(nodeId)) {
            setHasThumbnail(true);
            setHasPreview(thumbnailStore.hasPreview(nodeId));
            thumbnailGeneratedRef.current = true;
            return;
        }
        
        // 异步生成缩略图
        const generateThumbnails = async () => {
            try {
                await thumbnailStore.storeWithThumbnails(nodeId, src);
                if (mountedRef.current) {
                    setHasThumbnail(true);
                    setHasPreview(true);
                    thumbnailGeneratedRef.current = true;
                }
            } catch (error) {
                console.warn('[useSmartImage] Failed to generate thumbnails:', error);
            }
        };
        
        // 立即生成缩略图，避免延迟（后台异步处理不会阻塞）
        const timer = setTimeout(generateThumbnails, 0);
        return () => clearTimeout(timer);
    }, [src, nodeId, enableThumbnails]);
    
    // 加载合适质量的图片
    useEffect(() => {
        if (!src) {
            setDisplayUrl(undefined);
            setIsLoading(false);
            return;
        }
        
        // 如果 src 变化，重置状态
        const isNewImage = src !== lastSrcRef.current;
        if (isNewImage) {
            lastSrcRef.current = src;
            thumbnailGeneratedRef.current = false;
            setHasThumbnail(thumbnailStore.hasThumbnail(nodeId));
            setHasPreview(thumbnailStore.hasPreview(nodeId));
            
            // 【关键优化】新图片立即显示原图，无延迟
            setDisplayUrl(src);
            setQuality('original');
            setIsLoading(false);
        }
        
        // 清除之前的定时器
        if (loadingTimerRef.current) {
            clearTimeout(loadingTimerRef.current);
            loadingTimerRef.current = null;
        }
        
        const targetQuality = getTargetQuality();
        
        // 如果不在视口内，延迟加载
        if (!isInViewport) {
            // 视口外使用缩略图或不加载
            if (hasThumbnail) {
                thumbnailStore.getThumbnail(nodeId).then(thumb => {
                    if (mountedRef.current && thumb) {
                        setDisplayUrl(thumb);
                        setQuality('thumbnail');
                    }
                });
            }
            return;
        }
        
        // 【优化】新图片已经立即显示，跳过加载逻辑
        if (isNewImage) {
            return;
        }
        
        // 视口内，根据目标质量加载
        const loadImage = async () => {
            setIsLoading(true);
            
            try {
                let url: string | null = null;
                
                switch (targetQuality) {
                    case 'thumbnail':
                        url = await thumbnailStore.getThumbnail(nodeId);
                        if (url) {
                            setQuality('thumbnail');
                        }
                        break;
                        
                    case 'preview':
                        url = await thumbnailStore.getPreview(nodeId);
                        if (url) {
                            setQuality('preview');
                        } else {
                            // 没有预览图，尝试缩略图
                            url = await thumbnailStore.getThumbnail(nodeId);
                            if (url) setQuality('thumbnail');
                        }
                        break;
                        
                    case 'original':
                    default:
                        url = src;
                        setQuality('original');
                        break;
                }
                
                if (mountedRef.current) {
                    setDisplayUrl(url || src);
                    setIsLoading(false);
                }
            } catch (error) {
                console.warn('[useSmartImage] Load failed:', error);
                if (mountedRef.current) {
                    setDisplayUrl(src);
                    setQuality('original');
                    setIsLoading(false);
                }
            }
        };
        
        // 使用防抖，避免频繁切换
        const delay = isInteracting ? DEBOUNCE_DELAY.ZOOM_CHANGE : DEBOUNCE_DELAY.VIEWPORT_ENTER;
        loadingTimerRef.current = window.setTimeout(loadImage, delay);
        
        return () => {
            if (loadingTimerRef.current) {
                clearTimeout(loadingTimerRef.current);
            }
        };
    }, [src, nodeId, zoom, isInViewport, isInteracting, getTargetQuality, hasThumbnail, hasPreview]);
    
    // 清理
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            if (loadingTimerRef.current) {
                clearTimeout(loadingTimerRef.current);
            }
        };
    }, []);
    
    return {
        displayUrl,
        isLoading,
        quality,
        hasThumbnail,
        hasPreview,
    };
}

export default useSmartImage;
