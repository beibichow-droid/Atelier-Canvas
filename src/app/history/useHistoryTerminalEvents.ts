import { useEffect, useRef } from 'react';
import type { HistoryItem } from '../../types';
import { isHistoryItemStaleGenerating } from '../../utils/historyTaskLifecycle';

/** Preserve the existing post-commit compatibility event for stale generating recovery. */
export function useHistoryTerminalEvents(history: HistoryItem[]) {
    const previous = useRef(history);
    useEffect(() => {
        const old = previous.current; previous.current = history;
        if (old === history || !old.length || !history.length) return;
        const byId = new Map(old.map(item => [String(item.id), item]));
        const events = history.filter(item => {
            const before = byId.get(String(item.id));
            return before?.status === 'generating' && item.status === 'completed' && isHistoryItemStaleGenerating(before);
        });
        if (!events.length) return;
        const timer = window.setTimeout(() => {
            for (const item of events) window.dispatchEvent(new CustomEvent('genHistoryTaskTerminal', {
                detail: { taskId: item.id, status: 'completed', progress: 100 },
            }));
        }, 0);
        return () => window.clearTimeout(timer);
    }, [history]);
}
