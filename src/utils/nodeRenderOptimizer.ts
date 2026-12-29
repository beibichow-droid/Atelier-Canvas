/**
 * 节点渲染优化器 - 方案5
 * 
 * 功能：
 * 1. 检测网络繁忙状态
 * 2. 繁忙时冻结节点内容渲染
 * 3. 自动调整渲染质量
 * 4. 支持虚拟滚动（可选）
 */

import { getPerformanceConfig, updatePerformanceConfig } from '../config/performanceFeatures';
import { shouldCountFetchForNetworkMonitor } from './networkFetchMonitor';

export interface NodeRenderState {
    isFrozen: boolean;
    frozenAt: number;
    qualityLevel: 'high' | 'medium' | 'low';
    activeRequests: number;
}

class NodeRenderOptimizer {
    private renderState: NodeRenderState = {
        isFrozen: false,
        frozenAt: 0,
        qualityLevel: 'medium',
        activeRequests: 0
    };

    private requestMap = new Map<Promise<Response>, number>();
    private freezeThreshold = 3; // 超过3个并发请求时冻结
    private unfreezeDelay = 2000; // 2秒后自动解冻
    private unfreezeTimeoutId: number | null = null;
    private qualityAdjustmentEnabled = true;

    constructor() {
        this.initNetworkMonitoring();
    }

    /**
     * 初始化网络监控
     */
    private initNetworkMonitoring(): void {
        const originalFetch = window.fetch;

        window.fetch = (...args: Parameters<typeof fetch>) => {
            const input = args[0];
            const url =
                typeof input === 'string' ? input : (input as Request)?.url ?? '';
            const init = args[1] as RequestInit | undefined;
            const method =
                (init?.method ||
                    (args[0] instanceof Request ? args[0].method : undefined) ||
                    'GET'
                ).toUpperCase();
            const promise = originalFetch.apply(window, args);

            if (method !== 'HEAD' && shouldCountFetchForNetworkMonitor(url)) {
                this.requestMap.set(promise, Date.now());
                this.updateRenderState();

                promise
                    .then(() => {
                        this.requestMap.delete(promise);
                        this.updateRenderState();
                    })
                    .catch(() => {
                        this.requestMap.delete(promise);
                        this.updateRenderState();
                    });
            }

            return promise;
        };

        console.log('[NodeRenderOptimizer] Network monitoring initialized');
    }

    /**
     * 更新渲染状态
     */
    private updateRenderState(): void {
        const activeRequests = this.requestMap.size;
        const wasFrozen = this.renderState.isFrozen;

        // 根据并发请求数决定是否冻结
        const shouldFreeze = activeRequests >= this.freezeThreshold;

        if (shouldFreeze && !wasFrozen) {
            // 冻结节点内容
            this.freezeNodeContent();
        } else if (!shouldFreeze && wasFrozen) {
            // 解冻节点内容
            this.unfreezeNodeContent();
        }

        this.renderState.activeRequests = activeRequests;
    }

    /**
     * 冻结节点内容渲染
     */
    private freezeNodeContent(): void {
        this.renderState.isFrozen = true;
        this.renderState.frozenAt = Date.now();

        // 调整质量为 medium
        this.setQualityLevel('medium');

        // 禁用图片缩略图和视频懒加载
        updatePerformanceConfig({
            enableImageThumbnails: false,
            enableVideoLazyLoad: false
        });

        if (import.meta.env?.DEV) console.log('[NodeRenderOptimizer] Node content frozen');

        // 触发事件
        this.dispatchStateChangeEvent();

        // 设置自动解冻
        this.scheduleUnfreeze();
    }

