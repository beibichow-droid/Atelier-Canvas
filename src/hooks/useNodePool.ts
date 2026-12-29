/**
 * 【深度工程优化】节点DOM元素池
 * 
 * 缓存已卸载节点的DOM结构，当节点重新进入视口时复用，减少GC压力
 */

import { useRef, useInsertionEffect } from 'react';
import { mediaResourceRegistry } from '../utils/mediaResourceRegistry';

interface PooledNodeElement {
    nodeId: string;
    element: HTMLElement;
    pooledAt: number;
    // 保存节点状态，用于重置
    savedState: {
        className?: string;
        style?: string;
        dataAttributes?: Record<string, string>;
    };
}

class NodePool {
    private pool = new Map<string, PooledNodeElement>();
    private readonly MAX_POOL_SIZE = 100; // 最多缓存100个节点DOM
    private readonly POOL_TTL = 5 * 60 * 1000; // 5分钟后清理未使用的节点
    
    /**
     * 将节点DOM加入池中（节点卸载时调用）
     */
    poolNode(nodeId: string, element: HTMLElement): void {
        // 如果池已满，清理最旧的节点
        if (this.pool.size >= this.MAX_POOL_SIZE) {
            this.evictOldest();
        }
        
        // 保存节点状态
        const savedState = {
            className: element.className,
            style: element.getAttribute('style') || '',
            dataAttributes: {} as Record<string, string>,
        };
        
        // 保存所有data-*属性
        Array.from(element.attributes).forEach(attr => {
            if (attr.name.startsWith('data-')) {
                savedState.dataAttributes[attr.name] = attr.value;
            }
        });
        
        // 清理节点内容，但保留DOM结构
        // 注意：不清除子元素，因为React会管理子元素的生命周期
        // 只重置可能影响渲染的属性
        element.style.opacity = '0';
        element.style.pointerEvents = 'none';
        
        this.pool.set(nodeId, {
            nodeId,
            element,
            pooledAt: Date.now(),
            savedState,
        });

        // 有真实节点入池时才启动后台清理，避免空转
        startNodePoolCleanupIfNeeded();

        console.log(`[NodePool] Pooled node ${nodeId}, pool size: ${this.pool.size}`);
    }
    
    /**
     * 从池中获取节点DOM（节点挂载时调用）
     */
    getPooledNode(nodeId: string): HTMLElement | null {
        const pooled = this.pool.get(nodeId);
        if (!pooled) {
            return null;
        }
        
        // 检查是否过期
        const age = Date.now() - pooled.pooledAt;
        if (age > this.POOL_TTL) {
            this.pool.delete(nodeId);
            return null;
        }
        
        // 恢复节点状态
        const { element, savedState } = pooled;
        element.className = savedState.className || '';
        if (savedState.style) {
            element.setAttribute('style', savedState.style);
        } else {
            element.removeAttribute('style');
        }
        
        // 恢复data-*属性
        Object.entries(savedState.dataAttributes || {}).forEach(([name, value]) => {
            element.setAttribute(name, value);
        });
        
        // 恢复可见性
        element.style.opacity = '';
        element.style.pointerEvents = '';
        
        // 从池中移除（已被使用）
        this.pool.delete(nodeId);
        
        console.log(`[NodePool] Retrieved pooled node ${nodeId}`);
        return element;
    }
    
    /**
     * 清理最旧的节点
     */
    private evictOldest(): void {
        let oldestId: string | null = null;
        let oldestTime = Infinity;
        
        this.pool.forEach((pooled, nodeId) => {
            if (pooled.pooledAt < oldestTime) {
                oldestTime = pooled.pooledAt;
                oldestId = nodeId;
            }
        });
        
        if (oldestId) {
            const pooled = this.pool.get(oldestId);
            if (pooled) {
                // 清理DOM元素
                pooled.element.remove();
                // 释放媒体资源
                mediaResourceRegistry.releaseNode(oldestId);
            }
            this.pool.delete(oldestId);
            console.log(`[NodePool] Evicted oldest node ${oldestId}`);
        }
    }
    
    /**
     * 清理过期节点
     */
    cleanupExpired(): void {
        const now = Date.now();
        const expired: string[] = [];
        
        this.pool.forEach((pooled, nodeId) => {
            if (now - pooled.pooledAt > this.POOL_TTL) {
                expired.push(nodeId);
            }
        });
        
        expired.forEach(nodeId => {
            const pooled = this.pool.get(nodeId);
            if (pooled) {
                pooled.element.remove();
                mediaResourceRegistry.releaseNode(nodeId);
            }
            this.pool.delete(nodeId);
        });
        
        if (expired.length > 0) {
            console.log(`[NodePool] Cleaned up ${expired.length} expired nodes`);
        }
    }
    
    /**
     * 清空整个池
     */
    clear(): void {
        this.pool.forEach((pooled) => {
            pooled.element.remove();
            mediaResourceRegistry.releaseNode(pooled.nodeId);
        });
        this.pool.clear();
        stopNodePoolCleanup();
        console.log('[NodePool] Pool cleared');
    }
    
    /**
     * 获取池统计信息
     */
    getStats(): { size: number; maxSize: number } {
        return {
            size: this.pool.size,
            maxSize: this.MAX_POOL_SIZE,
        };
    }
}

const nodePool = new NodePool();

/** 模块级定时器：仅在池中真实有节点时才启动，避免空转持有闭包 */
let cleanupIntervalId: ReturnType<typeof setInterval> | null = null;

function startNodePoolCleanupIfNeeded(): void {
    if (cleanupIntervalId !== null) return;
    cleanupIntervalId = setInterval(() => {
        nodePool.cleanupExpired();
        if (nodePool.getStats().size === 0) {
            stopNodePoolCleanup();
        }
    }, 60000);
}

function stopNodePoolCleanup(): void {
    if (cleanupIntervalId !== null) {
        clearInterval(cleanupIntervalId);
        cleanupIntervalId = null;
    }
}

/** 彻底释放节点池并停止后台定时器；适合项目切换/清空画布/内存回收时调用 */
export function destroyNodePool(): void {
    stopNodePoolCleanup();
    nodePool.clear();
}

/**
 * useNodePool Hook
 * 提供节点DOM池的React集成
 */
export const useNodePool = () => {
    const pooledNodeRef = useRef<HTMLElement | null>(null);
    
    /**
     * 尝试从池中获取节点DOM
     */
    const getPooledNode = useRef((nodeId: string): HTMLElement | null => {
        return nodePool.getPooledNode(nodeId);
    }).current;
    
    /**
     * 将节点DOM加入池中
     */
    const poolNode = useRef((nodeId: string, element: HTMLElement): void => {
        nodePool.poolNode(nodeId, element);
    }).current;
    
    /**
     * 使用useInsertionEffect在插入前重置状态
     */
    useInsertionEffect(() => {
        // 这个effect在DOM插入前执行，可以用于重置状态
        // 但节点池的逻辑主要在getPooledNode中处理
    }, []);
    
    return {
        getPooledNode,
        poolNode,
        getStats: () => nodePool.getStats(),
    };
};

export default nodePool;
