/**
 * 批量节点更新优化器
 * 针对"多线"场景（大量节点和连接）的性能优化
 * 在不改变现有逻辑和交互的情况下，批量处理节点更新，减少 React 重渲染
 */

interface PendingUpdate {
    nodeId: string;
    updates: Partial<any>;
}

class BatchNodeUpdateManager {
    private pendingUpdates: Map<string, PendingUpdate> = new Map();
    private rafId: number | null = null;
    private updateCallback: ((nodeId: string, updates: Partial<any>) => void) | null = null;

    /**
     * 初始化批量更新管理器
     */
    init(updateCallback: (nodeId: string, updates: Partial<any>) => void) {
        this.updateCallback = updateCallback;
    }

    /**
     * 添加待更新的节点
     */
    addUpdate(nodeId: string, updates: Partial<any>) {
        const existing = this.pendingUpdates.get(nodeId);
        if (existing) {
            // 合并更新
            existing.updates = { ...existing.updates, ...updates };
        } else {
            this.pendingUpdates.set(nodeId, { nodeId, updates });
        }

        // 调度批量更新
        this.scheduleBatchUpdate();
    }

    /**
     * 立即执行所有待更新（用于关键操作）
     */
    flush() {
        if (this.pendingUpdates.size === 0) return;

        const updates = Array.from(this.pendingUpdates.values());
        this.pendingUpdates.clear();

        if (this.updateCallback) {
            // 批量执行更新
            updates.forEach(({ nodeId, updates }) => {
                this.updateCallback!(nodeId, updates);
            });
        }

        if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
    }

    /**
     * 调度批量更新（使用 RAF）
     */
    private scheduleBatchUpdate() {
        if (this.rafId !== null) return; // 已经调度

        this.rafId = requestAnimationFrame(() => {
            this.flush();
        });
    }

    /**
     * 清除所有待更新
     */
    clear() {
        this.pendingUpdates.clear();
        if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
    }

    /**
     * 先刷掉积压更新，再立刻写这一条（用于关键操作）
     */
    applyImmediate(nodeId: string, updates: Partial<any>) {
        this.flush();
        this.updateCallback?.(nodeId, updates);
    }

    /**
     * 获取待更新数量
     */
    getPendingCount(): number {
        return this.pendingUpdates.size;
    }
}

// 单例
export const batchNodeUpdateManager = new BatchNodeUpdateManager();

/**
 * 批量更新节点（优化版本）
 * 自动合并同一帧内的多次更新，减少重渲染
 */
export function batchUpdateNode(
    nodeId: string,
    updates: Partial<any>,
    immediate: boolean = false
) {
    if (immediate) {
        batchNodeUpdateManager.applyImmediate(nodeId, updates);
    } else {
        batchNodeUpdateManager.addUpdate(nodeId, updates);
    }
}

/**
 * 初始化批量更新管理器
 */
export function initBatchNodeUpdate(
    updateCallback: (nodeId: string, updates: Partial<any>) => void
) {
    batchNodeUpdateManager.init(updateCallback);
}
