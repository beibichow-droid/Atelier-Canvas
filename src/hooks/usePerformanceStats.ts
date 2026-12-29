/**
 * 性能统计 Hook
 *
 * 面板开启时连续 rAF 计量帧间隔，约 100ms 上报一次。
 * 仅在监控面板打开时运行，避免空闲常驻每帧循环。
 */

import { useState, useEffect, useRef } from 'react';
import type { RenderQuality } from './useVisibleNodes';
import { getDisplayFrameIntervalAsync } from '../utils/displayRefreshRate';

interface PerformanceStats {
    totalNodes: number;
    visibleNodes: number;
    currentFPS: number;
    avgFPS: number;
    displayRefreshRate: number;
    qualityDistribution: {
        low: number;
        medium: number;
        high: number;
    };
}

export interface FpsSamplePayload {
    currentFPS: number;
    avgFPS: number;
    displayRefreshRate: number;
}

interface UsePerformanceStatsParams {
    totalNodes: number;
    visibleNodes: number;
    nodeQualityMap: Map<string, RenderQuality>;
    enabled?: boolean;
    /** 提供时 FPS 数字走 DOM 直写，避免每 100ms setState 触发面板 React 重绘 */
    onFpsSample?: (sample: FpsSamplePayload) => void;
}

export const FPS_REPORT_INTERVAL_MS = 100;
/** @deprecated 已改为连续采样，保留导出以免旧测试引用断裂 */
export const FPS_BURST_SAMPLE_MS = 72;

export function fpsFromWindows(windows: ReadonlyArray<{ frames: number; elapsedMs: number }>): number {
    let frames = 0, elapsedMs = 0;
    for (const sample of windows) { frames += sample.frames; elapsedMs += sample.elapsedMs; }
    return elapsedMs > 0 ? frames * 1000 / elapsedMs : 0;
}

export const usePerformanceStats = ({
    totalNodes,
    visibleNodes,
    nodeQualityMap,
    enabled = true,
    onFpsSample,
}: UsePerformanceStatsParams): PerformanceStats => {
    const [currentFPS, setCurrentFPS] = useState(60);
    const [avgFPS, setAvgFPS] = useState(60);
    const [displayRefreshRate, setDisplayRefreshRate] = useState(60);
    const [isPageVisible, setIsPageVisible] = useState(
        typeof document === 'undefined' ? true : !document.hidden,
    );

    const rafIdRef = useRef<number | null>(null);
    const avgWindowRef = useRef<Array<{ frames: number; elapsedMs: number }>>([]);
    const displayRefreshRateRef = useRef(60);
    const onFpsSampleRef = useRef(onFpsSample);
    onFpsSampleRef.current = onFpsSample;

    useEffect(() => {
        if (typeof document === 'undefined') return;
        const onVisibility = () => setIsPageVisible(!document.hidden);
        document.addEventListener('visibilitychange', onVisibility);
        return () => document.removeEventListener('visibilitychange', onVisibility);
    }, []);

    const qualityDistribution = {
        low: 0,
        medium: 0,
        high: 0,
    };

    if (nodeQualityMap && typeof nodeQualityMap.forEach === 'function') {
        nodeQualityMap.forEach((quality) => {
            qualityDistribution[quality]++;
        });
    }

    const publishFps = (safeFps: number, avg: number, displayHz: number) => {
        const payload: FpsSamplePayload = {
            currentFPS: safeFps,
            avgFPS: avg,
            displayRefreshRate: displayHz,
        };
        if (onFpsSampleRef.current) {
            onFpsSampleRef.current(payload);
            return;
        }
        setCurrentFPS(safeFps);
        setAvgFPS(avg);
        setDisplayRefreshRate(displayHz);
    };

    useEffect(() => {
        if (!enabled || !isPageVisible) return;
        let cancelled = false;
        avgWindowRef.current = [];

        getDisplayFrameIntervalAsync().then((intervalMs) => {
            if (cancelled) return;
            const hz = Math.round(1000 / Math.max(1, intervalMs));
            const nextHz = Math.max(48, Math.min(1000, hz));
            displayRefreshRateRef.current = nextHz;
        });

        let lastFrameAt = 0;
        let windowFrames = 0;
        let windowStart = 0;

        const tick = (now: number) => {
            if (cancelled) return;
            if (lastFrameAt === 0) {
                lastFrameAt = now;
                windowStart = now;
                rafIdRef.current = requestAnimationFrame(tick);
                return;
            }

            lastFrameAt = now;
            windowFrames += 1;

            if (now - windowStart >= FPS_REPORT_INTERVAL_MS) {
                const elapsed = Math.max(1, now - windowStart);
                const windowFps = (windowFrames * 1000) / elapsed;
                const displayHz = displayRefreshRateRef.current || 60;
                avgWindowRef.current.push({ frames: windowFrames, elapsedMs: elapsed });
                if (avgWindowRef.current.length > 20) avgWindowRef.current.shift();
                publishFps(windowFps, fpsFromWindows(avgWindowRef.current), displayHz);
                windowFrames = 0;
                windowStart = now;
            }

            rafIdRef.current = requestAnimationFrame(tick);
        };

        rafIdRef.current = requestAnimationFrame(tick);

        return () => {
            cancelled = true;
            if (rafIdRef.current != null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
        };
    // publishFps 闭包稳定依赖 onFpsSampleRef
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [enabled, isPageVisible]);

    return {
        totalNodes,
        visibleNodes,
        currentFPS,
        avgFPS,
        displayRefreshRate,
        qualityDistribution,
    };
};

export default usePerformanceStats;