    /**
     * 解冻节点内容渲染
     */
    private unfreezeNodeContent(): void {
        this.renderState.isFrozen = false;

        // 恢复质量为 medium（默认中等质量）
        this.setQualityLevel('medium');

        // 恢复图片缩略图和视频懒加载
        updatePerformanceConfig({
            enableImageThumbnails: true,
            enableVideoLazyLoad: true
        });

        if (import.meta.env?.DEV) console.log('[NodeRenderOptimizer] Node content unfrozen');

        // 触发事件
        this.dispatchStateChangeEvent();

        // 取消自动解冻
        if (this.unfreezeTimeoutId !== null) {
            clearTimeout(this.unfreezeTimeoutId);
            this.unfreezeTimeoutId = null;
        }
    }

    /**
     * 调度自动解冻
     */
    private scheduleUnfreeze(): void {
        if (this.unfreezeTimeoutId !== null) {
            clearTimeout(this.unfreezeTimeoutId);
        }

        this.unfreezeTimeoutId = window.setTimeout(() => {
            if (this.renderState.isFrozen && this.requestMap.size === 0) {
                this.unfreezeNodeContent();
            }
            this.unfreezeTimeoutId = null;
        }, this.unfreezeDelay);
    }

    /**
     * 设置质量级别
     */
    private setQualityLevel(level: 'high' | 'medium' | 'low'): void {
        if (this.renderState.qualityLevel === level) {
            return;
        }

        this.renderState.qualityLevel = level;

        // 根据质量级别调整配置
        switch (level) {
            case 'high':
                updatePerformanceConfig({
                    enableRenderQuality: true,
                    enableImageThumbnails: true,
                    enableVideoLazyLoad: true,
                    tinyZoomThreshold: 0.1
                });
                break;
            case 'medium':
                updatePerformanceConfig({
                    enableRenderQuality: true,
                    enableImageThumbnails: false,
                    enableVideoLazyLoad: true,
                    tinyZoomThreshold: 0.15
                });
                break;
            case 'low':
                updatePerformanceConfig({
                    enableRenderQuality: true,
                    enableImageThumbnails: false,
                    enableVideoLazyLoad: false,
                    tinyZoomThreshold: 0.25
                });
                break;
        }

        this.dispatchStateChangeEvent();
    }

    /**
     * 触发状态变化事件
     */
    private dispatchStateChangeEvent(): void {
        const event = new CustomEvent('nodeRenderStateChanged', {
            detail: { ...this.renderState }
        });
        window.dispatchEvent(event);
    }

    /**
     * 获取渲染状态
     */
    getRenderState(): NodeRenderState {
        return { ...this.renderState };
    }

    /**
     * 手动冻结节点内容
     */
    manualFreeze(): void {
        this.freezeNodeContent();
    }

    /**
     * 手动解冻节点内容
     */
    manualUnfreeze(): void {
        this.unfreezeNodeContent();
    }

    /**
     * 设置冻结阈值
     */
    setFreezeThreshold(threshold: number): void {
        this.freezeThreshold = threshold;
        console.log(`[NodeRenderOptimizer] Freeze threshold set to: ${threshold}`);
    }

    /**
     * 设置解冻延迟
     */
    setUnfreezeDelay(delay: number): void {
        this.unfreezeDelay = delay;
        console.log(`[NodeRenderOptimizer] Unfreeze delay set to: ${delay}ms`);
    }

    /**
     * 启用/禁用质量自动调整
     */
    setQualityAdjustmentEnabled(enabled: boolean): void {
        this.qualityAdjustmentEnabled = enabled;
        console.log(`[NodeRenderOptimizer] Quality adjustment: ${enabled ? 'enabled' : 'disabled'}`);
    }

    /**
     * 获取是否冻结
     */
    isFrozen(): boolean {
        return this.renderState.isFrozen;
    }

    /**
     * 获取质量级别
     */
    getQualityLevel(): 'high' | 'medium' | 'low' {
        return this.renderState.qualityLevel;
    }

    /**
     * 获取活跃请求数
     */
    getActiveRequests(): number {
        return this.renderState.activeRequests;
    }
}

// 导出单例
export const nodeRenderOptimizer = new NodeRenderOptimizer();
