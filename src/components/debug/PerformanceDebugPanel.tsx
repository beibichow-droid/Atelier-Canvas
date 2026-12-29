/**
 * 性能调试面板（P 键开/关完整面板）
 */

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, memo } from 'react';
import { Activity, X } from 'lucide-react';
import { usePerformanceStats, type FpsSamplePayload } from '../../hooks/usePerformanceStats';
import {
    closePerformancePanel,
    getPerformancePanelMode,
    migrateLegacyCompactPerformancePanel,
    setPerformancePanelMode,
    subscribePerformancePanelMode,
    type PerformancePanelMode,
} from '../../utils/performancePanelPrefs';
import type { RenderQuality } from '../../hooks/useVisibleNodes';
import type { FrameBudgetPressure } from '../../utils/frameBudgetScheduler';

interface PerformanceDebugPanelProps {
    totalNodes: number;
    visibleNodesCount: number;
    nodeQualityMap: Map<string, RenderQuality>;
    isDark: boolean;
    lightboxOpen?: boolean;
    activeSampling?: boolean;
    /** 帧预算调度器实测出的当前主线程压力档位 */
    framePressure?: FrameBudgetPressure;
}

const getFPSColorClass = (fps: number, isDark: boolean) => {
    if (fps >= 55) return isDark ? 'text-green-400' : 'text-green-600';
    if (fps >= 30) return isDark ? 'text-yellow-400' : 'text-yellow-600';
    return isDark ? 'text-red-400' : 'text-red-600';
};

const applyFpsColor = (el: HTMLElement | null, fps: number, isDark: boolean) => {
    if (!el) return;
    const next = getFPSColorClass(fps, isDark);
    const classes = [
        'text-green-400', 'text-green-600',
        'text-yellow-400', 'text-yellow-600',
        'text-red-400', 'text-red-600',
    ];
    for (const cls of classes) el.classList.remove(cls);
    el.classList.add(next);
};

