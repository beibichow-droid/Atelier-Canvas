import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { isTeachingVisible, markTeachingRecords } from '../../utils/teachingMode';
import type { HistoryItem } from '../../types';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { getIsHistoryOpen } from '../../utils/historyPanelOpenStore';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { healStaleGeneratingHistoryList } from '../../utils/historyTaskLifecycle';
import { addDeletedHistoryIds, addDeletedHistoryUrls } from '../../utils/historyPersistence';
import { createHistoryWriteController } from './historyWriteController';
import { getStudioActiveCanvasId } from '../studioShell/studioShellStore';
import type { HistoryUpdater } from './historyWritePlan';
import { createHistoryRuntimeSyncQueue } from './historyRuntimeSyncQueue';
import { createHistoryDeletionController } from './historyDeletionController';
import { useHistoryPersistence } from './useHistoryPersistence';
import { useHistoryTerminalEvents } from './useHistoryTerminalEvents';

/** App-facing compatibility adapter; all writes (including storage loads) enter one command boundary. */
export function useHistoryState() {
    const [history, publish] = useState<HistoryItem[]>([]);
    // Latest accepted window, deliberately NOT reassigned during a delayed React render.
    const historyRef = useRef(history), historyHydratedRef = useRef(false);
    const persistence = useHistoryPersistence(history, historyRef, historyHydratedRef);
    const [runtime] = useState(() => createHistoryRuntimeSyncQueue({
        defer: callback => queueMicrotask(callback), sync: item => taskRuntimeStore.syncHistoryItem(item),
        report: error => console.warn('[History] 运行态同步失败:', error),
    }));
    const [deletions] = useState(() => createHistoryDeletionController({
        defer: callback => queueMicrotask(callback), schedule: (callback, delay) => window.setTimeout(callback, delay),
        cancel: timer => window.clearTimeout(timer), markIds: addDeletedHistoryIds, markUrls: addDeletedHistoryUrls,
        persistLatest: () => persistence.flush(historyRef.current, historyHydratedRef.current),
        report: error => console.warn('[History] 删除保存失败:', error),
    }));
    const [controller] = useState(() => createHistoryWriteController({
        current: historyRef, publish, open: getIsHistoryOpen,
        heal: healStaleGeneratingHistoryList, pack: packHistoryForClosedPanelMemory,
        sync: runtime.enqueue, deleted: deletions.enqueue,
        duplicate: id => { if (import.meta.env.DEV) console.warn(`[History] 重复的历史记录 ID: ${id}，已自动过滤`); },
    }));
    useLayoutEffect(() => {
        controller.activate(); runtime.activate(); deletions.activate();
        const onExit = () => { void deletions.flush(); };
        window.addEventListener('pagehide', onExit);
        window.addEventListener('beforeunload', onExit);
        return () => {
            window.removeEventListener('pagehide', onExit);
            window.removeEventListener('beforeunload', onExit);
            controller.dispose(); runtime.dispose(); deletions.dispose();
        };
    }, [controller, runtime, deletions]);
    useHistoryTerminalEvents(history);
    const setHistory = useCallback((updater: HistoryUpdater) => controller.write(previous => markHistoryProject(markTeachingRecords(typeof updater === 'function' ? updater(previous) : updater, previous), previous), 'update'), [controller]);
    const setHistoryFromStorage = useCallback((updater: HistoryUpdater) => controller.write(previous => (typeof updater === 'function' ? updater(previous) : updater).filter(isTeachingVisible), 'storage'), [controller]);
    return { history, historyRef, historyHydratedRef, setHistory, setHistoryFromStorage };
}

/** 新建的历史条目记下当前画布项目；已有条目不改归属。 */
function markHistoryProject(next: HistoryItem[], previous: HistoryItem[]): HistoryItem[] {
    const projectId = getStudioActiveCanvasId();
    if (!projectId) return next;
    const known = new Set(previous.map(item => item.id));
    return next.map(item => (item.projectId || known.has(item.id) ? item : { ...item, projectId }));
}
