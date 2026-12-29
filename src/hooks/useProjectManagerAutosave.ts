/**
 * 项目管理 debounce 自动覆盖保存（scheduleSave）
 * 
 * - 仅在已绑定 currentProjectId 时生效（需先「保存当前 / 另存为 / 打开」）
 * - 画布结构变脏后 debounce（默认 600ms）静默覆盖写入
 * - 视口（平移/缩放）单独防抖落盘，保证下次打开立刻恢复窗口剪裁
 * - 有 assetId 时忽略 blob content 抖动
 * - 与旧版「工作流自动保存」（autosave/ 时间戳文件）无关：该能力已移除，统一走项目管理
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ProjectSaveReceipt } from '../app/projectLifecycle/projectSaveSession';
import type { CanvasNode, Connection, NodeGroup, ViewState } from '../types';
import type { CanvasDoodleStroke, CanvasTextBox } from '../app/canvasDoodle';
import { isProjectFilesystemAvailable } from '../utils/projectStore';
import type { ProjectIncrementalSaveResult, SaveProjectOptions } from './useProjectManager';
import {
  ProjectAutosaveDeltaTracker,
  type ProjectAutosaveDelta,
  type ProjectAutosaveTrackableState,
} from '../utils/projectAutosavePatch';
import { clearAutosaveCapacityLatch, isAutosaveCapacityError } from '../utils/autosaveWriteQueue';

const DEFAULT_DEBOUNCE_MS = 600;
/** 视口停稳后再写：避免平移热路径连续落盘。原 1200ms 对「裁剪/平移后立刻又拖」太激进，
 *  保存链（深克隆 + JSON.stringify + IPC）会与拖拽抢主线程 → 掉 FPS / 画面延迟；放宽到 3s */
const VIEW_AUTOSAVE_DEBOUNCE_MS = 3000;
const BUSY_RETRY_MS = 400;
/** 首轮生成尚未落 assetId 时推迟覆盖写，避免把空节点持久化 */
const GENERATING_RETRY_MS = 1500;
const SAVE_FAIL_BASE_MS = 2_000;
const SAVE_FAIL_CAP_MS = 30_000;
const SAVE_SLOW_RETRY_MS = 10_000;
const SAVE_FAST_RETRIES = 3;

/** 前三次 2s→4s→8s；之后每 10s 再试，脏数据还在就不停。配额满固定 30s，避免异常路径打满主线程。 */
export function autosaveFailureDelayMs(failCount: number, capacity = false): number {
  if (capacity) return SAVE_FAIL_CAP_MS;
  if (failCount > SAVE_FAST_RETRIES) return SAVE_SLOW_RETRY_MS;
  const attempt = Math.max(1, failCount);
  return Math.min(SAVE_FAIL_BASE_MS * 2 ** (attempt - 1), SAVE_FAIL_CAP_MS);
}

function viewAutosaveKey(view: ViewState): string {
  const x = Number.isFinite(view.x) ? view.x : 0;
  const y = Number.isFinite(view.y) ? view.y : 0;
  const zoom = Number.isFinite(view.zoom) && view.zoom > 0 ? view.zoom : 1;
  return `${x.toFixed(2)},${y.toFixed(2)},${zoom.toFixed(4)}`;
}
const STORAGE_KEY = 'qiaodoumayi_project_manager_autosave_enabled';
export const PROJECT_MANAGER_AUTOSAVE_CHANGED_EVENT = 'qdm-project-mgr-autosave-changed';

/** 默认开启；localStorage 可关 */
export function isProjectManagerAutosaveEnabled(): boolean {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === '0' || v === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function setProjectManagerAutosaveEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new Event(PROJECT_MANAGER_AUTOSAVE_CHANGED_EVENT));
  } catch {
    /* ignore */
  }
}

/**
 * 自动保存用 dirty 签名：有 assetId 时忽略会话态 blob/data content，
 * 避免打开/内存回收换新 blob URL 触发无意义覆盖写。
 */
