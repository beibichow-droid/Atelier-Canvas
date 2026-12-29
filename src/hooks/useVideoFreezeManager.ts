/**
 * P0: Video Freeze Manager
 * 
 * 交互期间冻结视频帧，交互结束后恢复
 * - 使用 IntersectionObserver 控制可见性
 * - 交互时 pause() 保留当前帧（不隐藏）
 * - 交互结束仅恢复可见视频
 */

import { useRef, useCallback, useEffect } from 'react';
import {
    isCanvasViewInteracting,
    subscribeCanvasPanActivity,
    subscribeCanvasViewInteracting,
    subscribeCanvasZoomActivity,
} from '../utils/canvasDragState';
import { setGenerationDecorationExternalFreeze } from '../utils/canvasGenerationDecorationPlayback';

interface VideoState {
    /** 仅当用户曾用控件明确点过播放（data-user-controlled + data-user-playing）时为 true，避免拖动画布后误 resume */
    wasPlaying: boolean;
    currentTime: number;
}

const userExplicitlyWantsVideoPlaying = (video: HTMLVideoElement): boolean =>
    video.getAttribute('data-user-controlled') === 'true' &&
    video.getAttribute('data-user-playing') === 'true';

/** 灯箱/对话框里的视频不进画布冻结。用选择器，禁止 getComputedStyle：那会强制重算整棵已脏样式。 */
const OVERLAY_VIDEO_SELECTOR =
    '[role="dialog"], .sketch-modal-overlay, .sketch-assets-overlay, .sketch-lightbox, .sketch-lightbox-overlay';

function isOverlayVideo(video: HTMLVideoElement): boolean {
    return typeof video.closest === 'function' && !!video.closest(OVERLAY_VIDEO_SELECTOR);
}

interface UseVideoFreezeManagerOptions {
    /** 画布容器ref */
    containerRef: React.RefObject<HTMLDivElement>;
    /** 是否启用 */
    enabled?: boolean;
}

