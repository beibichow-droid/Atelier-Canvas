import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { SetStateAction } from 'react';
import type { HistoryItem } from '../../types';
import {
  applyGenerationTerminalHistoryOperations,
  bindGenerationTerminalHistorySetter,
  GenerationTerminalCommitQueue,
  resetGenerationTerminalCommitSchedule,
} from '../generationTerminalCommitQueue';

const activity = vi.hoisted(() => ({ panel: false, canvas: false, deferred: [] as Array<() => void> }));
vi.mock('../canvasDragState', () => ({
  deferCanvasReactUpdateUntilIdle: (cb: () => void) => cb(),
  isCanvasBackgroundWorkPaused: () => activity.panel || activity.canvas,
  scheduleCanvasMediaUpdate: (cb: () => void) => { activity.deferred.push(cb); return () => {}; },
  markCanvasGenerationBurst: vi.fn(),
}));

vi.mock('../canvasReleaseSettle', () => ({
  beginCanvasReleaseSettle: vi.fn(),
}));

describe('GenerationTerminalCommitQueue', () => {
  it('coalesces callbacks by commit key', () => {
    const queue = new GenerationTerminalCommitQueue();
    const key = {};
    const first = vi.fn();
    const latest = vi.fn();
    const other = vi.fn();

    queue.enqueue(key, first);
    queue.enqueue(key, latest);
    queue.enqueue({}, other);
    queue.flush();

    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
    expect(queue.size).toBe(0);
  });

  it('can flush a bounded number of callbacks per frame', () => {
    const queue = new GenerationTerminalCommitQueue();
    const calls: number[] = [];
    queue.enqueue({}, () => calls.push(1));
    queue.enqueue({}, () => calls.push(2));
    queue.enqueue({}, () => calls.push(3));

    queue.flush(1);
    expect(calls).toEqual([1]);
    expect(queue.size).toBe(2);

    queue.flush(2);
    expect(calls).toEqual([1, 2, 3]);
    expect(queue.size).toBe(0);
  });

  it('applies adjacent per-task patches with one history traversal', () => {
    const previous = [
      { id: 'task-a', status: 'generating', progress: 40 },
      { id: 'task-b', status: 'generating', progress: 65 },
      { id: 'task-c', status: 'completed', progress: 100 },
    ] as HistoryItem[];
    const nativeMap = previous.map.bind(previous);
    const mapSpy = vi.fn(nativeMap);
    Object.defineProperty(previous, 'map', { value: mapSpy });

    const next = applyGenerationTerminalHistoryOperations(previous, [
      {
        kind: 'item',
        taskId: 'task-a',
        updater: (item) => ({ ...item, status: 'completed', progress: 100 }),
      },
      {
        kind: 'item',
        taskId: 'task-b',
        updater: (item) => ({ ...item, status: 'failed', progress: 0 }),
      },
    ]);

    expect(mapSpy).toHaveBeenCalledTimes(1);
    expect(next.map(({ id, status, progress }) => ({ id, status, progress }))).toEqual([
      { id: 'task-a', status: 'completed', progress: 100 },
      { id: 'task-b', status: 'failed', progress: 0 },
      { id: 'task-c', status: 'completed', progress: 100 },
    ]);
    expect(next[2]).toBe(previous[2]);
  });

  it('keeps full-state actions as ordering barriers', () => {
    const previous = [{ id: 'task-a', status: 'generating', progress: 10 }] as HistoryItem[];
    const next = applyGenerationTerminalHistoryOperations(previous, [
      {
        kind: 'item',
        taskId: 'task-a',
        updater: (item) => ({ ...item, progress: 80 }),
      },
      {
        kind: 'state',
        action: (state) => [
          ...state,
          { id: 'task-b', status: 'generating', progress: 20 } as HistoryItem,
        ],
      },
      {
        kind: 'item',
        taskId: 'task-b',
        updater: (item) => ({ ...item, status: 'completed', progress: 100 }),
      },
    ]);

    expect(next.map(({ id, status, progress }) => ({ id, status, progress }))).toEqual([
      { id: 'task-a', status: 'generating', progress: 80 },
      { id: 'task-b', status: 'completed', progress: 100 },
    ]);
  });
});

describe('bindGenerationTerminalHistorySetter', () => {
  const rafQueue: FrameRequestCallback[] = [];

  beforeEach(() => {
    activity.panel = false; activity.canvas = false; activity.deferred = [];
    rafQueue.length = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    resetGenerationTerminalCommitSchedule();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetGenerationTerminalCommitSchedule();
  });

  it('does not call setHistory immediately and coalesces per-task patches into one commit', () => {
    let history = [
      { id: 'task-a', status: 'generating', progress: 40 },
      { id: 'task-b', status: 'generating', progress: 65 },
    ] as HistoryItem[];
    const setter = vi.fn((action: SetStateAction<HistoryItem[]>) => {
      history = typeof action === 'function' ? action(history) : action;
    });

    const { patchItem } = bindGenerationTerminalHistorySetter(setter, 'task-a');
    patchItem((item) => ({ ...item, progress: 99 }));
    patchItem((item) => ({ ...item, status: 'completed', progress: 100 }));

    expect(setter).not.toHaveBeenCalled();
    expect(rafQueue).toHaveLength(1);

    rafQueue.shift()?.(0);

    expect(setter).toHaveBeenCalledTimes(1);
    expect(history.map(({ id, status, progress }) => ({ id, status, progress }))).toEqual([
      { id: 'task-a', status: 'completed', progress: 100 },
      { id: 'task-b', status: 'generating', progress: 65 },
    ]);
  });
  it.each(['panel', 'canvas'] as const)('holds completed results during %s interaction and publishes after release', (kind) => {
    activity[kind] = true;
    let history = [{ id: 'task-a', status: 'generating', progress: 40 }] as HistoryItem[];
    const setter = vi.fn((action: SetStateAction<HistoryItem[]>) => {
      history = typeof action === 'function' ? action(history) : action;
    });
    const { patchItem } = bindGenerationTerminalHistorySetter(setter, 'task-a');
    patchItem(item => ({ ...item, status: 'completed', progress: 100, url: 'result' }));
    rafQueue.shift()?.(0);
    expect(setter).not.toHaveBeenCalled(); expect(rafQueue).toHaveLength(0);
    expect(activity.deferred).toHaveLength(1);
    activity[kind] = false; activity.deferred.shift()?.();
    expect(setter).toHaveBeenCalledOnce(); expect(history[0]).toMatchObject({ status: 'completed', url: 'result' });
  });
});
