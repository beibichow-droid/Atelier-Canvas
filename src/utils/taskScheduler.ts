/**
 * 任务调度器 - 使用队列和令牌桶算法管理并发
 * 完全不同于原有的 Promise.all 直接并发方式
 */

export interface ScheduledTask<T = unknown> {
  id: string;
  priority: number;
  execute: () => Promise<T>;
  onProgress?: (progress: number) => void;
  onComplete?: (result: T) => void;
  onError?: (error: Error) => void;
}

export interface SchedulerConfig {
  maxConcurrent: number;
  tokenRefillRate: number; // 每秒补充的令牌数
  tokenCapacity: number; // 令牌桶容量
}

/**
 * 令牌桶限流器
 */
class TokenBucket {
  private tokens: number;
  private lastRefill: number;
  
  constructor(
    private capacity: number,
    private refillRate: number
  ) {
    this.tokens = capacity;
    this.lastRefill = Date.now();
  }
  
  /**
   * 尝试消费一个令牌
   */
  tryConsume(): boolean {
    this.refill();
    
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }
  
  /**
   * 根据时间流逝补充令牌
   */
  private refill(): void {
    const now = Date.now();
    const elapsed = (now - this.lastRefill) / 1000;
    const tokensToAdd = elapsed * this.refillRate;
    
    this.tokens = Math.min(this.capacity, this.tokens + tokensToAdd);
    this.lastRefill = now;
  }
  
  /**
   * 获取下次可用时间（毫秒）
   */
  getNextAvailableTime(): number {
    if (this.tokens >= 1) return 0;
    
    const tokensNeeded = 1 - this.tokens;
    return (tokensNeeded / this.refillRate) * 1000;
  }
}

/**
 * 优先级队列（最小堆实现）
 */
class PriorityQueue<T extends { priority: number }> {
  private heap: T[] = [];
  
  enqueue(item: T): void {
    this.heap.push(item);
    this.bubbleUp(this.heap.length - 1);
  }
  
  dequeue(): T | undefined {
    if (this.heap.length === 0) return undefined;
    if (this.heap.length === 1) return this.heap.pop();
    
    const result = this.heap[0];
    this.heap[0] = this.heap.pop()!;
    this.bubbleDown(0);
    return result;
  }
  
  peek(): T | undefined {
    return this.heap[0];
  }
  
  get size(): number {
    return this.heap.length;
  }
  
  private bubbleUp(index: number): void {
    while (index > 0) {
      const parentIndex = Math.floor((index - 1) / 2);
      if (this.heap[index].priority >= this.heap[parentIndex].priority) break;
      
      [this.heap[index], this.heap[parentIndex]] = [this.heap[parentIndex], this.heap[index]];
      index = parentIndex;
    }
  }
  
  private bubbleDown(index: number): void {
    while (true) {
      const leftChild = 2 * index + 1;
      const rightChild = 2 * index + 2;
      let smallest = index;
      
      if (leftChild < this.heap.length && this.heap[leftChild].priority < this.heap[smallest].priority) {
        smallest = leftChild;
      }
      if (rightChild < this.heap.length && this.heap[rightChild].priority < this.heap[smallest].priority) {
        smallest = rightChild;
      }
      
      if (smallest === index) break;
      
      [this.heap[index], this.heap[smallest]] = [this.heap[smallest], this.heap[index]];
      index = smallest;
    }
  }
}

/**
 * 任务调度器 - 核心类
 */
export class TaskScheduler {
  /** 队列按任务擦除类型：同一队列混入不同 T，execute/onComplete 仍由提交时的闭包收口 */
  private queue: PriorityQueue<ScheduledTask<unknown>>;
  private bucket: TokenBucket;
  private running: Set<string> = new Set();
  private maxConcurrent: number;
  private isProcessing = false;
  
  constructor(config: SchedulerConfig) {
    this.queue = new PriorityQueue();
    this.bucket = new TokenBucket(config.tokenCapacity, config.tokenRefillRate);
    this.maxConcurrent = config.maxConcurrent;
  }

  private enqueueErased<T>(task: ScheduledTask<T>): void {
    this.queue.enqueue(task as ScheduledTask<unknown>);
  }
  
  /**
   * 提交任务到调度器
   */
  submit<T>(task: ScheduledTask<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const wrappedTask: ScheduledTask<T> = {
        ...task,
        onComplete: (result) => {
          task.onComplete?.(result);
          resolve(result);
        },
        onError: (error) => {
          task.onError?.(error);
          reject(error);
        }
      };
      
      this.enqueueErased(wrappedTask);
      this.process();
    });
  }
  
  /**
   * 批量提交任务
   */
  submitBatch<T>(tasks: ScheduledTask<T>[]): Promise<T[]> {
    const promises = tasks.map((task) => new Promise<T>((resolve, reject) => {
      const wrappedTask: ScheduledTask<T> = {
        ...task,
        onComplete: (result) => {
          task.onComplete?.(result);
          resolve(result);
        },
        onError: (error) => {
          task.onError?.(error);
          reject(error);
        },
      };
      this.enqueueErased(wrappedTask);
    }));
    void this.process();
    return Promise.all(promises);
  }
  
  /**
   * 处理队列中的任务
   */
  private async process(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;
    
    while (this.queue.size > 0 || this.running.size > 0) {
      // 检查是否可以启动新任务
      while (
        this.queue.size > 0 &&
        this.running.size < this.maxConcurrent &&
        this.bucket.tryConsume()
      ) {
        const task = this.queue.dequeue();
        if (!task) break;
        
        this.executeTask(task);
      }
      
      // 如果没有令牌，等待下次可用时间
      if (this.queue.size > 0 && this.running.size < this.maxConcurrent) {
        const waitTime = this.bucket.getNextAvailableTime();
        if (waitTime > 0) {
          await new Promise(resolve => setTimeout(resolve, waitTime));
        }
      } else if (this.running.size > 0) {
        // 等待一些任务完成
        await new Promise(resolve => setTimeout(resolve, 50));
      } else {
        break;
      }
    }
    
    this.isProcessing = false;
  }
  
  /**
   * 执行单个任务
   */
  private async executeTask<T>(task: ScheduledTask<T>): Promise<void> {
    this.running.add(task.id);
    
    try {
      const result = await task.execute();
      task.onComplete?.(result);
    } catch (error) {
      task.onError?.(error as Error);
    } finally {
      this.running.delete(task.id);
    }
  }
  
  /**
   * 获取当前状态
   */
  getStatus() {
    return {
      queued: this.queue.size,
      running: this.running.size,
      total: this.queue.size + this.running.size
    };
  }
}

/**
 * 创建默认调度器实例
 */
export function createScheduler(config?: Partial<SchedulerConfig>): TaskScheduler {
  const defaultConfig: SchedulerConfig = {
    maxConcurrent: 5,
    tokenRefillRate: 2, // 每秒2个令牌
    tokenCapacity: 10
  };
  
  return new TaskScheduler({ ...defaultConfig, ...config });
}
