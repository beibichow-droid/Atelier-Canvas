/**
 * 可灵 O1 轮询 + RH ComfyUI 自动刷新 + 资源下载完成事件监听 集合 hook
 *
 * 这一组 useEffect 原本写在 src/App.tsx 顶部主组件内，约占 230 行。
 * 它们之间共享同一份 history / setHistory / setNodes 闭包，但与主组件的其他状态完全无关，
 * 因此整体抽出可显著瘦身 App.tsx，且行为与原实现 1:1 等价。
 */

import { useEffect, useMemo, useRef } from 'react';
import type { CanvasNode, HistoryItem } from '../types';
import { isKlingOmniVideoModel } from '../config';
import { applyKlingCanvasCompletion } from './generation/klingCompletionWrites';
import { keepStoredVideoHistoryUrl } from '../utils/globalOssMaterial';
import { failAbandonedGeneratingHistoryItem } from '../utils/historyTaskLifecycle';
import { isGenerationSessionAlive } from '../hooks/useGeneration/generationTaskLifecycle';

export interface UseKlingO1AndDownloadEventsParams {
    history: HistoryItem[];
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    handleRefreshVideo: (item: HistoryItem) => Promise<void> | void;
    autoRefreshRhComfyOnMount: (history: HistoryItem[]) => void;
    autoRefreshInFlightImageTasksOnMount?: (history: HistoryItem[]) => void;
}

