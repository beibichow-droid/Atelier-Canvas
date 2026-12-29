/**
 * 批量生成协调器 - 整合调度器、观察者和状态机
 * 完全不同的架构设计，避免代码重复
 */

import { TaskScheduler, ScheduledTask, createScheduler } from './taskScheduler';
import { TaskCollection, createTaskCollection, TaskObserver } from './taskObserver';
import { PollingStateMachine, createImagePollingMachine, createVideoPollingMachine } from './pollingStateMachine';
import { createProgressThrottler } from './progressThrottler';
import { stringifyPayload } from './jsonStringifyWorker';

export interface GenerationRequest {
  endpoint: string;
  payload: FormData | Record<string, unknown>;
  headers: Record<string, string>;
  useMultipart: boolean;
}

export interface GenerationTask {
  id: string;
  request: GenerationRequest;
  pollConfig: {
    baseUrl: string;
    apiKey: string;
    isVideo: boolean;
  };
}

export interface BatchGenerationResult {
  taskId: string;
  url?: string;
  error?: Error;
  status: 'completed' | 'failed';
}

/**
 * 批量生成协调器
 */
export class BatchGenerationCoordinator {
  private scheduler: TaskScheduler;
  
  constructor(schedulerConfig?: {
    maxConcurrent?: number;
    tokenRefillRate?: number;
    tokenCapacity?: number;
  }) {
    this.scheduler = createScheduler(schedulerConfig);
  }
  
  /**
   * 执行批量生成
   */
  async executeBatch(
    tasks: GenerationTask[],
    observer?: TaskObserver<string>
  ): Promise<BatchGenerationResult[]> {
    // 创建任务集合
    const collection = createTaskCollection<string>(tasks.map(t => t.id));
    
    // 注册观察者
    if (observer) {
      collection.subscribe(observer);
    }
    
    // 创建调度任务
    const scheduledTasks: ScheduledTask<BatchGenerationResult>[] = tasks.map((task, index) => ({
      id: task.id,
      priority: index, // 按顺序优先级
      execute: async () => {
        try {
          // 创建进度节流器
          const progressThrottler = createProgressThrottler(
            (progress) => collection.updateProgress(task.id, progress),
            { interval: 200, keyPoints: [0, 25, 50, 75, 100] }
          );

          // 第一阶段：发送请求
          const remoteTaskId = await this.sendRequest(task);
          
          // 第二阶段：轮询结果
          const result = await this.pollResult(
            task,
            remoteTaskId,
            (progress) => progressThrottler.update(progress)
          );
          
          // 刷新最后的进度
          progressThrottler.flush();
          
          // 标记完成
          collection.completeTask(task.id, result);
          
          return {
            taskId: task.id,
            url: result,
            status: 'completed' as const
          };
        } catch (error) {
          // 标记失败
          collection.failTask(task.id, error as Error);
          
          return {
            taskId: task.id,
            error: error as Error,
            status: 'failed' as const
          };
        }
      }
    }));
    
    // 提交到调度器
    const results = await this.scheduler.submitBatch(scheduledTasks);
    
    return results;
  }
  
  /**
   * 发送生成请求
   */
  private async sendRequest(task: GenerationTask): Promise<string> {
    const { endpoint, payload, headers, useMultipart } = task.request;
    
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: useMultipart ? (payload as FormData) : await stringifyPayload(payload)
    });
    
    if (!response.ok) {
      throw new Error(`Request failed: HTTP ${response.status}`);
    }
    
    const data = await response.json();
    
    // 提取远程任务ID（根据不同API格式）
    const remoteTaskId = data.id || data.task_id || data.taskId || data.data?.task_id;
    
    if (!remoteTaskId) {
      throw new Error('No task ID returned from API');
    }
    
    return remoteTaskId;
  }
  
  /**
   * 轮询任务结果
   */
  private async pollResult(
    task: GenerationTask,
    remoteTaskId: string,
    onProgress: (progress: number) => void
  ): Promise<string> {
    const { baseUrl, apiKey, isVideo } = task.pollConfig;
    
    // 构建轮询URL
    const pollUrl = isVideo
      ? `${baseUrl}/v1/videos/${remoteTaskId}`
      : `${baseUrl}/v1/images/tasks/${remoteTaskId}`;
    
    const headers = {
      'Authorization': `Bearer ${apiKey}`
    };
    
    // 创建状态机
    const machine = isVideo
      ? createVideoPollingMachine(pollUrl, headers, this.parseStatus, onProgress)
      : createImagePollingMachine(pollUrl, headers, this.parseStatus, onProgress);
    
    // 启动轮询
    const result = await machine.start();
    
    if (result.state === 'completed' && result.data) {
      return result.data;
    } else if (result.state === 'timeout') {
      throw new Error('Polling timeout');
    } else {
      throw result.error || new Error('Polling failed');
    }
  }
  
  /**
   * 解析状态响应
   */
  private parseStatus(data: unknown): { status: string; progress: number; result?: string } {
    const obj = data as any;
    
    // 解析状态
    let status = 'processing';
    if (obj.status) {
      status = obj.status.toLowerCase();
    } else if (obj.state) {
      status = obj.state.toLowerCase();
    }
    
    // 解析进度
    let progress = 0;
    if (typeof obj.progress === 'number') {
      progress = obj.progress;
    } else if (typeof obj.percentage === 'number') {
      progress = obj.percentage;
    }
    
    // 解析结果URL
    let result: string | undefined;
    if (status === 'completed' || status === 'success') {
      if (obj.url) {
        result = obj.url;
      } else if (obj.output?.url) {
        result = obj.output.url;
      } else if (obj.data?.url) {
        result = obj.data.url;
      } else if (Array.isArray(obj.images) && obj.images.length > 0) {
        result = obj.images[0].url || obj.images[0];
      }
    }
    
    return { status, progress, result };
  }
  
  /**
   * 获取调度器状态
   */
  getStatus() {
    return this.scheduler.getStatus();
  }
}

/**
 * 创建批量生成协调器
 */
export function createBatchCoordinator(config?: {
  maxConcurrent?: number;
  tokenRefillRate?: number;
  tokenCapacity?: number;
}): BatchGenerationCoordinator {
  return new BatchGenerationCoordinator(config);
}

/**
 * 便捷函数：执行批量图片生成
 */
export async function executeBatchImageGeneration(
  tasks: GenerationTask[],
  onProgress?: (taskId: string, progress: number) => void,
  onComplete?: (taskId: string, url: string) => void,
  onError?: (taskId: string, error: Error) => void
): Promise<BatchGenerationResult[]> {
  const coordinator = createBatchCoordinator({
    maxConcurrent: 5,
    tokenRefillRate: 2,
    tokenCapacity: 10
  });
  
  const observer: TaskObserver<string> = {
    onProgress,
    onComplete,
    onError
  };
  
  return coordinator.executeBatch(tasks, observer);
}
