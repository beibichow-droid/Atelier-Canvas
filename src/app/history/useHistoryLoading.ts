import { startTransition, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, HistoryItem } from '../../types';
import { currentHistoryStorageMode } from '../../utils/historySqlite';
import { getIsHistoryOpen, subscribeIsHistoryOpen } from '../../utils/historyPanelOpenStore';
import { demoteHistoryEphemeralBlobUrls, packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { isCanvasBackgroundWorkPaused, awaitCanvasViewportGestureIdle } from '../../utils/canvasDragState';
import { yieldToMain } from '../../utils/yieldToMain';
import { filterDeletedHistoryItems } from '../../utils/historyPersistence';
import { createHistoryLoadController } from './historyLoadController';
import { readHistoryColdPage, readHistoryLoadPage } from './historyLoadStorage';
import { healLoadedHistoryPage } from './healLoadedHistoryPage';

export function useHistoryLoading(bindings: {
    readNodes(): CanvasNode[];
    historyRef: { current: HistoryItem[] };
    hydratedRef: { current: boolean };
    setHistoryFromStorage: Dispatch<SetStateAction<HistoryItem[]>>;
}) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const [hasMore, setHasMore] = useState(false);
    const pendingRepair = useRef<(() => boolean) | null>(null);
    const [controller] = useState(() => createHistoryLoadController({
        mode: currentHistoryStorageMode, open: getIsHistoryOpen, hydrated: bindings.hydratedRef,
        read: () => latest.current.historyRef.current,
        cold: readHistoryColdPage, page: readHistoryLoadPage,
        pack: items => packHistoryForClosedPanelMemory(demoteHistoryEphemeralBlobUrls(items)),
        heal: (items, current) => {
            const healed = healLoadedHistoryPage(items, latest.current.readNodes());
            if (healed.ossChanged) pendingRepair.current = current;
            if (healed.promptRepairs.length) void import('../../utils/historyPromptSidecar').then(m => {
                if (current()) return m.upsertHistoryPromptsToSidecar(healed.promptRepairs);
            }).catch(() => {});
            return healed.items;
        },
        commit: (update, current) => {
            if (!current()) return;
            startTransition(() => latest.current.setHistoryFromStorage(previous => {
                if (!current()) return previous;
                const next = update(previous);
                return next === previous ? previous : filterDeletedHistoryItems(next);
            }));
        },
        // Queue only an intent during updater evaluation; save the actual committed window in an effect.
        repaired: (_items, current) => { pendingRepair.current = current; },
        hasMore: setHasMore, yieldMain: yieldToMain,
        idle: async () => { if (isCanvasBackgroundWorkPaused()) await awaitCanvasViewportGestureIdle(); },
        error: error => console.warn('[History] 历史加载失败:', error),
    }));
    useEffect(() => {
        const current = pendingRepair.current; pendingRepair.current = null;
        if (!current?.()) return;
        const committed = bindings.historyRef.current;
        void import('../../utils/historyPersistence').then(m => {
            if (current()) return m.persistHistoryToStorage(committed, { force: true });
        }).catch(error => console.warn('[History] MJ 四槽修复保存失败:', error));
    });
    useEffect(() => {
        const timer = window.setTimeout(() => { void controller.start(); }, 100);
        const unsubscribe = subscribeIsHistoryOpen(() => controller.openChanged());
        const modeChanged = () => { void controller.modeChanged(); };
        const event = 'atelier-media-hosting-oss-config-changed';
        window.addEventListener(event, modeChanged);
        return () => {
            window.clearTimeout(timer); controller.dispose(); unsubscribe();
            window.removeEventListener(event, modeChanged);
        };
    }, [controller]);
    return { historyHasMore: hasMore, handleLoadMoreHistory: controller.loadMore };
}
