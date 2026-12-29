import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { useEffect, useRef, useState } from 'react';
import type { HistoryItem } from '../../types';
import { PERFORMANCE_CONFIG } from '../../config';
import { isCanvasBackgroundWorkPaused } from '../../utils/canvasDragState';
import { ensureHistorySqliteMigrated, filterDeletedHistoryItems, persistHistoryToStorage } from '../../utils/historyPersistence';
import { createHistoryPersistenceController } from './historyPersistenceController';

export function useHistoryPersistence(history: HistoryItem[], historyRef: { current: HistoryItem[] }, hydratedRef: { current: boolean }) {
    const previous = useRef(history);
    const [controller] = useState(() => createHistoryPersistenceController({
        delay: PERFORMANCE_CONFIG.DEBOUNCE_DELAY.STORAGE_SAVE,
        interacting: isCanvasBackgroundWorkPaused,
        schedule: (callback, delay) => window.setTimeout(callback, delay),
        cancel: (timer) => window.clearTimeout(timer),
        migrate: ensureHistorySqliteMigrated,
        filter: filterDeletedHistoryItems,
        persist: persistHistoryToStorage,
        report: (error) => console.error('[History] 保存生成历史失败:', error),
    }));
    useEffect(() => {
        controller.activate();
        let flushed = false;
        const onExit = () => {
            if (flushed || !hydratedRef.current) return;
            flushed = true;
            void controller.flush(historyRef.current, true);
        };
        window.addEventListener('pagehide', onExit);
        window.addEventListener('beforeunload', onExit);
        return () => {
            window.removeEventListener('pagehide', onExit);
            window.removeEventListener('beforeunload', onExit);
            controller.dispose();
        };
    }, [controller, historyRef, hydratedRef]);
    useEffect(() => {
        if (!hydratedRef.current) return;
        controller.observe(previous.current, history, true);
        previous.current = history;
    }, [controller, history, hydratedRef]);
    useEffect(() => registerCacheDirectorySaver(() => controller.flush(historyRef.current, hydratedRef.current)), [controller, historyRef, hydratedRef]);
    return controller;
}
