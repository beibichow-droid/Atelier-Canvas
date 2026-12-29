import { useCallback, useLayoutEffect, useRef, startTransition, type Dispatch, type SetStateAction } from 'react';
import type { UseProjectManagerParams } from '../../hooks/useProjectManager';
import type { CanvasNode } from '../../types';
import type { ProjectMeta } from '../../utils/projectStore';
import type { ProjectSaveReceipt } from '../projectLifecycle/projectSaveSession';
import type { useProjectSaveSession } from '../projectLifecycle/useProjectSaveSession';
import { guardProjectOpenWrite } from '../projectLifecycle/projectOpenWriteGuard';
import { resolveViewStateForProjectOpen } from '../../config/canvas';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { clearAllNodeGeneratingVisuals, orphanCanvasGenerationForProjectOpen } from '../../utils/projectOpenGenerationReconcile';
import { captureStudioCanvasBackground, isStudioCanvasParked } from '../generation/canvasGenerationBackground';
import { beginCanvasProjectBoot } from '../../utils/canvasProjectBoot';
import { prepareProjectOpen } from './prepareProjectOpen';
import { completeProjectOpenMedia } from './completeProjectOpenMedia';
import { projectOpenPorts } from './projectOpenPorts';
import { beginCanvasAgentProjectOpen, waitForCanvasAgentProjectWrite } from '../canvasAgent/canvasAgentProjectActivity';
import { isInvalidStringLengthError } from './projectSnapshotPolicy';

export type ProjectOpeningEnvironment = {
  ports: typeof projectOpenPorts;
  ossMode: () => boolean;
  beginBoot: typeof beginCanvasProjectBoot;
  detach: (nodes: CanvasNode[], notify?: (ids: string[]) => void, projectId?: string) => void;
};
const defaultEnvironment: ProjectOpeningEnvironment = {
  ports: projectOpenPorts, ossMode: isGlobalOssUploadEnabled, beginBoot: beginCanvasProjectBoot,
  detach(nodes, notify, projectId) {
    clearAllNodeGeneratingVisuals();
    const ids = nodes.map(node => node.id).filter((id) => id && !isStudioCanvasParked(id, projectId));
    orphanCanvasGenerationForProjectOpen(ids); notify?.(ids);
  },
};
type Params = Pick<UseProjectManagerParams, 'setNodes' | 'setConnections' | 'setView' | 'setGroups' |
  'setCanvasTextBoxes' | 'setCanvasDoodleStrokes' | 'onProgress' | 'viewportSize' | 'getHistoryHint' | 'onDetachGeneratingHistory' | 'onBeforeOpen'> & {
  projects: ProjectMeta[];
  saveSession: ReturnType<typeof useProjectSaveSession>;
  setSaveReceipt: Dispatch<SetStateAction<ProjectSaveReceipt | null>>;
  setIsLoading: Dispatch<SetStateAction<boolean>>;
  setCurrentProjectId: Dispatch<SetStateAction<string | null>>;
  setCurrentProjectName: Dispatch<SetStateAction<string | null>>;
  setCurrentProjectSnapshotId: Dispatch<SetStateAction<string | null>>;
};