function nodeAutosaveStablePart(node: CanvasNode): string {
  const s = (node.settings || {}) as Record<string, unknown>;
  const assetId = [
    s._localCacheAssetId,
    s._assetId,
    s._contentAssetId,
    (node as { _contentAssetId?: string })._contentAssetId,
  ]
    .map((x) => (typeof x === 'string' ? x.trim() : ''))
    .find(Boolean) || '';

  let content = typeof node.content === 'string' ? node.content : '';
  if (
    assetId &&
    (content.startsWith('blob:') ||
      content.startsWith('data:') ||
      content.startsWith('content_ref:'))
  ) {
    content = '';
  }

  return [
    node.id,
    node.type,
    node.x,
    node.y,
    node.width ?? '',
    node.height ?? '',
    content,
    node.prompt ?? '',
    assetId,
    typeof s.selectedMjImageIndex === 'number' ? s.selectedMjImageIndex : '',
  ].join('\x1f');
}

/** 正在生成且还没有可恢复的 assetId：此时落盘会把空壳写进项目 */
function hasInFlightEmptyGeneration(nodes: CanvasNode[]): boolean {
  return nodes.some((node) => {
    if (node.type !== 'gen-image' && node.type !== 'gen-video') return false;
    const s = (node.settings || {}) as Record<string, unknown>;
    if (!(node.isGenerating || s.isGenerating === true)) return false;
    const assetId = [
      s._localCacheAssetId,
      s._assetId,
      s._contentAssetId,
      (node as { _contentAssetId?: string })._contentAssetId,
    ]
      .map((x) => (typeof x === 'string' ? x.trim() : ''))
      .find(Boolean);
    return !assetId;
  });
}

export function computeProjectAutosaveSignature(payload: {
  nodes: CanvasNode[];
  connections: Connection[];
  groups: NodeGroup[];
  canvasTextBoxes: CanvasTextBox[];
  canvasDoodleStrokes: CanvasDoodleStroke[];
}): string {
  const nodePart = payload.nodes.map(nodeAutosaveStablePart).join('\x1e');
  return JSON.stringify({
    n: nodePart,
    c: payload.connections,
    g: payload.groups,
    t: payload.canvasTextBoxes,
    d: payload.canvasDoodleStrokes,
  });
}

export interface UseProjectManagerAutosaveParams {
  currentProjectId: string | null;
  currentProjectName: string | null;
  /** payload.json snapshot identity; absent on legacy projects until first compact save. */
  currentProjectSnapshotId?: string | null;
  /** Actual durable snapshot; null means receipt-aware manager, undefined supports legacy callers. */
  saveReceipt?: ProjectSaveReceipt | null;
  /** 未绑定项目时用于自动建草稿的名称 */
  fallbackProjectName?: string;
  nodes: CanvasNode[];
  connections: Connection[];
  groups: NodeGroup[];
  canvasTextBoxes: CanvasTextBox[];
  canvasDoodleStrokes: CanvasDoodleStroke[];
  /** 当前画布视口；停稳后单独落盘，供下次打开恢复剪裁 */
  view: ViewState;
  /** 打开项目中：禁止自动写 */
  isLoading: boolean;
  /** 手动保存中：忙则延后重试 */
  isSaving: boolean;
  saveProject: (
    name: string,
    id?: string,
    options?: SaveProjectOptions
  ) => Promise<string | null>;
  saveProjectIncremental?: (
    delta: ProjectAutosaveDelta
  ) => Promise<ProjectIncrementalSaveResult>;
  /** 静默保存成功后回调（如更新关闭警告用的 clean 基线） */
  onSaved?: () => void;
  debounceMs?: number;
  enabled?: boolean;
}

