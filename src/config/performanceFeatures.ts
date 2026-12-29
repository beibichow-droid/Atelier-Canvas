/**
 * 性能优化特性开关
 * 
 * 用于控制各种性能优化特性的启用/禁用
 * 可以根据实际场景和用户反馈进行调整
 */

// 性能预设类型
export type PerfPreset = 'quality-first' | 'balanced' | 'speed-first';

export interface PerformanceConfig {
    // 是否启用分级渲染（根据视口位置和缩放级别调整渲染质量）
    enableRenderQuality: boolean;
    
    // 是否启用图片缩略图（medium质量时使用缩略图）
    enableImageThumbnails: boolean;
    
    // 是否启用视频懒加载（视口外的视频不加载）
    enableVideoLazyLoad: boolean;
    
    // 是否启用连线动画（流光效果）
    enableConnectionAnimations: boolean;
    
    // 极小缩放阈值（小于此值时跳过内容渲染）
    tinyZoomThreshold: number;
    
    // 视口外缓冲区大小（世界坐标，px）
    overscanBuffer: number;
    
    // 连线更新节流间隔（ms）
    edgeUpdateThrottle: number;
    
    // 节点位置提交防抖延迟（ms）
    nodePositionCommitDelay: number;
}

// 预设配置
const PRESETS: Record<PerfPreset, PerformanceConfig> = {
    'quality-first': {
        enableRenderQuality: true,
        enableImageThumbnails: true,
        enableVideoLazyLoad: true,
        enableConnectionAnimations: true,
        tinyZoomThreshold: 0.1,      // 更晚跳过渲染，画面更精细
        overscanBuffer: 500,          // 更大的缓冲区，减少裁剪
        edgeUpdateThrottle: 8,        // 更高的更新频率
        nodePositionCommitDelay: 50,  // 【跟手优化】更快同步 state，减轻粘手感
    },
    'balanced': {
        enableRenderQuality: true,
        enableImageThumbnails: true,
        enableVideoLazyLoad: true,
        enableConnectionAnimations: true,
        tinyZoomThreshold: 0.15,      // 平衡的阈值
        overscanBuffer: 300,          // 【平衡优化】从500降至300，减少中型项目内存占用
        edgeUpdateThrottle: 16,       // ~60fps
        nodePositionCommitDelay: 60,  // 【平衡优化】适中的响应速度
    },
    'speed-first': {
        enableRenderQuality: true,
        enableImageThumbnails: true,
        enableVideoLazyLoad: true,
        enableConnectionAnimations: false, // 关闭连线动画
        tinyZoomThreshold: 0.25,      // 更早跳过渲染，aggressive 简化
        overscanBuffer: 50,           // 【大项目优化】更激进的裁剪（从100降至50），减少屏外节点渲染
        edgeUpdateThrottle: 32,       // 更低的更新频率
        nodePositionCommitDelay: 50,  // 【响应优化】更快的UI响应（从80降至50）
    },
};

// 当前预设：默认速度，避免 100+ 节点时应用/折叠失效
let currentPreset: PerfPreset = 'speed-first';

// 当前配置
let currentConfig: PerformanceConfig = { ...PRESETS['speed-first'] };

/**
 * 获取当前性能配置
 */
export const getPerformanceConfig = (): PerformanceConfig => {
    return { ...currentConfig };
};

/**
 * 获取当前预设
 */
export const getCurrentPreset = (): PerfPreset => {
    return currentPreset;
};

/**
 * 设置性能预设
 */
export const setPerformancePreset = (preset: PerfPreset): void => {
    if (preset === currentPreset) {
        return;
    }
    currentPreset = preset;
    currentConfig = { ...PRESETS[preset] };
    if (import.meta.env?.DEV) {
        console.log(`[Performance] Preset changed to: ${preset}`, currentConfig);
    }
    
    // 【修复】不再异步调用 connectionLineOptimizer.switchToPreset
    // 因为 PerformanceDebugPanel 已经同步调用了 switchToPreset，这样可以确保 userManualPreset 立即设置
    // 避免网络请求在异步调用完成之前触发自动切换
    
    // 触发自定义事件，通知 UI 组件更新
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('performancePresetChanged', { 
            detail: { preset, config: currentConfig } 
        }));
    }
};

/**
 * 更新性能配置
 */
export const updatePerformanceConfig = (updates: Partial<PerformanceConfig>): void => {
    currentConfig = { ...currentConfig, ...updates };
    console.log('[Performance] Config updated:', currentConfig);
};

/**
 * 重置为当前预设的默认配置
 */
export const resetPerformanceConfig = (): void => {
    currentConfig = { ...PRESETS[currentPreset] };
    console.log(`[Performance] Config reset to ${currentPreset} preset`, currentConfig);
};

/**
 * 是否启用分级渲染
 */
export const isRenderQualityEnabled = (): boolean => {
    return currentConfig.enableRenderQuality;
};

/**
 * 是否启用图片缩略图
 */
export const isImageThumbnailsEnabled = (): boolean => {
    return currentConfig.enableImageThumbnails;
};

/**
 * 是否启用视频懒加载
 */
export const isVideoLazyLoadEnabled = (): boolean => {
    return currentConfig.enableVideoLazyLoad;
};

/**
 * 是否启用连线动画
 */
export const isConnectionAnimationsEnabled = (): boolean => {
    return currentConfig.enableConnectionAnimations;
};

/**
 * 获取极小缩放阈值
 */
export const getTinyZoomThreshold = (): number => {
    return currentConfig.tinyZoomThreshold;
};

/**
 * 获取视口外缓冲区大小
 */
export const getOverscanBuffer = (): number => {
    return currentConfig.overscanBuffer;
};

/**
 * 获取连线更新节流间隔
 */
export const getEdgeUpdateThrottle = (): number => {
    return currentConfig.edgeUpdateThrottle;
};

/**
 * 获取节点位置提交防抖延迟
 */
export const getNodePositionCommitDelay = (): number => {
    return currentConfig.nodePositionCommitDelay;
};

// 暴露到全局，方便调试
if (typeof window !== 'undefined') {
    (window as any).performanceConfig = {
        get: getPerformanceConfig,
        getCurrentPreset,
        setPreset: setPerformancePreset,
        update: updatePerformanceConfig,
        reset: resetPerformanceConfig,
        presets: Object.keys(PRESETS),
    };
    // 调试用，已静默
    // console.log('[Performance] Global API exposed to window.performanceConfig');
    // console.log('[Performance] Available presets:', Object.keys(PRESETS));
    // console.log('[Performance] Current preset:', currentPreset);
}