const PerformanceDebugPanelComponent: React.FC<PerformanceDebugPanelProps> = ({
    totalNodes,
    visibleNodesCount,
    nodeQualityMap,
    isDark,
    lightboxOpen = false,
    framePressure = 'idle',
}) => {
    const [panelMode, setPanelModeState] = useState<PerformancePanelMode>(() => getPerformancePanelMode());
    const currentFpsRef = useRef<HTMLSpanElement>(null);
    const avgFpsRef = useRef<HTMLSpanElement>(null);
    const displayHzRef = useRef<HTMLSpanElement>(null);
    const isDarkRef = useRef(isDark);
    const lastSampleRef = useRef<FpsSamplePayload | null>(null);
    isDarkRef.current = isDark;

    useEffect(() => subscribePerformancePanelMode(setPanelModeState), []);

    const paintFpsSample = useCallback((sample: FpsSamplePayload) => {
        const dark = isDarkRef.current;
        const current = Number.isFinite(sample.currentFPS) ? sample.currentFPS : 60;
        const avg = Number.isFinite(sample.avgFPS) ? sample.avgFPS : current;
        const hz = Number.isFinite(sample.displayRefreshRate) ? sample.displayRefreshRate : 60;
        if (currentFpsRef.current) {
            currentFpsRef.current.textContent = current.toFixed(1);
            applyFpsColor(currentFpsRef.current, current, dark);
        }
        if (avgFpsRef.current) {
            avgFpsRef.current.textContent = avg.toFixed(1);
            applyFpsColor(avgFpsRef.current, avg, dark);
        }
        if (displayHzRef.current) {
            displayHzRef.current.textContent = `${Math.round(hz)}Hz`;
            applyFpsColor(displayHzRef.current, hz, dark);
        }
    }, []);

    const handleFpsSample = useCallback((sample: FpsSamplePayload) => {
        lastSampleRef.current = sample;
        paintFpsSample(sample);
    }, [paintFpsSample]);

    // 父组件重绘会把 span 文案刷回初始 60，采样后按最后一次读数写回
    useLayoutEffect(() => {
        if (lastSampleRef.current) paintFpsSample(lastSampleRef.current);
    });

    const stats = usePerformanceStats({
        totalNodes,
        visibleNodes: visibleNodesCount,
        nodeQualityMap,
        enabled: panelMode === 'full' && !lightboxOpen,
        onFpsSample: handleFpsSample,
    });

    const chromeBtnClass = isDark
        ? 'text-zinc-500 hover:bg-white/10 hover:text-white'
        : 'text-zinc-400 hover:bg-black/5 hover:text-zinc-900';

    useEffect(() => {
        migrateLegacyCompactPerformancePanel();
    }, []);

    useEffect(() => {
        const handleKeyPress = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement;
            if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
                return;
            }

            if (e.key === 'p' || e.key === 'P') {
                const cur = getPerformancePanelMode();
                if (cur === 'off') setPerformancePanelMode('full');
                else closePerformancePanel();
            }
        };

        window.addEventListener('keydown', handleKeyPress);
        return () => window.removeEventListener('keydown', handleKeyPress);
    }, []);

    if (panelMode !== 'full') {
        return null;
    }

    const visibilityRate = stats.totalNodes > 0
        ? ((stats.visibleNodes / stats.totalNodes) * 100).toFixed(1)
        : '0.0';

    const labelCls = isDark ? 'text-zinc-500' : 'text-zinc-400';
    const cardBg = isDark ? 'bg-white/[0.04]' : 'bg-black/[0.03]';
    const headBorder = isDark ? 'border-white/10' : 'border-black/[0.06]';
    const pressureText = framePressure === 'critical' ? '危急' : framePressure === 'tight' ? '紧张' : '空闲';
    const pressureDesc = framePressure === 'critical'
        ? '所有非生成中节点强制 low'
        : framePressure === 'tight' ? 'medium 临时降为 low' : '默认渲染';
    const pressureDot = framePressure === 'critical' ? 'bg-red-500' : framePressure === 'tight' ? 'bg-yellow-500' : 'bg-green-500';
    const qualities = [
        { key: 'Low', value: stats.qualityDistribution.low, dot: 'bg-red-500' },
        { key: 'Medium', value: stats.qualityDistribution.medium, dot: 'bg-yellow-500' },
        { key: 'High', value: stats.qualityDistribution.high, dot: 'bg-green-500' },
    ];

    return (
        <div
            className={`fixed top-[calc(var(--desktop-titlebar-height,0px)+4.5rem)] right-4 z-40 w-[320px] rounded-2xl shadow-xl ${
                isDark
                    ? 'bg-zinc-900/95 text-zinc-100 ring-1 ring-white/10'
                    : 'bg-white/95 text-zinc-800 ring-1 ring-black/[0.06]'
            }`}
            style={{ contain: 'layout paint style' }}
        >
            {/* 标题栏 */}
            <div className={`flex items-center justify-between pl-5 pr-3 h-12 border-b ${headBorder}`}>
                <div className="flex items-center gap-2">
                    <Activity size={16} className={labelCls} />
                    <span className="text-sm font-semibold">性能监控</span>
                    <kbd className={`px-1 text-[9px] leading-[14px] rounded ${cardBg} ${labelCls}`} title="按 P 开/关面板">P</kbd>
                </div>
                <button
                    type="button"
                    title="关闭"
                    aria-label="关闭"
                    onClick={() => closePerformancePanel()}
                    className={`flex items-center justify-center w-6 h-6 rounded-md transition-colors ${chromeBtnClass}`}
                >
                    <X size={14} />
                </button>
            </div>

            <div className="px-5 py-4 space-y-3 text-[13px]">
                {/* 帧率 */}
                <div className="flex items-baseline justify-between">
                    <span className={labelCls}>帧率</span>
                    <span className="flex items-baseline gap-1">
                        <span
                            ref={currentFpsRef}
                            className={`text-2xl font-semibold tabular-nums leading-none ${getFPSColorClass(stats.currentFPS, isDark)}`}
                        >
                            {stats.currentFPS.toFixed(1)}
                        </span>
                        <span className={`text-[10px] ${labelCls}`}>FPS</span>
                    </span>
                </div>
                <div className={`flex items-center justify-between ${labelCls}`}>
                    <span>平均 <span ref={avgFpsRef} className={`tabular-nums ${getFPSColorClass(stats.avgFPS, isDark)}`}>{stats.avgFPS.toFixed(1)}</span></span>
                    <span>刷新率 <span ref={displayHzRef} className={`tabular-nums ${getFPSColorClass(stats.displayRefreshRate, isDark)}`}>{stats.displayRefreshRate.toFixed(0)}Hz</span></span>
                </div>

                <div className={`h-px my-3 ${isDark ? 'bg-white/10' : 'bg-black/[0.06]'}`} />

                {/* 可见节点 */}
                <div className="flex items-center justify-between">
                    <span className={labelCls}>可见节点</span>
                    <span className="tabular-nums">
                        <span className="font-semibold">{stats.visibleNodes}</span>
                        <span className={labelCls}> / {stats.totalNodes} · {visibilityRate}%</span>
                    </span>
                </div>

                {/* 帧预算 */}
                <div className="flex items-center justify-between" title={pressureDesc}>
                    <span className={labelCls}>帧预算</span>
                    <span className="flex items-center gap-1.5 font-semibold">
                        <span className={`w-2 h-2 rounded-full ${pressureDot}`} />
                        {pressureText}
                    </span>
                </div>

                {/* 渲染质量 */}
                <div className="flex items-center justify-between">
                    <span className={labelCls}>渲染质量</span>
                    <span className="flex items-center gap-4">
                        {qualities.map(({ key, value, dot }) => (
                            <span key={key} className="flex items-center gap-1" title={key}>
                                <span className={`w-2 h-2 rounded-full ${dot}`} />
                                <span className="font-semibold tabular-nums">{value}</span>
                            </span>
                        ))}
                    </span>
                </div>
            </div>
        </div>
    );
};

export const PerformanceDebugPanel = memo(PerformanceDebugPanelComponent);

export default PerformanceDebugPanel;
