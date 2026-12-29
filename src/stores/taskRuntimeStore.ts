import { useCallback, useSyncExternalStore } from 'react';
import type { HistoryItem } from '../types';
import { resolveHistoryRuntimeNodeId } from '../utils/historyTaskLifecycle';
import { subscribeRuntimeTaskUi } from './taskRuntimeUiSubscription';

export type RuntimeTaskStatus = 'generating' | 'completed' | 'failed';

export interface RuntimeTaskSnapshot {
  taskId: string;
  nodeId: string | null;
  status: RuntimeTaskStatus;
  progress: number;
  errorMsg?: string;
  remoteTaskId?: string;
  sequence: number;
}

export interface NodeRuntimeTaskSnapshot {
  taskId: string | null;
  status: RuntimeTaskStatus | 'idle';
  progress: number;
  errorMsg?: string;
  activeCount: number;
}

const EMPTY_TASK: RuntimeTaskSnapshot | null = null;
const EMPTY_NODE_TASK: NodeRuntimeTaskSnapshot = Object.freeze({
  taskId: null,
  status: 'idle',
  progress: 0,
  activeCount: 0,
});
const TERMINAL_TASK_RETENTION_LIMIT = 256;

type Listener = () => void;

function normalizeProgress(progress: unknown, fallback = 0): number {
  const value = typeof progress === 'number' && Number.isFinite(progress) ? progress : fallback;
  return Math.min(100, Math.max(0, value));
}

function runtimeStatusOf(item: HistoryItem): RuntimeTaskStatus | null {
  if (item.status === 'generating' || item.status === 'completed' || item.status === 'failed') {
    return item.status;
  }
  return null;
}

function nodeSnapshotEqual(left: NodeRuntimeTaskSnapshot, right: NodeRuntimeTaskSnapshot): boolean {
  return (
    left.taskId === right.taskId &&
    left.status === right.status &&
    left.progress === right.progress &&
    left.errorMsg === right.errorMsg &&
    left.activeCount === right.activeCount
  );
}

export class TaskRuntimeStore {
  private readonly tasks = new Map<string, RuntimeTaskSnapshot>();
  private readonly taskIdsByNodeId = new Map<string, Set<string>>();
  private readonly taskListeners = new Map<string, Set<Listener>>();
  private readonly nodeListeners = new Map<string, Set<Listener>>();
  private readonly nodeSnapshots = new Map<string, NodeRuntimeTaskSnapshot>();
  /** 终态只作短期 UI 兜底；历史记录本体已由 history/SQLite 持有。 */
  private readonly terminalTaskIds = new Set<string>();
  /** 点亮生成中不必写 CanvasNode.isGenerating；有 history 任务后仍以 task status 为准。 */
  private readonly nodeGeneratingIntent = new Set<string>();
  /** history task 创建前的节点级进度；任务绑定后会并入对应 task snapshot。 */
  private readonly nodeProgressIntent = new Map<string, number>();
  private nextSequence = 1;
  /** 全局「生成中」布尔版本：任何节点 generating 布尔翻转时 +1（progress 变化不 bump），供连线层 useSyncExternalStore 订阅 */
  private generationVersion = 0;
  private readonly globalGeneratingListeners = new Set<Listener>();
  private readonly terminalListeners = new Set<(task: RuntimeTaskSnapshot, item?: HistoryItem) => void>();

  subscribeTerminal = (listener: (task: RuntimeTaskSnapshot, item?: HistoryItem) => void): (() => void) => {
    this.terminalListeners.add(listener);
    return () => { this.terminalListeners.delete(listener); };
  };

  getTaskSnapshot = (taskId: string): RuntimeTaskSnapshot | null =>
    this.tasks.get(String(taskId)) ?? EMPTY_TASK;

  getNodeSnapshot = (nodeId: string): NodeRuntimeTaskSnapshot =>
    this.nodeSnapshots.get(String(nodeId)) ?? EMPTY_NODE_TASK;

