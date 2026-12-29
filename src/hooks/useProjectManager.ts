/**
 * useProjectManager - 项目管理 Hook
 * 保存时：仅保存画布内容（nodes, connections, view, groups）
 * 打开时：只加载画布内容，不修改生成历史（项目内成片节点不同步到侧边栏）
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { persistProjectSnapshot } from '../app/projectPersistence/persistProjectSnapshot';
import { persistProjectDelta } from '../app/projectPersistence/persistProjectDelta';
import { useProjectOpening } from '../app/projectPersistence/useProjectOpening';
import { bindStudioCanvasProject, discardStudioCanvasBackground, parkStudioCanvasGeneration } from '../app/generation/canvasGenerationBackground';
import { beginCanvasAgentProjectOpen, finishCanvasAgentProjectOpen, waitForCanvasAgentProjectWrite } from '../app/canvasAgent/canvasAgentProjectActivity';
import { useProjectInsert } from '../app/projectPersistence/useProjectInsert';
export type { ProjectPayload, ProjectSaveMode } from '../app/projectPersistence/projectTypes';
import type { ProjectSaveMode } from '../app/projectPersistence/projectTypes';
import { guardProjectOpenWrite } from '../app/projectLifecycle/projectOpenWriteGuard';
import { useProjectSaveSession } from '../app/projectLifecycle/useProjectSaveSession';
import type { ProjectSaveReceipt } from '../app/projectLifecycle/projectSaveSession';
import type { CanvasNode, Connection, ViewState, NodeGroup, HistoryItem } from '../types';
import {
  listProjects,
  updateProjectName as updateProjectNameInStore,
  deleteProject as deleteProjectFromStore,
  generateProjectId,
  isProjectFilesystemAvailable,
  type ProjectMeta,
} from '../utils/projectStore';
import {
  PROJECT_ASSET_REF,
} from '../utils/projectAssetManifest';
import {
  PROJECT_PERSIST_FORMAT_LOCAL_REFS,
} from '../utils/projectLocalRefPersist';
import {
  type ProjectAutosaveDelta,
} from '../utils/projectAutosavePatch';

export { PROJECT_ASSET_REF, PROJECT_PERSIST_FORMAT_LOCAL_REFS };

export type SaveProjectOptions = {
  saveMode?: ProjectSaveMode;
  /**
   * 静默保存（项目管理 debounce 自动覆盖）：
   * - 不切换 isSaving / 不推进度条与「保存完成」Toast
   * - 若正在保存则返回 null（调用方应稍后重试）
   * - 不强制刷新项目列表（仅轻量更新当前项 updatedAt）
   */
  silent?: boolean;
  /** Durable snapshot notification, before React publication; used by flush/exit acknowledgement. */
  onPersisted?: (receipt: ProjectSaveReceipt) => void;
};

export type ProjectIncrementalSaveResult = 'saved' | 'busy' | 'compact' | 'unsupported';

/** saveProject 在 silent 且忙时返回 null */
export const PROJECT_SAVE_BUSY = null;

export { stripEphemeralGenerationStateFromNodes } from '../utils/projectOpenGenerationReconcile';

export interface UseProjectManagerParams {
  nodes: CanvasNode[];
  connections: Connection[];
  view: ViewState;
  groups: NodeGroup[];
  canvasTextBoxes?: any[];
  canvasDoodleStrokes?: any[];
  setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
  setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
  setView: React.Dispatch<React.SetStateAction<ViewState>>;
  setGroups: React.Dispatch<React.SetStateAction<NodeGroup[]>>;
  setCanvasTextBoxes?: React.Dispatch<React.SetStateAction<any[]>>;
  setCanvasDoodleStrokes?: React.Dispatch<React.SetStateAction<any[]>>;
  onProgress?: (percent: number, message: string) => void;
  /** 当因数据过大而省略部分素材时回调（可用来提示用户） */
  onStripped?: () => void;
  /** 画布视口尺寸，打开项目时用于居中 */
  viewportSize: { width: number; height: number };
  /** 内存中的生成历史窗口（禁止读盘全量）；用于打开项目时合并视频封面 */
  getHistoryHint?: () => HistoryItem[];
  /**
   * 打开项目后：收敛「仍 generating」且 sourceNodeId 落在本画布上的历史项，
   * 避免全局 history 继续驱动秒表 / 扫描动画（不清空历史列表）。
   */
  onDetachGeneratingHistory?: (nodeIds: string[]) => void;
  /** 打开项目前：取消卡住的下载 Toast / isDownloading，避免切不了画布 */
  onBeforeOpen?: () => void;
}

