/**
 * UI 反馈管理器 - 方案7 UI 反馈优化
 * 
 * 功能：
 * 1. 加载动画 - 显示加载状态
 * 2. 骨架屏 - 预加载 UI 结构
 * 3. 乐观更新 - 先更新 UI，后同步数据
 * 4. 进度条 - 实时显示进度
 */

export interface UIFeedbackConfig {
    // 是否启用加载动画
    enableLoadingAnimation?: boolean;
    // 是否启用骨架屏
    enableSkeletonScreen?: boolean;
    // 是否启用乐观更新
    enableOptimisticUpdate?: boolean;
    // 加载动画延迟（ms）
    loadingDelay?: number;
    // 骨架屏显示时间（ms）
    skeletonDuration?: number;
}

export interface OptimisticUpdateItem {
    id: string;
    data: any;
    rollback: () => void;
}

class UIFeedbackManager {
    private config: Required<UIFeedbackConfig>;
    private loadingStates = new Map<string, boolean>();
    private optimisticUpdates = new Map<string, OptimisticUpdateItem>();
    private skeletonScreens = new Map<string, HTMLElement>();

    constructor(config: UIFeedbackConfig = {}) {
        this.config = {
            enableLoadingAnimation: config.enableLoadingAnimation ?? true,
            enableSkeletonScreen: config.enableSkeletonScreen ?? true,
            enableOptimisticUpdate: config.enableOptimisticUpdate ?? true,
            loadingDelay: config.loadingDelay ?? 300,
            skeletonDuration: config.skeletonDuration ?? 2000
        };
    }

    /**
     * 显示加载动画
     */
    showLoading(id: string, message?: string): void {
        if (!this.config.enableLoadingAnimation) {
            return;
        }

        this.loadingStates.set(id, true);

        // 触发事件
        const event = new CustomEvent('loadingStart', {
            detail: { id, message }
        });
        window.dispatchEvent(event);

        console.log(`[UIFeedbackManager] Loading started: ${id}`);
    }

    /**
     * 隐藏加载动画
     */
    hideLoading(id: string): void {
        this.loadingStates.delete(id);

        // 触发事件
        const event = new CustomEvent('loadingEnd', {
            detail: { id }
        });
        window.dispatchEvent(event);

        console.log(`[UIFeedbackManager] Loading ended: ${id}`);
    }

    /**
     * 检查是否正在加载
     */
    isLoading(id: string): boolean {
        return this.loadingStates.has(id);
    }

    /**
     * 显示骨架屏
     */
    showSkeletonScreen(id: string, template: string): void {
        if (!this.config.enableSkeletonScreen) {
            return;
        }

        // 创建骨架屏元素
        const skeleton = document.createElement('div');
        skeleton.id = `skeleton-${id}`;
        skeleton.className = 'skeleton-screen';
        skeleton.innerHTML = template;

        this.skeletonScreens.set(id, skeleton);

        // 触发事件
        const event = new CustomEvent('skeletonScreenShow', {
            detail: { id }
        });
        window.dispatchEvent(event);

        console.log(`[UIFeedbackManager] Skeleton screen shown: ${id}`);

        // 自动隐藏
        setTimeout(() => {
            this.hideSkeletonScreen(id);
        }, this.config.skeletonDuration);
    }

    /**
     * 隐藏骨架屏
     */
    hideSkeletonScreen(id: string): void {
        const skeleton = this.skeletonScreens.get(id);
        if (skeleton) {
            skeleton.remove();
            this.skeletonScreens.delete(id);

            // 触发事件
            const event = new CustomEvent('skeletonScreenHide', {
                detail: { id }
            });
            window.dispatchEvent(event);

            console.log(`[UIFeedbackManager] Skeleton screen hidden: ${id}`);
        }
    }

    /**
     * 乐观更新 - 先更新 UI，后同步数据
     */
    optimisticUpdate(
        id: string,
        updateUI: () => void,
        syncData: () => Promise<void>,
        onError?: (error: Error) => void
    ): void {
        if (!this.config.enableOptimisticUpdate) {
            // 如果禁用乐观更新，直接同步
            syncData().catch(error => {
                console.error('[UIFeedbackManager] Sync failed:', error);
                onError?.(error);
            });
            return;
        }

        // 保存原始状态用于回滚
        const originalState = this.captureState(id);

        // 立即更新 UI
        updateUI();

        // 后台同步数据
        syncData()
            .then(() => {
                console.log(`[UIFeedbackManager] Optimistic update confirmed: ${id}`);

                // 触发事件
                const event = new CustomEvent('optimisticUpdateConfirmed', {
                    detail: { id }
                });
                window.dispatchEvent(event);
            })
            .catch(error => {
                console.error('[UIFeedbackManager] Optimistic update failed:', error);

                // 回滚 UI
                this.rollbackState(id, originalState);

                // 触发事件
                const event = new CustomEvent('optimisticUpdateFailed', {
                    detail: { id, error: error.message }
                });
                window.dispatchEvent(event);

                onError?.(error);
            });
    }

