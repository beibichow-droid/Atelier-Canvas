/**
 * 最终优化管理器 - 统一管理方案6和7
 * 
 * 在应用启动时初始化，自动管理内存和 UI 反馈
 * 【设备分档】低端机不再启用 MemoryPoolManager 的 5s 巡检循环，
 *   避免 4 套定时器（MemoryMonitor + MemoryPoolManager + MemoryPressureMonitor + IdleMemoryCleanup）
 *   同时争用主线程导致掉帧。低端机由 MemoryMonitor（30/45s）作主巡检，事件驱动其他清理。
 */

import { memoryPoolManager } from './memoryPoolManager';
import { uiFeedbackManager } from './uiFeedbackManager';
import { getDeviceTierConfig } from './deviceTier';

export interface FinalOptimizationConfig {
    // 是否启用内存管理优化
    enableMemoryOptimization?: boolean;
    // 是否启用 UI 反馈优化
    enableUIFeedbackOptimization?: boolean;
    // 是否启用内存监控
    enableMemoryMonitoring?: boolean;
}

class FinalOptimizationManager {
    private initialized = false;
    private config: Required<FinalOptimizationConfig>;
    private lastMemoryWarningLog = 0;
    private readonly MEMORY_WARNING_LOG_COOLDOWN_MS = 60 * 1000; // 与 MemoryPoolManager 一致，每分钟最多一条

    constructor(config: FinalOptimizationConfig = {}) {
        this.config = {
            enableMemoryOptimization: config.enableMemoryOptimization ?? true,
            enableUIFeedbackOptimization: config.enableUIFeedbackOptimization ?? true,
            enableMemoryMonitoring: config.enableMemoryMonitoring ?? true
        };
    }

    /**
     * 初始化最终优化管理器
     */
    initialize(): void {
        if (this.initialized) {
            console.warn('[FinalOptimizationManager] Already initialized');
            return;
        }

        console.log('[FinalOptimizationManager] Initializing...');

        // 初始化内存管理优化
        if (this.config.enableMemoryOptimization) {
            this.initMemoryOptimization();
        }

        // 初始化 UI 反馈优化
        if (this.config.enableUIFeedbackOptimization) {
            this.initUIFeedbackOptimization();
        }

        // 设置事件监听
        this.setupEventListeners();

        this.initialized = true;
        console.log('[FinalOptimizationManager] Initialized successfully');
    }

    /**
     * 初始化内存管理优化
     */
    private initMemoryOptimization(): void {
        console.log('[FinalOptimizationManager] Memory optimization enabled');

        // 【设备分档】只有 deviceTier 允许 + 用户启用时才开 5s 巡检
        // 低端机一律走 MemoryMonitor 30/45s 巡检，避免主线程争用
        const tierCfg = getDeviceTierConfig();
        if (this.config.enableMemoryMonitoring && tierCfg.enableMemoryPoolPolling) {
            memoryPoolManager.startMonitoring();
        } else {
            console.log(
                `[FinalOptimizationManager] MemoryPool 5s polling disabled (tier=${tierCfg.tier}); ` +
                'using MemoryMonitor as the single source of truth'
            );
        }

        // 监听内存警告（节流打印，避免与 MemoryPoolManager 一起每 5 秒刷屏）
        window.addEventListener('memoryWarning', (event: any) => {
            const now = Date.now();
            if (now - this.lastMemoryWarningLog >= this.MEMORY_WARNING_LOG_COOLDOWN_MS) {
                this.lastMemoryWarningLog = now;
                console.warn('[FinalOptimizationManager] Memory warning:', event.detail);
            }
        });

        // 监听内存清理
        window.addEventListener('memoryCleanup', (event: any) => {
            console.log('[FinalOptimizationManager] Memory cleanup:', event.detail);
        });
    }

    /**
     * 初始化 UI 反馈优化
     */
    private initUIFeedbackOptimization(): void {
        console.log('[FinalOptimizationManager] UI feedback optimization enabled');

        // 监听加载事件
        window.addEventListener('loadingStart', (event: any) => {
            console.log('[FinalOptimizationManager] Loading started:', event.detail);
        });

        window.addEventListener('loadingEnd', (event: any) => {
            console.log('[FinalOptimizationManager] Loading ended:', event.detail);
        });

        // 监听乐观更新事件
        window.addEventListener('optimisticUpdateConfirmed', (event: any) => {
            console.log('[FinalOptimizationManager] Optimistic update confirmed:', event.detail);
        });

        window.addEventListener('optimisticUpdateFailed', (event: any) => {
            console.warn('[FinalOptimizationManager] Optimistic update failed:', event.detail);
        });

        // 监听反馈事件
        window.addEventListener('feedbackSuccess', (event: any) => {
            console.log('[FinalOptimizationManager] Success:', event.detail);
        });

        window.addEventListener('feedbackError', (event: any) => {
            console.error('[FinalOptimizationManager] Error:', event.detail);
        });
    }

    /**
     * 设置事件监听
     */
    private setupEventListeners(): void {
        // 监听资源下载完成
        window.addEventListener('allAssetsDownloadComplete', () => {
            console.log('[FinalOptimizationManager] All assets downloaded');
            // 可以在这里添加额外的优化逻辑
        });

        // 监听应用卸载
        window.addEventListener('beforeunload', () => {
            this.cleanup();
        });
    }

    /**
     * 获取内存池管理器
     */
    getMemoryPoolManager() {
        return memoryPoolManager;
    }

    /**
     * 获取 UI 反馈管理器
     */
    getUIFeedbackManager() {
        return uiFeedbackManager;
    }

    /**
     * 获取优化统计信息
     */
    getStats() {
        return {
            memory: {
                poolStatus: memoryPoolManager.getPoolStatus(),
                memoryUsage: memoryPoolManager.getMemoryUsage(),
                stats: memoryPoolManager.getStats()
            },
            uiFeedback: {
                loadingStates: uiFeedbackManager.getLoadingStates(),
                optimisticUpdates: uiFeedbackManager.getOptimisticUpdates()
            }
        };
    }

    /**
     * 手动触发内存清理
     */
    cleanupMemory(): void {
        memoryPoolManager.cleanup();
    }

    /**
     * 清理所有状态
     */
    cleanup(): void {
        memoryPoolManager.stopMonitoring();
        uiFeedbackManager.cleanup();
        console.log('[FinalOptimizationManager] Cleanup completed');
    }

    /**
     * 重置配置
     */
    reset(): void {
        this.initialized = false;
        this.cleanup();
        console.log('[FinalOptimizationManager] Reset');
    }
}

// 导出单例
export const finalOptimizationManager = new FinalOptimizationManager({
    enableMemoryOptimization: true,
    enableUIFeedbackOptimization: true,
    enableMemoryMonitoring: true
});

/**
 * 初始化最终优化（应在应用启动时调用）
 */
export function initializeFinalOptimization(): void {
    finalOptimizationManager.initialize();
}