export function useProjectManager({
  nodes,
  connections,
  view,
  groups,
  canvasTextBoxes = [],
  canvasDoodleStrokes = [],
  setNodes,
  setConnections,
  setView,
  setGroups,
  setCanvasTextBoxes,
  setCanvasDoodleStrokes,
  onProgress,
  onStripped,
  viewportSize,
  getHistoryHint,
  onDetachGeneratingHistory,
  onBeforeOpen,
}: UseProjectManagerParams) {
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const projectsRef = useRef<ProjectMeta[]>([]);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [currentProjectName, setCurrentProjectName] = useState<string | null>(null);
  const [currentProjectSnapshotId, setCurrentProjectSnapshotId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const saveRunningRef = useRef(false);
  const saveSession = useProjectSaveSession({ nodes, connections, view, groups, canvasTextBoxes, canvasDoodleStrokes });
  const [saveReceipt, setSaveReceipt] = useState<ProjectSaveReceipt | null>(null);
  const currentProjectIdRef = useRef(currentProjectId);
  const currentProjectNameRef = useRef(currentProjectName);
  const currentProjectSnapshotIdRef = useRef(currentProjectSnapshotId);
  currentProjectIdRef.current = currentProjectId;
  currentProjectNameRef.current = currentProjectName;
  currentProjectSnapshotIdRef.current = currentProjectSnapshotId;
  useLayoutEffect(() => {
    bindStudioCanvasProject({ id: currentProjectId, name: currentProjectName, snapshotId: currentProjectSnapshotId }, !isLoading);
    if (!isLoading && currentProjectId) finishCanvasAgentProjectOpen(currentProjectId);
  });
  const nodesForParkRef = useRef(nodes);
  nodesForParkRef.current = nodes;
  const beforeOpenRef = useRef(onBeforeOpen);
  beforeOpenRef.current = onBeforeOpen;
  const parkBeforeOpen = useCallback(() => {
    parkStudioCanvasGeneration(nodesForParkRef.current);
    beforeOpenRef.current?.();
  }, []);

  // 【优化】项目列表缓存：避免频繁重新加载
  const projectListCacheRef = useRef<{ list: ProjectMeta[]; timestamp: number } | null>(null);
  const PROJECT_LIST_CACHE_TTL = 5000; // 5 秒缓存

  const invalidateProjectListCache = useCallback(() => {
    projectListCacheRef.current = null;
  }, []);

  const refreshList = useCallback(async (options?: { force?: boolean }) => {
    try {
      const now = Date.now();
      // 检查缓存是否有效（删除/保存等写操作后须 force 或先 invalidate）
      if (
        !options?.force &&
        projectListCacheRef.current &&
        now - projectListCacheRef.current.timestamp < PROJECT_LIST_CACHE_TTL
      ) {
        const cached = projectListCacheRef.current.list;
        setProjects(cached);
        return cached;
      }

      const list = await listProjects();
      setProjects(list);
      projectsRef.current = list;
      // 【优化】缓存列表结果
      projectListCacheRef.current = { list, timestamp: now };
      return list;
    } catch (e) {
      console.error('[useProjectManager] listProjects failed:', e);
      // 保留上一份可用列表，避免 UI 在偶发失败时「突然消失」
      return projectsRef.current;
    }
  }, []);

  /** 进入画布即预拉项目列表，不依赖用户先点开项目管理侧边栏 */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { ensureCacheRootReadyForWrite, localCacheManager } = await import('./useCacheDirectory');
      const start = Date.now();
      while (!cancelled && Date.now() - start < 10_000) {
        await ensureCacheRootReadyForWrite();
        if (localCacheManager.isAvailable()) {
          await refreshList();
          return;
        }
        await new Promise((r) => setTimeout(r, 200));
      }
      if (!cancelled) {
        await refreshList();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshList]);

  const ensureProjectVisible = useCallback(
    async (projectId: string, maxAttempts = 3): Promise<void> => {
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const list = await refreshList({ force: attempt > 0 });
        if (list.some((p) => p.id === projectId)) return;
        await new Promise((r) => setTimeout(r, 150));
      }
    },
    [refreshList]
  );

  const saveProject = useCallback(
    async (name: string, id?: string, options?: SaveProjectOptions): Promise<string | null> => {
      if (!isProjectFilesystemAvailable()) {
        throw new Error(
          '请先在「本地存储管理」中启用资源缓存目录并授权文件夹。项目管理将保存到该目录下的「project management」文件夹中，不再使用浏览器 IndexedDB。'
        );
      }
      const silent = options?.silent === true;
      if (saveRunningRef.current) {
        if (silent) return null;
        throw new Error('项目正在保存，请等待当前保存完成');
      }
      const submission = saveSession.capture();
      if (!submission) {
        if (silent) return null;
        throw new Error('项目正在切换，请加载完成后再保存');
      }
      saveRunningRef.current = true;
      // 仅当显式传入 id 时覆盖现有项目；否则（例如「另存为」）总是创建新项目
      const projectId = id ?? generateProjectId();
      const projectName = name.trim() || '未命名项目';
      const saveMode = options?.saveMode ?? 'workflow+assets';
      const report = (percent: number, message: string) => {
        if (!silent && submission.isCurrent()) onProgress?.(percent, message);
      };
      if (!silent) setIsSaving(true);
      report(0, '正在准备...');
      try {
        const { snapshotId, nodeCount, stripped } = await persistProjectSnapshot({
          source: submission.source, projectId, projectName, saveMode, report,
        });
        // Recheck again when React evaluates the queued updates (open/clear may run first).
        guardProjectOpenWrite(setCurrentProjectId, submission.isCurrent)(projectId);
        guardProjectOpenWrite(setCurrentProjectName, submission.isCurrent)(projectName);
        guardProjectOpenWrite(setCurrentProjectSnapshotId, submission.isCurrent)(snapshotId);
        const receipt = submission.receipt(projectId, snapshotId);
        guardProjectOpenWrite(setSaveReceipt, submission.isCurrent)(receipt);
        try { options?.onPersisted?.(receipt); }
        catch (error) { console.warn('[useProjectManager] 保存回执通知失败（快照已落盘）:', error); }
        if (stripped && !silent && submission.isCurrent()) {
          try { onStripped?.(); }
          catch (error) { console.warn('[useProjectManager] 素材省略提示失败（快照已落盘）:', error); }
        }
        if (!id) {
          try {
            const { assignCanvasToExistingProject } = await import('../app/studioShell/studioProjectTreeStore');
            await assignCanvasToExistingProject(projectId);
          } catch (error) {
            console.warn('[useProjectManager] 新画布未能归入已有项目:', error);
          }
        }
        if (silent) {
          // 静默覆盖：更新列表时间；若是自动建草稿（新 id），插入列表项，避免 map 丢项
          const updatedAt = Date.now();
          setProjects((prev) => {
            const idx = prev.findIndex((p) => p.id === projectId);
            let next: typeof prev;
            if (idx >= 0) {
              next = prev.map((p) =>
                p.id === projectId ? { ...p, name: projectName, updatedAt, nodeCount } : p
              );
            } else {
              next = [
                { id: projectId, name: projectName, updatedAt, nodeCount },
                ...prev,
              ];
            }
            projectsRef.current = next;
            return next;
          });
        } else {
          invalidateProjectListCache();
          await ensureProjectVisible(projectId);
          report(100, '保存完成');
        }
        return projectId;
      } finally {
        saveRunningRef.current = false;
        if (!silent) {
          setIsSaving(false);
          if (submission.isCurrent()) onProgress?.(0, '');
        }
      }
    },
    [
      saveSession,
      onProgress,
      onStripped,
      ensureProjectVisible,
      invalidateProjectListCache,
    ]
  );

  const saveProjectIncremental = useCallback(
    async (delta: ProjectAutosaveDelta): Promise<ProjectIncrementalSaveResult> => {
      const projectId = currentProjectIdRef.current;
      const projectName = currentProjectNameRef.current;
      const baseSnapshotId = currentProjectSnapshotIdRef.current;
      if (!projectId || !projectName || !baseSnapshotId) return 'unsupported';
      if (!isProjectFilesystemAvailable()) return 'unsupported';
      if (saveRunningRef.current) return 'busy';
      const submission = saveSession.capture();
      if (!submission || !submission.isCurrent() || currentProjectIdRef.current !== projectId) return 'busy';

      saveRunningRef.current = true;
      try {
        if (!submission.isCurrent() || currentProjectIdRef.current !== projectId) return 'busy';
        const { info, updatedAt, nodeCount } = await persistProjectDelta({
          delta, projectId, projectName, baseSnapshotId,
        });
        setProjects((previous) => {
          const next = previous.map((item) =>
            item.id === projectId
              ? { ...item, name: projectName, updatedAt, nodeCount }
              : item,
          );
          projectsRef.current = next;
          return next;
        });
        projectListCacheRef.current = null;

        // Sidecar compaction is intentionally infrequent and happens only after
        // the incremental state is already durable.
        if (!submission.isCurrent()) return 'busy';
        return info.bytes > 1_500_000 || info.upsertCount > 256 ? 'compact' : 'saved';
      } finally {
        saveRunningRef.current = false;
      }
    }, [saveSession],
  );

  const { openProject, cancelOpen } = useProjectOpening({
    setNodes, setConnections, setView, setGroups, setCanvasTextBoxes, setCanvasDoodleStrokes,
    onProgress, viewportSize, getHistoryHint, onDetachGeneratingHistory, onBeforeOpen: parkBeforeOpen, projects,
    saveSession, setSaveReceipt, setIsLoading, setCurrentProjectId, setCurrentProjectName, setCurrentProjectSnapshotId,
  });
  const insertProject = useProjectInsert({
    nodes, setNodes, setConnections, setGroups, setIsLoading, onProgress, saveSession,
  });

  const deleteProject = useCallback(
    async (id: string): Promise<void> => {
      if (saveRunningRef.current) throw new Error('项目正在保存，请稍后重试');
      saveRunningRef.current = true;
      const finishDelete = beginCanvasAgentProjectOpen(id, false);
      try {
        await waitForCanvasAgentProjectWrite(id);
        await discardStudioCanvasBackground(id);
        await deleteProjectFromStore(id);
        if (currentProjectIdRef.current === id) {
          saveSession.replace();
          currentProjectIdRef.current = null;
          currentProjectNameRef.current = null;
          currentProjectSnapshotIdRef.current = null;
          setCurrentProjectId(null);
          setCurrentProjectName(null);
          setCurrentProjectSnapshotId(null);
          setSaveReceipt(null);
        }
        // 乐观更新 + 失效缓存，避免 5s TTL 内列表仍显示已删项
        setProjects((prev) => {
          const next = prev.filter((p) => p.id !== id);
          projectsRef.current = next;
          return next;
        });
        invalidateProjectListCache();
        await refreshList({ force: true });
      } finally {
        finishDelete();
        saveRunningRef.current = false;
      }
    },
    [saveSession, refreshList, invalidateProjectListCache]
  );

  const renameProjectById = useCallback(async (id: string, name: string): Promise<ProjectMeta> => {
    if (saveRunningRef.current) throw new Error('项目正在保存，请稍后重试');
    saveRunningRef.current = true;
    try {
      const meta = await updateProjectNameInStore(id, name);
      if (!meta) throw new Error('项目不可用，请检查本地存储目录');
      if (currentProjectIdRef.current === id) {
        currentProjectNameRef.current = meta.name;
        setCurrentProjectName(meta.name);
      }
      setProjects((previous) => {
        const next = previous.map((project) => project.id === id ? meta : project);
        projectsRef.current = next;
        return next;
      });
      invalidateProjectListCache();
      return meta;
    } finally {
      saveRunningRef.current = false;
    }
  }, [invalidateProjectListCache]);

  const clearCurrentProject = useCallback(() => {
    cancelOpen();
    saveSession.replace();
    setSaveReceipt(null);
    setIsLoading(false);
    setCurrentProjectId(null);
    setCurrentProjectName(null);
      setCurrentProjectSnapshotId(null);
    }, [cancelOpen, saveSession]);

  /**
   * 左上角改名：同步 currentProjectName + 列表卡片，并轻量落盘 meta（不重写 payload）。
   * 未绑定当前项目时仅忽略（画布标题仍由 App 的 projectName 状态持有）。
   */
  const renameProject = useCallback(
    async (name: string): Promise<void> => {
      const projectId = currentProjectIdRef.current ?? currentProjectId;
      if (!projectId) return;
      const projectName = name.trim() || '未命名项目';
      if (currentProjectNameRef.current === projectName && currentProjectName === projectName) {
        // 列表项可能已落后于标题，仍做一次乐观对齐
        setProjects((prev) => {
          const idx = prev.findIndex((p) => p.id === projectId);
          if (idx < 0 || prev[idx].name === projectName) return prev;
          const next = prev.map((p) =>
            p.id === projectId ? { ...p, name: projectName } : p
          );
          projectsRef.current = next;
          return next;
        });
        return;
      }

      currentProjectNameRef.current = projectName;
      setCurrentProjectName(projectName);
      const updatedAt = Date.now();
      setProjects((prev) => {
        const idx = prev.findIndex((p) => p.id === projectId);
        if (idx < 0) return prev;
        const next = prev.map((p) =>
          p.id === projectId ? { ...p, name: projectName, updatedAt } : p
        );
        projectsRef.current = next;
        return next;
      });
      invalidateProjectListCache();

      try {
        let waited = 0;
        while (saveRunningRef.current && waited < 5) {
          await new Promise((r) => setTimeout(r, 200));
          waited += 1;
        }
        const meta = await updateProjectNameInStore(projectId, projectName);
        if (meta) {
          if (currentProjectIdRef.current === projectId) {
            currentProjectNameRef.current = meta.name;
          }
          setProjects((prev) => {
            const idx = prev.findIndex((p) => p.id === projectId);
            if (idx < 0) return prev;
            const next = prev.map((p) => (p.id === projectId ? { ...p, ...meta } : p));
            projectsRef.current = next;
            projectListCacheRef.current = { list: next, timestamp: Date.now() };
            return next;
          });
        }
      } catch (e) {
        console.warn('[useProjectManager] renameProject 落盘失败:', e);
      }
    },
    [currentProjectId, currentProjectName, invalidateProjectListCache]
  );

  return {
    projects,
    currentProjectId,
    currentProjectName,
    currentProjectSnapshotId,
    saveReceipt,
    isSaving,
    isLoading,
    refreshList,
    saveProject,
    saveProjectIncremental,
    openProject,
    insertProject,
    deleteProject,
    clearCurrentProject,
    renameProject,
    renameProjectById,
  };
}
