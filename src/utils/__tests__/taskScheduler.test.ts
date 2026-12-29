/**
 * 任务调度器测试
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TaskScheduler, createScheduler, ScheduledTask } from '../taskScheduler';

describe('TaskScheduler', () => {
  let scheduler: TaskScheduler;
  
  beforeEach(() => {
    scheduler = createScheduler({
      maxConcurrent: 2,
      tokenRefillRate: 5,
      tokenCapacity: 5
    });
  });
  
  it('应该按优先级执行任务', async () => {
    const results: number[] = [];
    
    const tasks: ScheduledTask<number>[] = [
      {
        id: 'task-1',
        priority: 3,
        execute: async () => {
          results.push(1);
          return 1;
        }
      },
      {
        id: 'task-2',
        priority: 1,
        execute: async () => {
          results.push(2);
          return 2;
        }
      },
      {
        id: 'task-3',
        priority: 2,
        execute: async () => {
          results.push(3);
          return 3;
        }
      }
    ];
    
    await scheduler.submitBatch(tasks);
    
    // 优先级低的先执行（最小堆）
    expect(results[0]).toBe(2); // priority 1
    expect(results[1]).toBe(3); // priority 2
  });
  
  it('应该限制并发数量', async () => {
    let concurrent = 0;
    let maxConcurrent = 0;
    
    const tasks: ScheduledTask<void>[] = Array.from({ length: 5 }, (_, i) => ({
      id: `task-${i}`,
      priority: i,
      execute: async () => {
        concurrent++;
        maxConcurrent = Math.max(maxConcurrent, concurrent);
        await new Promise(resolve => setTimeout(resolve, 50));
        concurrent--;
      }
    }));
    
    await scheduler.submitBatch(tasks);
    
    expect(maxConcurrent).toBeLessThanOrEqual(2);
  });
  
  it('应该处理任务错误', async () => {
    const task: ScheduledTask<number> = {
      id: 'error-task',
      priority: 1,
      execute: async () => {
        throw new Error('Task failed');
      }
    };
    
    await expect(scheduler.submit(task)).rejects.toThrow('Task failed');
  });
  
  it('应该调用进度回调', async () => {
    const onProgress = vi.fn();
    
    const task: ScheduledTask<number> = {
      id: 'progress-task',
      priority: 1,
      execute: async () => {
        onProgress(50);
        return 100;
      },
      onProgress
    };
    
    await scheduler.submit(task);
    
    expect(onProgress).toHaveBeenCalledWith(50);
  });
});

describe('TokenBucket', () => {
  it('应该正确消费令牌', () => {
    // TokenBucket 是私有类，通过 TaskScheduler 间接测试
    const scheduler = createScheduler({
      maxConcurrent: 10,
      tokenRefillRate: 1,
      tokenCapacity: 2
    });
    
    const tasks: ScheduledTask<number>[] = Array.from({ length: 3 }, (_, i) => ({
      id: `task-${i}`,
      priority: i,
      execute: async () => i
    }));
    
    // 前两个任务应该立即执行，第三个需要等待令牌补充
    const start = Date.now();
    
    scheduler.submitBatch(tasks).then(() => {
      const elapsed = Date.now() - start;
      // 第三个任务需要等待约 1 秒（令牌补充速率）
      expect(elapsed).toBeGreaterThan(900);
    });
  });
});

describe('PriorityQueue', () => {
  it('应该按优先级排序', async () => {
    const scheduler = createScheduler();
    const results: number[] = [];
    
    // 逆序提交任务
    const tasks: ScheduledTask<number>[] = [
      { id: '3', priority: 3, execute: async () => { results.push(3); return 3; } },
      { id: '1', priority: 1, execute: async () => { results.push(1); return 1; } },
      { id: '2', priority: 2, execute: async () => { results.push(2); return 2; } }
    ];
    
    await scheduler.submitBatch(tasks);
    
    // 应该按优先级顺序执行
    expect(results).toEqual([1, 2, 3]);
  });
});
