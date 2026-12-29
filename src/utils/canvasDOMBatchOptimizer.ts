/**
 * 画布DOM批处理优化器
 * 在缩放/平移期间优化节点和连线的DOM更新
 */

interface DOMUpdateBatch {
  nodeUpdates: Map<string, { x: number; y: number; scale: number }>;
  edgeUpdates: Map<string, string>;
  timestamp: number;
}

class CanvasDOMBatchOptimizer {
  private batchQueue: DOMUpdateBatch | null = null;
  private rafId: number | null = null;
  private updateThrottleMs: number = 8; // 约120fps
  private lastUpdateTime: number = 0;
  private isProcessing: boolean = false;

  // 性能计数
  private batchCount: number = 0;
  private nodeUpdateCount: number = 0;

  constructor(throttleMs: number = 8) {
    this.updateThrottleMs = throttleMs;
  }

  /**
   * 队列化节点DOM更新
   */
  public queueNodeUpdate(nodeId: string, x: number, y: number, scale: number = 1): void {
    if (!this.batchQueue) {
      this.batchQueue = {
        nodeUpdates: new Map(),
        edgeUpdates: new Map(),
        timestamp: performance.now(),
      };
    }

    this.batchQueue.nodeUpdates.set(nodeId, { x, y, scale });
    this.nodeUpdateCount++;
    this._scheduleFlush();
  }

  /**
   * 队列化连线DOM更新
   */
  public queueEdgeUpdate(edgeId: string, pathD: string): void {
    if (!this.batchQueue) {
      this.batchQueue = {
        nodeUpdates: new Map(),
        edgeUpdates: new Map(),
        timestamp: performance.now(),
      };
    }

    this.batchQueue.edgeUpdates.set(edgeId, pathD);
    this._scheduleFlush();
  }

  /**
   * 调度批处理刷新
   */
  private _scheduleFlush(): void {
    const now = performance.now();
    const timeSinceLastUpdate = now - this.lastUpdateTime;

    // 如果距离上次更新足够长,立即处理
    if (timeSinceLastUpdate >= this.updateThrottleMs) {
      this._flush();
      return;
    }

    // 否则使用RAF延迟处理
    if (this.rafId === null) {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        this._flush();
      });
    }
  }

  /**
   * 执行批处理更新
   */
  private _flush(): void {
    if (!this.batchQueue || this.isProcessing) return;

    this.isProcessing = true;
    this.lastUpdateTime = performance.now();

    try {
      const batch = this.batchQueue;
      this.batchQueue = null;
      this.batchCount++;

      // 【优化】使用requestAnimationFrame确保在同一帧内完成所有DOM操作
      // 这避免了layout thrashing (重排抖动)

      // 更新节点
      for (const [nodeId, { x, y, scale }] of batch.nodeUpdates.entries()) {
        this._updateNodeDOM(nodeId, x, y, scale);
      }

      // 更新连线
      for (const [edgeId, pathD] of batch.edgeUpdates.entries()) {
        this._updateEdgeDOM(edgeId, pathD);
      }

      // 触发一次强制重排,让浏览器重新计算布局
      // (在这里完成,而不是每个更新都触发)
      this._forceLayoutIfNeeded();
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * 更新单个节点的DOM
   */
  private _updateNodeDOM(nodeId: string, x: number, y: number, scale: number): void {
    try {
      const el = document.querySelector(`[data-node-id="${nodeId}"]`) as HTMLElement | null;
      if (!el) return;

      // 使用transform而不是修改position/left/top,减少重排
      el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
      el.style.willChange = 'transform';
    } catch (e) {
      console.error('[CanvasDOMBatchOptimizer] Failed to update node:', nodeId, e);
    }
  }

  /**
   * 更新单个连线的DOM
   */
  private _updateEdgeDOM(edgeId: string, pathD: string): void {
    try {
      const el = document.querySelector(`[data-edge-id="${edgeId}"] path`) as SVGPathElement | null;
      if (!el) return;

      el.setAttribute('d', pathD);
    } catch (e) {
      console.error('[CanvasDOMBatchOptimizer] Failed to update edge:', edgeId, e);
    }
  }

  /**
   * 强制布局计算(如果需要)
   */
  private _forceLayoutIfNeeded(): void {
    // 某些情况下可能需要读取布局属性来强制重排
    // 通常不需要,除非有特定的依赖关系
  }

  /**
   * 立即刷新所有待处理的更新
   */
  public flush(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this._flush();
  }

  /**
   * 清空待处理的更新队列
   */
  public clear(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.batchQueue = null;
  }

  /**
   * 获取性能指标
   */
  public getMetrics() {
    return {
      batchCount: this.batchCount,
      nodeUpdateCount: this.nodeUpdateCount,
      pendingUpdates: this.batchQueue ? {
        nodes: this.batchQueue.nodeUpdates.size,
        edges: this.batchQueue.edgeUpdates.size,
      } : null,
      throttleMs: this.updateThrottleMs,
    };
  }

  /**
   * 重置性能计数
   */
  public resetMetrics(): void {
    this.batchCount = 0;
    this.nodeUpdateCount = 0;
  }

  /**
   * 销毁优化器
   */
  public destroy(): void {
    this.clear();
    this.batchQueue = null;
  }
}

let instance: CanvasDOMBatchOptimizer | null = null;

/**
 * 获取或创建DOM批处理优化器单例
 */
export function getCanvasDOMBatchOptimizer(throttleMs?: number): CanvasDOMBatchOptimizer {
  if (!instance) {
    instance = new CanvasDOMBatchOptimizer(throttleMs);
  }
  return instance;
}

/**
 * 销毁优化器实例
 */
export function destroyCanvasDOMBatchOptimizer(): void {
  if (instance) {
    instance.destroy();
    instance = null;
  }
}

export default getCanvasDOMBatchOptimizer;
