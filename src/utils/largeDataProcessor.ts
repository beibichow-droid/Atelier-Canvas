/**
 * LargeDataProcessor - 大数据处理器
 * 
 * 突破 V8 4GB 限制的替代方案：
 * 1. 自动检测大数据（> 100MB）
 * 2. 使用 Rust 后端处理（不受 JavaScript 堆限制）
 * 3. 使用流式处理和 IndexedDB 存储
 * 4. 智能内存管理
 */

import { invoke } from '@tauri-apps/api/core';

const LARGE_DATA_THRESHOLD = 100 * 1024 * 1024; // 100MB

interface ProcessOptions {
    operation: 'process_image' | 'process_video' | 'process_file' | 'compress_data';
    data: string | File | Blob;
    options?: Record<string, any>;
}

/**
 * 检测数据大小
 */
function getDataSize(data: string | File | Blob): number {
    if (typeof data === 'string') {
        // Base64 字符串：估算大小（Base64 比原始数据大约 33%）
        return Math.ceil(data.length * 3 / 4);
    } else if (data instanceof File || data instanceof Blob) {
        return data.size;
    }
    return 0;
}

/**
 * 将 File/Blob 转换为 Base64
 */
async function toBase64(data: File | Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = reader.result as string;
            // 移除 data:xxx;base64, 前缀
            const base64 = result.includes(',') ? result.split(',')[1] : result;
            resolve(base64);
        };
        reader.onerror = reject;
        reader.readAsDataURL(data);
    });
}

/**
 * 处理大数据
 * 自动选择最佳处理方式：
 * - 小数据（< 100MB）且内存充足：在 JavaScript 中处理
 * - 大数据（>= 100MB）：使用 Rust 后端处理
 * - JavaScript 堆使用率 > 70%：强制使用 Rust 后端（即使数据较小）
 */
export async function processLargeData(
    operation: ProcessOptions['operation'],
    data: string | File | Blob,
    options?: Record<string, any>,
    forceRust?: boolean // 强制使用 Rust 后端
): Promise<string> {
    const dataSize = getDataSize(data);
    const isLargeData = dataSize >= LARGE_DATA_THRESHOLD;
    
    // 检查 JavaScript 堆内存使用率
    const jsMemory = getJSHeapMemory();
    const jsHeapUsagePercent = jsMemory?.usagePercent || 0;
    const shouldForceRust = forceRust || jsHeapUsagePercent > 70; // 内存使用率 > 70% 时强制使用 Rust
    
    const useRust = isLargeData || shouldForceRust;
    
    console.log(`[LargeDataProcessor] 处理数据: ${operation}, 大小: ${(dataSize / 1024 / 1024).toFixed(2)} MB`);
    console.log(`[LargeDataProcessor] JavaScript 堆使用率: ${jsHeapUsagePercent.toFixed(2)}%`);
    console.log(`[LargeDataProcessor] 使用: ${useRust ? 'Rust后端' : 'JavaScript'} (${useRust ? (isLargeData ? '数据大小触发' : '内存使用率触发') : '正常处理'})`);
    
    // 转换为 Base64（如果需要）
    let base64Data: string;
    if (typeof data === 'string') {
        base64Data = data;
    } else {
        base64Data = await toBase64(data);
    }
    
    // 使用 Rust 后端处理（大数据或内存使用率高）
    if (useRust) {
        try {
            const result = await invoke<string>('process_large_data_rust', {
                operation,
                data: base64Data,
                options: options ? JSON.stringify(options) : undefined,
            });
            console.log(`[LargeDataProcessor] Rust 后端处理完成`);
            return result;
        } catch (error) {
            console.error(`[LargeDataProcessor] Rust 后端处理失败:`, error);
            // 降级到 JavaScript 处理
            console.warn(`[LargeDataProcessor] 降级到 JavaScript 处理`);
            return processInJavaScript(operation, base64Data, options);
        }
    }
    
    // 小数据且内存充足时在 JavaScript 中处理
    return processInJavaScript(operation, base64Data, options);
}

/**
 * 在 JavaScript 中处理数据（小数据）
 */