    /**
     * 捕获当前状态
     */
    private captureState(id: string): any {
        // 这是一个简化的实现，实际应用中可能需要更复杂的状态管理
        return {
            id,
            timestamp: Date.now()
        };
    }

    /**
     * 回滚状态
     */
    private rollbackState(id: string, state: any): void {
        // 这是一个简化的实现，实际应用中可能需要更复杂的状态管理
        console.log(`[UIFeedbackManager] Rolling back state for: ${id}`);

        // 触发事件
        const event = new CustomEvent('stateRollback', {
            detail: { id, state }
        });
        window.dispatchEvent(event);
    }

    /**
     * 显示进度条
     */
    showProgressBar(id: string, initialProgress: number = 0): void {
        // 触发事件
        const event = new CustomEvent('progressBarShow', {
            detail: { id, progress: initialProgress }
        });
        window.dispatchEvent(event);

        console.log(`[UIFeedbackManager] Progress bar shown: ${id}`);
    }

    /**
     * 更新进度条
     */
    updateProgressBar(id: string, progress: number): void {
        // 确保进度在 0-100 之间
        const clampedProgress = Math.max(0, Math.min(100, progress));

        // 触发事件
        const event = new CustomEvent('progressBarUpdate', {
            detail: { id, progress: clampedProgress }
        });
        window.dispatchEvent(event);
    }

    /**
     * 隐藏进度条
     */
    hideProgressBar(id: string): void {
        // 触发事件
        const event = new CustomEvent('progressBarHide', {
            detail: { id }
        });
        window.dispatchEvent(event);

        console.log(`[UIFeedbackManager] Progress bar hidden: ${id}`);
    }

    /**
     * 显示成功提示
     */
    showSuccess(id: string, message: string): void {
        // 触发事件
        const event = new CustomEvent('feedbackSuccess', {
            detail: { id, message }
        });
        window.dispatchEvent(event);

        console.log(`[UIFeedbackManager] Success: ${message}`);
    }

    /**
     * 显示错误提示
     */
    showError(id: string, message: string): void {
        // 触发事件
        const event = new CustomEvent('feedbackError', {
            detail: { id, message }
        });
        window.dispatchEvent(event);

        console.error(`[UIFeedbackManager] Error: ${message}`);
    }

    /**
     * 显示警告提示
     */
    showWarning(id: string, message: string): void {
        // 触发事件
        const event = new CustomEvent('feedbackWarning', {
            detail: { id, message }
        });
        window.dispatchEvent(event);

        console.warn(`[UIFeedbackManager] Warning: ${message}`);
    }

    /**
     * 获取加载状态
     */
    getLoadingStates() {
        return Array.from(this.loadingStates.keys());
    }

    /**
     * 获取乐观更新状态
     */
    getOptimisticUpdates() {
        return Array.from(this.optimisticUpdates.keys());
    }

    /**
     * 启用/禁用加载动画
     */
    setLoadingAnimationEnabled(enabled: boolean): void {
        this.config.enableLoadingAnimation = enabled;
        console.log(`[UIFeedbackManager] Loading animation: ${enabled ? 'enabled' : 'disabled'}`);
    }

    /**
     * 启用/禁用骨架屏
     */
    setSkeletonScreenEnabled(enabled: boolean): void {
        this.config.enableSkeletonScreen = enabled;
        console.log(`[UIFeedbackManager] Skeleton screen: ${enabled ? 'enabled' : 'disabled'}`);
    }

    /**
     * 启用/禁用乐观更新
     */
    setOptimisticUpdateEnabled(enabled: boolean): void {
        this.config.enableOptimisticUpdate = enabled;
        console.log(`[UIFeedbackManager] Optimistic update: ${enabled ? 'enabled' : 'disabled'}`);
    }

    /**
     * 清理所有状态
     */
    cleanup(): void {
        this.loadingStates.clear();
        this.optimisticUpdates.clear();
        this.skeletonScreens.forEach(skeleton => skeleton.remove());
        this.skeletonScreens.clear();

        console.log('[UIFeedbackManager] Cleanup completed');
    }
}

// 导出单例
export const uiFeedbackManager = new UIFeedbackManager({
    enableLoadingAnimation: true,
    enableSkeletonScreen: true,
    enableOptimisticUpdate: true,
    loadingDelay: 300,
    skeletonDuration: 2000
});
