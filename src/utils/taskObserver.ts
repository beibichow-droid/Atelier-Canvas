/**
 * 任务观察者 - 使用观察者模式替代共享累加器
 * 完全不同于原有的数组索引写入方式
 */

import { createProgressThrottler } from './progressThrottler';

export type TaskStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface TaskResult<T = unknown> {
  taskId: string;
  status: TaskStatus;
  data?: T;
  error?: Error;
  progress: number;
  timestamp: number;
}

export interface TaskObserver<T = unknown> {
  onStatusChange?: (result: TaskResult<T>) => void;
  onProgress?: (taskId: string, progress: number) => void;
  onComplete?: (taskId: string, data: T) => void;
  onError?: (taskId: string, error: Error) => void;
  onAllComplete?: (results: Map<string, TaskResult<T>>) => void;
}

/**
 * 任务集合管理器
 */
export class TaskCollection<T = unknown> {
  private results = new Map<string, TaskResult<T>>();
  private observers: TaskObserver<T>[] = [];
  private expectedCount: number;
  private completedCount = 0;
  // 为每个任务创建独立的进度节流器
  private progressThrottlers = new Map<string, ReturnType<typeof createProgressThrottler>>();
  
  constructor(taskIds: string[]) {
    this.expectedCount = taskIds.length;
    
    // 初始化所有任务为 pending 状态
    taskIds.forEach(id => {
      this.results.set(id, {
        taskId: id,
        status: 'pending',
        progress: 0,
        timestamp: Date.now()
      });
      
      // 为每个任务创建进度节流器
      this.progressThrottlers.set(id, createProgressThrottler(
        (progress) => this.notifyProgress(id, progress),
        { interval: 200, keyPoints: [0, 25, 50, 75, 100] }
      ));
    });
  }
  
  /**
   * 注册观察者
   */
  subscribe(observer: TaskObserver<T>): () => void {
    this.observers.push(observer);
    
    // 返回取消订阅函数
    return () => {
      const index = this.observers.indexOf(observer);
      if (index > -1) {
        this.observers.splice(index, 1);
      }
    };
  }
  
  /**
   * 更新任务状态
   */
  updateTask(taskId: string, update: Partial<TaskResult<T>>): void {
    const current = this.results.get(taskId);
    if (!current) {
      console.warn(`Task ${taskId} not found in collection`);
      return;
    }
    
    const updated: TaskResult<T> = {
      ...current,
      ...update,
      timestamp: Date.now()
    };
    
    this.results.set(taskId, updated);
    
    // 通知所有观察者
    this.notifyObservers(updated);
    
    // 检查是否所有任务完成
    if (updated.status === 'completed' || updated.status === 'failed') {
      this.completedCount++;
      
      if (this.completedCount === this.expectedCount) {
        this.notifyAllComplete();
      }
    }
  }
  
  /**
   * 更新任务进度
   */
  updateProgress(taskId: string, progress: number): void {
    const throttler = this.progressThrottlers.get(taskId);
    if (throttler) {
      throttler.update(progress);
    }
  }
  
  /**
   * 内部方法：通知进度变化
   */
  private notifyProgress(taskId: string, progress: number): void {
    this.updateTask(taskId, { progress, status: 'running' });
    
    this.observers.forEach(observer => {
      observer.onProgress?.(taskId, progress);
    });
  }
  
  /**
   * 标记任务完成
   */
  completeTask(taskId: string, data: T): void {
    // 清理节流器
    const throttler = this.progressThrottlers.get(taskId);
    if (throttler) {
      throttler.flush();
      this.progressThrottlers.delete(taskId);
    }
    
    this.updateTask(taskId, {
      status: 'completed',
      data,
      progress: 100
    });
    
    this.observers.forEach(observer => {
      observer.onComplete?.(taskId, data);
    });
  }
  
  /**
   * 标记任务失败
   */
  failTask(taskId: string, error: Error): void {
    // 清理节流器
    const throttler = this.progressThrottlers.get(taskId);
    if (throttler) {
      throttler.flush();
      this.progressThrottlers.delete(taskId);
    }
    
    this.updateTask(taskId, {
      status: 'failed',
      error,
      progress: 0
    });
    
    this.observers.forEach(observer => {
      observer.onError?.(taskId, error);
    });
  }
  
  /**
   * 获取所有结果（按原始顺序）
   */
  getResults(): TaskResult<T>[] {
    return Array.from(this.results.values());
  }
  
  /**
   * 获取已完成的结果数据
   */
  getCompletedData(): T[] {
    return this.getResults()
      .filter(r => r.status === 'completed' && r.data !== undefined)
      .map(r => r.data!);
  }
  
  /**
   * 获取统计信息
   */
  getStats() {
    const results = this.getResults();
    return {
      total: this.expectedCount,
      pending: results.filter(r => r.status === 'pending').length,
      running: results.filter(r => r.status === 'running').length,
      completed: results.filter(r => r.status === 'completed').length,
      failed: results.filter(r => r.status === 'failed').length,
      progress: this.completedCount / this.expectedCount * 100
    };
  }
  
  /**
   * 通知观察者状态变化
   */
  private notifyObservers(result: TaskResult<T>): void {
    this.observers.forEach(observer => {
      observer.onStatusChange?.(result);
    });
  }
  
  /**
   * 通知所有任务完成
   */
  private notifyAllComplete(): void {
    this.observers.forEach(observer => {
      observer.onAllComplete?.(this.results);
    });
  }
}

/**
 * 创建任务集合
 */
export function createTaskCollection<T = unknown>(taskIds: string[]): TaskCollection<T> {
  return new TaskCollection<T>(taskIds);
}
