import { type Dispatch, type SetStateAction } from 'react';
import { unstable_batchedUpdates } from 'react-dom';
import type { HistoryItem } from '../types';
import {
  isCanvasBackgroundWorkPaused,
  scheduleCanvasMediaUpdate,
  markCanvasGenerationBurst,
} from './canvasDragState';
import { beginCanvasReleaseSettle } from './canvasReleaseSettle';

type CommitKey = object | ((...args: never[]) => unknown);
type CommitCallback = () => void;

export class GenerationTerminalCommitQueue {
  private readonly callbacks = new Map<CommitKey, CommitCallback>();

  enqueue(key: CommitKey, callback: CommitCallback): void {
    this.callbacks.set(key, callback);
  }

  get size(): number {
    return this.callbacks.size;
  }

  flush(maxCallbacks = Number.POSITIVE_INFINITY): void {
    if (this.callbacks.size === 0) return;
    const callbacks: CommitCallback[] = [];
    for (const [key, callback] of this.callbacks) {
      callbacks.push(callback);
      this.callbacks.delete(key);
      if (callbacks.length >= maxCallbacks) break;
    }
    for (const callback of callbacks) callback();
  }
}

const terminalCommitQueue = new GenerationTerminalCommitQueue();
let terminalFlushScheduled = false;

function flushScheduledTerminalCommits(): void {
  terminalFlushScheduled = false;
  if (terminalCommitQueue.size === 0) return;
  if (isCanvasBackgroundWorkPaused()) {
    terminalFlushScheduled = true;
    scheduleCanvasMediaUpdate(flushScheduledTerminalCommits);
    return;
  }
  markCanvasGenerationBurst();
  beginCanvasReleaseSettle();
  // 松手后每帧提交 2 组，避免平移时挂载媒体，以及多个结果同时完成后的单帧长任务。
  unstable_batchedUpdates(() => terminalCommitQueue.flush(2));
  if (terminalCommitQueue.size > 0) scheduleTerminalFlush();
}

function scheduleTerminalFlush(): void {
  if (terminalFlushScheduled) return;
  terminalFlushScheduled = true;
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(flushScheduledTerminalCommits);
  } else {
    setTimeout(flushScheduledTerminalCommits, 0);
  }
}

export function enqueueGenerationTerminalCommit(key: CommitKey, callback: CommitCallback): void {
  terminalCommitQueue.enqueue(key, callback);
  scheduleTerminalFlush();
}

/** 工程切换等丢弃 deferred 队列后，允许终态提交重新挂载调度 */
export function resetGenerationTerminalCommitSchedule(): void {
  terminalFlushScheduled = false;
  if (terminalCommitQueue.size > 0) {
    scheduleTerminalFlush();
  }
}

export type GenerationTerminalHistoryItemUpdater = (item: HistoryItem) => HistoryItem;

export type GenerationTerminalHistoryOperation =
  | { kind: 'state'; action: SetStateAction<HistoryItem[]> }
  | { kind: 'item'; taskId: string; updater: GenerationTerminalHistoryItemUpdater };

const historyOperationsBySetter = new Map<
  Dispatch<SetStateAction<HistoryItem[]>>,
  GenerationTerminalHistoryOperation[]
>();

/**
 * Applies adjacent per-task terminal patches with one history traversal. Full
 * state actions remain ordering barriers so complex callbacks keep their exact
 * semantics (including persistence side effects).
 */
export function applyGenerationTerminalHistoryOperations(
  previous: HistoryItem[],
  operations: readonly GenerationTerminalHistoryOperation[],
): HistoryItem[] {
  let state = previous;
  let pendingItemOperations: Array<Extract<GenerationTerminalHistoryOperation, { kind: 'item' }>> = [];

  const flushItemOperations = (): void => {
    if (pendingItemOperations.length === 0) return;
    const updatersByTaskId = new Map<string, GenerationTerminalHistoryItemUpdater[]>();
    for (const operation of pendingItemOperations) {
      let updaters = updatersByTaskId.get(operation.taskId);
      if (!updaters) {
        updaters = [];
        updatersByTaskId.set(operation.taskId, updaters);
      }
      updaters.push(operation.updater);
    }
    pendingItemOperations = [];

    state = state.map((item) => {
      const updaters = updatersByTaskId.get(String(item.id));
      if (!updaters?.length) return item;
      return updaters.reduce((current, updater) => updater(current), item);
    });
  };

  for (const operation of operations) {
    if (operation.kind === 'item') {
      pendingItemOperations.push(operation);
      continue;
    }
    flushItemOperations();
    state = typeof operation.action === 'function' ? operation.action(state) : operation.action;
  }
  flushItemOperations();
  return state;
}

function enqueueHistoryOperation(
  setter: Dispatch<SetStateAction<HistoryItem[]>>,
  operation: GenerationTerminalHistoryOperation,
): void {
  let operations = historyOperationsBySetter.get(setter);
  if (!operations) {
    operations = [];
    historyOperationsBySetter.set(setter, operations);
  }
  operations.push(operation);

  enqueueGenerationTerminalCommit(setter, () => {
    const pending = historyOperationsBySetter.get(setter);
    historyOperationsBySetter.delete(setter);
    if (!pending?.length) return;
    setter((previous) => applyGenerationTerminalHistoryOperations(previous, pending));
  });
}

export function enqueueGenerationTerminalHistoryUpdate(
  setter: Dispatch<SetStateAction<HistoryItem[]>>,
  action: SetStateAction<HistoryItem[]>,
): void {
  enqueueHistoryOperation(setter, { kind: 'state', action });
}

export function enqueueGenerationTerminalHistoryItemUpdate(
  setter: Dispatch<SetStateAction<HistoryItem[]>>,
  taskId: string,
  updater: GenerationTerminalHistoryItemUpdater,
): void {
  enqueueHistoryOperation(setter, { kind: 'item', taskId, updater });
}

/** 出图完成态 history：空闲时下一帧合并；交互时保留结果，松手后按帧错峰。 */
export function bindGenerationTerminalHistorySetter(
  setter: Dispatch<SetStateAction<HistoryItem[]>>,
  taskId: string,
): {
  patchItem: (updater: GenerationTerminalHistoryItemUpdater) => void;
  patchState: Dispatch<SetStateAction<HistoryItem[]>>;
} {
  const id = String(taskId);
  return {
    patchItem: (updater) => {
      enqueueGenerationTerminalHistoryItemUpdate(setter, id, updater);
    },
    patchState: (action) => {
      enqueueGenerationTerminalHistoryUpdate(setter, action);
    },
  };
}