export const useVideoFreezeManager = ({
    containerRef,
    enabled = true,
}: UseVideoFreezeManagerOptions) => {
    // 存储每个视频的状态
    const videoStatesRef = useRef<Map<HTMLVideoElement, VideoState>>(new Map());
    // 当前是否处于交互状态
    const isInteractingRef = useRef(false);
    // 手动冻结（分组执行、全屏遮罩、框选）与画布交互冻结分别记账，
    // 避免其中一方先结束时误恢复另一方仍需要冻结的视频。
    const manualFreezeRequestedRef = useRef(false);
    const freezeLeasesRef = useRef(new Set<object>());
    const canvasInteractionActiveRef = useRef(false);
    // 可见视频集合
    const visibleVideosRef = useRef<Set<HTMLVideoElement>>(new Set());
    // 每个视频挂载的 pause 监听（用于区分用户主动暂停与冻结触发的程序化暂停）
    const pauseHandlersRef = useRef<Map<HTMLVideoElement, () => void>>(new Map());
    // 本次程序化 pause() 的目标视频：其随后异步派发的 pause 事件不应被当作「用户主动暂停」
    const programmaticPauseSetRef = useRef<WeakSet<HTMLVideoElement>>(new WeakSet());
    // IntersectionObserver
    const observerRef = useRef<IntersectionObserver | null>(null);

    const pauseVideoPreservingIntent = useCallback((
        video: HTMLVideoElement,
        preserveStoredIntent = false,
    ) => {
        // pause() 会触发节点的 onPause 并把 data-user-playing 改成 false。
        // 同一次冻结中的后续 IO/Mutation 回调必须沿用首次记录，否则会丢失“交互结束后应恢复”的意图。
        const stored = videoStatesRef.current.get(video);
        const explicitlyPlaying = userExplicitlyWantsVideoPlaying(video);
        // 一旦记录过「用户想播放」，本次冻结沿用该意图（粘性 true）。
        // 否则 resume 被自动播放策略拒绝后，程序化 pause 触发的 onPause 会把 data-user-playing 置 false，
        // 下一次冻结重算时把意图从 true 覆盖为 false → 用户明确播放的视频永久不再恢复。
        const wantPlay = stored?.wasPlaying
            ? true
            : (preserveStoredIntent && stored ? stored.wasPlaying : explicitlyPlaying);
        if (!video.paused) {
            programmaticPauseSetRef.current.add(video);
            video.pause();
        }
        videoStatesRef.current.set(video, {
            wasPlaying: wantPlay,
            currentTime: video.currentTime,
        });
        // 装饰播放器有独立的手势暂停，记录本冻结器的所有权，避免松手提前恢复。
        setGenerationDecorationExternalFreeze(video, true);
    }, []);

    // 初始化 IntersectionObserver
    useEffect(() => {
        if (!enabled) return;

        observerRef.current = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    const video = entry.target as HTMLVideoElement;
                    if (entry.isIntersecting) {
                        visibleVideosRef.current.add(video);
                        if (isInteractingRef.current) {
                            // 交互过程中刚进入视口的视频也必须保持暂停，避免新解码任务抢占帧预算。
                            pauseVideoPreservingIntent(video, true);
                        } else {
                            setGenerationDecorationExternalFreeze(video, false);
                            // 如果不在交互状态且用户曾明确要播放，恢复播放
                            const state = videoStatesRef.current.get(video);
                            if (state?.wasPlaying && video.dataset.canvasHoverPlayback !== 'true') {
                                video.play().catch(() => {});
                            }
                        }
                    } else {
                        visibleVideosRef.current.delete(video);
                        // 不可见时暂停；仅记录「用户明确要播」才在回到视口后恢复
                        pauseVideoPreservingIntent(video, isInteractingRef.current);
                        video.preload = 'metadata';
                    }
                });
            },
            {
                root: containerRef.current,
                rootMargin: '50px', // 多节点时减少预加载范围，降低解码/绘制（200-400 图素场景）
                threshold: 0.01,
            }
        );

        return () => {
            observerRef.current?.disconnect();
        };
    }, [containerRef, enabled, pauseVideoPreservingIntent]);

    // 观察新视频
    const observeVideo = useCallback((video: HTMLVideoElement) => {
        if (!enabled || !observerRef.current || isOverlayVideo(video)) return;
        
        observerRef.current.observe(video);
        if (isInteractingRef.current) {
            pauseVideoPreservingIntent(video, true);
        }
        // 初始化状态（未点播放的暂停/静音预览不记为 wasPlaying）
        if (!videoStatesRef.current.has(video)) {
            videoStatesRef.current.set(video, {
                wasPlaying: userExplicitlyWantsVideoPlaying(video),
                currentTime: video.currentTime,
            });
        }
        // 用户主动暂停（非冻结/非离屏触发）时清除「应恢复播放」意图，避免粘性 true 让用户手动暂停的视频又被恢复。
        if (!pauseHandlersRef.current.has(video)) {
            const onUserPause = () => {
                // 冻结/离屏导致的程序化暂停不视为用户意图变更
                if (programmaticPauseSetRef.current.has(video)) {
                    programmaticPauseSetRef.current.delete(video);
                    return;
                }
                if (isInteractingRef.current || manualFreezeRequestedRef.current) return;
                const st = videoStatesRef.current.get(video);
                if (st) st.wasPlaying = false;
            };
            video.addEventListener('pause', onUserPause);
            pauseHandlersRef.current.set(video, onUserPause);
        }
    }, [enabled, pauseVideoPreservingIntent]);

    // 停止观察视频
    const unobserveVideo = useCallback((video: HTMLVideoElement) => {
        if (!observerRef.current) return;
        observerRef.current.unobserve(video);
        videoStatesRef.current.delete(video);
        visibleVideosRef.current.delete(video);
        const handler = pauseHandlersRef.current.get(video);
        if (handler) {
            video.removeEventListener('pause', handler);
            pauseHandlersRef.current.delete(video);
        }
    }, []);

    /**
     * 画布平移/缩放/拖节点的热路径只遍历 IntersectionObserver 已确认在视口内的视频，
     * 不再 querySelectorAll + 逐层 getComputedStyle，避免为了暂停媒体反而卡住交互首帧。
     */
    const freezeVisibleVideosForCanvasInteraction = useCallback(() => {
        if (!enabled || isInteractingRef.current) return;
        isInteractingRef.current = true;

        visibleVideosRef.current.forEach((video) => pauseVideoPreservingIntent(video));
    }, [enabled, pauseVideoPreservingIntent]);

    // 手动冻结仍扫描画布中的视频，覆盖刚挂载、IntersectionObserver 尚未回调的媒体。
    const freezeVideos = useCallback(() => {
        if (!enabled) return;
        if (isInteractingRef.current) return;
        isInteractingRef.current = true;

        const container = containerRef.current;
        if (!container) return;

        // 查找所有视频元素（排除模态框中的视频）
        const videos = container.querySelectorAll('video');
        videos.forEach((video) => {
            if (isOverlayVideo(video)) return;
            pauseVideoPreservingIntent(video);
        });
    }, [containerRef, enabled, pauseVideoPreservingIntent]);

    const resumeVideosIfAllowed = useCallback(() => {
        if (
            !enabled ||
            !isInteractingRef.current ||
            manualFreezeRequestedRef.current ||
            freezeLeasesRef.current.size > 0 ||
            canvasInteractionActiveRef.current
        ) {
            return;
        }
        isInteractingRef.current = false;

        // 仅恢复用户曾明确点击播放的视频（wasPlaying 在 freeze 时已按 data-user-* 写入）
        visibleVideosRef.current.forEach((video) => {
            setGenerationDecorationExternalFreeze(video, false);
            const state = videoStatesRef.current.get(video);
            if (state?.wasPlaying && video.dataset.canvasHoverPlayback !== 'true') {
                video.play().catch(() => {});
            }
        });
    }, [enabled]);

    const freezeAllVideos = useCallback(() => {
        if (!enabled) return;
        manualFreezeRequestedRef.current = true;
        freezeVideos();
    }, [enabled, freezeVideos]);

    /** 每个异步任务只释放自己的冻结，不能解除其他任务或交互的冻结。 */
    const acquireVideoFreeze = useCallback(() => {
        if (!enabled) return () => {};
        const lease = {};
        freezeLeasesRef.current.add(lease);
        freezeVideos();
        return () => {
            if (!freezeLeasesRef.current.delete(lease)) return;
            resumeVideosIfAllowed();
        };
    }, [enabled, freezeVideos, resumeVideosIfAllowed]);

    // 解除手动冻结；若画布仍在交互，交给统一订阅在真正结束时恢复。
    const unfreezeVideos = useCallback(() => {
        manualFreezeRequestedRef.current = false;
        resumeVideosIfAllowed();
    }, [resumeVideosIfAllowed]);

    // 平移起手是 skipNotify，不会通知 view-interacting。
    // 视频冻结改听 pan/zoom activity，跟 ref 走，不触发整树 setState。
    useEffect(() => {
        if (!enabled) return;
        const sync = () => {
            const active = isCanvasViewInteracting();
            canvasInteractionActiveRef.current = active;
            if (active) {
                freezeVisibleVideosForCanvasInteraction();
                return;
            }
            resumeVideosIfAllowed();
        };
        const unsubView = subscribeCanvasViewInteracting(sync);
        const unsubPan = subscribeCanvasPanActivity(sync);
        const unsubZoom = subscribeCanvasZoomActivity(sync);
        return () => {
            unsubView();
            unsubPan();
            unsubZoom();
        };
    }, [enabled, freezeVisibleVideosForCanvasInteraction, resumeVideosIfAllowed]);

    // 扫描并观察容器内所有视频
    const scanAndObserveVideos = useCallback(() => {
        if (!enabled || !containerRef.current || !observerRef.current) return;
        
        const videos = containerRef.current.querySelectorAll('video');
        videos.forEach((video) => {
            if (!videoStatesRef.current.has(video)) {
                observeVideo(video);
            }
        });
    }, [containerRef, enabled, observeVideo]);

    // 定期扫描新视频（处理动态添加的节点）
    // 【性能】原先在根级 MutationObserver 回调中对每个 addedNodes/removedNodes 同步跑
    // querySelectorAll('video')，平移/缩放批量挂载 50~150 个节点时会在微任务里执行上百次全子树扫描。
    // 改为仅在发生子节点增删时合并防抖（并在交互期后/空闲帧执行单次轻量扫描 + 清理已脱离 DOM 的视频）。
    useEffect(() => {
        if (!enabled) return;

        let scanTimer: ReturnType<typeof setTimeout> | null = null;
        let idleHandle: number | null = null;

        const runReconcile = () => {
            scanTimer = null;
            idleHandle = null;
            if (!enabled || !containerRef.current || !observerRef.current) return;
            // 先清理已从 DOM 卸载的视频元素，避免弱/强引用残留
            videoStatesRef.current.forEach((_state, video) => {
                if (!video.isConnected) {
                    unobserveVideo(video);
                }
            });
            scanAndObserveVideos();
        };

        const scheduleReconcile = (delayMs = 180) => {
            if (scanTimer !== null || idleHandle !== null) return;
            scanTimer = setTimeout(() => {
                scanTimer = null;
                const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
                if (typeof ric === 'function') {
                    idleHandle = ric(runReconcile, { timeout: 300 });
                } else {
                    runReconcile();
                }
            }, delayMs);
        };

        // 初始扫描
        scheduleReconcile(120);

        const mutationObserver = new MutationObserver((mutations) => {
            // 只要有任意 DOM 元素增删，直接预约一次合并后的单次扫描，不在微任务内逐节点跑 querySelectorAll
            for (let i = 0; i < mutations.length; i++) {
                const m = mutations[i]!;
                if (m.addedNodes.length > 0 || m.removedNodes.length > 0) {
                    scheduleReconcile(180);
                    return;
                }
            }
        });

        if (containerRef.current) {
            mutationObserver.observe(containerRef.current, {
                childList: true,
                subtree: true,
            });
        }

        return () => {
            if (scanTimer !== null) clearTimeout(scanTimer);
            const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
            if (idleHandle !== null && typeof cic === 'function') cic(idleHandle);
            mutationObserver.disconnect();
        };
    }, [containerRef, enabled, scanAndObserveVideos, observeVideo, unobserveVideo]);

    return {
        acquireVideoFreeze,
        freezeAllVideos,
        unfreezeVideos,
        observeVideo,
        unobserveVideo,
        isInteractingRef,
    };
};

export default useVideoFreezeManager;