  getNodeGeneratingSnapshot = (nodeId: string): boolean => {
    const id = String(nodeId);
    if (this.nodeGeneratingIntent.has(id)) return true;
    return this.getNodeSnapshot(id).status === 'generating';
  };

  beginNodeGenerating(nodeId: string): void {
    const id = String(nodeId);
    if (this.nodeGeneratingIntent.has(id)) return;
    this.nodeProgressIntent.delete(id);
    this.nodeGeneratingIntent.add(id);
    this.refreshNodeSnapshot(id);
  }

  endNodeGenerating(nodeId: string): void {
    const id = String(nodeId);
    if (!this.nodeGeneratingIntent.delete(id)) return;
    this.nodeProgressIntent.delete(id);
    this.refreshNodeSnapshot(id);
  }

  clearGeneratingIntent(): void {
    const nodeIds = [...this.nodeGeneratingIntent];
    this.nodeGeneratingIntent.clear();
    this.nodeProgressIntent.clear();
    for (const nodeId of nodeIds) this.refreshNodeSnapshot(nodeId);
  }

  subscribeTask = (taskId: string, listener: Listener): (() => void) =>
    this.subscribe(this.taskListeners, String(taskId), listener);

  subscribeNode = (nodeId: string, listener: Listener): (() => void) =>
    this.subscribe(this.nodeListeners, String(nodeId), listener);

  subscribeGlobalGenerating = (listener: Listener): (() => void) => {
    this.globalGeneratingListeners.add(listener);
    return () => {
      this.globalGeneratingListeners.delete(listener);
    };
  };

  getGlobalGeneratingVersion = (): number => this.generationVersion;

  /** 是否存在进行中的生成任务（内存监控用它在任务期推迟非紧急清理） */
  hasActiveGeneratingTasks = (): boolean => this.getActiveGeneratingCount() > 0;

  /** 进行中的远程任务 + 尚未绑 history 的节点 intent（不重复计数）。 */
  getActiveGeneratingCount = (): number => {
    let count = 0;
    const nodesWithTask = new Set<string>();
    for (const task of this.tasks.values()) {
      if (task.status !== 'generating') continue;
      count += 1;
      if (task.nodeId) nodesWithTask.add(task.nodeId);
    }
    for (const nodeId of this.nodeGeneratingIntent) {
      if (!nodesWithTask.has(nodeId)) count += 1;
    }
    return count;
  };

  /** 最近一条已完成 / 失败任务，供桌宠等旁路 UI 读取终态。 */
  getLatestTerminalSnapshot = (): RuntimeTaskSnapshot | null => {
    let latest: RuntimeTaskSnapshot | null = null;
    for (const task of this.tasks.values()) {
      if (task.status !== 'completed' && task.status !== 'failed') continue;
      if (!latest || task.sequence > latest.sequence) latest = task;
    }
    return latest;
  };

  syncHistoryItem(item: HistoryItem): void {
    const status = runtimeStatusOf(item);
    const taskId = String(item.id);
    const current = this.tasks.get(taskId);

    // Cold completed history remains owned by history persistence, not runtime memory.
    if (!current && status !== 'generating') return;
    if (!status) return;

    const nodeId = resolveHistoryRuntimeNodeId(item) ?? current?.nodeId ?? null;
    const historyProgress = normalizeProgress(
      item.progress,
      status === 'completed' ? 100 : current?.progress ?? 0,
    );
    const pendingNodeProgress = nodeId ? this.nodeProgressIntent.get(nodeId) : undefined;
    const next: RuntimeTaskSnapshot = {
      taskId,
      nodeId,
      status,
      progress:
        status === 'generating'
          ? Math.max(current?.progress ?? 0, pendingNodeProgress ?? 0, historyProgress)
          : historyProgress,
      errorMsg: item.errorMsg || undefined,
      remoteTaskId: item.remoteTaskId ? String(item.remoteTaskId) : current?.remoteTaskId,
      sequence: current?.sequence ?? this.nextSequence++,
    };
    this.commitTask(current, next, item);
    if (nodeId && status === 'generating') this.nodeProgressIntent.delete(nodeId);
  }

