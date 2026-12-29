/**
 * 进度更新节流器 - 最小化改动的方案
 * 
 * 用法：
 * const throttler = createProgressThrottler(onProgress);
 * throttler.update(progress); // 自动节流，不会频繁触发
 */

interface ProgressThrottlerConfig {
    // 节流间隔（ms）
    interval?: number;
    // 关键进度点（0-100），到达这些点时强制更新
    keyPoints?: number[];
}

export function createProgressThrottler(
    onProgress: (progress: number) => void,
    config: ProgressThrottlerConfig = {}
) {
    const {
        interval = 200, // 默认200ms节流一次
        keyPoints = [0, 25, 50, 75, 100] // 默认关键点
    } = config;

    let lastProgress = -1;
    let lastUpdateTime = 0;
    let rafId: number | null = null;

    return {
        /**
         * 更新进度 - 自动节流
         */
        update(progress: number) {
            const now = Date.now();
            const isKeyPoint = keyPoints.includes(Math.round(progress));
            const timeSinceLastUpdate = now - lastUpdateTime;
            const shouldUpdate = isKeyPoint || timeSinceLastUpdate >= interval;

            if (shouldUpdate && progress !== lastProgress) {
                // 取消之前的RAF
                if (rafId !== null) {
                    cancelAnimationFrame(rafId);
                }

                // 使用RAF确保不阻塞主线程
                rafId = requestAnimationFrame(() => {
                    onProgress(progress);
                    lastProgress = progress;
                    lastUpdateTime = now;
                    rafId = null;
                });
            }
        },

        /**
         * 强制更新（用于完成时）
         */
        flush() {
            if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
            lastProgress = -1;
            lastUpdateTime = 0;
        }
    };
}

/**
 * 创建带有Web Worker支持的进度节流器
 * 用于在Worker中处理进度更新
 */
export function createWorkerProgressThrottler(
    onProgress: (progress: number) => void,
    config: ProgressThrottlerConfig = {}
) {
    const throttler = createProgressThrottler(onProgress, config);
    
    return {
        update: throttler.update,
        flush: throttler.flush,
        
        /**
         * 从Worker消息处理进度
         */
        handleWorkerMessage(event: MessageEvent) {
            if (event.data.type === 'progress') {
                throttler.update(event.data.progress);
            }
        }
    };
}