export function useKlingO1AndDownloadEvents({
    history,
    setHistory,
    setNodes,
    handleRefreshVideo,
    autoRefreshRhComfyOnMount,
    autoRefreshInFlightImageTasksOnMount,
}: UseKlingO1AndDownloadEventsParams): void {
    // 【新增】使用 ref 保存最新的 history，避免闭包问题
    const historyRef = useRef(history);
    useEffect(() => {
        historyRef.current = history;
    }, [history]);

    const handleRefreshVideoRef = useRef(handleRefreshVideo);
    handleRefreshVideoRef.current = handleRefreshVideo;

    /** 仅当「正在生成的可灵 O1 任务 id 集合」变化时变化；避免 history 每次轮询更新都重跑 effect（定时器反复重建 + 控制台刷屏） */
    const klingO1PollingKey = useMemo(() => {
        return history
            .filter(
                (h) =>
                    h.status === 'generating' &&
                    h.remoteTaskId &&
                    h.apiConfig?.modelId &&
                    isKlingOmniVideoModel(h.apiConfig.modelId)
            )
            .map((h) => h.id)
            .sort()
            .join(',');
    }, [history]);

    // 【新增】自动轮询正在生成中的可灵 O1 任务
    useEffect(() => {
        if (!klingO1PollingKey) {
            return;
        }
        const itemIds = klingO1PollingKey.split(',').filter(Boolean);
        if (import.meta.env.DEV) {
            console.log('[App] 可灵 O1 轮询检查，正在生成的任务数:', itemIds.length);
        }

        const intervals: number[] = [];

        itemIds.forEach((id) => {
            if (import.meta.env.DEV) {
                console.log('[App] 为可灵 O1 任务设置轮询:', id);
            }

            const interval = window.setInterval(async () => {
                const currentHistory = historyRef.current;
                const currentItem = currentHistory.find((h) => h.id === id);

                if (!currentItem) {
                    if (import.meta.env.DEV) {
                        console.log('[App] 可灵 O1 任务不存在，停止轮询:', id);
                    }
                    clearInterval(interval);
                    return;
                }

                if (currentItem.status !== 'generating') {
                    if (import.meta.env.DEV) {
                        console.log('[App] 可灵 O1 任务状态已变化，停止轮询:', {
                            id,
                            status: currentItem.status,
                        });
                    }
                    clearInterval(interval);
                    return;
                }

                if (import.meta.env.DEV) {
                    console.log('[App] 可灵 O1 轮询刷新任务:', id);
                }

                try {
                    await handleRefreshVideoRef.current(currentItem);
                } catch (error) {
                    console.error('[App] 可灵 O1 轮询刷新失败:', error);
                }
            }, 5000);

            intervals.push(interval);
        });

        return () => {
            if (import.meta.env.DEV) {
                console.log('[App] 清理可灵 O1 轮询定时器，数量:', intervals.length);
            }
            intervals.forEach((i) => clearInterval(i));
        };
    }, [klingO1PollingKey]);

    // 【新增】页面加载时自动刷新 RH ComfyUI 未完成/失败任务（解决「后端有记录，前端刷新还是失败」）
    const rhComfyAutoRefreshDone = useRef(false);
    useEffect(() => {
        if (rhComfyAutoRefreshDone.current) return;
        rhComfyAutoRefreshDone.current = true;
        autoRefreshRhComfyOnMount(history);
    }, [history, autoRefreshRhComfyOnMount]);

    const imageAutoRefreshDone = useRef(false);
    useEffect(() => {
        if (imageAutoRefreshDone.current || !autoRefreshInFlightImageTasksOnMount) return;
        const inflight = history.filter((h) => h.status === 'generating' && h.remoteTaskId);
        if (inflight.length === 0) return;
        imageAutoRefreshDone.current = true;
        autoRefreshInFlightImageTasksOnMount(history);
    }, [history, autoRefreshInFlightImageTasksOnMount]);

    useEffect(() => {
        const mountedAt = Date.now();
        const sweep = () => {
            const allowRemoteRefreshGrace = Date.now() - mountedAt < 45_000;
            setHistory((prev) => {
                // 没有生成中的条目时直接返回，不为整个历史新建一份数组
                if (!prev.some((h) => h.status === 'generating')) return prev;
                let changed = false;
                const next = prev.map((h) => {
                    if (h.status !== 'generating') return h;
                    if (isGenerationSessionAlive(String(h.id))) return h;
                    if (allowRemoteRefreshGrace && String(h.remoteTaskId || '').trim()) return h;
                    const failed = failAbandonedGeneratingHistoryItem(h);
                    if (failed !== h) {
                        changed = true;
                        return failed;
                    }
                    return h;
                });
                return changed ? next : prev;
            });
        };
        const timer = window.setInterval(sweep, 30_000);
        return () => window.clearInterval(timer);
    }, [setHistory]);

    // 【新增】监听资源下载完成事件，停止可灵 O1 计时器
    useEffect(() => {
        // 【新增】监听可灵 O1 视频完成事件（最高优先级）
        const handleKlingO1VideoComplete = (e: CustomEvent) => {
            const { taskId, videoUrl, generationTime, sourceNodeId, previewNodeIds, previewSourceModel } = e.detail;

            console.log('[App] 收到 klingO1VideoComplete 事件:', {
                taskId,
                videoUrl: videoUrl?.substring(0, 50),
                generationTime,
                sourceNodeId,
                previewNodeIds,
            });

            // 立即强制更新状态为 completed
            setHistory((prev) => {
                const updated = prev.map((h) => {
                    if (h.id === taskId) {
                        console.log('[App] 可灵 O1 视频完成，强制更新状态:', {
                            id: h.id,
                            oldStatus: h.status,
                            newStatus: 'completed',
                        });
                        return {
                            ...h,
                            status: 'completed' as const,
                            url: keepStoredVideoHistoryUrl(h, videoUrl),
                            progress: 100,
                            generationTime,
                        };
                    }
                    return h;
                });
                return updated;
            });

            // 历史事件继续兼容；画布只接收发送方捕获的来源和目标写入能力。
            applyKlingCanvasCompletion(e.detail);
            // 可灵先回厂商临时链。POS / 其他图床模式下，生成历史只认 videos/ 原片，
            // 不转存就会在灯箱里加载失败。转存完成后换上图床地址，不挡住当前播放。
            if (videoUrl && taskId) {
                void import('../utils/globalOssMaterial').then(async (material) => {
                    const pack = await material.adoptRemoteVideoResultToGlobalOss(videoUrl, taskId);
                    if (!pack) return;
                    const playback = material.pickGenVideoPlaybackUrl(pack, videoUrl, null);
                    setHistory((prev) =>
                        prev.map((h) =>
                            h.id === taskId
                                ? {
                                      ...h,
                                      status: 'completed' as const,
                                      progress: 100,
                                      ...material.historyPatchFromAdoptedVideo(pack, videoUrl),
                                  }
                                : h,
                        ),
                    );
                    if (playback) {
                        applyKlingCanvasCompletion({ ...e.detail, videoUrl: playback });
                    }
                }).catch((error) => {
                    console.warn('[App] 可灵视频转入当前图床失败，历史仍使用厂商链接:', error);
                });
            }
        };

        const handleAssetDownloadComplete = (e: CustomEvent) => {
            const { assetId } = e.detail;

            console.log('[App] 收到 assetDownloadComplete 事件:', assetId);

            // 检查是否是可灵 O1 的任务
            const klingItem = history.find(
                (h) => h.id === assetId && h.apiConfig?.modelId && isKlingOmniVideoModel(h.apiConfig.modelId)
            );

            if (klingItem) {
                console.log('[App] 可灵 O1 资源下载完成，当前状态:', klingItem.status);
                console.log('[App] 强制更新状态为 completed:', assetId);

                // 【新增】确保状态更新为 completed，触发轮询停止
                setHistory((prev) => {
                    const updated = prev.map((h) => {
                        if (h.id === assetId) {
                            console.log('[App] 更新历史项状态:', {
                                id: h.id,
                                oldStatus: h.status,
                                newStatus: 'completed',
                            });
                            return { ...h, status: 'completed' as const, progress: 100 };
                        }
                        return h;
                    });
                    return updated;
                });
            } else {
                // RH ComfyUI 等任务由各自的刷新逻辑处理
                if (import.meta.env.DEV) {
                    const rhItem = history.find(
                        (h) => (h.id === assetId || h.id === assetId.split('_')[0]) && h.modelName === 'RH ComfyUI'
                    );
                    if (rhItem) {
                        console.log('[App] RH ComfyUI 任务资源已下载，由刷新逻辑处理:', assetId);
                    }
                }
            }
        };

        // 【新增】监听所有资源下载完成事件
        const handleAllAssetsDownloadComplete = (e: CustomEvent) => {
            const { taskId } = e.detail;

            console.log('[App] 收到 allAssetsDownloadComplete 事件:', taskId);

            // 检查是否是可灵 O1 的任务
            const klingItem = history.find(
                (h) => h.id === taskId && h.apiConfig?.modelId && isKlingOmniVideoModel(h.apiConfig.modelId)
            );

            if (klingItem) {
                console.log('[App] 可灵 O1 所有资源下载完成，当前状态:', klingItem.status);
                console.log('[App] 强制更新状态为 completed:', taskId);

                // 强制更新状态为 completed，确保 UI 刷新
                setHistory((prev) => {
                    const updated = prev.map((h) => {
                        if (h.id === taskId) {
                            console.log('[App] 更新历史项状态 (all complete):', {
                                id: h.id,
                                oldStatus: h.status,
                                newStatus: 'completed',
                            });
                            return { ...h, status: 'completed' as const, progress: 100 };
                        }
                        return h;
                    });
                    return updated;
                });
            } else {
                // RH ComfyUI 等任务由各自的刷新逻辑处理，此处无需操作
                if (import.meta.env.DEV) {
                    const rhItem = history.find((h) => h.id === taskId && h.modelName === 'RH ComfyUI');
                    if (rhItem) {
                        console.log('[App] RH ComfyUI 任务资源已入队，由刷新逻辑处理:', taskId);
                    }
                }
            }
        };

        window.addEventListener('klingO1VideoComplete', handleKlingO1VideoComplete as EventListener);
        window.addEventListener('assetDownloadComplete', handleAssetDownloadComplete as EventListener);
        window.addEventListener('allAssetsDownloadComplete', handleAllAssetsDownloadComplete as EventListener);

        return () => {
            window.removeEventListener('klingO1VideoComplete', handleKlingO1VideoComplete as EventListener);
            window.removeEventListener('assetDownloadComplete', handleAssetDownloadComplete as EventListener);
            window.removeEventListener('allAssetsDownloadComplete', handleAllAssetsDownloadComplete as EventListener);
        };
    }, [history, setHistory, setNodes]);
}
