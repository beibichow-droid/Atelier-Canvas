import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, BookOpen, Check, ChevronLeft, ChevronRight, Copy, ExternalLink, Heart, LayoutGrid, Loader2, Maximize2, Minimize2, PanelLeft, Plus, RefreshCw, Save, Search, Settings2, Sparkles, Trash2, Video, X } from 'lucide-react';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import { useHorizontalWheelScroll } from '../../hooks/useHorizontalWheelScroll';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { goStudioCanvas } from '../../app/studioShell/studioShellStore';
import { openStudioGenerationPrompt } from '../../app/studioShell/studioGenerationPromptTransfer';
import type { ScriptCanvasSender } from '../scriptWriter/scriptWriterTransfer';
import { PosePreview } from './PosePreview';
import { PoseImage } from './PoseImage';
import { costumeReferenceOutput } from './costumeSource';
import { roleReferenceOutput, ROLE_SOURCE_ID } from './roleSource';
import { poseReferenceOutput } from './poseSource';
import { DEFAULT_SOURCES, emptyLibrary, filterInspirationCases, githubRepo, inspirationCanvasOutput, isListedInspirationCase, sourceUrl, type InspirationCase, type InspirationLibrary, type InspirationSource } from './inspirationLibrary';
import { resolveLeaderPrompt } from './leaderSource';
import { inspirationStorage, syncInspirationSource } from './inspirationStorage';
import { InspirationPreview } from './InspirationPreview';
import { InspirationSelect } from './InspirationSelect';
import { openProviderWebsite } from '../apiAccess/openProviderWebsite';
import { isInspirationCaseAllowed } from './inspirationSafety';
import { addSavedSkill, getSavedSkills, updateSavedSkill } from '../../config/savedSkills';
import { findSimilarSkill } from '../../utils/skillCreator';
import { clearInspirationMediaFailures, inspirationImageUrl } from './inspirationMedia';
import { flushInspirationPlace, inspirationPageForAnchor, readInspirationPlace, rememberInspirationPlace } from './inspirationBrowseSession';
import { INSPIRATION_PAGE_MAX, INSPIRATION_PAGE_SIZE, inspirationPageFit } from './inspirationLayout';
import './inspiration.css';

const GENERIC_INSPIRATION_TAGS = new Set(['所有提示词', '精选提示词']);

const InspirationCard = memo(function InspirationCard({ item, source, saved, onOpen, onFavorite, onUnavailable }: {
    item: InspirationCase; source: InspirationSource; saved: boolean; onOpen: (item: InspirationCase) => void; onFavorite: (id: string) => void; onUnavailable: (id: string) => void;
}) {
    const title = item.title || item.description || source.name;
    const displayTag = item.tags.find(value => value && !GENERIC_INSPIRATION_TAGS.has(value)) || '';
    const subtitle = [item.author || source.name, displayTag].filter(Boolean).join(' · ');
    return <article className={`inspiration-card${item.poseViews || item.referenceImage ? ' is-pose' : ''}${saved ? ' is-saved' : ''}`}>
        <button className="inspiration-card-open" onClick={() => onOpen(item)} aria-label={`查看案例：${title}`}>
            <div className="inspiration-card-cover">
                <InspirationPreview item={item} source={source} onUnavailable={onUnavailable} />
            </div>
            <div className="inspiration-card-copy">
                <h2 title={title}>{title}</h2>
                {subtitle && <p className="inspiration-card-sub" title={subtitle}>{subtitle}</p>}
            </div>
        </button>
        <footer><button aria-label={saved ? '取消收藏' : '收藏案例'} title={saved ? '取消收藏' : '收藏'} aria-pressed={saved} onClick={() => onFavorite(item.id)}><Heart size={14} fill={saved ? 'currentColor' : 'none'} /></button></footer>
    </article>;
});