/** Opening lifecycle only; resource preparation/completion and save ownership are separate services. */
export function useProjectOpening({ setNodes, setConnections, setView, setGroups, setCanvasTextBoxes,
  setCanvasDoodleStrokes, onProgress, viewportSize, getHistoryHint, onDetachGeneratingHistory, onBeforeOpen,
  projects, saveSession, setSaveReceipt, setIsLoading, setCurrentProjectId, setCurrentProjectName, setCurrentProjectSnapshotId,
}: Params, environment: ProjectOpeningEnvironment = defaultEnvironment) {
  const openProjectRequestRef = useRef(0);
  const mountedRef = useRef(false);
  const finishOpenRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; openProjectRequestRef.current += 1; finishOpenRef.current?.(); };
  }, []);

  const projectsRef = useRef(projects);
  projectsRef.current = projects;

  const openProject = useCallback(
    async (id: string, name?: string): Promise<boolean> => {
      if (!mountedRef.current) return false;
      // Invalidate old opens before callbacks: even a throwing pre-open hook must not revive an older request.
      const requestId = ++openProjectRequestRef.current;
      finishOpenRef.current?.();
      const finishOpen = beginCanvasAgentProjectOpen(id);
      finishOpenRef.current = finishOpen;
      let openedProject = false;
      const isCurrent = () => mountedRef.current && openProjectRequestRef.current === requestId;
      saveSession.replace(false);
      setSaveReceipt(null);
      const reportProgress = (percent: number, message: string) => {
        if (isCurrent()) onProgress?.(percent, message);
      };
      const localCacheOpen = !environment.ossMode();
      const request = { id, localCacheOpen, isCurrent, progress: reportProgress, history: () => getHistoryHint?.() ?? [] };
      try {
        onBeforeOpen?.();
        if (!isCurrent()) return false;
        setIsLoading(true);
        reportProgress(0, '正在加载...');
        await waitForCanvasAgentProjectWrite(id);
        if (!isCurrent()) return false;
        const overlayBackground = captureStudioCanvasBackground(id);
        const opened = await prepareProjectOpen(request, environment.ports);
        if (!opened || !isCurrent()) return false;
        const { payload } = opened;
        const openedNodes = overlayBackground(opened.nodes);
        environment.detach(openedNodes, onDetachGeneratingHistory, id);
        if (!isCurrent()) return false;
        const source = {
          nodes: openedNodes, connections: payload.connections || [], groups: payload.groups || [],
          view: resolveViewStateForProjectOpen(payload.view, openedNodes, viewportSize),
          canvasTextBoxes: Array.isArray(payload.canvasTextBoxes) ? payload.canvasTextBoxes : [],
          canvasDoodleStrokes: Array.isArray(payload.canvasDoodleStrokes) ? payload.canvasDoodleStrokes : [],
        };
        const apply = () => {
          guardProjectOpenWrite(setNodes, isCurrent)(source.nodes);
          guardProjectOpenWrite(setConnections, isCurrent)(source.connections);
          guardProjectOpenWrite(setView, isCurrent)(source.view);
          guardProjectOpenWrite(setGroups, isCurrent)(source.groups);
          if (setCanvasTextBoxes) guardProjectOpenWrite(setCanvasTextBoxes, isCurrent)(source.canvasTextBoxes);
          if (setCanvasDoodleStrokes) guardProjectOpenWrite(setCanvasDoodleStrokes, isCurrent)(source.canvasDoodleStrokes);
          // Identity must commit with the document. A deferred apply left the old
          // canvas bound to the new id and autosave wrote it into the target project.
          guardProjectOpenWrite(setCurrentProjectId, isCurrent)(id);
          guardProjectOpenWrite(setCurrentProjectName, isCurrent)(
            name || projectsRef.current.find(project => project.id === id)?.name || null,
          );
          guardProjectOpenWrite(setCurrentProjectSnapshotId, isCurrent)(payload.__snapshotId || null);
          guardProjectOpenWrite(setSaveReceipt, isCurrent)({ projectId: id, snapshotId: payload.__snapshotId || null, source, isCurrent });
        };
        apply();
        openedProject = true;
        environment.beginBoot(openedNodes.length, { ossMode: !localCacheOpen });
        reportProgress(100, '加载完成');
        void completeProjectOpenMedia(request, openedNodes === opened.nodes ? opened : { ...opened, nodes: openedNodes }, setNodes, startTransition, environment.ports);
        return true;
      } catch (error) {
        if (!isCurrent()) return false;
        if (isInvalidStringLengthError(error)) {
          throw new Error('项目数据过大，无法加载。请尝试用较少的画布素材重新保存后再打开。');
        }
        throw error;
      } finally {
        if (!openedProject) finishOpen();
        if (isCurrent()) { saveSession.setReady(true); setIsLoading(false); reportProgress(0, ''); }
      }
    },
    [setNodes, setConnections, setView, setGroups, setCanvasTextBoxes, setCanvasDoodleStrokes,
      onProgress, viewportSize, getHistoryHint, onDetachGeneratingHistory, onBeforeOpen, saveSession, environment],
  );

  const cancelOpen = useCallback(() => { openProjectRequestRef.current += 1; finishOpenRef.current?.(); }, []);
  return { openProject, cancelOpen };
}