  setProgress(taskId: string, progress: number): boolean {
    const id = String(taskId);
    const current = this.tasks.get(id);
    const nextProgress = normalizeProgress(progress, current?.progress ?? 0);
    if (current?.status !== 'generating') {
      if (current) return false;
      const next: RuntimeTaskSnapshot = {
        taskId: id,
        nodeId: null,
        status: 'generating',
        progress: nextProgress,
        sequence: this.nextSequence++,
      };
      this.commitTask(undefined, next);
      return true;
    }
    if (Object.is(current.progress, nextProgress)) return false;
    this.commitTask(current, { ...current, progress: nextProgress });
    return true;
  }

  setProgressBatch(updates: ReadonlyMap<string, number>): void {
    for (const [taskId, progress] of updates) this.setProgress(taskId, progress);
  }

  updateLatestProgressForNode(nodeId: string, progress: number): boolean {
    const id = String(nodeId);
    const nodeTaskIds = this.taskIdsByNodeId.get(id);
    let latest: RuntimeTaskSnapshot | undefined;
    for (const taskId of nodeTaskIds ?? []) {
      const task = this.tasks.get(taskId);
      if (task?.status !== 'generating') continue;
      if (!latest || task.sequence > latest.sequence) latest = task;
    }
    if (latest) return this.setProgress(latest.taskId, progress);
    if (!this.nodeGeneratingIntent.has(id)) return false;
    const currentProgress = this.nodeProgressIntent.get(id) ?? 0;
    const nextProgress = normalizeProgress(progress, currentProgress);
    if (nextProgress <= currentProgress) return false;
    this.nodeProgressIntent.set(id, nextProgress);
    this.refreshNodeSnapshot(id);
    return true;
  }

  remove(taskId: string): boolean {
    const id = String(taskId);
    const current = this.tasks.get(id);
    if (!current) return false;
    this.tasks.delete(id);
    this.terminalTaskIds.delete(id);
    if (current.nodeId) {
      const ids = this.taskIdsByNodeId.get(current.nodeId);
      ids?.delete(id);
      if (ids?.size === 0) this.taskIdsByNodeId.delete(current.nodeId);
      this.refreshNodeSnapshot(current.nodeId);
    }
    this.emit(this.taskListeners, id);
    return true;
  }

  reset(): void {
    const taskIds = [...this.tasks.keys()];
    const nodeIds = new Set([...this.taskIdsByNodeId.keys(), ...this.nodeGeneratingIntent]);
    this.tasks.clear();
    this.taskIdsByNodeId.clear();
    this.nodeSnapshots.clear();
    this.terminalTaskIds.clear();
    this.nodeGeneratingIntent.clear();
    this.nodeProgressIntent.clear();
    for (const taskId of taskIds) this.emit(this.taskListeners, taskId);
    for (const nodeId of nodeIds) this.emit(this.nodeListeners, nodeId);
  }

