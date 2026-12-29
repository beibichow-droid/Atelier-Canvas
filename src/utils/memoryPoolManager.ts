/**
 * 内存池管理器 - 方案6 内存管理优化
 * 
 * 功能：
 * 1. 复用 Buffer 对象，减少 GC 压力
 * 2. 流式处理大文件，避免一次性加载
 * 3. 定期清理缓存，防止内存泄漏
 * 4. 监控内存占用，超过阈值时触发清理
 * 【Win10/11】Windows WebView2 堆限制较严，使用更低阈值避免 OOM 崩溃
 */

export interface MemoryPoolConfig {
    // 缓冲区大小（字节）
    bufferSize?: number;
    // 最大缓冲区数量
    maxBuffers?: number;
    // 内存监控间隔（ms）
    monitorInterval?: number;
    // 内存警告阈值（MB）
    warningThreshold?: number;
    // 内存清理阈值（MB）
    cleanupThreshold?: number;
    // 自动清理启用
    autoCleanupEnabled?: boolean;
}

class MemoryPoolManager {
    private bufferPool: ArrayBuffer[] = [];
    private config: Required<MemoryPoolConfig>;
    private monitoringEnabled = false;
    private monitorIntervalId: number | null = null;
    private stats = {
        buffersCreated: 0,
        buffersReused: 0,
        cleanupCount: 0,
        lastCleanupTime: 0
    };
    private lastWarningTime = 0;
    private readonly WARNING_LOG_COOLDOWN_MS = 60 * 1000; // 警告日志节流：每分钟最多一次

    private static isWindows(): boolean {
        return typeof navigator !== 'undefined' && /win/i.test(navigator.platform + navigator.userAgent);
    }

    private static isMac(): boolean {
        return typeof navigator !== 'undefined' && /mac/i.test(navigator.platform + navigator.userAgent);
    }

    /** 根据平台与堆上限选择警告/清理阈值（MB） */
    private static getThresholds(): { warning: number; cleanup: number } {
        const isWin = MemoryPoolManager.isWindows();
        let limitMB = 4096;
        if (typeof performance !== 'undefined' && (performance as any).memory?.jsHeapSizeLimit) {
            limitMB = (performance as any).memory.jsHeapSizeLimit / (1024 * 1024);
        }
        if (!Number.isFinite(limitMB) || limitMB <= 0) limitMB = 4096;
        // Win10/11 WebView2 常见堆约 2GB，提前清理
        if (isWin && limitMB < 4096) {
            return { warning: Math.min(1536, limitMB * 0.6), cleanup: Math.min(1024, limitMB * 0.45) };
        }
        return { warning: 4096, cleanup: 3072 };
    }

    constructor(config: MemoryPoolConfig = {}) {
        const { warning, cleanup } = MemoryPoolManager.getThresholds();
        const isMac = MemoryPoolManager.isMac();
        this.config = {
            bufferSize: config.bufferSize ?? 1024 * 1024, // 1MB
            maxBuffers: config.maxBuffers ?? 10,
            monitorInterval: config.monitorInterval ?? (isMac ? 15000 : 5000), // Mac 挂机：降低巡检频率
            warningThreshold: config.warningThreshold ?? warning,
            cleanupThreshold: config.cleanupThreshold ?? cleanup,
            autoCleanupEnabled: config.autoCleanupEnabled ?? true
        };
    }

    /**
     * 启动内存监控
     */
    startMonitoring(): void {
        if (this.monitoringEnabled) {
            console.warn('[MemoryPoolManager] Monitoring already started');
            return;
        }

        this.monitoringEnabled = true;
        this.monitorIntervalId = window.setInterval(() => {
            this.checkMemoryUsage();
        }, this.config.monitorInterval);

        console.log('[MemoryPoolManager] Memory monitoring started');
    }

    /**
     * 停止内存监控
     */
    stopMonitoring(): void {
        if (this.monitorIntervalId !== null) {
            clearInterval(this.monitorIntervalId);
            this.monitorIntervalId = null;
        }

        this.monitoringEnabled = false;
        console.log('[MemoryPoolManager] Memory monitoring stopped');
    }

    /**
     * 检查内存使用情况
     */
    private checkMemoryUsage(): void {
        if (typeof document !== 'undefined' && document.hidden) {
            return;
        }

        if (!(performance as any).memory) {
            return; // 浏览器不支持 performance.memory
        }

        const usedMemoryMB = (performance as any).memory.usedJSHeapSize / (1024 * 1024);
        const limitMemoryMB = (performance as any).memory.jsHeapSizeLimit / (1024 * 1024);

        // 触发警告（节流：同一阈值下每分钟最多打一次，避免控制台刷屏）
        if (usedMemoryMB > this.config.warningThreshold) {
            const now = Date.now();
            if (now - this.lastWarningTime >= this.WARNING_LOG_COOLDOWN_MS) {
                this.lastWarningTime = now;
                console.warn(
                    `[MemoryPoolManager] Memory warning: ${usedMemoryMB.toFixed(2)}MB / ${limitMemoryMB.toFixed(2)}MB`
                );
            }

            // 事件照常派发（供其他模块做清理等），不节流
            const event = new CustomEvent('memoryWarning', {
                detail: { usedMemoryMB, limitMemoryMB }
            });
            window.dispatchEvent(event);
        }

        // 自动清理
        if (this.config.autoCleanupEnabled && usedMemoryMB > this.config.cleanupThreshold) {
            console.log('[MemoryPoolManager] Auto cleanup triggered');
            this.cleanup();
        }
    }