function Dialog({ title, onClose, children, wide = false, className = '', heading, onEscape = onClose }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; className?: string; heading?: ReactNode; onEscape?: () => void }) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => { ref.current?.showModal(); return () => ref.current?.close(); }, []);
    return <dialog ref={ref} className={`inspiration-dialog${wide ? ' is-wide' : ''} ${className}`} aria-label={title} onCancel={event => { event.preventDefault(); onEscape(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
        <header><strong>{heading || title}</strong><button type="button" aria-label="关闭" onClick={onClose}><X size={19} /></button></header>{children}
    </dialog>;
}

export default function InspirationPage({ active, onSendToCanvas }: { active: boolean; onSendToCanvas: ScriptCanvasSender }) {
    const [library, setLibrary] = useState<InspirationLibrary>(emptyLibrary);
    const current = useRef(library);
    const storage = useRef<ReturnType<typeof inspirationStorage> | null>(null);
    const writes = useRef(Promise.resolve());
    const generation = useRef(0);
    const syncLock = useRef(false);
    const abort = useRef<AbortController | null>(null);
    const [ready, setReady] = useState(false);
    const [loadError, setLoadError] = useState('');
    const [revision, setRevision] = useState(0);
    const [busy, setBusy] = useState('');
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [notice, setNotice] = useState('');
    const place = useRef(readInspirationPlace());
    const scrollMode = useRef<'top' | 'keep'>('keep');
    const activeRef = useRef(active);
    const showPageRef = useRef<(pageIndex: number) => void>(() => {});
    activeRef.current = active;
    const [model, setModel] = useState(place.current.model);
    const [source, setSource] = useState(place.current.source);
    const [tag, setTag] = useState(place.current.tag);
    const [query, setQuery] = useState(place.current.query);
    const search = useDeferredValue(query);
    const [favorites, setFavorites] = useState(place.current.favorites);
    const [page, setPage] = useState(() => inspirationPageForAnchor(place.current.anchor, INSPIRATION_PAGE_SIZE, Number.MAX_SAFE_INTEGER));
    const [pageSize, setPageSize] = useState(INSPIRATION_PAGE_SIZE);
    const [gridRows, setGridRows] = useState(0);
    const [unavailable, setUnavailable] = useState<Set<string>>(() => new Set());
    const [detail, setDetail] = useState<InspirationCase | null>(null);
    const [poseIndex, setPoseIndex] = useState(0);
    const [promptExpanded, setPromptExpanded] = useState(false);
    const [copied, setCopied] = useState(false);
    const copyTimer = useRef(0);
    const promptExpand = useRef<HTMLButtonElement>(null);
    const [managing, setManaging] = useState(false);
    const [editing, setEditing] = useState<InspirationSource | null>(null);
    const [adding, setAdding] = useState(false);
    const [sending, setSending] = useState(false);
    const [savingSkill, setSavingSkill] = useState(false);
    const [sidebarOpen, setSidebarOpen] = useState(true);
    const grid = useRef<HTMLDivElement>(null);
    const wheelGesture = useRef({ last: 0, total: 0, locked: false });
    const browseRef = useRef({ model, source, tag, query, favorites });
    browseRef.current = { model, source, tag, query, favorites };

    useEffect(() => {
        const onDirectory = () => setRevision(value => value + 1);
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, onDirectory);
        return () => window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, onDirectory);
    }, []);
    useEffect(() => {
        const epoch = ++generation.current;
        clearInspirationMediaFailures();
        abort.current?.abort(); syncLock.current = false; setBusy(''); setReady(false); setLoadError(''); setDetail(null); setErrors({}); setUnavailable(new Set());
        const nextStorage = inspirationStorage(); storage.current = nextStorage;
        void nextStorage.load().then(data => {
            if (epoch !== generation.current) return;
            current.current = data; setLibrary(data); setReady(true);
        }).catch(error => { if (epoch === generation.current) setLoadError(String(error.message || error)); });
        return () => { generation.current++; abort.current?.abort(); };
    }, [revision]);
    useEffect(() => { if (!active) { setDetail(null); setManaging(false); } }, [active]);
    useEffect(() => {
        if (active) return;
        place.current = { ...place.current, ...browseRef.current };
        rememberInspirationPlace(place.current);
        flushInspirationPlace();
    }, [active]);
    const filtersReady = useRef(false);
    useEffect(() => {
        if (!filtersReady.current) { filtersReady.current = true; return; }
        scrollMode.current = 'top';
        place.current = { ...place.current, anchor: 0, scrollTop: 0, model, source, tag, query: search, favorites };
        rememberInspirationPlace(place.current);
        flushInspirationPlace();
        setPage(0);
    }, [model, source, tag, search, favorites]);

    const commit = useCallback((update: (previous: InspirationLibrary) => InspirationLibrary) => {
        const next = update(current.current); current.current = next; setLibrary(next);
        const target = storage.current;
        const epoch = generation.current;
        const saved = writes.current.catch(() => {}).then(() => target?.save(next));
        writes.current = saved.then(() => {}, () => {});
        void saved.catch(() => { if (epoch === generation.current) setNotice('本地保存失败，当前内容仍可浏览，请检查缓存目录或磁盘空间后重试。'); });
        return saved;
    }, []);
    const sync = async (sources: InspirationSource[]) => {
        if (syncLock.current || !ready) return;
        syncLock.current = true;
        const epoch = generation.current;
        const controller = new AbortController(); abort.current = controller;
        let completed = 0, failed = 0;
        try {
            for (const entry of sources) {
                if (epoch !== generation.current || controller.signal.aborted) break;
                setBusy(entry.id); setErrors(previous => { const next = { ...previous }; delete next[entry.id]; return next; });
                try {
                    const snapshot = await syncInspirationSource(entry, AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]), current.current.snapshots[entry.id]);
                    if (epoch !== generation.current || controller.signal.aborted) break;
                    clearInspirationMediaFailures();
                    await commit(previous => ({ ...previous, snapshots: { ...previous.snapshots, [entry.id]: snapshot } }));
                    setUnavailable(previous => new Set([...previous].filter(id => !id.startsWith(`${entry.id}:`))));
                    completed++;
                } catch (error) {
                    if (controller.signal.aborted || epoch !== generation.current) break;
                    failed++;
                    setErrors(previous => ({ ...previous, [entry.id]: error instanceof Error ? error.message : '同步失败，请稍后重试' }));
                }
            }
            if (epoch === generation.current) setNotice(controller.signal.aborted ? '已停止同步，已完成的内容已保留。' : `同步完成：${completed} 个来源${failed ? `，${failed} 个失败，可在来源管理中重试` : ''}。`);
        } finally { if (epoch === generation.current) { syncLock.current = false; setBusy(''); } }
    };
    const hideUnavailable = useCallback((id: string) => setUnavailable(previous => previous.has(id) ? previous : new Set(previous).add(id)), []);
    const visibleLibrary = useMemo(() => ({ ...library, snapshots: Object.fromEntries(Object.entries(library.snapshots).map(([id, snapshot]) => [id, { ...snapshot, items: snapshot.items.filter(item => isListedInspirationCase(item) && !unavailable.has(item.id)) }])) }), [library, unavailable]);
    const enabled = useMemo(() => library.sources.filter(entry => entry.enabled), [library.sources]);
    const activeSources = useMemo(() => enabled.filter(entry => (visibleLibrary.snapshots[entry.id]?.items.length || 0) > 0), [enabled, visibleLibrary]);
    const models = useMemo(() => [...new Set(activeSources.map(entry => entry.model))], [activeSources]);
    const shownSources = useMemo(() => activeSources.filter(entry => !model || entry.model === model), [activeSources, model]);
    const modelStrip = useRef<HTMLDivElement>(null);
    useHorizontalWheelScroll(modelStrip, active);
    useLayoutEffect(() => {
        const row = modelStrip.current;
        const shell = row?.parentElement;
        if (!row || !shell || !active) return;
        const updateEdges = () => {
            shell.dataset.scrollLeft = String(row.scrollLeft > 1);
            shell.dataset.scrollRight = String(row.scrollWidth - row.clientWidth - row.scrollLeft > 1);
        };
        updateEdges();
        const observer = new ResizeObserver(updateEdges);
        observer.observe(row);
        row.addEventListener('scroll', updateEdges, { passive: true });
        return () => { observer.disconnect(); row.removeEventListener('scroll', updateEdges); };
    }, [active, models.join('\0')]);
    const filtered = useMemo(() => filterInspirationCases(visibleLibrary, { model, source, tag, query: search, favorites }), [visibleLibrary, model, source, tag, search, favorites]);
    const tags = useMemo(() => {
        const counts = new Map<string, number>();
        filterInspirationCases(visibleLibrary, { model, source, tag: '', query: '', favorites: false }).forEach(item => item.tags.forEach(value => counts.set(value, (counts.get(value) || 0) + 1)));
        return [...counts].sort((a, b) => b[1] - a[1]).map(([value]) => value);
    }, [visibleLibrary, model, source]);
    const count = activeSources.reduce((sum, entry) => sum + (visibleLibrary.snapshots[entry.id]?.items.length || 0), 0);
    useEffect(() => {
        if (!ready || !count) return;
        if (model && !models.includes(model)) setModel('');
        if (source && !activeSources.some(entry => entry.id === source)) setSource('');
    }, [ready, count, model, source, models, activeSources]);
    const viewingSource = enabled.find(entry => entry.id === source);
    const sourceBare = !!viewingSource && !tag && !query && !favorites;
    const hasFilters = !!(model || source || tag || query || favorites);
    const syncViewingSource = () => { if (!viewingSource) return; setNotice(''); void sync([viewingSource]); };
    useEffect(() => {
        const viewport = grid.current;
        if (!viewport || !active || !ready || !filtered.length) return;
        const fitRows = () => {
            const cards = viewport.querySelector<HTMLElement>('.inspiration-grid');
            const card = cards?.querySelector<HTMLElement>('.inspiration-card');
            const copy = card?.querySelector<HTMLElement>('.inspiration-card-copy');
            if (!cards || !card || viewport.clientHeight < 40) return;
            const width = card.getBoundingClientRect().width;
            if (!width) return;
            const box = getComputedStyle(card);
            const borderX = parseFloat(box.borderLeftWidth) + parseFloat(box.borderRightWidth);
            const borderY = parseFloat(box.borderTopWidth) + parseFloat(box.borderBottomWidth);
            const cardHeight = (width - borderX) * 9 / 16 + (copy?.getBoundingClientRect().height ?? 0) + borderY;
            if (cardHeight < 40) return;
            const firstTop = card.offsetTop;
            const columns = Math.max(1, [...cards.querySelectorAll<HTMLElement>('.inspiration-card')].filter(item => item.offsetTop === firstTop).length);
            const next = inspirationPageFit({
                viewportHeight: viewport.clientHeight,
                paddingY: parseFloat(getComputedStyle(viewport).paddingTop) + parseFloat(getComputedStyle(viewport).paddingBottom),
                gap: parseFloat(getComputedStyle(cards).rowGap) || 16,
                cardHeight,
                columns,
                maxItems: INSPIRATION_PAGE_MAX,
            });
            setGridRows(current => current === next.rows ? current : next.rows);
            setPageSize(current => current === next.pageSize ? current : next.pageSize);
        };
        const observer = new ResizeObserver(fitRows);
        observer.observe(viewport); fitRows();
        return () => observer.disconnect();
    }, [active, ready, filtered.length]);
    useEffect(() => {
        if (!filtered.length) return;
        const next = inspirationPageForAnchor(place.current.anchor, pageSize, filtered.length);
        if (next === page) return;
        if (scrollMode.current === 'keep') {
            place.current = { ...place.current, scrollTop: 0 };
            rememberInspirationPlace(place.current);
        }
        setPage(next);
    }, [page, pageSize, filtered.length]);
    const maxPage = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
    const currentPage = Math.min(page, maxPage);
    showPageRef.current = (pageIndex: number) => {
        const size = Math.max(1, pageSize);
        const max = filtered.length ? Math.max(0, Math.ceil(filtered.length / size) - 1) : 0;
        const pageIndexClamped = Math.min(max, Math.max(0, pageIndex));
        scrollMode.current = 'top';
        place.current = { ...place.current, anchor: pageIndexClamped * size, scrollTop: 0, model, source, tag, query, favorites };
        rememberInspirationPlace(place.current);
        flushInspirationPlace();
        setPage(pageIndexClamped);
    };
    useLayoutEffect(() => {
        const node = grid.current;
        if (!node || !active || !ready) return;
        if (scrollMode.current === 'top') {
            if (node.scrollTop !== 0) node.scrollTop = 0;
            scrollMode.current = 'keep';
            return;
        }
        const top = place.current.scrollTop;
        if (top > 0 && Math.abs(node.scrollTop - top) > 1) node.scrollTop = top;
    }, [active, ready, currentPage, pageSize, filtered.length]);
    useEffect(() => {
        const node = grid.current;
        if (!node || !active) return;
        const onScroll = () => {
            if (!activeRef.current) return;
            const top = node.scrollTop;
            const max = node.scrollHeight - node.clientHeight;
            if (place.current.scrollTop > max + 1 && top + 1 < place.current.scrollTop) return;
            if (top === place.current.scrollTop) return;
            place.current = { ...place.current, scrollTop: top };
            rememberInspirationPlace(place.current);
        };
        node.addEventListener('scroll', onScroll, { passive: true });
        return () => node.removeEventListener('scroll', onScroll);
    }, [active, ready]);
    useEffect(() => {
        const viewport = grid.current;
        if (!viewport || !active || detail || managing || !maxPage) return;
        const gesture = wheelGesture.current;
        const wheel = (event: WheelEvent) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
            const now = performance.now();
            if (now - gesture.last > 180) { gesture.total = 0; gesture.locked = false; }
            gesture.last = now;
            const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1);
            const direction = Math.sign(delta);
            const atEdge = direction > 0 ? viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 2 : viewport.scrollTop <= 2;
            if (!atEdge) { gesture.total = 0; return; }
            event.preventDefault();
            if (gesture.locked || (direction < 0 && currentPage === 0) || (direction > 0 && currentPage === maxPage)) return;
            if (Math.sign(gesture.total) !== direction) gesture.total = 0;
            gesture.total += delta;
            if (Math.abs(gesture.total) < 60) return;
            gesture.locked = true; gesture.total = 0;
            showPageRef.current(currentPage + direction);
        };
        viewport.addEventListener('wheel', wheel, { passive: false });
        return () => viewport.removeEventListener('wheel', wheel);
    }, [active, detail, managing, maxPage, currentPage]);
    const reset = () => { setModel(''); setSource(''); setTag(''); setQuery(''); setFavorites(false); showPageRef.current(0); };
    const favorite = useCallback((id: string) => void commit(previous => ({ ...previous, favorites: previous.favorites.includes(id) ? previous.favorites.filter(value => value !== id) : [...previous.favorites, id] })), [commit]);
    const openCase = useCallback((item: InspirationCase) => { if (!isInspirationCaseAllowed(item)) return; setNotice(''); setCopied(false); setPoseIndex(0); setPromptExpanded(false); setDetail(item); }, []);
    useEffect(() => () => { window.clearTimeout(copyTimer.current); }, []);
    const rememberCase = useCallback((item: InspirationCase) => {
        setDetail(current => current?.id === item.id ? item : current);
        void commit(previous => {
            const snapshot = previous.snapshots[item.sourceId];
            if (!snapshot?.items.some(entry => entry.id === item.id)) return previous;
            return { ...previous, snapshots: { ...previous.snapshots, [item.sourceId]: { ...snapshot, items: snapshot.items.map(entry => entry.id === item.id ? item : entry) } } };
        });
    }, [commit]);
    const completeCase = useCallback(async (item: InspirationCase) => {
        if (!item.promptSource) return item;
        try {
            const resolved = await resolveLeaderPrompt(item, AbortSignal.timeout(12000));
            if (resolved !== item) rememberCase(resolved);
            return resolved;
        } catch { return item; }
    }, [rememberCase]);
    useEffect(() => {
        if (!detail?.promptSource) return;
        const item = detail;
        const controller = new AbortController();
        void resolveLeaderPrompt(item, controller.signal).then(resolved => {
            if (!controller.signal.aborted && resolved !== item) rememberCase(resolved);
        }).catch(() => {});
        return () => controller.abort();
    }, [detail, rememberCase]);
    const selectedSource = detail ? library.sources.find(entry => entry.id === detail.sourceId) : null;
    const poseView = detail?.poseViews?.[poseIndex];
    const referenceView = poseView || detail?.referenceImage;
    const sendReference = async () => {
        if (!detail || sending) return;
        setSending(true); setNotice('');
        const epoch = generation.current;
        try {
            await onSendToCanvas([detail.sourceId === ROLE_SOURCE_ID ? roleReferenceOutput(detail) : detail.referenceImage ? costumeReferenceOutput(detail) : poseReferenceOutput(detail, poseIndex)]);
            if (epoch !== generation.current) return;
            setDetail(null); goStudioCanvas();
        } catch { if (epoch === generation.current) setNotice('参考图添加失败，请重试。'); }
        finally { setSending(false); }
    };
    const publishCase = async (target: 'canvas' | 'generation') => {
        if (!detail || !selectedSource || sending) return;
        setSending(true);
        try {
            const item = await completeCase(detail);
            if (target === 'canvas') { await onSendToCanvas([inspirationCanvasOutput(item)]); setDetail(null); goStudioCanvas(); }
            else { openStudioGenerationPrompt(item.prompt, selectedSource.kind); setDetail(null); }
        } catch { setNotice(target === 'canvas' ? '发送画布失败，案例仍保留，请重试' : '发送言绘失败，请重试'); }
        finally { setSending(false); }
    };
    const saveCaseToSkillLibrary = async () => {
        if (!detail || savingSkill) return;
        setSavingSkill(true);
        try {
            const item = await completeCase(detail);
            const name = item.title.trim();
            const content = item.prompt.trim();
            if (!name || !content) {
                setNotice('这个案例没有可保存的 Skill 内容');
                return;
            }
            const description = item.description.trim();
            const fields = { name, content, ...(description ? { description } : {}) };
            const existing = findSimilarSkill(getSavedSkills(), name);
            if (existing) {
                updateSavedSkill(existing.id, fields);
                setNotice(`已更新 Skill 库「${name}」`);
            } else {
                addSavedSkill(fields);
                setNotice(`已保存到 Skill 库：${name}`);
            }
        } catch {
            setNotice('保存到 Skill 库失败，请重试');
        } finally {
            setSavingSkill(false);
        }
    };
    const openExternal = (url: string) => void openProviderWebsite(url).catch(() => setNotice('无法打开浏览器，请复制链接后打开'));
    const status = notice || (busy ? `正在同步 ${library.sources.find(entry => entry.id === busy)?.name}…` : '');

    return <section className="inspiration" aria-label="开源案例库" onClick={event => {
        const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]');
        if (link) { event.preventDefault(); openExternal(link.href); }
    }}>
        <header className="inspiration-heading">
            <div className="inspiration-heading-title">
                <h1>灵感</h1>
                <span className="inspiration-count">{count.toLocaleString()} 案例 · {activeSources.length} 来源</span>
            </div>
            <div className="inspiration-actions">
                {hasFilters && <button type="button" className="inspiration-ghost-btn" onClick={reset}>清除筛选</button>}
                {viewingSource && <button type="button" className="inspiration-ghost-btn" onClick={syncViewingSource} disabled={!ready || !!busy}><RefreshCw size={13} className={busy === viewingSource.id ? 'is-spinning' : ''} />{busy === viewingSource.id ? '同步中' : '同步此来源'}</button>}
                <button type="button" className="inspiration-ghost-btn" onClick={() => setManaging(true)} disabled={!ready}><Settings2 size={14} />管理来源</button>
                <button type="button" className="inspiration-sync-btn" onClick={() => { setNotice(''); void sync(enabled); }} disabled={!ready || !!busy || !enabled.length}><RefreshCw size={14} className={busy ? 'is-spinning' : ''} />{busy ? '同步中' : '同步案例'}</button>
                {busy && <button type="button" className="inspiration-ghost-btn" onClick={() => abort.current?.abort()}>停止</button>}
            </div>
        </header>
        <div className="inspiration-toolbar">
            <button type="button" className="inspiration-sidebar-toggle" aria-label={sidebarOpen ? '收起来源栏' : '展开来源栏'} title={sidebarOpen ? '收起来源栏' : '展开来源栏'} aria-pressed={sidebarOpen} onClick={() => setSidebarOpen(value => !value)}><PanelLeft size={15} /></button>
            <div className="inspiration-models-shell"><div ref={modelStrip} className="inspiration-models" aria-label="模型筛选">{['', ...models].map(value => <button key={value} aria-pressed={model === value} onClick={() => { setModel(value); setSource(''); setTag(''); }}>{value || '全部'}</button>)}</div></div>
            <div className="inspiration-toolbar-controls">
                {active && <InspirationSelect align="end" label="标签筛选" value={tag} onSelect={setTag} options={[{ value: '', label: '全部标签' }, ...tags.map(value => ({ value, label: value }))]} />}
                <label className="inspiration-search"><Search size={14} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索案例…" aria-label="搜索案例" />{query && <button aria-label="清空搜索" onClick={() => setQuery('')}><X size={13} /></button>}</label>
            </div>
        </div>
        {status && <div className="inspiration-status" role="status"><span>{busy ? `正在同步 ${library.sources.find(entry => entry.id === busy)?.name}…` : status}</span>{!busy && <button aria-label="关闭提示" onClick={() => setNotice('')}><X size={14} /></button>}</div>}
        <div className={`inspiration-body${sidebarOpen ? '' : ' is-sidebar-collapsed'}`}><aside className="inspiration-sidebar" aria-hidden={!sidebarOpen}><button className={!favorites && !source ? 'is-active' : ''} onClick={() => { setFavorites(false); setSource(''); setTag(''); }}><LayoutGrid size={14} /><span>全部案例</span><small>{count}</small></button><button className={favorites ? 'is-active' : ''} onClick={() => { setFavorites(!favorites); setSource(''); setTag(''); }}><Heart size={14} /><span>我的收藏</span><small>{Object.values(visibleLibrary.snapshots).reduce((sum, snapshot) => sum + snapshot.items.filter(item => library.favorites.includes(item.id)).length, 0)}</small></button>{shownSources.length > 0 && <><div className="inspiration-side-heading">来源 <span>{shownSources.length}</span></div>{shownSources.map(entry => <button key={entry.id} className={source === entry.id ? 'is-active' : ''} title={entry.name} onClick={() => { setSource(entry.id); setTag(''); }}><span>{entry.name}</span><small>{visibleLibrary.snapshots[entry.id]?.items.length}</small></button>)}</>}</aside>
        <main className="inspiration-results">
        <div ref={grid} className="inspiration-scroll">
            {!ready ? <div className="inspiration-empty">{loadError ? <><BookOpen size={32} /><h2>暂时无法读取案例库</h2><p>{loadError}</p><button onClick={() => setRevision(value => value + 1)}>重新读取</button></> : <><Loader2 className="is-spinning" size={26} /><p>正在读取案例库…</p></>}</div> : !filtered.length ? <div className="inspiration-empty"><Sparkles size={32} /><h2>{sourceBare ? '这个来源还没有案例' : count ? '没有符合条件的案例' : '从一个好案例开始'}</h2><p>{sourceBare && viewingSource ? `同步「${viewingSource.name}」后即可浏览。` : count ? '换个关键词，或清除筛选再看看。' : `已准备好 ${enabled.length} 个公开来源，同步后即可浏览与使用。`}</p><button className="is-primary" onClick={() => sourceBare ? syncViewingSource() : count ? reset() : void sync(enabled)} disabled={!!busy || (!sourceBare && !count && !enabled.length)}>{sourceBare ? (busy ? '正在同步…' : '同步此来源') : count ? '清除筛选' : busy ? '正在同步…' : '同步开源案例'}</button></div> : <div className={gridRows ? 'inspiration-grid is-fitted' : 'inspiration-grid'} style={gridRows ? { '--inspiration-rows': gridRows } as CSSProperties : undefined}>{filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(item => {
                const entry = library.sources.find(value => value.id === item.sourceId)!;
                return active && <InspirationCard key={`${item.id}:${item.images[0]}`} item={item} source={entry} saved={library.favorites.includes(item.id)} onOpen={openCase} onFavorite={favorite} onUnavailable={hideUnavailable} />;
            })}</div>}
        </div>{filtered.length > pageSize && <nav className="inspiration-pagination" aria-label="案例分页"><span>每页 {pageSize} 个</span><div><button aria-label="上一页" disabled={currentPage === 0} onClick={() => showPageRef.current(currentPage - 1)}><ChevronLeft size={16} /></button><span>{currentPage + 1} / {maxPage + 1}</span><button aria-label="下一页" disabled={currentPage === maxPage} onClick={() => showPageRef.current(currentPage + 1)}><ChevronRight size={16} /></button>
            <form key={`${currentPage}:${maxPage}`} className="inspiration-page-jump" onSubmit={event => {
                event.preventDefault();
                const target = Number(new FormData(event.currentTarget).get('page'));
                if (Number.isInteger(target) && target >= 1 && target <= maxPage + 1) { showPageRef.current(target - 1); event.currentTarget.reset(); }
            }}><input name="page" type="number" inputMode="numeric" min={1} max={maxPage + 1} step={1} required aria-label="跳转页码" placeholder="页码" /><button type="submit">跳转</button></form>
        </div></nav>}</main></div>
        {active && detail && selectedSource && <Dialog title="案例详情" className={`inspiration-case-dialog${referenceView ? ' is-pose' : ''}${promptExpanded ? ' is-prompt-expanded' : ''}`}
            heading={<>{selectedSource.model}<span> · {selectedSource.kind === 'video' ? '视频案例' : '图片案例'}</span></>}
            onClose={() => setDetail(null)} onEscape={() => { if (promptExpanded) { setPromptExpanded(false); promptExpand.current?.focus(); } else setDetail(null); }}>
            <div className="inspiration-detail">
                <div className="inspiration-detail-hero" hidden={promptExpanded}>
                    {referenceView && <img className="inspiration-pose-backdrop" src={inspirationImageUrl(referenceView.thumbnail)} alt="" aria-hidden="true" referrerPolicy="no-referrer" />}
                    <div className="inspiration-detail-media">
                        {detail.referenceImage ? <PoseImage key={detail.id} view={detail.referenceImage} title={detail.title} /> : detail.poseViews ? <PosePreview key={detail.id} item={detail} index={poseIndex} onSelect={setPoseIndex} /> : <InspirationPreview key={detail.id} item={detail} source={selectedSource} detail onOpenOriginal={() => openExternal(detail.videoPage || detail.url)} />}
                    </div>
                </div>
                <div className="inspiration-detail-pane">
                    <div className="inspiration-detail-body" hidden={promptExpanded}>
                        <div className="inspiration-detail-eyebrow">
                            <span>{selectedSource.model} · {selectedSource.kind === 'video' ? '视频案例' : '图片案例'}</span>
                            <button type="button" className="inspiration-detail-close" aria-label="关闭" onClick={() => setDetail(null)}><X size={17} /></button>
                        </div>
                        <div className="inspiration-detail-summary">
                            <h2>{detail.title}</h2>
                            {detail.author && <span className="inspiration-detail-author">{detail.author}</span>}
                            {detail.description && <p>{detail.description}</p>}
                        </div>
                        {detail.tags.length > 0 && <div className="inspiration-detail-tags inspiration-tags">{detail.tags.map(value => <span key={value}>{value}</span>)}</div>}
                    </div>
                    <section className="inspiration-prompt-panel" aria-label="完整提示词">
                        <div className="inspiration-prompt-heading">
                            <div><strong>完整提示词</strong>{detail.promptSource && <span>正在补全原文</span>}{promptExpanded && <span title={detail.title}>{detail.title}</span>}</div>
                            <div><button type="button" className={copied ? 'is-copied' : ''} onClick={event => void copyTextToClipboard(detail.prompt + (poseView ? `\n视角：${poseView.angle}` : ''), event.currentTarget.closest('dialog') || undefined).then(() => { setCopied(true); window.clearTimeout(copyTimer.current); copyTimer.current = window.setTimeout(() => setCopied(false), 1600); }).catch(() => setNotice('复制失败，请选中下方提示词复制'))}>{copied ? <Check size={13} /> : <Copy size={13} />}{copied ? '已复制' : '复制'}</button>
                                <button type="button" ref={promptExpand} aria-label={promptExpanded ? '收起提示词' : '展开提示词'} title={promptExpanded ? '收起提示词（Esc）' : '展开提示词'} aria-expanded={promptExpanded} aria-controls="inspiration-detail-prompt" onClick={() => setPromptExpanded(value => !value)}>{promptExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
                                {promptExpanded && <button type="button" aria-label="关闭案例" onClick={() => setDetail(null)}><X size={16} /></button>}
                            </div>
                        </div>
                        <pre id="inspiration-detail-prompt" tabIndex={0}>{detail.prompt}{poseView ? `\n视角：${poseView.angle}` : ''}</pre>
                        {notice && <p className="inspiration-detail-notice" role="status">{notice}</p>}
                    </section>
                    <footer className="inspiration-detail-footer" hidden={promptExpanded}>
                        <div className="inspiration-detail-meta">
                            <a href={detail.url} target="_blank" rel="noreferrer">原始出处<ExternalLink size={11} /></a>
                            <a href={sourceUrl(selectedSource)} target="_blank" rel="noreferrer">{selectedSource.name}<ExternalLink size={11} /></a>
                            {selectedSource.kind === 'video' && <a href={detail.videoPage || detail.url} target="_blank" rel="noreferrer"><Video size={12} />观看原始视频<ExternalLink size={11} /></a>}
                        </div>
                        {(referenceView || selectedSource.format === 'handraw') && <small className="inspiration-detail-license">{selectedSource.license}{referenceView ? ` · ${poseView ? '姿势提示词根据名称整理' : detail.sourceId === ROLE_SOURCE_ID ? '提示词与反向约束来自原站' : '服装提示词根据分类和关键词整理'}` : ''}</small>}
                        <div className="inspiration-detail-actions">
                            <button type="button" className="inspiration-fav-btn" aria-pressed={library.favorites.includes(detail.id)} onClick={() => favorite(detail.id)}><Heart size={15} fill={library.favorites.includes(detail.id) ? 'currentColor' : 'none'} /><span>{library.favorites.includes(detail.id) ? '已收藏' : '收藏'}</span></button>
                            <div className="inspiration-action-group">
                                {referenceView ? <>
                                    <button type="button" className="inspiration-btn-subtle" onClick={() => openExternal(referenceView.image)}><ExternalLink size={13} />打开原图</button>
                                    <button type="button" className="is-primary" disabled={sending} onClick={() => void sendReference()}>{sending ? '添加中…' : '添加参考到画布'}</button>
                                </> : <>
                                    <button type="button" className="inspiration-btn-subtle" title="保存到 Skill 库" aria-label="保存到 Skill 库" disabled={savingSkill || sending} onClick={() => void saveCaseToSkillLibrary()}><Save size={13} />{savingSkill ? '保存中' : '存为 Skill'}</button>
                                    <button type="button" className="inspiration-btn-soft" disabled={sending} onClick={() => void publishCase('generation')}>发送言绘</button>
                                    <button type="button" className="is-primary" disabled={sending} onClick={() => void publishCase('canvas')}>发送画布</button>
                                </>}
                            </div>
                        </div>
                    </footer>
                </div>
            </div>
        </Dialog>}
        {active && managing && <Dialog title="案例来源" wide onClose={() => { setManaging(false); setAdding(false); setEditing(null); }}><div className="inspiration-source-manager"><div className="inspiration-source-intro"><p>选择想浏览的来源。同步失败会保留上次内容，关闭来源不会删除收藏。</p><button onClick={() => { setAdding(true); setEditing(null); }} disabled={!!busy}><Plus size={15} />添加来源</button></div>
            {(adding || editing) && <SourceForm key={editing?.id || 'new'} source={editing} onCancel={() => { setAdding(false); setEditing(null); }} onSave={next => {
                if (library.sources.some(entry => entry.id !== next.id && entry.repo.toLowerCase() === next.repo.toLowerCase())) throw new Error('此仓库已在来源列表中');
                void commit(previous => ({ ...previous, sources: editing ? previous.sources.map(entry => entry.id === next.id ? next : entry) : [...previous.sources, next] })); setAdding(false); setEditing(null);
            }} />}
            <div className="inspiration-source-list">{library.sources.map((entry, index) => <div key={entry.id} className={`inspiration-source-row${entry.enabled ? '' : ' is-disabled'}`}><div className="inspiration-source-order">{[-1, 1].map(direction => <button key={direction} aria-label={`${direction < 0 ? '上移' : '下移'} ${entry.name}`} disabled={!!busy || index + direction < 0 || index + direction >= library.sources.length} onClick={() => void commit(previous => { const sources = [...previous.sources]; [sources[index], sources[index + direction]] = [sources[index + direction], sources[index]]; return { ...previous, sources }; })}>{direction < 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}</button>)}</div><div className="inspiration-source-info"><strong>{entry.name}</strong><a href={sourceUrl(entry)} target="_blank" rel="noreferrer">{entry.repo}<ExternalLink size={11} /></a><small>{entry.model} · {entry.license} · {library.snapshots[entry.id] ? `${library.snapshots[entry.id].items.length} 条 · 同步于 ${new Date(library.snapshots[entry.id].syncedAt).toLocaleString()}` : '尚未同步'}</small>{errors[entry.id] && <span className="inspiration-error" role="status">{errors[entry.id]}</span>}</div><div className="inspiration-source-controls"><button aria-label={`同步 ${entry.name}`} disabled={!!busy} onClick={() => void sync([entry])}><RefreshCw size={15} className={busy === entry.id ? 'is-spinning' : ''} /></button><button aria-label={`编辑 ${entry.name}`} disabled={!!busy} onClick={() => { setEditing(entry); setAdding(false); }}><Settings2 size={15} /></button><button aria-label={`移除 ${entry.name}`} disabled={!!busy} onClick={() => { if (!window.confirm(`移除「${entry.name}」及其本地案例缓存？`)) return; void commit(previous => { const snapshots = { ...previous.snapshots }; delete snapshots[entry.id]; return { ...previous, snapshots, sources: previous.sources.filter(value => value.id !== entry.id), favorites: previous.favorites.filter(id => !id.startsWith(`${entry.id}:`)) }; }); if (source === entry.id) setSource(''); setModel(''); setTag(''); }}><Trash2 size={15} /></button><button className="inspiration-switch" role="switch" aria-label={`启用 ${entry.name}`} aria-checked={entry.enabled} disabled={!!busy} onClick={() => { void commit(previous => ({ ...previous, sources: previous.sources.map(value => value.id === entry.id ? { ...value, enabled: !value.enabled } : value) })); setModel(''); setSource(''); setTag(''); }}><span /></button></div></div>)}</div>
            <footer><button disabled={!!busy} onClick={() => void commit(previous => ({ ...previous, sources: [...previous.sources, ...DEFAULT_SOURCES.filter(entry => !previous.sources.some(value => value.repo.toLowerCase() === entry.repo.toLowerCase())).map(entry => ({ ...entry }))] }))}>补回内置来源</button></footer>{notice && <p role="status">{notice}</p>}</div></Dialog>}
    </section>;
}