  private subscribe(registry: Map<string, Set<Listener>>, key: string, listener: Listener): () => void {
    let listeners = registry.get(key);
    if (!listeners) {
      listeners = new Set();
      registry.set(key, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners?.delete(listener);
      if (listeners?.size === 0) registry.delete(key);
    };
  }

  private emit(registry: Map<string, Set<Listener>>, key: string): void {
    for (const listener of registry.get(key) ?? []) listener();
  }

  private bumpGlobalGenerating(): void {
    this.generationVersion += 1;
    for (const listener of this.globalGeneratingListeners) listener();
  }

  private commitTask(current: RuntimeTaskSnapshot | undefined, next: RuntimeTaskSnapshot, item?: HistoryItem): void {
    if (
      current &&
      current.nodeId === next.nodeId &&
      current.status === next.status &&
      current.progress === next.progress &&
      current.errorMsg === next.errorMsg &&
      current.remoteTaskId === next.remoteTaskId
    ) {
      return;
    }

    if (current?.nodeId && current.nodeId !== next.nodeId) {
      const oldIds = this.taskIdsByNodeId.get(current.nodeId);
      oldIds?.delete(next.taskId);
      if (oldIds?.size === 0) this.taskIdsByNodeId.delete(current.nodeId);
      this.refreshNodeSnapshot(current.nodeId);
    }

    this.tasks.set(next.taskId, next);
    if (next.status === 'generating') {
      this.terminalTaskIds.delete(next.taskId);
    } else {
      // delete + add 同时刷新插入顺序，供全局 LRU 上限使用。
      this.terminalTaskIds.delete(next.taskId);
      this.terminalTaskIds.add(next.taskId);
    }
    if (next.nodeId) {
      let ids = this.taskIdsByNodeId.get(next.nodeId);
      if (!ids) {
        ids = new Set();
        this.taskIdsByNodeId.set(next.nodeId, ids);
      }
      ids.add(next.taskId);
      // 点击时的 intent 只覆盖「历史任务还没建出来」的空档。任务已终态且没有别的进行中任务时立刻丢掉，
      // 否则通知已出、节点快照仍是 generating，生产动画会一直盖住结果。
      if (next.status !== 'generating' && !this.nodeHasGeneratingTask(next.nodeId)) {
        this.nodeGeneratingIntent.delete(next.nodeId);
        this.nodeProgressIntent.delete(next.nodeId);
      }
      this.refreshNodeSnapshot(next.nodeId);
    }
    this.emit(this.taskListeners, next.taskId);
    if (current?.status === 'generating' && next.status !== 'generating') {
      // 元数据只随完成事件传递，不把提示词、媒体或 API 配置存进运行态。
      for (const listener of this.terminalListeners) listener(next, item);
    }
    if (next.status !== 'generating') this.pruneTerminalTasks(next.nodeId);
  }

  private pruneTerminalTasks(nodeId: string | null): void {
    if (nodeId) {
      let newest: RuntimeTaskSnapshot | undefined;
      const sameNodeTerminalIds: string[] = [];
      for (const taskId of this.terminalTaskIds) {
        const task = this.tasks.get(taskId);
        if (!task || task.status === 'generating' || task.nodeId !== nodeId) continue;
        sameNodeTerminalIds.push(taskId);
        if (!newest || task.sequence > newest.sequence) newest = task;
      }
      for (const taskId of sameNodeTerminalIds) {
        if (taskId !== newest?.taskId) this.remove(taskId);
      }
    }

    while (this.terminalTaskIds.size > TERMINAL_TASK_RETENTION_LIMIT) {
      const oldest = this.terminalTaskIds.values().next().value as string | undefined;
      if (!oldest) break;
      this.remove(oldest);
    }
  }

  private nodeHasGeneratingTask(nodeId: string): boolean {
    for (const taskId of this.taskIdsByNodeId.get(nodeId) ?? []) {
      if (this.tasks.get(taskId)?.status === 'generating') return true;
    }
    return false;
  }

  private refreshNodeSnapshot(nodeId: string): void {
    const ids = this.taskIdsByNodeId.get(nodeId);
    let latest: RuntimeTaskSnapshot | undefined;
    let latestActive: RuntimeTaskSnapshot | undefined;
    let activeCount = 0;
    for (const taskId of ids ?? []) {
      const task = this.tasks.get(taskId);
      if (!task) continue;
      if (!latest || task.sequence > latest.sequence) latest = task;
      if (task.status === 'generating') {
        activeCount += 1;
        if (!latestActive || task.sequence > latestActive.sequence) latestActive = task;
      }
    }
    const hasGeneratingIntent = this.nodeGeneratingIntent.has(nodeId);
    const selected = latestActive ?? (!hasGeneratingIntent ? latest : undefined);
    const next: NodeRuntimeTaskSnapshot = selected
      ? {
          taskId: selected.taskId,
          status: selected.status,
          progress: selected.progress,
          errorMsg: selected.errorMsg,
          activeCount,
        }
      : hasGeneratingIntent
        ? {
            taskId: null,
            status: 'generating',
            progress: this.nodeProgressIntent.get(nodeId) ?? 0,
            activeCount: Math.max(1, activeCount),
          }
      : EMPTY_NODE_TASK;
    const current = this.nodeSnapshots.get(nodeId) ?? EMPTY_NODE_TASK;
    if (nodeSnapshotEqual(current, next)) return;
    const currentGenerating = current.status === 'generating';
    const nextGenerating = next.status === 'generating';
    if (next === EMPTY_NODE_TASK) this.nodeSnapshots.delete(nodeId);
    else this.nodeSnapshots.set(nodeId, next);
    this.emit(this.nodeListeners, nodeId);
    if (currentGenerating !== nextGenerating) this.bumpGlobalGenerating();
  }
}

export const taskRuntimeStore = new TaskRuntimeStore();

export function useRuntimeTask(taskId: string): RuntimeTaskSnapshot | null {
  const id = String(taskId);
  return useSyncExternalStore(
    useCallback((listener: Listener) => subscribeRuntimeTaskUi(
      (notify) => taskRuntimeStore.subscribeTask(id, notify), listener,
    ), [id]),
    () => taskRuntimeStore.getTaskSnapshot(id),
    () => taskRuntimeStore.getTaskSnapshot(id),
  );
}

/** Status-only consumers must not rerender their media subtree for every progress tick. */
export function useRuntimeTaskStatus(taskId: string): RuntimeTaskStatus | undefined {
  const id = String(taskId);
  return useSyncExternalStore(
    useCallback((listener: Listener) => subscribeRuntimeTaskUi(
      (notify) => taskRuntimeStore.subscribeTask(id, notify), listener,
    ), [id]),
    () => taskRuntimeStore.getTaskSnapshot(id)?.status,
    () => taskRuntimeStore.getTaskSnapshot(id)?.status,
  );
}

export function useNodeRuntimeTask(nodeId: string): NodeRuntimeTaskSnapshot {
  const id = String(nodeId);
  return useSyncExternalStore(
    useCallback((listener: Listener) => subscribeRuntimeTaskUi(
      (notify) => taskRuntimeStore.subscribeNode(id, notify), listener,
    ), [id]),
    () => taskRuntimeStore.getNodeSnapshot(id),
    () => taskRuntimeStore.getNodeSnapshot(id),
  );
}

/**
 * Canvas nodes generally only need to know whether a task is active. Returning
 * a primitive snapshot prevents progress-only updates from re-rendering the
 * whole node subtree.
 */
export function useNodeRuntimeGenerating(nodeId: string): boolean {
  const id = String(nodeId);
  return useSyncExternalStore(
    useCallback((listener: Listener) => subscribeRuntimeTaskUi(
      (notify) => taskRuntimeStore.subscribeNode(id, notify), listener,
    ), [id]),
    () => taskRuntimeStore.getNodeGeneratingSnapshot(id),
    () => taskRuntimeStore.getNodeGeneratingSnapshot(id),
  );
}

/**
 * 全局「生成中」布尔版本：任何节点任务开始/结束时 +1（progress 不 bump）。
 * 连线层用它在任务起/止时精确重算流光边，不经过 App 根 render。
 */
export function useGlobalGeneratingVersion(): number {
  return useSyncExternalStore(
    useCallback((listener: Listener) => subscribeRuntimeTaskUi(
      taskRuntimeStore.subscribeGlobalGenerating, listener,
    ), []),
    () => taskRuntimeStore.getGlobalGeneratingVersion(),
    () => taskRuntimeStore.getGlobalGeneratingVersion(),
  );
}