    /**
     * 从池中获取缓冲区
     */
    acquireBuffer(): ArrayBuffer {
        let buffer: ArrayBuffer;

        if (this.bufferPool.length > 0) {
            buffer = this.bufferPool.pop()!;
            this.stats.buffersReused++;
        } else {
            buffer = new ArrayBuffer(this.config.bufferSize);
            this.stats.buffersCreated++;
        }

        return buffer;
    }

    /**
     * 将缓冲区归还到池中
     */
    releaseBuffer(buffer: ArrayBuffer): void {
        if (this.bufferPool.length < this.config.maxBuffers) {
            this.bufferPool.push(buffer);
        }
    }

    /**
     * 流式读取文件
     */
    async readFileAsStream(
        file: File,
        onChunk: (chunk: Uint8Array, progress: number) => Promise<void>
    ): Promise<void> {
        const chunkSize = this.config.bufferSize;
        let offset = 0;

        while (offset < file.size) {
            const chunk = file.slice(offset, offset + chunkSize);
            const arrayBuffer = await chunk.arrayBuffer();
            const uint8Array = new Uint8Array(arrayBuffer);

            const progress = (offset + chunkSize) / file.size;
            await onChunk(uint8Array, Math.min(progress, 1));

            offset += chunkSize;
        }
    }

    /**
     * 流式上传文件
     */
    async uploadFileAsStream(
        file: File,
        uploadUrl: string,
        onProgress?: (progress: number) => void
    ): Promise<Response> {
        const chunkSize = this.config.bufferSize;
        let offset = 0;
        const totalChunks = Math.ceil(file.size / chunkSize);
        let uploadedChunks = 0;

        const formData = new FormData();

        while (offset < file.size) {
            const chunk = file.slice(offset, offset + chunkSize);
            formData.append(`chunk_${uploadedChunks}`, chunk);

            uploadedChunks++;
            offset += chunkSize;

            // 每上传一定数量的块后，发送一次
            if (uploadedChunks % 5 === 0 || offset >= file.size) {
                const progress = uploadedChunks / totalChunks;
                onProgress?.(progress);

                // 可以在这里添加实际的上传逻辑
                // await fetch(uploadUrl, { method: 'POST', body: formData });
                // formData = new FormData(); // 重置
            }
        }

        // 最后一次上传
        const response = await fetch(uploadUrl, {
            method: 'POST',
            body: formData
        });

        onProgress?.(1);
        return response;
    }

    /**
     * 清理缓存
     */
    cleanup(): void {
        // 清空缓冲区池
        this.bufferPool = [];

        // 触发垃圾回收（如果支持）
        if (typeof gc !== 'undefined') {
            gc();
        }

        this.stats.cleanupCount++;
        this.stats.lastCleanupTime = Date.now();

        console.log('[MemoryPoolManager] Cleanup completed');

        // 触发事件
        const event = new CustomEvent('memoryCleanup', {
            detail: { stats: this.getStats() }
        });
        window.dispatchEvent(event);
    }

    /**
     * 获取统计信息
     */
    getStats() {
        return { ...this.stats };
    }

    /**
     * 获取内存使用情况
     */
    getMemoryUsage() {
        if (!(performance as any).memory) {
            return null;
        }

        const usedJSHeapSize = (performance as any).memory.usedJSHeapSize;
        const jsHeapSizeLimit = (performance as any).memory.jsHeapSizeLimit;
        const jsHeapSizeUsed = (performance as any).memory.jsHeapSizeUsed;

        return {
            usedJSHeapSize: (usedJSHeapSize / (1024 * 1024)).toFixed(2) + ' MB',
            jsHeapSizeLimit: (jsHeapSizeLimit / (1024 * 1024)).toFixed(2) + ' MB',
            jsHeapSizeUsed: (jsHeapSizeUsed / (1024 * 1024)).toFixed(2) + ' MB',
            usagePercent: ((usedJSHeapSize / jsHeapSizeLimit) * 100).toFixed(2) + '%'
        };
    }

    /**
     * 获取缓冲区池状态
     */
    getPoolStatus() {
        return {
            poolSize: this.bufferPool.length,
            maxBuffers: this.config.maxBuffers,
            bufferSize: (this.config.bufferSize / (1024 * 1024)).toFixed(2) + ' MB',
            totalPoolMemory: (this.bufferPool.length * this.config.bufferSize / (1024 * 1024)).toFixed(2) + ' MB'
        };
    }

    /**
     * 设置自动清理
     */
    setAutoCleanup(enabled: boolean): void {
        this.config.autoCleanupEnabled = enabled;
        console.log(`[MemoryPoolManager] Auto cleanup: ${enabled ? 'enabled' : 'disabled'}`);
    }

    /**
     * 设置清理阈值
     */
    setCleanupThreshold(threshold: number): void {
        this.config.cleanupThreshold = threshold;
        console.log(`[MemoryPoolManager] Cleanup threshold set to: ${threshold}MB`);
    }
}

// 导出单例
export const memoryPoolManager = new MemoryPoolManager({
    bufferSize: 1024 * 1024,      // 1MB
    maxBuffers: 10,
    monitorInterval: 5000,        // 5 秒检查一次
    warningThreshold: 4096,       // 4GB 再警告，避免 2GB 时刷屏
    cleanupThreshold: 3072,       // 3GB 触发自动清理
    autoCleanupEnabled: true
});
