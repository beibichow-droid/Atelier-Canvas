/**
 * 内存优化配置
 * 用于控制应用的内存优化策略
 */

export interface MemoryOptimizationConfig {
    // 是否启用组件预加载
    enableComponentPreload: boolean;
    
    // 是否启用 hooks 延迟加载
    enableHooksLazyLoad: boolean;
    
    // 是否启用资源缓存清理
    enableCacheCleaning: boolean;
    
    // 是否启用内存监控
    enableMemoryMonitoring: boolean;
    
    // 预加载延迟（ms）
    preloadDelay: number;
    
    // 缓存清理间隔（ms）
    cacheCleaningInterval: number;
    
    // 内存监控间隔（ms）
    memoryMonitoringInterval: number;
}

// 默认配置
export const DEFAULT_MEMORY_OPTIMIZATION_CONFIG: MemoryOptimizationConfig = {
    enableComponentPreload: true,
    enableHooksLazyLoad: true,
    enableCacheCleaning: true,
    enableMemoryMonitoring: true,
    preloadDelay: 500,
    cacheCleaningInterval: 60000,
    memoryMonitoringInterval: 60000,
};

// 开发环境配置
export const DEV_MEMORY_OPTIMIZATION_CONFIG: MemoryOptimizationConfig = {
    enableComponentPreload: true,
    enableHooksLazyLoad: true,
    enableCacheCleaning: true,
    enableMemoryMonitoring: true,
    preloadDelay: 1000,
    cacheCleaningInterval: 120000,
    memoryMonitoringInterval: 30000,
};

// 生产环境配置
export const PROD_MEMORY_OPTIMIZATION_CONFIG: MemoryOptimizationConfig = {
    enableComponentPreload: true,
    enableHooksLazyLoad: true,
    enableCacheCleaning: true,
    enableMemoryMonitoring: false,
    preloadDelay: 500,
    cacheCleaningInterval: 60000,
    memoryMonitoringInterval: 60000,
};

// 获取当前配置
export function getMemoryOptimizationConfig(): MemoryOptimizationConfig {
    if (import.meta.env.DEV) {
        return DEV_MEMORY_OPTIMIZATION_CONFIG;
    }
    return PROD_MEMORY_OPTIMIZATION_CONFIG;
}
