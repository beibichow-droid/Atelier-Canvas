/**
 * 【深度优化】内存压力监控与自动降级机制
 * 
 * 通过 performance.memory（Chrome）或定时测量资源数量，动态评估内存压力
 * 当内存占用超过预设阈值时，自动执行降级策略
 */

import { useEffect, useRef, useCallback } from 'react';
import { mediaResourceRegistry } from '../utils/mediaResourceRegistry';
import { thumbnailStore } from '../utils/thumbnailStore';
import { clearPathCache } from '../hooks/useEdgeSystem';

interface MemoryPressureConfig {
    /** 内存压力阈值（MB），默认1000MB */
    thresholdMB?: number;
    /** 检查间隔（ms），默认5000ms */
    checkInterval?: number;
    /** 是否启用自动降级 */
    enabled?: boolean;
    /** 降级回调 */
    onPressureDetected?: () => void;
    /** 压力解除回调 */
    onPressureRelieved?: () => void;
}

interface MemoryInfo {
    usedJSHeapSize: number;
    totalJSHeapSize: number;
    jsHeapSizeLimit: number;
}

class MemoryPressureMonitor {
    private checkInterval: number = 5000;
    private thresholdMB: number = 1000;
    private isUnderPressure = false;
    private intervalId: number | null = null;
    private enabled = true;
    private onPressureDetected?: () => void;
    private onPressureRelieved?: () => void;
    
    /**
     * 获取内存信息（Chrome）
     */
    private getMemoryInfo(): MemoryInfo | null {
        if (typeof (performance as any).memory !== 'undefined') {
            return (performance as any).memory as MemoryInfo;
        }
        return null;
    }
    
    /**
     * 估算内存占用（通过资源数量）
     */
    private estimateMemoryUsage(): number {
        const stats = mediaResourceRegistry.getStats();
        const thumbnailStats = thumbnailStore.getStats();
        
        // 粗略估算：
        // - 每个blob URL: 约2-10MB（取决于图片大小）
        // - 每个Image对象: 约1-5MB
        // - 每个Video元素: 约10-50MB（4K视频）
        // - 每个ImageBitmap: 约1-5MB
        // - 缩略图缓存: 约0.1MB每个
        
        let estimatedMB = 0;
        
        // Blob URL估算（假设平均5MB每个）
        estimatedMB += stats.resourcesByType['blob-url'] * 5;
        
        // Image对象估算（假设平均3MB每个）
        estimatedMB += stats.resourcesByType['image'] * 3;
        
        // Video元素估算（假设平均30MB每个，4K视频）
        estimatedMB += stats.resourcesByType['video'] * 30;
        
        // ImageBitmap估算（假设平均3MB每个）
        estimatedMB += stats.resourcesByType['imagebitmap'] * 3;
        
        // 缩略图缓存估算
        estimatedMB += (thumbnailStats.thumbnails + thumbnailStats.previews) * 0.1;
        
        return estimatedMB;
    }
    
    /**
     * 检查内存压力
     */
    private checkMemoryPressure(): boolean {
        const memoryInfo = this.getMemoryInfo();
        
        if (memoryInfo) {
            // 使用Chrome的performance.memory
            const usedMB = memoryInfo.usedJSHeapSize / 1024 / 1024;
            return usedMB > this.thresholdMB;
        } else {
            // 降级：使用资源数量估算
            const estimatedMB = this.estimateMemoryUsage();
            return estimatedMB > this.thresholdMB;
        }
    }
    
    /**
     * 执行内存压力降级策略
     */
    private async executeDegradation(): Promise<void> {
        try {
            const { isCanvasViewInteracting, getCanvasPanning, getCanvasZooming } =
                await import('../utils/canvasDragState');
            if (isCanvasViewInteracting() || getCanvasPanning() || getCanvasZooming()) {
                console.log('[MemoryPressureMonitor] defer degradation — canvas interacting');
                return;
            }
        } catch {
            /* ignore */
        }

        console.warn('[MemoryPressureMonitor] ⚠️ Memory pressure detected, executing degradation strategies...');
        
        this.onPressureDetected?.();
        clearPathCache();
        
        try {
            const { sessionMemoryReclaim } = await import('../utils/sessionMemoryReclaim');
            await sessionMemoryReclaim();
        } catch (e) {
            console.warn('[MemoryPressureMonitor] sessionMemoryReclaim failed:', e);
            thumbnailStore.clearMemoryCache();
        }
        
        try {
            // sessionMemoryReclaim 已含 major GC；此处再补一轮 last-resort（须 await）
            const { forceMajorGcOnce } = await import('../utils/forceV8Gc');
            await forceMajorGcOnce('last-resort');
        } catch {
            /* ignore */
        }
        
        console.log('[MemoryPressureMonitor] ✅ Degradation strategies executed');
    }
    
    /**
     * 启动监控
     */
    start(config: MemoryPressureConfig = {}): void {
        this.thresholdMB = config.thresholdMB ?? 1000;
        this.checkInterval = config.checkInterval ?? 5000;
        this.enabled = config.enabled ?? true;
        this.onPressureDetected = config.onPressureDetected;
        this.onPressureRelieved = config.onPressureRelieved;
        
        if (!this.enabled || this.intervalId !== null) {
            return;
        }
        
        this.intervalId = window.setInterval(() => {
            const underPressure = this.checkMemoryPressure();
            
            if (underPressure && !this.isUnderPressure) {
                // 进入压力状态
                this.isUnderPressure = true;
                this.executeDegradation();
            } else if (!underPressure && this.isUnderPressure) {
                // 压力解除
                this.isUnderPressure = false;
                this.onPressureRelieved?.();
                console.log('[MemoryPressureMonitor] ✅ Memory pressure relieved');
            }
        }, this.checkInterval);
    }
    
    /**
     * 停止监控
     */
    stop(): void {
        if (this.intervalId !== null) {
            clearInterval(this.intervalId);
            this.intervalId = null;
        }
    }
    
    /**
     * 获取当前内存使用情况
     */
    getMemoryStats(): {
        usedMB: number;
        totalMB: number;
        limitMB: number;
        estimatedMB: number;
        isUnderPressure: boolean;
    } {
        const memoryInfo = this.getMemoryInfo();
        const estimatedMB = this.estimateMemoryUsage();
        
        return {
            usedMB: memoryInfo ? memoryInfo.usedJSHeapSize / 1024 / 1024 : estimatedMB,
            totalMB: memoryInfo ? memoryInfo.totalJSHeapSize / 1024 / 1024 : 0,
            limitMB: memoryInfo ? memoryInfo.jsHeapSizeLimit / 1024 / 1024 : 0,
            estimatedMB,
            isUnderPressure: this.isUnderPressure,
        };
    }
}

const memoryPressureMonitor = new MemoryPressureMonitor();

/**
 * useMemoryPressure Hook
 */
export const useMemoryPressure = (config: MemoryPressureConfig = {}) => {
    const configRef = useRef(config);
    configRef.current = config;
    
    useEffect(() => {
        memoryPressureMonitor.start(config);
        
        return () => {
            memoryPressureMonitor.stop();
        };
    }, [config.thresholdMB, config.checkInterval, config.enabled]);
    
    const getStats = useCallback(() => {
        return memoryPressureMonitor.getMemoryStats();
    }, []);
    
    return {
        getStats,
        isUnderPressure: memoryPressureMonitor.getMemoryStats().isUnderPressure,
    };
};

export default memoryPressureMonitor;
