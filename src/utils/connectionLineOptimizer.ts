/**
 * 连接线优化器 - 方案4
 * 
 * 功能：
 * 1. 自动检测网络繁忙状态
 * 2. 根据状态自动切换性能预设
 * 3. 暂停/恢复连接线动画
 * 4. 防抖连接线更新
 */

import { 
    setPerformancePreset, 
    getPerformanceConfig,
    isConnectionAnimationsEnabled,
    type PerfPreset 
} from '../config/performanceFeatures';
import { extractFetchUrl, rewriteOssFetchArgs, withFetchInput } from './ossFetchProxy';
import { shouldCountFetchForNetworkMonitor } from './networkFetchMonitor';

export interface NetworkStatus {
    isBusy: boolean;
    activeRequests: number;
    lastUpdateTime: number;
}

class ConnectionLineOptimizer {
    private networkStatus: NetworkStatus = {
        isBusy: false,
        activeRequests: 0,
        lastUpdateTime: Date.now()
    };
    
    private originalFetch = window.fetch;
    private requestMap = new Map<Promise<Response>, number>();
    private busyThreshold = 3; // 超过3个并发请求视为繁忙
    private autoPresetEnabled = true;
    private currentPreset: PerfPreset = 'balanced';
    private edgeUpdateThrottleId: number | null = null;
    private userManualPreset: PerfPreset | null = null; // 【修复】记录用户手动设置的预设，防止自动切换覆盖
    private idleDebounceTimer: number | null = null; // 【修复】空闲时防抖，避免频繁 busy/idle 切换导致 Maximum update depth exceeded

    constructor() {
        this.initNetworkMonitoring();
    }

    /**
     * 初始化网络监控
     */
    private initNetworkMonitoring(): void {
        // 拦截 fetch 请求
        window.fetch = (...args: Parameters<typeof fetch>) => {
            // 【修复】校验并修正无效 data URI（如 data:text/html;base64, 后带空格导致 ERR_INVALID_URL）
            const input = args[0];
            let url = typeof input === 'string' ? input : input instanceof Request ? input.url : '';
            if (url.startsWith('data:') && url.includes(';base64,')) {
                const fixed = url.replace(/;base64,\s+/, ';base64,');
                if (fixed !== url) {
                    args = withFetchInput(args, fixed);
                    url = fixed;
                }
            }
            args = rewriteOssFetchArgs(args);
            url = extractFetchUrl(args[0]);
            const init = args[1] as RequestInit | undefined;
            const method =
                (init?.method ||
                    (args[0] instanceof Request ? args[0].method : undefined) ||
                    'GET'
                ).toUpperCase();
            const promise = this.originalFetch.apply(window, args);

            if (method !== 'HEAD' && shouldCountFetchForNetworkMonitor(url)) {
                this.requestMap.set(promise, Date.now());
                this.updateNetworkStatus();
                promise
                    .then(() => {
                        this.requestMap.delete(promise);
                        this.updateNetworkStatus();
                    })
                    .catch(() => {
                        this.requestMap.delete(promise);
                        this.updateNetworkStatus();
                    });
            }

            return promise;
        };
    }

    /**
     * 更新网络状态
     */
    private updateNetworkStatus(): void {
        const activeRequests = this.requestMap.size;
        const wasBusy = this.networkStatus.isBusy;
        const isBusy = activeRequests >= this.busyThreshold;

        this.networkStatus = {
            isBusy,
            activeRequests,
            lastUpdateTime: Date.now()
        };

        // 状态变化时自动切换预设
        if (wasBusy !== isBusy && this.autoPresetEnabled) {
            this.handleNetworkStatusChange(isBusy);
        }
    }

    /**
     * 处理网络状态变化
     * 【修复】空闲时防抖 400ms，避免多个 fetch 快速完成时频繁切换导致 Maximum update depth exceeded
     */
    private handleNetworkStatusChange(isBusy: boolean): void {
        // 【修复】如果用户手动设置了预设，不要自动切换
        if (this.userManualPreset !== null) {
            return;
        }
        
        if (isBusy) {
            // 繁忙时立即切换，取消待定的空闲切换
            if (this.idleDebounceTimer !== null) {
                clearTimeout(this.idleDebounceTimer);
                this.idleDebounceTimer = null;
            }
            this.switchPreset('speed-first');
        } else {
            // 空闲时防抖 400ms：多个 fetch 几乎同时完成时只切换一次
            if (this.idleDebounceTimer !== null) return;
            this.idleDebounceTimer = window.setTimeout(() => {
                this.idleDebounceTimer = null;
                this.switchPreset('balanced');
            }, 400);
        }
    }

    /**
     * 切换性能预设
     * @param skipNotifyPerformanceFeatures 是否跳过通知 performanceFeatures（避免循环调用）
     */
    private switchPreset(preset: PerfPreset, skipNotifyPerformanceFeatures: boolean = false): void {
        if (this.currentPreset === preset) {
            return;
        }

        this.currentPreset = preset;
        
        // 【修复】避免循环调用：如果是从 setPerformancePreset 触发的，就不再次调用 setPerformancePreset
        if (!skipNotifyPerformanceFeatures) {
            // setPerformancePreset 内已 dispatch performancePresetChanged，避免重复触发导致 App 内 presetVersion 连加两次
            setPerformancePreset(preset);
        }
    }

    /**
     * 获取网络状态
     */
    getNetworkStatus(): NetworkStatus {
        return { ...this.networkStatus };
    }

    /**
     * 启用/禁用自动预设切换
     */
    setAutoPresetEnabled(enabled: boolean): void {
        this.autoPresetEnabled = enabled;
    }

    /**
     * 手动切换预设
     */
    switchToPreset(preset: PerfPreset): void {
        // 【修复】记录用户手动设置的预设（先设置，防止网络状态变化时自动切换）
        // 必须在任何其他操作之前设置，确保即使网络请求立即触发，也能阻止自动切换
        this.userManualPreset = preset;

        // 【修复】无论预设是否匹配，都要确保 userManualPreset 被设置
        // 如果预设已经匹配，仍然需要调用 switchPreset 来确保状态同步
        // 但 switchPreset 内部会检查并提前返回，所以不会有问题
        this.switchPreset(preset, false);
    }
    
    /**
     * 清除用户手动预设（允许自动切换）
     */
    clearUserManualPreset(): void {
        this.userManualPreset = null;
    }

    /**
     * 暂停连接线动画
     */
    pauseConnectionAnimations(): void {
        const config = getPerformanceConfig();
        if (config.enableConnectionAnimations) {
            setPerformancePreset('speed-first');
        }
    }

    /**
     * 恢复连接线动画
     */
    resumeConnectionAnimations(): void {
        if (!this.networkStatus.isBusy) {
            setPerformancePreset(this.currentPreset);
        }
    }

    /**
     * 防抖连接线更新
     */
    throttleEdgeUpdate(callback: () => void, interval: number = 16): void {
        if (this.edgeUpdateThrottleId !== null) {
            cancelAnimationFrame(this.edgeUpdateThrottleId);
        }

        this.edgeUpdateThrottleId = requestAnimationFrame(() => {
            callback();
            this.edgeUpdateThrottleId = null;
        });
    }

    /**
     * 获取当前预设
     */
    getCurrentPreset(): PerfPreset {
        return this.currentPreset;
    }

    /**
     * 获取连接线动画是否启用
     */
    isConnectionAnimationsEnabled(): boolean {
        return isConnectionAnimationsEnabled();
    }
}

// 导出单例
export const connectionLineOptimizer = new ConnectionLineOptimizer();