function SourceForm({ source, onSave, onCancel }: { source: InspirationSource | null; onSave: (source: InspirationSource) => void; onCancel: () => void }) {
    const [name, setName] = useState(source?.name || '');
    const [repo, setRepo] = useState(source?.repo || '');
    const [model, setModel] = useState(source?.model || 'GPT Image');
    const [kind, setKind] = useState<'image' | 'video'>(source?.kind || 'image');
    const [error, setError] = useState('');
    return <form className="inspiration-source-form" onSubmit={event => { event.preventDefault(); try {
        const normalized = source?.format === 'moke' || source?.format === 'leader' || source?.format === 'h3' || source?.format === 'metaso' || source?.format === 'flova' || source?.format === 'jimeng' || source?.format === 'lovart' || source?.format === 'xyq' || source?.format === 'costume' || source?.format === 'role' ? source.repo : githubRepo(repo);
        const known = DEFAULT_SOURCES.find(entry => entry.repo.toLowerCase() === normalized.toLowerCase());
        if (source && source.repo !== normalized) throw new Error('修改仓库请添加新来源，以保留现有缓存和收藏');
        onSave({ ...(known || { path: 'README.md', format: 'markdown' as const, license: '见仓库许可' }), ...source, id: source?.id || known?.id || crypto.randomUUID(), name: name.trim() || normalized.split('/')[1], repo: normalized, model, kind, enabled: source?.enabled ?? true });
    } catch (error) { setError(error instanceof Error ? error.message : '无法保存来源'); } }}><label>名称<input value={name} onChange={event => setName(event.target.value)} placeholder="给来源起个名字" maxLength={80} /></label><label className="inspiration-repo-field">{source?.format === 'moke' || source?.format === 'leader' || source?.format === 'h3' || source?.format === 'metaso' || source?.format === 'flova' || source?.format === 'jimeng' || source?.format === 'lovart' || source?.format === 'xyq' || source?.format === 'costume' || source?.format === 'role' ? '来源网站' : 'GitHub 仓库'}<input required value={repo} readOnly={!!source} onChange={event => setRepo(event.target.value)} placeholder="https://github.com/作者/仓库" /></label><div className="inspiration-form-field"><span>模型</span><InspirationSelect label="来源模型" value={model} onSelect={setModel} options={['GPT Image', 'Nano Banana', 'Seedance', 'Gemini', 'Grok', 'MiniMax H3', '秘塔 H3', 'Flova', 'Jimeng', 'Lovart', '小云雀', '姿势参考', '服装参考', '角色参考', '手绘风格', '创作方法', '其他'].map(value => ({ value, label: value }))} /></div><div className="inspiration-form-field"><span>类型</span><InspirationSelect label="来源类型" value={kind} onSelect={value => setKind(value as 'image' | 'video')} options={[{ value: 'image', label: '图片' }, { value: 'video', label: '视频' }]} /></div><div><button type="button" onClick={onCancel}>取消</button><button type="submit"><Check size={14} />保存来源</button></div><small>自定义仓库支持 README 中以三级标题和代码块组织的提示词。</small>{error && <span className="inspiration-error" role="alert">{error}</span>}</form>;
}
