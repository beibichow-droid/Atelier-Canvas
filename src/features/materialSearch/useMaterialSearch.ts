import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HistoryItem } from '../../types';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { cancelInstall, installProgress, prepareSearch, entryFor, indexItem, pendingEntries, pruneSearch, querySearch, releaseSearch, searchStatus, visualItems, type InstallProgress, type SearchHit, type SearchMode, type SearchStatus } from './materialSearch';

export function useMaterialSearch(items: HistoryItem[], mode: SearchMode, query: string, open: boolean) {
    const [enabled, setEnabled] = useState(false);
    const [status, setStatus] = useState<SearchStatus | null>(null);
    const [hits, setHits] = useState<SearchHit[]>([]);
    const [searching, setSearching] = useState(false);
    const [building, setBuilding] = useState(false);
    const [stopping, setStopping] = useState(false);
    const [progress, setProgress] = useState({ done: 0, total: 0, failed: 0 });
    const [error, setError] = useState('');
    const [queryError, setQueryError] = useState('');
    const [preparing, setPreparing] = useState(false);
    const [download, setDownload] = useState<InstallProgress | null>(null);
    const [, cacheChanged] = useState(0);
    const preparation = useRef(0);
    const run = useRef(0);
    const buildingRef = useRef(false);
    const autoAttempt = useRef('');
    const paused = useRef(false);
    const refreshResults = useRef<(() => void) | null>(null);
    const available = isTauriEnvironment();
    const scope = `${mode}|${localCacheManager.getDirectoryPathTauri() || ''}`;
    const currentScope = useRef(scope);
    const statusScope = useRef('');
    currentScope.current = scope;
    const candidates = useMemo(() => (enabled ? visualItems(items) : []), [enabled, items]);
    const entries = useMemo(() => (enabled ? candidates.map(entryFor) : []), [enabled, candidates]);
    const entriesKey = useMemo(() => (enabled ? JSON.stringify(entries) : ''), [enabled, entries]);
    const currentEntries = useRef(entries);
    currentEntries.current = entries;
    const missing = useMemo(() => (enabled ? pendingEntries(candidates, status?.entries || []).length : 0), [enabled, candidates, status]);
    const indexedCount = candidates.length - missing;
    const canQuery = !!status?.ready && statusScope.current === scope && indexedCount > 0;
    const refresh = useCallback(async () => {
        const value = await searchStatus(mode);
        if (currentScope.current === scope) { statusScope.current = scope; setStatus(value); }
        return value;
    }, [mode, scope]);

    useEffect(() => {
        const changed = () => cacheChanged(value => value + 1);
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
    }, []);

    const prepare = useCallback(async () => {
        const token = ++preparation.current;
        setPreparing(true); setDownload(null); setError('');
        const timer = window.setInterval(() => {
            void installProgress().then(value => { if (preparation.current === token) setDownload(value); }).catch(() => {});
        }, 500);
        try {
            await prepareSearch();
            if (preparation.current === token) await refresh();
        } catch (reason) {
            if (preparation.current === token) setError(String(reason));
        } finally {
            window.clearInterval(timer);
            if (preparation.current === token) setPreparing(false);
        }
    }, [refresh]);

    useEffect(() => {
        let active = true;
        autoAttempt.current = ''; paused.current = false;
        statusScope.current = '';
        setStatus(null); setHits([]); setError(''); setQueryError(''); setPreparing(false); setDownload(null);
        if (enabled && open && available) {
            void searchStatus(mode).then(value => {
                if (active) { statusScope.current = scope; setStatus(value); if (!value.ready) void prepare(); }
            })
                .catch(reason => { if (active) setError(String(reason)); });
        }
        return () => {
            active = false; run.current++; preparation.current++;
            if (available) void releaseSearch().catch(() => {});
        };
    }, [enabled, open, available, scope, mode, prepare]);

    useEffect(() => {
        let active = true;
        let timer: number | undefined;
        let inFlight = false;
        let dirty = false;
        setQueryError('');
        if (!enabled || !open || !query.trim() || !canQuery) {
            setHits([]); setSearching(false);
            return;
        }
        // Keep the displayed batch until its replacement is ready. Index updates join a
        // single trailing refresh instead of cancelling an in-flight search on every batch.
        const schedule = (delay: number) => {
            dirty = true;
            if (inFlight || timer !== undefined) return;
            timer = window.setTimeout(() => void search(), delay);
        };
        const search = async () => {
            timer = undefined; inFlight = true; dirty = false;
            setSearching(true);
            try {
                const value = await querySearch(mode, query, currentEntries.current);
                if (active) {
                    setQueryError('');
                    setHits(previous => previous.length === value.length && previous.every((hit, i) => hit.id === value[i].id && hit.score === value[i].score) ? previous : value);
                }
            } catch (reason) {
                if (active) setQueryError(String(reason));
            } finally {
                inFlight = false;
                if (active) {
                    setSearching(false);
                    if (dirty) schedule(1500);
                }
            }
        };
        setSearching(true);
        refreshResults.current = () => schedule(1500);
        schedule(300);
        return () => {
            active = false; window.clearTimeout(timer); refreshResults.current = null;
        };
    }, [enabled, open, query, scope, mode, entriesKey, canQuery]);

    useEffect(() => { refreshResults.current?.(); }, [indexedCount]);

    const build = useCallback(async () => {
        if (buildingRef.current) return;
        const token = ++run.current;
        paused.current = false;
        buildingRef.current = true; setBuilding(true); setError('');
        let done = 0; let failed = 0; let consecutiveFailures = 0;
        try {
            const current = await searchStatus(mode);
            if (run.current !== token) return;
            if (!current.ready) throw new Error('画面搜索模型尚未准备完成');
            const pending = pendingEntries(candidates, current.entries);
            setProgress({ done: 0, total: pending.length, failed: 0 });
            await pruneSearch(mode, entries);
            for (const item of pending) {
                if (run.current !== token) break;
                try { await indexItem(mode, item); consecutiveFailures = 0; }
                catch (reason) {
                    failed++; consecutiveFailures++;
                    if (run.current === token) setError(String(reason));
                }
                done++;
                if (run.current === token) setProgress({ done, total: pending.length, failed });
                // Repeated model/network failures must not churn through the entire library.
                if (consecutiveFailures >= 3) { paused.current = true; break; }
                // Publish partial results while the remainder of the library is indexed.
                if (run.current === token && (done === 1 || done % 5 === 0)) await refresh();
                await new Promise(resolve => window.setTimeout(resolve, 30));
            }
            if (currentScope.current === scope) await refresh();
        } catch (reason) {
            if (run.current === token) setError(String(reason));
        } finally {
            buildingRef.current = false; setBuilding(false); setStopping(false);
            // Cancelled indexing may have completed a download after the page cleanup released its old worker.
            if (run.current !== token) void releaseSearch().catch(() => {});
        }
    }, [mode, candidates, entries, refresh, scope]);

    useEffect(() => {
        if (!enabled || !open || !status?.ready || statusScope.current !== scope || preparing || building || !missing || paused.current) return;
        const attempt = `${scope}|${entriesKey}`;
        if (autoAttempt.current === attempt) return;
        autoAttempt.current = attempt;
        if (missing) void build();
    }, [enabled, open, status, preparing, building, candidates.length, scope, entriesKey, missing, build]);

    const pauseDownload = useCallback(async () => {
        try { await cancelInstall(); } catch (reason) { setError(String(reason)); }
    }, []);

    const pause = useCallback(() => {
        paused.current = true;
        run.current++;
        setStopping(true);
    }, []);

    return { enabled, setEnabled, available, status, hits, searching, building, stopping, progress, error: error || queryError, missing, total: candidates.length,
        active: enabled && !!query.trim(), waiting: !status || searching || preparing || building,
        build, pause, preparing, download, prepare, pauseDownload };
}
