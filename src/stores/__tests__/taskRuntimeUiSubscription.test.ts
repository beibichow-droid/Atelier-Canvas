import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  const classes = new Set<string>();
  vi.stubGlobal('document', {
    body: { classList: {
      add: (...names: string[]) => names.forEach(name => classes.add(name)),
      remove: (...names: string[]) => names.forEach(name => classes.delete(name)),
      contains: (name: string) => classes.has(name),
    } },
    querySelector: () => null,
  });
  vi.stubGlobal('window', { setTimeout, clearTimeout, dispatchEvent: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16));
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
});

afterEach(async () => {
  const { resetCanvasInteracting } = await import('../../utils/canvasDragState');
  resetCanvasInteracting({ force: true });
  await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function setup() {
  const { TaskRuntimeStore } = await import('../taskRuntimeStore');
  const { subscribeRuntimeTaskUi } = await import('../taskRuntimeUiSubscription');
  const gestures = await import('../../utils/canvasDragState');
  const store = new TaskRuntimeStore();
  const item = { id: 'task', sourceNodeId: 'node', status: 'generating', progress: 0 } as HistoryItem;
  store.syncHistoryItem(item);
  const taskUi = vi.fn();
  const nodeUi = vi.fn();
  const unsubscribe = subscribeRuntimeTaskUi(notify => store.subscribeTask('task', notify), taskUi);
  const unsubscribeNode = subscribeRuntimeTaskUi(notify => store.subscribeNode('node', notify), nodeUi);
  return { store, item, gestures, taskUi, nodeUi, unsubscribe, unsubscribeNode };
}

describe('runtime task UI during canvas gestures', () => {
  it.each(['pan', 'zoom', 'panel', 'pending'] as const)('coalesces 99 progress updates during %s without delaying task data or terminal events', async kind => {
    const { store, item, gestures, taskUi, nodeUi, unsubscribe, unsubscribeNode } = await setup();
    let end: () => void;
    if (kind === 'panel') end = gestures.beginCanvasPanelInteraction();
    else if (kind === 'pan') {
      gestures.setCanvasPanning(true, { skipNotify: true });
      end = () => gestures.setCanvasPanning(false, { skipNotify: true });
    } else if (kind === 'zoom') {
      gestures.setCanvasZooming(true);
      end = () => gestures.setCanvasZooming(false);
    } else {
      gestures.setCanvasPanPending(true);
      end = () => { gestures.setCanvasPanPending(false); gestures.notifyCanvasInteractionEnded(); };
    }
    const terminal = vi.fn();
    store.subscribeTerminal(terminal);
    for (let progress = 1; progress < 100; progress++) store.setProgress('task', progress);
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.getTaskSnapshot('task')?.progress).toBe(99);
    expect(store.getNodeSnapshot('node').progress).toBe(99);
    expect(taskUi).not.toHaveBeenCalled();
    expect(nodeUi).not.toHaveBeenCalled();
    store.syncHistoryItem({ ...item, status: 'completed', progress: 100 });
    expect(terminal).toHaveBeenCalledOnce();
    expect(store.getNodeGeneratingSnapshot('node')).toBe(false);
    expect(taskUi).not.toHaveBeenCalled();
    end();
    await vi.advanceTimersByTimeAsync(250);
    expect(taskUi).toHaveBeenCalledOnce();
    expect(nodeUi).toHaveBeenCalledOnce();
    expect(store.getTaskSnapshot('task')?.status).toBe('completed');
    unsubscribe(); unsubscribeNode();
  });

  it('keeps idle updates synchronous', async () => {
    const { store, taskUi, nodeUi, unsubscribe, unsubscribeNode } = await setup();
    store.setProgress('task', 42);
    expect(taskUi).toHaveBeenCalledOnce(); expect(nodeUi).toHaveBeenCalledOnce();
    unsubscribe(); unsubscribeNode();
  });

  it('retains a failure arriving during zoom and publishes it once after release', async () => {
    const { store, item, gestures, taskUi, nodeUi, unsubscribe, unsubscribeNode } = await setup();
    gestures.setCanvasZooming(true);
    store.setProgress('task', 42);
    store.syncHistoryItem({ ...item, status: 'failed', progress: 42, errorMsg: '模拟失败' });
    expect(store.getTaskSnapshot('task')?.errorMsg).toBe('模拟失败');
    expect(taskUi).not.toHaveBeenCalled();
    gestures.setCanvasZooming(false);
    await vi.advanceTimersByTimeAsync(250);
    expect(taskUi).toHaveBeenCalledOnce();
    expect(nodeUi).toHaveBeenCalledOnce();
    expect(store.getNodeSnapshot('node').status).toBe('failed');
    unsubscribe(); unsubscribeNode();
  });

  it('does not notify unmounted cards after release', async () => {
    const { store, gestures, taskUi, nodeUi, unsubscribe, unsubscribeNode } = await setup();
    const end = gestures.beginCanvasPanelInteraction();
    store.setProgress('task', 50);
    unsubscribe(); unsubscribeNode();
    end();
    await vi.advanceTimersByTimeAsync(250);
    expect(taskUi).not.toHaveBeenCalled(); expect(nodeUi).not.toHaveBeenCalled();
  });

  it('survives discarded canvas work and publishes reset state instead of stale progress', async () => {
    const { store, gestures, taskUi, nodeUi, unsubscribe, unsubscribeNode } = await setup();
    const end = gestures.beginCanvasPanelInteraction();
    store.setProgress('task', 50);
    gestures.discardDeferredCanvasReactUpdates();
    store.reset();
    end();
    await vi.advanceTimersByTimeAsync(250);
    expect(taskUi).toHaveBeenCalledOnce(); expect(nodeUi).toHaveBeenCalledOnce();
    expect(store.getTaskSnapshot('task')).toBeNull();
    expect(store.getNodeSnapshot('node').status).toBe('idle');
    unsubscribe(); unsubscribeNode();
  });
});
