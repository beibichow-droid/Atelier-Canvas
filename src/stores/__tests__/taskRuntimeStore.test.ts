import { describe, expect, it, vi } from 'vitest';
import { TaskRuntimeStore } from '../taskRuntimeStore';
import type { HistoryItem } from '../../types';

function historyItem(overrides: Partial<HistoryItem> = {}): HistoryItem {
  return {
    id: 'task-1',
    type: 'image',
    url: '',
    prompt: 'test',
    time: '',
    timestamp: Date.now(),
    status: 'generating',
    progress: 0,
    sourceNodeId: 'node-1',
    ...overrides,
  } as HistoryItem;
}

describe('TaskRuntimeStore', () => {
  it('publishes progress only to the matching task and node', () => {
    const store = new TaskRuntimeStore();
    const taskListener = vi.fn();
    const nodeListener = vi.fn();
    const otherNodeListener = vi.fn();
    store.subscribeTask('task-1', taskListener);
    store.subscribeNode('node-1', nodeListener);
    store.subscribeNode('node-2', otherNodeListener);

    store.syncHistoryItem(historyItem());
    expect(store.setProgress('task-1', 42)).toBe(true);

    expect(store.getTaskSnapshot('task-1')?.progress).toBe(42);
    expect(store.getNodeSnapshot('node-1').progress).toBe(42);
    expect(taskListener).toHaveBeenCalledTimes(2);
    expect(nodeListener).toHaveBeenCalledTimes(2);
    expect(otherNodeListener).not.toHaveBeenCalled();
  });

  it('does not notify when progress is unchanged', () => {
    const store = new TaskRuntimeStore();
    const listener = vi.fn();
    store.syncHistoryItem(historyItem({ progress: 25 }));
    store.subscribeTask('task-1', listener);

    expect(store.setProgress('task-1', 25)).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps the node generating selector stable across progress-only updates', () => {
    const store = new TaskRuntimeStore();
    store.syncHistoryItem(historyItem({ progress: 10 }));

    expect(store.getNodeGeneratingSnapshot('node-1')).toBe(true);
    store.setProgress('task-1', 55);
    expect(store.getNodeGeneratingSnapshot('node-1')).toBe(true);

    store.syncHistoryItem(historyItem({ status: 'completed', progress: 100 }));
    expect(store.getNodeGeneratingSnapshot('node-1')).toBe(false);
  });

  it('binds expand history generating to the downstream result node', () => {
    const store = new TaskRuntimeStore();
    store.syncHistoryItem(historyItem({
      prompt: '智能扩图',
      sourceNodeId: 'source-image',
      targetPreviewId: 'expand-result',
    }));
    expect(store.getNodeGeneratingSnapshot('source-image')).toBe(false);
    expect(store.getNodeGeneratingSnapshot('expand-result')).toBe(true);
    store.syncHistoryItem(historyItem({
      prompt: '智能扩图',
      sourceNodeId: 'source-image',
      targetPreviewId: 'expand-result',
      status: 'completed',
      progress: 100,
    }));
    expect(store.getNodeGeneratingSnapshot('expand-result')).toBe(false);
  });

  it('keeps the newest active task selected for a node', () => {
    const store = new TaskRuntimeStore();
    store.syncHistoryItem(historyItem({ id: 'older', progress: 30 }));
    store.syncHistoryItem(historyItem({ id: 'newer', progress: 10 }));

    expect(store.getNodeSnapshot('node-1')).toMatchObject({
      taskId: 'newer',
      progress: 10,
      activeCount: 2,
    });

    store.syncHistoryItem(historyItem({ id: 'newer', status: 'completed', progress: 100 }));
    expect(store.getNodeSnapshot('node-1')).toMatchObject({
      taskId: 'older',
      status: 'generating',
      progress: 30,
      activeCount: 1,
    });
  });

  it('does not retain cold completed history in runtime memory', () => {
    const store = new TaskRuntimeStore();
    store.syncHistoryItem(historyItem({ status: 'completed', progress: 100 }));
    expect(store.getTaskSnapshot('task-1')).toBeNull();
  });

  it('keeps only the newest terminal runtime snapshot for the same node', () => {
    const store = new TaskRuntimeStore();
    store.syncHistoryItem(historyItem({ id: 'older' }));
    store.syncHistoryItem(historyItem({ id: 'newer' }));
    store.syncHistoryItem(historyItem({ id: 'newer', status: 'completed', progress: 100 }));
    store.syncHistoryItem(historyItem({ id: 'older', status: 'completed', progress: 100 }));

    expect(store.getTaskSnapshot('older')).toBeNull();
    expect(store.getTaskSnapshot('newer')).toMatchObject({
      status: 'completed',
      progress: 100,
    });
    expect(store.getNodeSnapshot('node-1').taskId).toBe('newer');
  });

  it('bounds terminal runtime snapshots across a long multi-node session', () => {
    const store = new TaskRuntimeStore();
    for (let index = 0; index < 300; index += 1) {
      const id = `task-${index}`;
      const sourceNodeId = `node-${index}`;
      store.syncHistoryItem(historyItem({ id, sourceNodeId }));
      store.syncHistoryItem(historyItem({ id, sourceNodeId, status: 'completed', progress: 100 }));
    }

    expect(store.getTaskSnapshot('task-0')).toBeNull();
    expect(store.getTaskSnapshot('task-299')).toMatchObject({ status: 'completed' });
  });

  it('lights generating from intent without a history item', () => {
    const store = new TaskRuntimeStore();
    const listener = vi.fn();
    store.subscribeNode('node-1', listener);

    expect(store.getNodeGeneratingSnapshot('node-1')).toBe(false);
    store.beginNodeGenerating('node-1');
    expect(store.getNodeGeneratingSnapshot('node-1')).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    store.beginNodeGenerating('node-1');
    expect(listener).toHaveBeenCalledTimes(1);

    store.setProgress('task-1', 20);
    store.syncHistoryItem(historyItem({ progress: 20 }));
    expect(store.getNodeGeneratingSnapshot('node-1')).toBe(true);

    store.endNodeGenerating('node-1');
    expect(store.getNodeGeneratingSnapshot('node-1')).toBe(true);

    store.syncHistoryItem(historyItem({ status: 'completed', progress: 100 }));
    expect(store.getNodeGeneratingSnapshot('node-1')).toBe(false);
  });

  it('drops click intent when that task completes so the node stops generating', () => {
    const store = new TaskRuntimeStore();
    store.beginNodeGenerating('node-1');
    store.syncHistoryItem(historyItem());
    expect(store.getNodeGeneratingSnapshot('node-1')).toBe(true);

    store.syncHistoryItem(historyItem({ status: 'completed', progress: 100 }));
    expect(store.getNodeGeneratingSnapshot('node-1')).toBe(false);
    expect(store.getNodeSnapshot('node-1')).toMatchObject({
      taskId: 'task-1',
      status: 'completed',
    });
  });

  it('keeps click intent while another task on the same node is still generating', () => {
    const store = new TaskRuntimeStore();
    store.beginNodeGenerating('node-1');
    store.syncHistoryItem(historyItem({ id: 'older' }));
    store.syncHistoryItem(historyItem({ id: 'newer' }));
    store.syncHistoryItem(historyItem({ id: 'older', status: 'completed', progress: 100 }));
    expect(store.getNodeGeneratingSnapshot('node-1')).toBe(true);
    expect(store.getNodeSnapshot('node-1')).toMatchObject({
      taskId: 'newer',
      status: 'generating',
    });
  });

  it('keeps pre-history node progress outside CanvasNode state and adopts it into the task', () => {
    const store = new TaskRuntimeStore();
    const nodeListener = vi.fn();
    store.subscribeNode('node-1', nodeListener);

    store.beginNodeGenerating('node-1');
    const generatingVersion = store.getGlobalGeneratingVersion();
    expect(store.getNodeSnapshot('node-1')).toMatchObject({
      taskId: null,
      status: 'generating',
      progress: 0,
      activeCount: 1,
    });

    expect(store.updateLatestProgressForNode('node-1', 35)).toBe(true);
    expect(store.updateLatestProgressForNode('node-1', 20)).toBe(false);
    expect(store.getNodeSnapshot('node-1').progress).toBe(35);
    expect(store.getGlobalGeneratingVersion()).toBe(generatingVersion);

    store.syncHistoryItem(historyItem({ progress: 0 }));
    expect(store.getTaskSnapshot('task-1')).toMatchObject({
      nodeId: 'node-1',
      status: 'generating',
      progress: 35,
    });
    expect(store.getNodeSnapshot('node-1')).toMatchObject({
      taskId: 'task-1',
      progress: 35,
    });
    expect(store.getGlobalGeneratingVersion()).toBe(generatingVersion);
    expect(nodeListener).toHaveBeenCalledTimes(3);
  });

  it('counts generating tasks and unbound node intents once', () => {
    const store = new TaskRuntimeStore();
    expect(store.getActiveGeneratingCount()).toBe(0);
    store.beginNodeGenerating('node-1');
    expect(store.getActiveGeneratingCount()).toBe(1);
    store.syncHistoryItem(historyItem());
    expect(store.getActiveGeneratingCount()).toBe(1);
    store.endNodeGenerating('node-1');
    expect(store.getActiveGeneratingCount()).toBe(1);
    store.syncHistoryItem(historyItem({ id: 'task-2', sourceNodeId: 'node-2' }));
    expect(store.getActiveGeneratingCount()).toBe(2);
    store.syncHistoryItem(historyItem({ status: 'completed', progress: 100 }));
    expect(store.getActiveGeneratingCount()).toBe(1);
    expect(store.getLatestTerminalSnapshot()).toMatchObject({
      taskId: 'task-1',
      status: 'completed',
    });
  });

  it('does not regress runtime progress when the React history update arrives later', () => {
    const store = new TaskRuntimeStore();
    store.setProgress('task-1', 35);
    store.syncHistoryItem(historyItem({ progress: 0 }));

    expect(store.getTaskSnapshot('task-1')).toMatchObject({
      nodeId: 'node-1',
      status: 'generating',
      progress: 35,
    });
  });
});