export function useProjectManagerAutosave({
  currentProjectId,
  currentProjectName,
  currentProjectSnapshotId = null,
  saveReceipt,
  fallbackProjectName = '未命名项目',
  nodes,
  connections,
  groups,
  canvasTextBoxes,
  canvasDoodleStrokes,
  view,
  isLoading,
  isSaving,
  saveProject,
  saveProjectIncremental,
  onSaved,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  enabled = true,
}: UseProjectManagerAutosaveParams): {
  flushNow: () => Promise<boolean>;
  hasPendingChanges: () => boolean;
} {
  const [prefEnabled, setPrefEnabled] = useState(() => isProjectManagerAutosaveEnabled());

  useEffect(() => {
    const sync = () => setPrefEnabled(isProjectManagerAutosaveEnabled());
    window.addEventListener(PROJECT_MANAGER_AUTOSAVE_CHANGED_EVENT, sync);
    return () => window.removeEventListener(PROJECT_MANAGER_AUTOSAVE_CHANGED_EVENT, sync);
  }, []);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const compactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const compactionFailRef = useRef(0);
  const generationRef = useRef(0);
  const sessionRef = useRef(0);
  useLayoutEffect(() => {
    sessionRef.current++;
    return () => { sessionRef.current++; generationRef.current++; };
  }, [currentProjectId, isLoading]);
  const receiptAwareRef = useRef(saveReceipt !== undefined);
  const lastSavedAutosaveSigRef = useRef<string>('');
  const lastSavedViewKeyRef = useRef<string>('');
  const saveProjectRef = useRef(saveProject);
  const saveProjectIncrementalRef = useRef(saveProjectIncremental);
  const onSavedRef = useRef(onSaved);
  const isLoadingRef = useRef(isLoading);
  const isSavingRef = useRef(isSaving);
  const enabledRef = useRef(enabled);
  const currentProjectIdRef = useRef(currentProjectId);
  const currentProjectNameRef = useRef(currentProjectName);
  const currentProjectSnapshotIdRef = useRef(currentProjectSnapshotId);
  const fallbackNameRef = useRef(fallbackProjectName);
  const viewRef = useRef(view);
  const payloadRef = useRef({
    nodes,
    connections,
    groups,
    canvasTextBoxes,
    canvasDoodleStrokes,
    view,
  });
  const deltaTrackerRef = useRef(new ProjectAutosaveDeltaTracker());
  const trackerInitializedRef = useRef(false);

  useLayoutEffect(() => {
    receiptAwareRef.current = saveReceipt !== undefined;
    saveProjectRef.current = saveProject;
    saveProjectIncrementalRef.current = saveProjectIncremental;
    onSavedRef.current = onSaved;
    isLoadingRef.current = isLoading;
    isSavingRef.current = isSaving;
    enabledRef.current = enabled;
    currentProjectIdRef.current = currentProjectId;
    currentProjectNameRef.current = currentProjectName;
    currentProjectSnapshotIdRef.current = currentProjectSnapshotId;
    fallbackNameRef.current = fallbackProjectName;
    viewRef.current = view;
    payloadRef.current = {
      nodes,
      connections,
      groups,
      canvasTextBoxes,
      canvasDoodleStrokes,
      view,
    };
    if (!trackerInitializedRef.current) {
      deltaTrackerRef.current.reset(payloadRef.current);
      trackerInitializedRef.current = true;
    }
  });

  const clearTimers = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (busyRetryRef.current) {
      clearTimeout(busyRetryRef.current);
      busyRetryRef.current = null;
    }
  };

  const clearCompactionTimer = () => {
    if (!compactionTimerRef.current) return;
    clearTimeout(compactionTimerRef.current);
    compactionTimerRef.current = null;
  };

  useEffect(() => () => clearCompactionTimer(), []);

  const clearViewTimer = () => {
    if (viewTimerRef.current) {
      clearTimeout(viewTimerRef.current);
      viewTimerRef.current = null;
    }
  };

  const markSavedBaseline = useCallback((source = payloadRef.current) => {
    lastSavedAutosaveSigRef.current = computeProjectAutosaveSignature(source);
    lastSavedViewKeyRef.current = viewAutosaveKey(source.view);
    deltaTrackerRef.current.commit(source);
  }, []);

  // Deduplicate synchronous + React acknowledgements without retaining a cleared canvas snapshot.
  const processedReceiptsRef = useRef(new WeakSet<ProjectSaveReceipt>());
  const acknowledgeReceipt = useCallback((receipt: ProjectSaveReceipt) => {
    if (!receipt.isCurrent() || processedReceiptsRef.current.has(receipt)) return;
    processedReceiptsRef.current.add(receipt);
    markSavedBaseline(receipt.source);
    if (!deltaTrackerRef.current.capture(payloadRef.current)) onSavedRef.current?.();
  }, [markSavedBaseline]);

  const saveSnapshot = useCallback(async (name: string, id?: string) => {
    const source = payloadRef.current, session = sessionRef.current;
    let persisted: ProjectSaveReceipt | undefined;
    const saved = await saveProjectRef.current(name, id, {
      saveMode: 'workflow+assets', silent: true,
      onPersisted: receipt => { persisted = receipt; acknowledgeReceipt(receipt); },
    });
    // Receipt-aware managers publish their submitted source, including legitimate save-as adoption.
    if (saved && !persisted && !receiptAwareRef.current && session === sessionRef.current) {
      markSavedBaseline(source);
      if (!deltaTrackerRef.current.capture(payloadRef.current)) onSavedRef.current?.();
    }
    return { id: saved, isCurrent: () => persisted ? persisted.isCurrent() : session === sessionRef.current };
  }, [markSavedBaseline, acknowledgeReceipt]);

  /** Incremental saves must not bring the old O(N) full signature back. */
  const commitIncrementalBaseline = useCallback((source: ProjectAutosaveTrackableState) => {
    lastSavedViewKeyRef.current = viewAutosaveKey(source.view);
    deltaTrackerRef.current.commit(source);
  }, []);

  const emptySignature = useRef(
    computeProjectAutosaveSignature({
      nodes: [],
      connections: [],
      groups: [],
      canvasTextBoxes: [],
      canvasDoodleStrokes: [],
    })
  ).current;

  const scheduleSnapshotCompaction = useCallback(() => {
    clearCompactionTimer();
    compactionFailRef.current = 0;
    const expectedProjectId = currentProjectIdRef.current;
    const expectedSnapshotId = currentProjectSnapshotIdRef.current;
    const expectedSession = sessionRef.current;
    if (!expectedProjectId || !expectedSnapshotId) return;

    const run = async () => {
      compactionTimerRef.current = null;
      if (
        !enabledRef.current ||
        sessionRef.current !== expectedSession ||
        currentProjectIdRef.current !== expectedProjectId ||
        currentProjectSnapshotIdRef.current !== expectedSnapshotId
      ) {
        return;
      }
      try {
        const { isCanvasViewInteracting, isCanvasGenerationBurst } = await import('../utils/canvasDragState');
        if (
          isCanvasViewInteracting() ||
          isCanvasGenerationBurst() ||
          isLoadingRef.current ||
          isSavingRef.current ||
          hasInFlightEmptyGeneration(payloadRef.current.nodes)
        ) {
          compactionTimerRef.current = setTimeout(() => void run(), 1500);
          return;
        }
      } catch {
        if (isLoadingRef.current || isSavingRef.current) {
          compactionTimerRef.current = setTimeout(() => void run(), 1500);
          return;
        }
      }

      if (sessionRef.current !== expectedSession) return;
      try {
        const result = await saveSnapshot(currentProjectNameRef.current || '未命名项目', expectedProjectId);
        if (sessionRef.current !== expectedSession) return;
        if (result.id == null) {
          compactionFailRef.current += 1;
          compactionTimerRef.current = setTimeout(() => void run(), autosaveFailureDelayMs(compactionFailRef.current));
          return;
        }
        compactionFailRef.current = 0;
      } catch (error) {
        // 侧车已经落盘。压实失败按退避再试，不在下一次编辑之前把整份快照丢掉不管。
        console.warn('[useProjectManagerAutosave] 增量快照压实失败:', error);
        compactionFailRef.current += 1;
        const capacity = isAutosaveCapacityError(error);
        compactionTimerRef.current = setTimeout(() => {
          if (capacity) clearAutosaveCapacityLatch();
          void run();
        }, autosaveFailureDelayMs(compactionFailRef.current, capacity));
      }
    };

    compactionTimerRef.current = setTimeout(() => void run(), 8000);
  }, [saveSnapshot]);

  const saveIncrementalIfPossible = useCallback(async (): Promise<ProjectIncrementalSaveResult | 'clean'> => {
    const saveIncremental = saveProjectIncrementalRef.current;
    if (
      !currentProjectIdRef.current ||
      !currentProjectSnapshotIdRef.current ||
      !saveIncremental
    ) {
      return 'unsupported';
    }
    const source = payloadRef.current, session = sessionRef.current;
    const delta = deltaTrackerRef.current.capture(source);
    if (!delta) return 'clean';
    const result = await saveIncremental(delta);
    if (sessionRef.current !== session) return 'busy';
    if (result === 'saved' || result === 'compact') {
      commitIncrementalBaseline(source);
      if (result === 'compact') scheduleSnapshotCompaction();
    }
    return result;
  }, [commitIncrementalBaseline, scheduleSnapshotCompaction]);

  const hasPendingChanges = useCallback((): boolean => {
    return deltaTrackerRef.current.capture(payloadRef.current as ProjectAutosaveTrackableState) !== null;
  }, []);

  /** 取消 debounce 并立刻覆盖写入（关闭窗口 / 紧急保存 / 切后台用） */
  const flushNow = useCallback(async (): Promise<boolean> => {
    clearTimers();
    clearViewTimer();
    generationRef.current += 1;
    // 禁用态（如分享预览沙盒）禁止向磁盘刷写当前临时画布
    if (!enabledRef.current) return true;
    const session = sessionRef.current;
    let projectId = currentProjectIdRef.current;
    let projectName =
      currentProjectNameRef.current ||
      (fallbackNameRef.current || '').trim() ||
      '未命名项目';
    if (!isProjectFilesystemAvailable()) return false;
    if (!projectId && payloadRef.current.nodes.length === 0) return true;

    for (let i = 0; i < 20; i++) {
      if (!isSavingRef.current && !isLoadingRef.current) break;
      await new Promise<void>((r) => setTimeout(r, 150));
    }

    if (sessionRef.current !== session || isSavingRef.current || isLoadingRef.current) return false;
    if (projectId) {
      let incrementalResult: Awaited<ReturnType<typeof saveIncrementalIfPossible>>;
      try { incrementalResult = await saveIncrementalIfPossible(); }
      catch (error) { console.warn('[useProjectManagerAutosave] 增量 flush 失败:', error); return false; }
      if (sessionRef.current !== session) return false;
      if (
        incrementalResult === 'clean' ||
        incrementalResult === 'saved' ||
        incrementalResult === 'compact'
      ) {
        return !hasPendingChanges();
      }
      if (incrementalResult === 'busy') return false;
    }

    const latest = computeProjectAutosaveSignature(payloadRef.current);
    const baseline = projectId ? lastSavedAutosaveSigRef.current : emptySignature;
    const viewDirty =
      Boolean(projectId) &&
      viewAutosaveKey(viewRef.current) !== lastSavedViewKeyRef.current;
    if (latest === baseline && projectId && !viewDirty && !hasPendingChanges()) return true;

    try {
      const result = await saveSnapshot(projectName, projectId || undefined);
      if (result.id == null || !result.isCurrent()) return false;
      return !hasPendingChanges();
    } catch (e) {
      console.warn('[useProjectManagerAutosave] flushNow 失败:', e);
      return false;
    }
  }, [emptySignature, saveSnapshot, saveIncrementalIfPossible, hasPendingChanges]);

  // 切后台 / 休眠：best-effort flush（引用式写入很轻）
  useEffect(() => {
    const onVis = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        void flushNow();
      }
    };
    const onPageHide = () => {
      void flushNow();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flushNow]);

  // Full saves acknowledge only their submitted source, not edits made while IO was pending.
  // Legacy callers retain their load/save lifecycle baseline behavior.
  const wasLoadingRef = useRef(isLoading);
  const wasSavingRef = useRef(isSaving);
  const previousSnapshotIdRef = useRef(currentProjectSnapshotId);
  useEffect(() => {
    if (!currentProjectId) {
      lastSavedAutosaveSigRef.current = emptySignature;
      lastSavedViewKeyRef.current = '';
      deltaTrackerRef.current.reset(payloadRef.current);
      wasLoadingRef.current = isLoading;
      wasSavingRef.current = isSaving;
      previousSnapshotIdRef.current = currentProjectSnapshotId;
      return;
    }
    const loadEnded = wasLoadingRef.current && !isLoading;
    const saveEnded = wasSavingRef.current && !isSaving;
    const snapshotChanged = previousSnapshotIdRef.current !== currentProjectSnapshotId;
    const receipt = saveReceipt;
    if (receipt && !processedReceiptsRef.current.has(receipt) && receipt.isCurrent() &&
        receipt.projectId === currentProjectId && receipt.snapshotId === currentProjectSnapshotId) {
      acknowledgeReceipt(receipt);
    } else if (saveReceipt === undefined && (loadEnded || saveEnded || snapshotChanged)) {
      markSavedBaseline();
    }
    wasLoadingRef.current = isLoading;
    wasSavingRef.current = isSaving;
    previousSnapshotIdRef.current = currentProjectSnapshotId;
  }, [
    currentProjectId,
    currentProjectSnapshotId,
    saveReceipt,
    isLoading,
    isSaving,
    nodes,
    connections,
    groups,
    canvasTextBoxes,
    canvasDoodleStrokes,
    emptySignature,
    markSavedBaseline,
    acknowledgeReceipt,
  ]);

  // 视口停稳后单独落盘（结构未变也会写 payload.view）
  useEffect(() => {
    if (!enabled || !prefEnabled) {
      clearViewTimer();
      return;
    }
    if (!isProjectFilesystemAvailable()) {
      clearViewTimer();
      return;
    }
    if (isLoading || !currentProjectId || !currentProjectName) {
      clearViewTimer();
      return;
    }
    const key = viewAutosaveKey(view);
    if (key === lastSavedViewKeyRef.current) {
      clearViewTimer();
      return;
    }

    const gen = ++generationRef.current;
    clearViewTimer();
    viewTimerRef.current = setTimeout(() => {
      void (async () => {
        if (generationRef.current !== gen) return;
        // 视口停稳后仍遵守交互让位。正常项目只写 view 增量；旧项目没有 snapshot id
        // 时才回退一次完整保存，以建立兼容快照。
        try {
          const { isCanvasViewInteracting, isCanvasGenerationBurst } = await import('../utils/canvasDragState');
          if (isCanvasViewInteracting() || isCanvasGenerationBurst()) return;
        } catch {
          /* ignore */
        }
        if (generationRef.current !== gen || isLoadingRef.current || isSavingRef.current) return;
        if (!currentProjectIdRef.current) return;
        if (viewAutosaveKey(viewRef.current) === lastSavedViewKeyRef.current) return;
        // 生成中空壳：跳过视口覆盖写，避免把空节点持久化；结构自动保存会在生成结束后带上视口
        if (hasInFlightEmptyGeneration(payloadRef.current.nodes)) return;
        try {
          const incrementalResult = await saveIncrementalIfPossible();
          if (
            incrementalResult === 'clean' ||
            incrementalResult === 'saved' ||
            incrementalResult === 'compact' ||
            incrementalResult === 'busy'
          ) {
            return;
          }
          if (generationRef.current !== gen) return;
          await saveSnapshot(currentProjectNameRef.current || '未命名项目', currentProjectIdRef.current || undefined);
        } catch (e) {
          console.warn('[useProjectManagerAutosave] 视口静默保存失败:', e);
        }
      })();
    }, VIEW_AUTOSAVE_DEBOUNCE_MS);

    return () => {
      clearViewTimer();
    };
  }, [
    enabled,
    prefEnabled,
    currentProjectId,
    currentProjectName,
    isLoading,
    view.x,
    view.y,
    view.zoom,
    saveSnapshot,
    saveIncrementalIfPossible,
  ]);

  useEffect(() => {
    if (!enabled || !prefEnabled) {
      clearTimers();
      return;
    }
    if (!isProjectFilesystemAvailable()) {
      clearTimers();
      return;
    }
    if (isLoading) {
      clearTimers();
      return;
    }

    const bound = Boolean(currentProjectId && currentProjectName);

    // 已绑定项目：进度条这类非结构变化不排队。capture 只比引用，不序列化整图。
    if (bound && !deltaTrackerRef.current.capture(payloadRef.current)) {
      clearTimers();
      return;
    }

    // 未绑定：完全空画布直接跳过，避免为无内容画布自动建草稿项目。
    // 【性能】不再在此同步计算全画布签名：computeProjectAutosaveSignature 会对全部节点做
    // 字符串拼接 + JSON.stringify(connections/groups/textboxes/doodles)，API 任务/拖拽松手
    // 频繁 setNodes 时每次提交都同步执行 O(N) 重活，与拖动/轮询回写争抢主线程（掉帧 + GC 抖动）。
    // 真实签名比对已由 runSave / flushNow 在防抖回调内执行（未变化会短路不落盘），
    // 语义不变，但把同步开销移出了提交热路径。
    if (!bound && nodes.length === 0) {
      clearTimers();
      return;
    }

    const gen = ++generationRef.current;
    const projectId = currentProjectId;
    const projectName =
      (currentProjectName || fallbackProjectName || '未命名项目').trim() || '未命名项目';
    let failCount = 0;

    const runSave = async () => {
      if (generationRef.current !== gen) return;
      // 画布平移/缩放/拖节点期间不写盘：保存链（深克隆 + JSON.stringify + IPC 落盘）会抢主线程，
      // 造成拖动「粘手」。与 historyPersistence / flushManifest 的让位策略一致，手势结束后续跑。
      if (typeof window !== 'undefined') {
        try {
          const { isCanvasViewInteracting, isCanvasGenerationBurst } = await import('../utils/canvasDragState');
          if (isCanvasViewInteracting() || isCanvasGenerationBurst()) {
            busyRetryRef.current = setTimeout(() => {
              void runSave();
            }, BUSY_RETRY_MS);
            return;
          }
        } catch {
          /* ignore */
        }
      }
      if (generationRef.current !== gen) return;
      if (hasInFlightEmptyGeneration(payloadRef.current.nodes)) {
        busyRetryRef.current = setTimeout(() => {
          void runSave();
        }, GENERATING_RETRY_MS);
        return;
      }
      if (isLoadingRef.current || isSavingRef.current) {
        busyRetryRef.current = setTimeout(() => {
          void runSave();
        }, BUSY_RETRY_MS);
        return;
      }
      const stillBound = Boolean(currentProjectIdRef.current);
      if (!stillBound && payloadRef.current.nodes.length === 0) return;

      try {
        if (stillBound) {
          const incrementalResult = await saveIncrementalIfPossible();
          if (
            incrementalResult === 'clean' ||
            incrementalResult === 'saved' ||
            incrementalResult === 'compact'
          ) {
            failCount = 0;
            return;
          }
          if (incrementalResult === 'busy') {
            busyRetryRef.current = setTimeout(() => {
              void runSave();
            }, BUSY_RETRY_MS);
            return;
          }
        } else {
          const latest = computeProjectAutosaveSignature(payloadRef.current);
          if (latest === emptySignature) return;
        }

        if (generationRef.current !== gen) return;
        // Legacy projects have no snapshot id yet; one full save establishes the
        // base, after which all scheduled autosaves take the incremental route.
        const result = await saveSnapshot(
          stillBound ? currentProjectNameRef.current || projectName : projectName,
          stillBound ? currentProjectIdRef.current || undefined : undefined,
        );
        if (generationRef.current !== gen) return;
        if (result.id == null) {
          busyRetryRef.current = setTimeout(() => {
            void runSave();
          }, BUSY_RETRY_MS);
          return;
        }
        failCount = 0;
      } catch (e) {
        console.warn('[useProjectManagerAutosave] 静默保存失败:', e);
        if (generationRef.current !== gen) return;
        failCount += 1;
        const capacity = isAutosaveCapacityError(e) || (e instanceof Error && e.message === 'autosave capacity disabled');
        busyRetryRef.current = setTimeout(() => {
          if (capacity) clearAutosaveCapacityLatch();
          void runSave();
        }, autosaveFailureDelayMs(failCount, capacity));
      }
    };

    clearTimers();
    timerRef.current = setTimeout(() => {
      void runSave();
    }, debounceMs);

    return () => {
      clearTimers();
    };
  }, [
    enabled,
    prefEnabled,
    currentProjectId,
    currentProjectName,
    fallbackProjectName,
    nodes,
    connections,
    groups,
    canvasTextBoxes,
    canvasDoodleStrokes,
    isLoading,
    debounceMs,
    emptySignature,
    saveSnapshot,
    saveIncrementalIfPossible,
  ]);

  return { flushNow, hasPendingChanges };
}