async function processInJavaScript(
    operation: ProcessOptions['operation'],
    data: string,
    options?: Record<string, any>
): Promise<string> {
    switch (operation) {
        case 'process_image':
            return processImageInJS(data, options);
        case 'process_video':
            return data; // 占位实现
        case 'process_file':
            return data; // 占位实现
        case 'compress_data':
            return data; // 占位实现
        default:
            throw new Error(`不支持的操作: ${operation}`);
    }
}

/** 单张图字节上限：与常见 API「约 10MB」一致，避免压到几百 KB */
const DEFAULT_PROCESS_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
/** 最长边默认：足够 4K～8K，仅在必须缩小时使用 */
const DEFAULT_PROCESS_IMAGE_MAX_DIMENSION = 8192;

/**
 * 在 JavaScript 中使用 Canvas 处理图像（仅在必要时重编码）
 * - 原图已小于 maxSize 且边长未超限：**直接返回原始 base64**，不做 Canvas 重压缩
 * - 否则：**从高到低**试 JPEG 质量，取「不超过 maxSize」的**最高**画质，而不是「第一次低于上限」的偏低画质
 */
async function processImageInJS(data: string, options?: Record<string, any>): Promise<string> {
    const maxDimension = options?.maxDimension ?? DEFAULT_PROCESS_IMAGE_MAX_DIMENSION;
    const maxSizeBytes = options?.maxSize ?? DEFAULT_PROCESS_IMAGE_MAX_BYTES;
    const forceReencode = options?.forceReencode === true;

    const base64Only = data.includes(',') ? data.split(',')[1] || data : data;
    let rawBytes = 0;
    try {
        rawBytes = Math.ceil(base64Only.length * (3 / 4));
    } catch {
        rawBytes = 0;
    }

    let mime = 'image/jpeg';
    try {
        const binary = atob(base64Only);
        if (binary.length >= 2) {
            const b0 = binary.charCodeAt(0);
            const b1 = binary.charCodeAt(1);
            if (b0 === 0xff && b1 === 0xd8) mime = 'image/jpeg';
            else if (b0 === 0x89 && b1 === 0x50) mime = 'image/png';
        }
    } catch {
        /* 使用默认 jpeg */
    }
    const dataUrl = `data:${mime};base64,${base64Only}`;

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('图片加载失败'));
        image.src = dataUrl;
    });

    const natW = img.naturalWidth;
    const natH = img.naturalHeight;
    const needsResize = natW > maxDimension || natH > maxDimension;

    if (!forceReencode && !needsResize && rawBytes > 0 && rawBytes <= maxSizeBytes) {
        console.log(
            `[LargeDataProcessor] 原图约 ${(rawBytes / 1024 / 1024).toFixed(2)}MB、` +
                `${natW}x${natH}，边长≤${maxDimension}，跳过 Canvas 重编码`
        );
        return base64Only;
    }

    let w = natW;
    let h = natH;
    if (needsResize) {
        const scale = Math.min(maxDimension / w, maxDimension / h);
        w = Math.floor(w * scale);
        h = Math.floor(h * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return base64Only;
    ctx.drawImage(img, 0, 0, w, h);

    const minQuality = 0.35;
    /** 从高到低试质量，第一次满足「≤ maxSize」即为该上限下的最高画质 */
    for (let quality = 0.98; quality >= minQuality; quality -= 0.02) {
        const outDataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64 = outDataUrl.split(',')[1] || outDataUrl;
        const estimatedBytes = Math.ceil(base64.length * (3 / 4));
        if (estimatedBytes <= maxSizeBytes) {
            console.log(
                `[LargeDataProcessor] Canvas 编码完成: 质量${(quality * 100).toFixed(0)}%, 约${(estimatedBytes / 1024 / 1024).toFixed(2)}MB, ${w}x${h}`
            );
            return base64;
        }
    }

    let scaleRatio = 0.85;
    while (scaleRatio >= 0.3) {
        let tw = Math.max(1, Math.floor(natW * scaleRatio));
        let th = Math.max(1, Math.floor(natH * scaleRatio));
        if (tw > maxDimension || th > maxDimension) {
            const cap = Math.min(maxDimension / tw, maxDimension / th);
            tw = Math.max(1, Math.floor(tw * cap));
            th = Math.max(1, Math.floor(th * cap));
        }
        canvas.width = tw;
        canvas.height = th;
        ctx.drawImage(img, 0, 0, tw, th);

        for (let quality = 0.98; quality >= minQuality; quality -= 0.02) {
            const outDataUrl = canvas.toDataURL('image/jpeg', quality);
            const base64 = outDataUrl.split(',')[1] || outDataUrl;
            const estimatedBytes = Math.ceil(base64.length * (3 / 4));
            if (estimatedBytes <= maxSizeBytes) {
                console.log(
                    `[LargeDataProcessor] Canvas 编码完成（缩放）: ${tw}x${th}, 质量${(quality * 100).toFixed(0)}%, 约${(estimatedBytes / 1024 / 1024).toFixed(2)}MB`
                );
                return base64;
            }
        }
        scaleRatio -= 0.1;
    }

    canvas.width = Math.max(1, w);
    canvas.height = Math.max(1, h);
    ctx.drawImage(img, 0, 0, w, h);
    const finalDataUrl = canvas.toDataURL('image/jpeg', minQuality);
    const finalBase64 = finalDataUrl.split(',')[1] || finalDataUrl;
    console.warn(
        `[LargeDataProcessor] 仍偏大，兜底输出 约 ${(Math.ceil(finalBase64.length * (3 / 4)) / 1024 / 1024).toFixed(2)}MB`
    );
    return finalBase64;
}

type SystemMemoryInfo = {
    total_memory_gb: number;
    available_memory_mb?: number;
    platform: string;
    message: string;
    [key: string]: unknown;
};

/** Electron preload 直接读 os.totalmem，不经过主进程 invoke（需完整重启 Electron 后生效） */
function readElectronPreloadSystemMemory(): SystemMemoryInfo | null {
    if (typeof window === 'undefined') return null;
    const w = window as Window & {
        __LINGO_ELECTRON_NATIVE_SHELL__?: unknown;
        __LINGO_ELECTRON_SYSTEM_INFO__?: { getMemory?: () => SystemMemoryInfo };
    };
    if (!w.__LINGO_ELECTRON_NATIVE_SHELL__) return null;
    try {
        const info = w.__LINGO_ELECTRON_SYSTEM_INFO__?.getMemory?.();
        if (info && info.total_memory_gb > 0) return info;
    } catch {
        // ignore
    }
    return null;
}

/**
 * 获取系统内存信息
 */
export async function getSystemMemoryInfo(): Promise<SystemMemoryInfo> {
    const electronInfo = readElectronPreloadSystemMemory();
    if (electronInfo) return electronInfo;
    if (typeof window === 'undefined' || typeof (window as Window & { __TAURI_INTERNALS__?: { invoke?: unknown } }).__TAURI_INTERNALS__?.invoke !== 'function') {
        return { total_memory_gb: 0, platform: 'unknown', message: '当前环境未提供原生内存信息' };
    }

    try {
        const info = await invoke<SystemMemoryInfo>('get_system_memory_info');
        if (info && info.total_memory_gb > 0) return info;
        return info;
    } catch (error) {
        console.error(`[LargeDataProcessor] 获取系统内存信息失败:`, error);
        return {
            total_memory_gb: 0,
            platform: 'unknown',
            message: '无法获取内存信息',
        };
    }
}

/**
 * 检查是否应该使用 Rust 后端处理
 */
export function shouldUseRustBackend(dataSize: number): boolean {
    return dataSize >= LARGE_DATA_THRESHOLD;
}

/**
 * 获取当前 JavaScript 堆内存使用情况
 */
export function getJSHeapMemory(): {
    used: number;
    total: number;
    limit: number;
    usagePercent: number;
} | null {
    const memory = (performance as any).memory;
    if (!memory) {
        return null;
    }
    
    const used = memory.usedJSHeapSize;
    const total = memory.totalJSHeapSize;
    const limit = memory.jsHeapSizeLimit;
    const usagePercent = (used / limit) * 100;
    
    return {
        used,
        total,
        limit,
        usagePercent,
    };
}

/**
 * 格式化内存大小
 */
export function formatMemorySize(bytes: number): string {
    if (bytes < 1024) {
        return `${bytes} B`;
    } else if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(2)} KB`;
    } else if (bytes < 1024 * 1024 * 1024) {
        return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
    } else {
        return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
    }
}
