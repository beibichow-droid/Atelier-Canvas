/**
 * 对象池 - 复用对象，减少GC压力
 * 【第三阶段优化】方案6
 */

/**
 * 位置对象池
 */
class PositionPool {
    private pool: Array<{ x: number; y: number }> = [];
    private maxSize = 1000; // 最大池大小

    /**
     * 获取位置对象
     */
    acquire(x: number, y: number): { x: number; y: number } {
        const pos = this.pool.pop();
        if (pos) {
            pos.x = x;
            pos.y = y;
            return pos;
        }
        return { x, y };
    }

    /**
     * 释放位置对象回池
     */
    release(pos: { x: number; y: number }): void {
        if (this.pool.length < this.maxSize) {
            this.pool.push(pos);
        }
    }

    /**
     * 批量释放
     */
    releaseMany(positions: Array<{ x: number; y: number }>): void {
        positions.forEach(pos => this.release(pos));
    }

    /**
     * 清空池
     */
    clear(): void {
        this.pool = [];
    }

    /**
     * 获取统计信息
     */
    getStats() {
        return {
            poolSize: this.pool.length,
            maxSize: this.maxSize
        };
    }
}

/**
 * 边界框对象池
 */
class BoundingBoxPool {
    private pool: Array<{ x: number; y: number; width: number; height: number }> = [];
    private maxSize = 500;

    acquire(x: number, y: number, width: number, height: number) {
        const box = this.pool.pop();
        if (box) {
            box.x = x;
            box.y = y;
            box.width = width;
            box.height = height;
            return box;
        }
        return { x, y, width, height };
    }

    release(box: { x: number; y: number; width: number; height: number }): void {
        if (this.pool.length < this.maxSize) {
            this.pool.push(box);
        }
    }

    clear(): void {
        this.pool = [];
    }

    getStats() {
        return {
            poolSize: this.pool.length,
            maxSize: this.maxSize
        };
    }
}

/**
 * 路径字符串缓存（增强版LRU）
 */
class PathStringCache {
    private cache = new Map<string, string>();
    private accessOrder: string[] = [];
    private maxSize = 1000; // 从500增加到1000

    get(key: string): string | undefined {
        const value = this.cache.get(key);
        if (value !== undefined) {
            // 更新访问顺序
            const index = this.accessOrder.indexOf(key);
            if (index > -1) {
                this.accessOrder.splice(index, 1);
            }
            this.accessOrder.push(key);
        }
        return value;
    }

    set(key: string, value: string): void {
        // 如果已存在，更新访问顺序
        if (this.cache.has(key)) {
            const index = this.accessOrder.indexOf(key);
            if (index > -1) {
                this.accessOrder.splice(index, 1);
            }
            this.accessOrder.push(key);
            this.cache.set(key, value);
            return;
        }

        // LRU淘汰
        if (this.cache.size >= this.maxSize) {
            const oldest = this.accessOrder.shift();
            if (oldest) {
                this.cache.delete(oldest);
            }
        }

        this.cache.set(key, value);
        this.accessOrder.push(key);
    }

    clear(): void {
        this.cache.clear();
        this.accessOrder = [];
    }

    getStats() {
        return {
            cacheSize: this.cache.size,
            maxSize: this.maxSize
        };
    }
}

/**
 * TypedArray节点位置存储（减少对象开销）
 */
class NodePositionArray {
    private positions: Float32Array;
    private nodeIdMap = new Map<string, number>(); // nodeId -> index
    private nextIndex = 0;
    private capacity: number;

    constructor(initialCapacity = 1000) {
        this.capacity = initialCapacity;
        // 每个节点4个float: x, y, width, height
        this.positions = new Float32Array(initialCapacity * 4);
    }

    /**
     * 设置节点位置
     */
    setPosition(nodeId: string, x: number, y: number, width: number, height: number): void {
        let index = this.nodeIdMap.get(nodeId);
        
        if (index === undefined) {
            // 新节点
            if (this.nextIndex >= this.capacity) {
                // 扩容
                this.expand();
            }
            index = this.nextIndex++;
            this.nodeIdMap.set(nodeId, index);
        }

        const offset = index * 4;
        this.positions[offset] = x;
        this.positions[offset + 1] = y;
        this.positions[offset + 2] = width;
        this.positions[offset + 3] = height;
    }

    /**
     * 获取节点位置
     */
    getPosition(nodeId: string): { x: number; y: number; width: number; height: number } | null {
        const index = this.nodeIdMap.get(nodeId);
        if (index === undefined) return null;

        const offset = index * 4;
        return {
            x: this.positions[offset],
            y: this.positions[offset + 1],
            width: this.positions[offset + 2],
            height: this.positions[offset + 3]
        };
    }

    /**
     * 删除节点
     */
    removeNode(nodeId: string): void {
        this.nodeIdMap.delete(nodeId);
    }

    /**
     * 扩容
     */
    private expand(): void {
        const newCapacity = this.capacity * 2;
        const newPositions = new Float32Array(newCapacity * 4);
        newPositions.set(this.positions);
        this.positions = newPositions;
        this.capacity = newCapacity;
        console.log(`[NodePositionArray] Expanded to ${newCapacity} nodes`);
    }

    /**
     * 清空
     */
    clear(): void {
        this.nodeIdMap.clear();
        this.nextIndex = 0;
        this.positions.fill(0);
    }

    getStats() {
        return {
            nodeCount: this.nodeIdMap.size,
            capacity: this.capacity,
            memoryUsage: this.positions.byteLength
        };
    }
}

// 导出单例
export const positionPool = new PositionPool();
export const boundingBoxPool = new BoundingBoxPool();
export const pathStringCache = new PathStringCache();
export const nodePositionArray = new NodePositionArray();

// 暴露到全局，方便调试
if (typeof window !== 'undefined') {
    (window as any).objectPools = {
        position: positionPool,
        boundingBox: boundingBoxPool,
        pathString: pathStringCache,
        nodePosition: nodePositionArray
    };
}
