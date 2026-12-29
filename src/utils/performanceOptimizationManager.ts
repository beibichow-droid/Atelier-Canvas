/**
 * 性能优化管理器 - 统一管理方案4和5
 * 
 * 在应用启动时初始化，自动监控网络状态并调整性能
 */

import { connectionLineOptimizer } from './connectionLineOptimizer';
import { nodeRenderOptimizer } from './nodeRenderOptimizer';

export interface OptimizationManagerConfig {
    // 是否启用连接线优化
    enableConnectionLineOptimization?: boolean;
    // 是否启用节点渲染优化
    enableNodeRenderOptimization?: boolean;
    // 网络繁忙阈值（并发请求数）
    busyThreshold?: number;
    // 节点冻结延迟（ms）
    unfreezeDelay?: number;
}

class PerformanceOptimizationManager {
    private initialized = false;
    private config: Required<OptimizationManagerConfig>;

    constructor(config: OptimizationManagerConfig = {}) {
        this.config = {
            enableConnectionLineOptimization: config.enableConnectionLineOptimization ?? true,
            enableNodeRenderOptimization: config.enableNodeRenderOptimization ?? true,
            busyThreshold: config.busyThreshold ?? 3,
            unfreezeDelay: config.unfreezeDelay ?? 2000
        };
    }

    /**
     * 初始化优化管理器
     */
    initialize(): void {
        if (this.initialized) {
            console.warn('[PerformanceOptimizationManager] Already initialized');
            return;
        }

        console.log('[PerformanceOptimizationManager] Initializing...');

        // 初始化连接线优化
        if (this.config.enableConnectionLineOptimization) {
            this.initConnectionLineOptimization();
        }

        // 初始化节点渲染优化
        if (this.config.enableNodeRenderOptimization) {
            this.initNodeRenderOptimization();
        }

        // 监听性能事件
        this.setupEventListeners();

        this.initialized = true;
        console.log('[PerformanceOptimizationManager] Initialized successfully');
    }

    /**
     * 初始化连接线优化
     */
    private initConnectionLineOptimization(): void {
        console.log('[PerformanceOptimizationManager] Connection line optimization enabled');

        // 监听性能预设变化事件
        window.addEventListener('performancePresetChanged', (event: any) => {
            // console.log('[PerformanceOptimizationManager] Performance preset changed:', event.detail);
        });
    }

    /**
     * 初始化节点渲染优化
     */
    private initNodeRenderOptimization(): void {
        console.log('[PerformanceOptimizationManager] Node render optimization enabled');

        // 监听节点渲染状态变化事件（仅开发环境打日志，避免导入工程后控制台刷屏）
        window.addEventListener('nodeRenderStateChanged', (_event: any) => {
            if (import.meta.env?.DEV) console.log('[PerformanceOptimizationManager] Node render state changed');
        });
    }

    /**
     * 设置事件监听
     */
    private setupEventListeners(): void {
        // 监听上传/下载开始
        window.addEventListener('assetDownloadStart', () => {
            console.log('[PerformanceOptimizationManager] Asset download started');
            // 可以在这里添加额外的优化逻辑
        });

        // 监听上传/下载完成
        window.addEventListener('allAssetsDownloadComplete', () => {
            console.log('[PerformanceOptimizationManager] All assets downloaded');
            // 可以在这里恢复性能
        });
    }

    /**
     * 获取连接线优化器
     */
    getConnectionLineOptimizer() {
        return connectionLineOptimizer;
    }

    /**
     * 获取节点渲染优化器
     */
    getNodeRenderOptimizer() {
        return nodeRenderOptimizer;
    }

    /**
     * 获取网络状态
     */
    getNetworkStatus() {
        return connectionLineOptimizer.getNetworkStatus();
    }

    /**
     * 获取渲染状态
     */
    getRenderState() {
        return nodeRenderOptimizer.getRenderState();
    }

    /**
     * 获取优化统计信息
     */
    getStats() {
        return {
            connectionLine: {
                preset: connectionLineOptimizer.getCurrentPreset(),
                animationsEnabled: connectionLineOptimizer.isConnectionAnimationsEnabled(),
                networkStatus: connectionLineOptimizer.getNetworkStatus()
            },
            nodeRender: {
                isFrozen: nodeRenderOptimizer.isFrozen(),
                qualityLevel: nodeRenderOptimizer.getQualityLevel(),
                activeRequests: nodeRenderOptimizer.getActiveRequests()
            }
        };
    }

    /**
     * 手动暂停所有优化
     */
    pauseAll(): void {
        connectionLineOptimizer.pauseConnectionAnimations();
        nodeRenderOptimizer.manualFreeze();
        console.log('[PerformanceOptimizationManager] All optimizations paused');
    }

    /**
     * 手动恢复所有优化
     */
    resumeAll(): void {
        connectionLineOptimizer.resumeConnectionAnimations();
        nodeRenderOptimizer.manualUnfreeze();
        console.log('[PerformanceOptimizationManager] All optimizations resumed');
    }

    /**
     * 重置配置
     */
    reset(): void {
        this.initialized = false;
        console.log('[PerformanceOptimizationManager] Reset');
    }
}

// 导出单例
export const performanceOptimizationManager = new PerformanceOptimizationManager({
    enableConnectionLineOptimization: true,
    enableNodeRenderOptimization: true,
    busyThreshold: 3,
    unfreezeDelay: 2000
});

/**
 * 初始化性能优化（应在应用启动时调用）
 */
export function initializePerformanceOptimization(): void {
    performanceOptimizationManager.initialize();
}
