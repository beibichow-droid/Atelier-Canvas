/**
 * P0: Video Resource Manager
 * 
 * 视频资源管理器：不可见时完全销毁video元素，可见时重建并恢复状态
 * - 使用 IntersectionObserver 控制可见性
 * - 不可见时销毁 <video> 元素，释放内存
 * - 可见时重建 video 元素并恢复播放状态
 * - 配合 useLazyContent 缓存视频元数据
 * - 【设备分档】低端机不再提取首帧 ImageBitmap（避免占用 GPU 显存导致集显黑屏）
 */

import { useRef, useCallback, useEffect } from 'react';
import { mediaResourceRegistry } from '../utils/mediaResourceRegistry';
import { getDeviceTierConfig } from '../utils/deviceTier';
import { awaitCanvasViewportGestureIdle } from '../utils/canvasDragState';

interface VideoState {
    wasPlaying: boolean;
    currentTime: number;
    src: string;
    preload: HTMLVideoElement['preload'];
    muted: boolean;
    loop: boolean;
    autoplay: boolean;
    // 【深度优化】首帧ImageBitmap（用于快速占位）
    firstFrameBitmap?: ImageBitmap;
    firstFrameBlobUrl?: string; // ImageBitmap转换的blob URL（用于显示）
}

function normalizeVideoPreload(value: string): HTMLVideoElement['preload'] {
    if (value === 'none' || value === 'auto' || value === 'metadata' || value === '') return value;
    return 'metadata';
}

interface UseVideoResourceManagerOptions {
    /** 画布容器ref */
    containerRef: React.RefObject<HTMLDivElement>;
    /** 是否启用 */
    enabled?: boolean;
}

