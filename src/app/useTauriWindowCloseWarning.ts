/**
 * Tauri 窗口关闭警告 Hook
 *
 * 画布有节点且相对上次保存基线有实质更改时弹确认对话框。
 * 退出前会 flush 项目管理自动保存 / 紧急保存，避免 debounce 窗口内丢改。
 */

import { useEffect, useRef } from 'react';
import type { CanvasDoodleStroke, CanvasTextBox } from './canvasDoodle';
import type { CanvasNode, Connection, NodeGroup } from '../types';
import { computeProjectAutosaveSignature } from '../hooks/useProjectManagerAutosave';
import { canSyncNativeWindowTheme } from './windowTheme';

export interface UseTauriWindowCloseWarningParams {
  nodesRef: React.MutableRefObject<CanvasNode[]>;
  connectionsRef: React.MutableRefObject<Connection[]>;
  groupsRef: React.MutableRefObject<NodeGroup[]>;
  canvasTextBoxesRef: React.MutableRefObject<CanvasTextBox[]>;
  canvasDoodleStrokesRef: React.MutableRefObject<CanvasDoodleStroke[]>;
  savedProjectSignatureRef: React.MutableRefObject<string>;
  /** Incremental autosave dirtiness check; avoids full JSON signatures on every save. */
  hasPendingProjectChanges?: () => boolean;
  hasSavedProjectRef: React.MutableRefObject<string | null>;
  /** 取消 debounce 并立刻写入当前项目；返回是否成功或已干净 */
  flushProjectAutosave?: () => Promise<boolean>;
}

const FLUSH_TIMEOUT_MS = 8000;

type DesktopWindow = { destroy: () => Promise<void> };

async function quitDesktopApp(currentWindow: DesktopWindow) {
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('quit_app');
  } catch (error) {
    console.error('Failed to exit Tauri process, falling back to window destroy:', error);
    await currentWindow.destroy();
  }
}

type CanvasCloseHandler = (currentWindow: DesktopWindow) => Promise<void>;

/** 画布挂载后接管关闭：未保存时确认，并在退出前 flush。首页没有画布时为 null。 */
let canvasCloseHandler: CanvasCloseHandler | null = null;

function registerCanvasCloseHandler(handler: CanvasCloseHandler): () => void {
  canvasCloseHandler = handler;
  return () => {
    if (canvasCloseHandler === handler) canvasCloseHandler = null;
  };
}

/**
 * Windows 标题栏叉叉 / Alt+F4 / 任务栏关闭隐藏到托盘；托盘退出仍先保存。
 * 必须挂在 StudioRoot：打包后默认停在首页，画布 App 尚未挂载，关闭逻辑不能只放在画布里。
 */
export function useDesktopAppClose(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || !canSyncNativeWindowTheme(window)) return;

    const unlisteners: Array<() => void> = [];
    let disposed = false;
    let closing = false;

    const setup = async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const currentWindow = getCurrentWindow();
        const { invoke } = await import('@tauri-apps/api/core');
        const close = async () => {
          if (closing) return;
          closing = true;
          try {
            const handler = canvasCloseHandler;
            if (handler) await handler(currentWindow);
            else await quitDesktopApp(currentWindow);
          } finally {
            closing = false;
          }
        };
        const listen = async (event: string, handler: () => Promise<void>) => {
          const stop = await currentWindow.listen(event, handler);
          if (disposed) stop();
          else unlisteners.push(stop);
        };
        await listen('atelier-tray-quit', close);
        await listen('tauri://close-requested', async () => {
          const hidden = await invoke<boolean>('hide_to_system_tray').catch(() => false);
          if (!hidden) await close();
        });
      } catch (error) {
        console.error('Setup desktop close failed:', error);
      }
    };

    void setup();
    return () => {
      disposed = true;
      unlisteners.forEach(stop => stop());
    };
  }, []);
}

export function useTauriWindowCloseWarning({
  nodesRef,
  connectionsRef,
  groupsRef,
  canvasTextBoxesRef,
  canvasDoodleStrokesRef,
  savedProjectSignatureRef,
  hasPendingProjectChanges,
  hasSavedProjectRef,
  flushProjectAutosave,
}: UseTauriWindowCloseWarningParams): void {
  const isDialogShowingRef = useRef(false);
  const flushRef = useRef(flushProjectAutosave);
  flushRef.current = flushProjectAutosave;
  const pendingChangesRef = useRef(hasPendingProjectChanges);
  pendingChangesRef.current = hasPendingProjectChanges;

  /** 退出前冲刷：优先项目管理 flush，否则走紧急保存（可新建项目） */
  const flushBeforeQuit = async () => {
    try {
      const flush = flushRef.current;
      if (flush) {
        await Promise.race([
          flush(),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), FLUSH_TIMEOUT_MS)),
        ]);
      }
      const emergency = (window as unknown as { __qdmEmergencySave?: (r?: string) => Promise<string | null> })
        .__qdmEmergencySave;
      // 未绑定项目且画布有内容时，flush 无效，用紧急保存兜底建项
      if (
        typeof emergency === 'function' &&
        nodesRef.current.length > 0 &&
        !hasSavedProjectRef.current
      ) {
        await Promise.race([
          emergency('window-close'),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), FLUSH_TIMEOUT_MS)),
        ]);
      }
    } catch (e) {
      console.warn('[useTauriWindowCloseWarning] flush before quit failed:', e);
    }
  };

  const handleCloseRef = useRef<CanvasCloseHandler>(async () => {});
  handleCloseRef.current = async (currentWindow) => {
    if (isDialogShowingRef.current) return;

    const currentNodes = nodesRef.current;
    const isProjectDirty = pendingChangesRef.current
      ? pendingChangesRef.current()
      : computeProjectAutosaveSignature({
          nodes: currentNodes,
          connections: connectionsRef.current,
          groups: groupsRef.current,
          canvasTextBoxes: canvasTextBoxesRef.current,
          canvasDoodleStrokes: canvasDoodleStrokesRef.current,
        }) !== savedProjectSignatureRef.current;
    const hasSavedProject = !!hasSavedProjectRef.current;
    const shouldWarn = currentNodes.length > 0 && isProjectDirty;

    if (shouldWarn) {
      try {
        isDialogShowingRef.current = true;
        const { ask } = await import('@tauri-apps/plugin-dialog');
        const hint = hasSavedProject
          ? '你有未保存的更改，关闭前将尝试自动写入项目管理。'
          : '你还没有保存过工作流！关闭前将尝试紧急保存到项目管理。';
        const message = `画布上有 ${currentNodes.length} 个节点，确定要关闭吗？\n\n${hint}`;
        const confirmed = await ask(message, {
          title: '确认关闭',
          kind: 'warning',
          okLabel: '关闭',
          cancelLabel: '取消',
        });

        if (confirmed) {
          await flushBeforeQuit();
          await quitDesktopApp(currentWindow);
        } else {
          isDialogShowingRef.current = false;
        }
      } catch (error) {
        console.error('Dialog error:', error);
        isDialogShowingRef.current = false;
        await flushBeforeQuit();
        await quitDesktopApp(currentWindow);
      }
      return;
    }

    // 即使签名干净，也冲掉可能仍挂起的 debounce 定时器
    await flushBeforeQuit();
    await quitDesktopApp(currentWindow);
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !canSyncNativeWindowTheme(window)) return;
    return registerCanvasCloseHandler((currentWindow) => handleCloseRef.current(currentWindow));
  }, []);
}
