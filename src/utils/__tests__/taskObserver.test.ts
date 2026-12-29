/**
 * 任务观察者测试
 */

import { describe, it, expect, vi } from 'vitest';
import { TaskCollection, createTaskCollection, TaskObserver } from '../taskObserver';

describe('TaskCollection', () => {
  it('应该初始化所有任务为 pending 状态', () => {
    const collection = createTaskCollection(['task-1', 'task-2', 'task-3']);
    const results = collection.getResults();
    
    expect(results).toHaveLength(3);
    expect(results.every(r => r.status === 'pending')).toBe(true);
  });
  
  it('应该更新任务状态', () => {
    const collection = createTaskCollection<string>(['task-1']);
    
    collection.updateTask('task-1', {
      status: 'running',
      progress: 50
    });
    
    const result = collection.getResults()[0];
    expect(result.status).toBe('running');
    expect(result.progress).toBe(50);
  });
  
  it('应该通知观察者状态变化', () => {
    const collection = createTaskCollection<string>(['task-1']);
    const onStatusChange = vi.fn();
    
    collection.subscribe({ onStatusChange });
    
    collection.updateTask('task-1', {
      status: 'running',
      progress: 50
    });
    
    expect(onStatusChange).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: 'task-1',
        status: 'running',
        progress: 50
      })
    );
  });
  
  it('应该在任务完成时调用 onComplete', () => {
    const collection = createTaskCollection<string>(['task-1']);
    const onComplete = vi.fn();
    
    collection.subscribe({ onComplete });
    
    collection.completeTask('task-1', 'result-data');
    
    expect(onComplete).toHaveBeenCalledWith('task-1', 'result-data');
  });
  
  it('应该在任务失败时调用 onError', () => {
    const collection = createTaskCollection<string>(['task-1']);
    const onError = vi.fn();
    
    collection.subscribe({ onError });
    
    const error = new Error('Task failed');
    collection.failTask('task-1', error);
    
    expect(onError).toHaveBeenCalledWith('task-1', error);
  });
  
  it('应该在所有任务完成时调用 onAllComplete', () => {
    const collection = createTaskCollection<string>(['task-1', 'task-2']);
    const onAllComplete = vi.fn();
    
    collection.subscribe({ onAllComplete });
    
    collection.completeTask('task-1', 'result-1');
    expect(onAllComplete).not.toHaveBeenCalled();
    
    collection.completeTask('task-2', 'result-2');
    expect(onAllComplete).toHaveBeenCalled();
  });
  
  it('应该正确统计任务状态', () => {
    const collection = createTaskCollection<string>(['task-1', 'task-2', 'task-3', 'task-4']);
    
    collection.updateTask('task-1', { status: 'running' });
    collection.completeTask('task-2', 'result-2');
    collection.failTask('task-3', new Error('Failed'));
    
    const stats = collection.getStats();
    
    expect(stats.total).toBe(4);
    expect(stats.pending).toBe(1);
    expect(stats.running).toBe(1);
    expect(stats.completed).toBe(1);
    expect(stats.failed).toBe(1);
    expect(stats.progress).toBe(50); // 2/4 完成
  });
  
  it('应该只返回已完成的数据', () => {
    const collection = createTaskCollection<string>(['task-1', 'task-2', 'task-3']);
    
    collection.completeTask('task-1', 'result-1');
    collection.updateTask('task-2', { status: 'running' });
    collection.completeTask('task-3', 'result-3');
    
    const completedData = collection.getCompletedData();
    
    expect(completedData).toEqual(['result-1', 'result-3']);
  });
  
  it('应该支持取消订阅', () => {
    const collection = createTaskCollection<string>(['task-1']);
    const onStatusChange = vi.fn();
    
    const unsubscribe = collection.subscribe({ onStatusChange });
    
    collection.updateTask('task-1', { status: 'running' });
    expect(onStatusChange).toHaveBeenCalledTimes(1);
    
    unsubscribe();
    
    collection.updateTask('task-1', { status: 'completed' });
    expect(onStatusChange).toHaveBeenCalledTimes(1); // 没有再次调用
  });
});