export const useVideoResourceManager = ({
    containerRef,
    enabled = true,
}: UseVideoResourceManagerOptions) => {
    // 存储每个视频的状态和元素引用
    const videoStatesRef = useRef<Map<string, VideoState>>(new Map());
    const videoElementsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
    // 当前是否处于交互状态
    const isInteractingRef = useRef(false);
    // 可见视频ID集合
    const visibleVideoIdsRef = useRef<Set<string>>(new Set());
    // IntersectionObserver
    const observerRef = useRef<IntersectionObserver | null>(null);
    // 视频容器映射（video元素 -> 容器元素）
    const videoContainersRef = useRef<Map<HTMLVideoElement, HTMLElement>>(new Map());
    // 【深度优化】首帧占位图映射（videoId -> 占位图URL）
    const firstFramePlaceholdersRef = useRef<Map<string, string>>(new Map());

    // 初始化 IntersectionObserver
    useEffect(() => {
        if (!enabled) return;

        observerRef.current = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    const video = entry.target as HTMLVideoElement;
                    const videoId = video.getAttribute('data-video-id') || video.id || `video-${Date.now()}`;
                    
                    if (entry.isIntersecting) {
                        visibleVideoIdsRef.current.add(videoId);
                        // 如果不在交互状态，恢复视频
                        if (!isInteractingRef.current) {
                            restoreVideo(videoId);
                        }
                    } else {
                        visibleVideoIdsRef.current.delete(videoId);
                        // 【深度优化】不可见时销毁video元素（异步，不阻塞）
                        destroyVideo(videoId).catch(err => {
                            console.warn('[useVideoResourceManager] Failed to destroy video:', err);
                        });
                    }
                });
            },
            {
                root: containerRef.current,
                rootMargin: '100px', // 提前100px开始加载
                threshold: 0.01,
            }
        );

        return () => {
            observerRef.current?.disconnect();
        };
    }, [containerRef, enabled]);

    /**
     * 【深度优化】提取视频首帧为ImageBitmap
     * 【设备分档】低端机直接返回 null，不再额外占 GPU 显存
     */
    const extractFirstFrame = useCallback(async (video: HTMLVideoElement): Promise<ImageBitmap | null> => {
        // 低端机（集显 + 16GB / 8GB）：跳过首帧提取，避免合成层显存压力
        if (!getDeviceTierConfig().allowVideoFirstFrameBitmap) {
            return null;
        }
        // 画布平移/缩放/拖节点中让出主线程：首帧提取（seek + drawImage + createImageBitmap + toBlob）是同步重活，
        // 多视频任务回填时与 DOM transform 抢帧会造成「粘手」。
        await awaitCanvasViewportGestureIdle();
        try {
            // 保存当前状态
            const wasPlaying = !video.paused;
            const currentTime = video.currentTime;
            
            // 跳转到首帧
            video.currentTime = 0;
            await new Promise(resolve => {
                video.onseeked = resolve;
                video.onerror = resolve;
            });
            
            // 创建canvas提取首帧
            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth || video.clientWidth;
            canvas.height = video.videoHeight || video.clientHeight;
            const ctx = canvas.getContext('2d');
            
            if (ctx && canvas.width > 0 && canvas.height > 0) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const bitmap = await createImageBitmap(canvas);
                
                // 恢复视频状态
                video.currentTime = currentTime;
                if (wasPlaying) {
                    video.play().catch(() => {});
                }
                
                return bitmap;
            }
            
            // 恢复视频状态
            video.currentTime = currentTime;
            if (wasPlaying) {
                video.play().catch(() => {});
            }
            
            return null;
        } catch (error) {
            console.warn('[useVideoResourceManager] Failed to extract first frame:', error);
            return null;
        }
    }, []);
    
    /**
     * 保存视频状态（包含首帧）
     */
    const saveVideoState = useCallback(async (video: HTMLVideoElement, videoId: string): Promise<void> => {
        // 【深度优化】提取首帧ImageBitmap
        const firstFrameBitmap = await extractFirstFrame(video);
        let firstFrameBlobUrl: string | undefined;
        
        if (firstFrameBitmap) {
            // 将ImageBitmap转换为blob URL用于显示
            try {
                const canvas = document.createElement('canvas');
                canvas.width = firstFrameBitmap.width;
                canvas.height = firstFrameBitmap.height;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.drawImage(firstFrameBitmap, 0, 0);
                    canvas.toBlob((blob) => {
                        if (blob) {
                            firstFrameBlobUrl = URL.createObjectURL(blob);
                            firstFramePlaceholdersRef.current.set(videoId, firstFrameBlobUrl);
                            
                            // 注册到媒体资源注册表
                            const nodeId = video.getAttribute('data-node-id');
                            if (nodeId && firstFrameBlobUrl) {
                                mediaResourceRegistry.registerBlobUrl(nodeId, firstFrameBlobUrl);
                                mediaResourceRegistry.registerImageBitmap(nodeId, firstFrameBitmap);
                            }
                        }
                    }, 'image/jpeg', 0.8);
                }
            } catch (error) {
                console.warn('[useVideoResourceManager] Failed to convert first frame to blob:', error);
            }
        }
        
        const state: VideoState = {
            wasPlaying: !video.paused,
            currentTime: video.currentTime,
            src: video.src || video.getAttribute('src') || '',
            preload: normalizeVideoPreload(video.preload),
            muted: video.muted,
            loop: video.loop,
            autoplay: video.autoplay,
            firstFrameBitmap: firstFrameBitmap ?? undefined,
            firstFrameBlobUrl,
        };
        videoStatesRef.current.set(videoId, state);
    }, [extractFirstFrame]);

    /**
     * 【深度优化】销毁视频元素（异步，提取首帧）
     */
    const destroyVideo = useCallback(async (videoId: string): Promise<void> => {
        const video = videoElementsRef.current.get(videoId);
        if (!video) return;

        // 【深度优化】保存状态（包含首帧）- 异步执行
        await saveVideoState(video, videoId);

        // 暂停并清理
        video.pause();
        video.src = '';
        video.srcObject = null;
        video.load();

        // 获取容器
        const container = videoContainersRef.current.get(video);
        if (container) {
            // 【深度优化】创建占位符（优先使用首帧）
            const placeholder = document.createElement('div');
            placeholder.setAttribute('data-video-placeholder', videoId);
            placeholder.style.width = video.style.width || '100%';
            placeholder.style.height = video.style.height || '100%';
            placeholder.style.position = 'relative';
            placeholder.style.overflow = 'hidden';
            
            const state = videoStatesRef.current.get(videoId);
            const firstFrameUrl = state?.firstFrameBlobUrl || firstFramePlaceholdersRef.current.get(videoId);
            
            if (firstFrameUrl) {
                // 使用首帧作为占位图
                const img = document.createElement('img');
                img.src = firstFrameUrl;
                img.style.width = '100%';
                img.style.height = '100%';
                img.style.objectFit = 'contain';
                placeholder.appendChild(img);
                
                // 添加暂停图标（如果视频之前是暂停的）
                if (!state?.wasPlaying) {
                    const pauseIcon = document.createElement('div');
                    pauseIcon.style.position = 'absolute';
                    pauseIcon.style.top = '50%';
                    pauseIcon.style.left = '50%';
                    pauseIcon.style.transform = 'translate(-50%, -50%)';
                    pauseIcon.style.width = '48px';
                    pauseIcon.style.height = '48px';
                    pauseIcon.style.borderRadius = '50%';
                    pauseIcon.style.backgroundColor = 'rgba(0, 0, 0, 0.6)';
                    pauseIcon.style.display = 'flex';
                    pauseIcon.style.alignItems = 'center';
                    pauseIcon.style.justifyContent = 'center';
                    pauseIcon.style.color = '#fff';
                    pauseIcon.style.fontSize = '24px';
                    pauseIcon.innerHTML = '⏸';
                    placeholder.appendChild(pauseIcon);
                }
            } else {
                // 降级：显示文字占位符
                placeholder.style.backgroundColor = '#000';
                placeholder.style.display = 'flex';
                placeholder.style.alignItems = 'center';
                placeholder.style.justifyContent = 'center';
                placeholder.style.color = '#fff';
                placeholder.textContent = '视频已休眠';
            }
            
            // 替换video元素
            container.replaceChild(placeholder, video);
            
            // 清理引用
            videoContainersRef.current.delete(video);
        } else {
            // 如果没有容器，直接移除
            video.remove();
        }

        // 从注册表释放资源
        const nodeId = video.getAttribute('data-node-id');
        if (nodeId) {
            mediaResourceRegistry.registerVideo(nodeId, video);
        }

        // 清理引用
        videoElementsRef.current.delete(videoId);
        observerRef.current?.unobserve(video);
    }, [saveVideoState]);

    /**
     * 【深度优化】恢复视频元素（立即显示首帧，后台异步重建）
     */
    const restoreVideo = useCallback((videoId: string): void => {
        const state = videoStatesRef.current.get(videoId);
        if (!state) return;

        // 查找占位符
        const placeholder = document.querySelector(`[data-video-placeholder="${videoId}"]`) as HTMLElement;
        if (!placeholder) return;

        // 【深度优化】如果视频之前是暂停的，仅保留首帧占位图，不重建video元素
        if (!state.wasPlaying && state.firstFrameBlobUrl) {
            // 保持首帧占位图显示，不重建video
            return;
        }

        // 创建新的video元素
        const video = document.createElement('video');
        video.setAttribute('data-video-id', videoId);
        video.setAttribute('data-node-id', placeholder.getAttribute('data-node-id') || '');
        video.src = state.src;
        video.preload = state.preload;
        video.muted = state.muted;
        video.loop = state.loop;
        video.autoplay = state.autoplay;
        video.currentTime = state.currentTime;
        
        // 复制样式
        if (placeholder.style.width) video.style.width = placeholder.style.width;
        if (placeholder.style.height) video.style.height = placeholder.style.height;

        // 【深度优化】先显示首帧占位图（如果存在），后台加载视频
        if (state.firstFrameBlobUrl) {
            const tempImg = document.createElement('img');
            tempImg.src = state.firstFrameBlobUrl;
            tempImg.style.width = '100%';
            tempImg.style.height = '100%';
            tempImg.style.objectFit = 'contain';
            
            const container = placeholder.parentElement;
            if (container) {
                container.replaceChild(tempImg, placeholder);
                
                // 视频加载完成后替换占位图
                video.addEventListener('loadeddata', () => {
                    if (container.contains(tempImg)) {
                        container.replaceChild(video, tempImg);
                        videoContainersRef.current.set(video, container);
                    }
                }, { once: true });
            }
        } else {
            // 没有首帧，直接替换
            const container = placeholder.parentElement;
            if (container) {
                container.replaceChild(video, placeholder);
                videoContainersRef.current.set(video, container);
            }
        }

        // 注册到观察器
        if (observerRef.current) {
            observerRef.current.observe(video);
        }

        // 保存引用
        videoElementsRef.current.set(videoId, video);

        // 如果之前在播放，恢复播放
        if (state.wasPlaying && !isInteractingRef.current) {
            video.play().catch(() => {});
        }
    }, []);

    // 观察新视频
    const observeVideo = useCallback((video: HTMLVideoElement, nodeId?: string): void => {
        if (!enabled || !observerRef.current) return;
        
        // 检查视频是否在模态框中（z-index >= 100 的元素）
        let parent = video.parentElement;
        let isInModal = false;
        while (parent) {
            const zIndex = window.getComputedStyle(parent).zIndex;
            if (zIndex && parseInt(zIndex) >= 100) {
                isInModal = true;
                break;
            }
            parent = parent.parentElement;
        }
        
        // 跳过模态框中的视频
        if (isInModal) return;
        
        // 生成或获取video ID
        const videoId = video.getAttribute('data-video-id') || 
                       video.id || 
                       `video-${nodeId || 'unknown'}-${Date.now()}`;
        video.setAttribute('data-video-id', videoId);
        if (nodeId) {
            video.setAttribute('data-node-id', nodeId);
        }
        
        // 保存容器引用
        if (video.parentElement) {
            videoContainersRef.current.set(video, video.parentElement);
        }
        
        observerRef.current.observe(video);
        videoElementsRef.current.set(videoId, video);
        
        // 初始化状态
        if (!videoStatesRef.current.has(videoId)) {
            saveVideoState(video, videoId);
        }
    }, [enabled, saveVideoState]);

    // 停止观察视频
    const unobserveVideo = useCallback((video: HTMLVideoElement): void => {
        if (!observerRef.current) return;
        const videoId = video.getAttribute('data-video-id');
        if (videoId) {
            destroyVideo(videoId);
        } else {
            observerRef.current.unobserve(video);
            videoElementsRef.current.forEach((v, id) => {
                if (v === video) {
                    videoElementsRef.current.delete(id);
                }
            });
        }
    }, [destroyVideo]);

    // 冻结所有可见视频（交互开始时调用）
    const freezeAllVideos = useCallback(() => {
        if (!enabled || isInteractingRef.current) return;
        isInteractingRef.current = true;

        const container = containerRef.current;
        if (!container) return;

        // 查找所有视频元素（排除模态框中的视频）
        const videos = container.querySelectorAll('video');
        videos.forEach((video) => {
            // 检查视频是否在模态框中
            let parent = video.parentElement;
            let isInModal = false;
            while (parent) {
                const zIndex = window.getComputedStyle(parent).zIndex;
                if (zIndex && parseInt(zIndex) >= 100) {
                    isInModal = true;
                    break;
                }
                parent = parent.parentElement;
            }
            
            // 跳过模态框中的视频
            if (isInModal) return;
            
            const videoId = video.getAttribute('data-video-id') || `video-${Date.now()}`;
            if (!video.paused) {
                saveVideoState(video, videoId);
                video.pause();
            }
        });
    }, [containerRef, enabled, saveVideoState]);

    // 解冻视频（交互结束时调用）
    const unfreezeVideos = useCallback(() => {
        if (!enabled || !isInteractingRef.current) return;
        isInteractingRef.current = false;

        // 仅恢复可见且之前在播放的视频
        visibleVideoIdsRef.current.forEach((videoId) => {
            const state = videoStatesRef.current.get(videoId);
            if (state?.wasPlaying) {
                const video = videoElementsRef.current.get(videoId);
                if (video) {
                    video.play().catch(() => {});
                } else {
                    // 如果video元素不存在，尝试恢复
                    restoreVideo(videoId);
                }
            }
        });
    }, [enabled, restoreVideo]);

    // 扫描并观察容器内所有视频
    const scanAndObserveVideos = useCallback(() => {
        if (!enabled || !containerRef.current || !observerRef.current) return;
        
        const videos = containerRef.current.querySelectorAll('video');
        videos.forEach((video) => {
            const videoId = video.getAttribute('data-video-id');
            if (!videoId || !videoElementsRef.current.has(videoId)) {
                const nodeId = video.closest('[data-node-id]')?.getAttribute('data-node-id');
                observeVideo(video, nodeId || undefined);
            }
        });
    }, [containerRef, enabled, observeVideo]);

    // 定期扫描新视频（处理动态添加的节点）
    useEffect(() => {
        if (!enabled) return;
        
        // 初始扫描
        const timer = setTimeout(scanAndObserveVideos, 100);
        
        // MutationObserver 监听新增视频
        const mutationObserver = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                mutation.addedNodes.forEach((node) => {
                    if (node instanceof HTMLElement) {
                        const videos = node.querySelectorAll('video');
                        videos.forEach(video => {
                            const nodeId = video.closest('[data-node-id]')?.getAttribute('data-node-id');
                            observeVideo(video, nodeId || undefined);
                        });
                        if (node.tagName === 'VIDEO') {
                            const nodeId = node.closest('[data-node-id]')?.getAttribute('data-node-id');
                            observeVideo(node as HTMLVideoElement, nodeId || undefined);
                        }
                    }
                });
                mutation.removedNodes.forEach((node) => {
                    if (node instanceof HTMLElement) {
                        const videos = node.querySelectorAll('video');
                        videos.forEach(unobserveVideo);
                        if (node.tagName === 'VIDEO') {
                            unobserveVideo(node as HTMLVideoElement);
                        }
                    }
                });
            });
        });

        if (containerRef.current) {
            mutationObserver.observe(containerRef.current, {
                childList: true,
                subtree: true,
            });
        }

        return () => {
            clearTimeout(timer);
            mutationObserver.disconnect();
        };
    }, [containerRef, enabled, scanAndObserveVideos, observeVideo, unobserveVideo]);

    return {
        freezeAllVideos,
        unfreezeVideos,
        observeVideo,
        unobserveVideo,
        isInteractingRef,
    };
};

export default useVideoResourceManager;
