/**
 * 设备分档配置入口（静态高端档）
 *
 * 历史：曾按 CPU / 内存 / GPU 评分自动分 high/mid/low，并在设置里提供「设备性能档位」面板与强制低端开关。
 * 当前产品不再需要后台探针与分档 UI，统一按 high 档配置运行；本文件仅保留既有读取 API，避免 contentStore 等调用方大面积改动。
 */

export type DeviceTier = 'high' | 'mid' | 'low';

/** 不同档位的统一配置（被 contentStore / thumbnailStore / Rust 双写 / overscan 等读取） */
export interface DeviceTierConfig {
    /** 当前档位（high / mid / low） */
    tier: DeviceTier;
    /** ContentStore 主缓存上限（字节） */
    contentCacheMaxBytes: number;
    /** ContentStore 主缓存条数上限 */
    contentCacheMaxItems: number;
    /** ContentStore 大内容 LRU 上限（项） */
    largeContentCacheMax: number;
    /** Rust 后端双写阈值（字节，超过此大小才同时写 Rust 内存） */
    rustCacheDualWriteThreshold: number;
    /** 缩略图（128px）内存缓存条数 */
    thumbnailCacheMax: number;
    /** 预览图（256px）内存缓存条数 */
    previewCacheMax: number;
    /** 是否允许 backdrop-filter / filter blur 等 GPU 重特效 */
    allowHeavyGpuEffects: boolean;
    /** 是否允许提取视频首帧 ImageBitmap（占 GPU 显存） */
    allowVideoFirstFrameBitmap: boolean;
    /** 视口预载屏数（preloadMarginScreens） */
    preloadMarginScreens: number;
    /** 是否启用 MemoryPoolManager 的 5s 巡检循环 */
    enableMemoryPoolPolling: boolean;
    /** 内存巡检合并后的统一周期（ms） */
    memoryCheckIntervalMs: number;
    /** useLazyContent 全局 LRU 字节上限 */
    lazyContentCacheMaxBytes: number;
    /** useLazyContent 全局 LRU 条数上限 */
    lazyContentCacheMaxItems: number;
    /** 画布闲置自动清缓存周期（ms） */
    idleMemoryCleanupMs: number;
    /** 设备检测得分（已废弃，固定 0） */
    debugScore: number;
    /** 是否由用户手动强制为低端档位（已废弃，固定 false） */
    forcedLow: boolean;
    /** 设备检测细节（已废弃，固定空值） */
    debugInfo: {
        deviceMemoryGB: number | null;
        hardwareConcurrency: number;
        jsHeapSizeLimitMB: number | null;
        gpuRenderer: string | null;
        isWindows: boolean;
        isMac: boolean;
        systemMemoryGB: number | null;
    };
}

/** 固定高端档配置：与历史 high 档数值一致 */
const HIGH_TIER_CONFIG: DeviceTierConfig = {
    tier: 'high',
    contentCacheMaxBytes: 80 * 1024 * 1024,
    contentCacheMaxItems: 120,
    largeContentCacheMax: 80,
    rustCacheDualWriteThreshold: 2 * 1024 * 1024,
    thumbnailCacheMax: 500,
    previewCacheMax: 80,
    allowHeavyGpuEffects: true,
    allowVideoFirstFrameBitmap: true,
    preloadMarginScreens: 1.75,
    enableMemoryPoolPolling: false,
    memoryCheckIntervalMs: 30000,
    lazyContentCacheMaxBytes: 48 * 1024 * 1024,
    lazyContentCacheMaxItems: 240,
    /** 闲置 2 分钟深度回收（原 4 分钟；长挂机堆涨主要靠这条兜底） */
    idleMemoryCleanupMs: 2 * 60 * 1000,
    debugScore: 0,
    forcedLow: false,
    debugInfo: {
        deviceMemoryGB: null,
        hardwareConcurrency: 0,
        jsHeapSizeLimitMB: null,
        gpuRenderer: null,
        isWindows: false,
        isMac: false,
        systemMemoryGB: null,
    },
};

/** @deprecated 后台探针已移除；始终返回 false */
export function isForceLowEndEnabled(): boolean {
    return false;
}

/** @deprecated 后台探针已移除；忽略写入，返回固定高端配置 */
export function setForceLowEnd(_enabled: boolean): DeviceTierConfig {
    return getDeviceTierConfig();
}

/** @deprecated 后台探针已移除；忽略注入，返回固定高端配置 */
export function setSystemMemoryGB(_gb: number | null): DeviceTierConfig {
    return getDeviceTierConfig();
}

/** 同步获取当前设备档位配置（固定 high） */
export function getDeviceTierConfig(): DeviceTierConfig {
    return HIGH_TIER_CONFIG;
}

/** 简短获取档位字符串 */
export function getDeviceTier(): DeviceTier {
    return 'high';
}

/** 是否为低端机（后台探针已移除，始终 false） */
export function isLowEndDevice(): boolean {
    return false;
}

/**
 * 清除历史注入的 low/mid 档 html class（不再按硬件探针降级）。
 * 保留 API 以免启动路径报错。
 */
export function applyDeviceTierClass(): DeviceTierConfig {
    if (typeof document !== 'undefined') {
        const html = document.documentElement;
        if (html) {
            html.classList.remove('low-end-device', 'mid-tier-device', 'high-end-device');
        }
    }
    return HIGH_TIER_CONFIG;
}

if (typeof window !== 'undefined') {
    (window as any).__deviceTier = {
        get: getDeviceTier,
        getConfig: getDeviceTierConfig,
        isLowEnd: isLowEndDevice,
        isForceLowEnd: isForceLowEndEnabled,
        setForceLowEnd,
        setSystemMemoryGB,
    };
}
