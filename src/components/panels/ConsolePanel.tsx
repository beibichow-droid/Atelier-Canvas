/**
 * ConsolePanel - 停靠在工作室外框右侧的简约日志栏（非工作室环境下回退为右侧浮层）
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Trash2, Copy, Check, Search } from 'lucide-react';
import {
    clearAppConsoleEntries,
    getAppConsolePlainText,
    useAppConsoleEntries,
    type AppConsoleLevel,
} from '../../utils/appConsoleCapture';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';


type FilterId = 'all' | AppConsoleLevel;

const FILTERS: { id: FilterId; label: string }[] = [
    { id: 'all', label: '全部' },
    { id: 'log', label: '日志' },
    { id: 'warn', label: '警告' },
    { id: 'error', label: '错误' },
];

const WIDTH_STORAGE_KEY = 'qdm-console-panel-width';
const MIN_WIDTH = 280;
const DEFAULT_WIDTH = 360;

function readStoredWidth(): number {
    try {
        const raw = Number(localStorage.getItem(WIDTH_STORAGE_KEY));
        if (Number.isFinite(raw) && raw >= MIN_WIDTH) return raw;
    } catch {
        /* ignore */
    }
    return DEFAULT_WIDTH;
}

function clampWidth(next: number): number {
    const max = Math.max(MIN_WIDTH, Math.round(window.innerWidth * 0.6));
    return Math.min(max, Math.max(MIN_WIDTH, Math.round(next)));
}

function formatTime(ts: number): string {
    return new Date(ts).toLocaleTimeString(getUiLocale(), { hour12: false });
}

function levelClass(level: AppConsoleLevel, isDark: boolean): string {
    if (level === 'error') return isDark ? 'text-red-400' : 'text-red-600';
    if (level === 'warn') return isDark ? 'text-amber-300' : 'text-amber-600';
    if (level === 'info') return isDark ? 'text-sky-300' : 'text-sky-600';
    return isDark ? 'text-zinc-300' : 'text-zinc-700';
}

function levelLabel(level: AppConsoleLevel): string {
    if (level === 'error') return 'ERR';
    if (level === 'warn') return 'WRN';
    if (level === 'info') return 'INF';
    return 'LOG';
}

interface ConsolePanelProps {
    isOpen: boolean;
    onClose: () => void;
    isDark?: boolean;
}

export const ConsolePanel: React.FC<ConsolePanelProps> = ({ isOpen, onClose, isDark = true }) => {
    useUiLanguage();
    const entries = useAppConsoleEntries();
    const [filter, setFilter] = useState<FilterId>('all');
    const [searchOpen, setSearchOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [copied, setCopied] = useState(false);
    const [width, setWidth] = useState(readStoredWidth);
    const [resizing, setResizing] = useState(false);
    const scrollerRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const stickToBottomRef = useRef(true);
    const dragRef = useRef<{ startX: number; startW: number } | null>(null);

    const dockTarget = typeof document !== 'undefined' ? document.getElementById('studio-console-slot') : null;
    const isDocked = Boolean(dockTarget);

    const counts = useMemo(() => {
        let warn = 0;
        let error = 0;
        for (const e of entries) {
            if (e.level === 'warn') warn += 1;
            else if (e.level === 'error') error += 1;
        }
        return { warn, error };
    }, [entries]);

    const visible = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return entries.filter((e) => {
            if (filter === 'log' && e.level !== 'log' && e.level !== 'info') return false;
            if ((filter === 'warn' || filter === 'error') && e.level !== filter) return false;
            if (needle && !e.text.toLowerCase().includes(needle)) return false;
            return true;
        });
    }, [entries, filter, query]);

    useEffect(() => {
        if (searchOpen) searchInputRef.current?.focus();
    }, [searchOpen]);

    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (searchOpen && !query) {
                setSearchOpen(false);
                return;
            }
            const t = e.target as HTMLElement | null;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
            onClose();
        };
        const onResize = () => setWidth((current) => clampWidth(current));
        window.addEventListener('keydown', onKey);
        window.addEventListener('resize', onResize);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('resize', onResize);
        };
    }, [isOpen, onClose, searchOpen, query]);

    useEffect(() => {
        if (!isOpen || !stickToBottomRef.current) return;
        const el = scrollerRef.current;
        if (!el) return;
        el.scrollTop = el.scrollHeight;
    }, [visible, isOpen]);

    const handleScroll = useCallback(() => {
        const el = scrollerRef.current;
        if (!el) return;
        stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    }, []);

    const handleCopy = useCallback(async () => {
        const text = query.trim()
            ? visible.map((e) => `[${formatTime(e.ts)}] ${levelLabel(e.level)} ${e.text}`).join('\n')
            : getAppConsolePlainText(filter);
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
        } catch {
            /* ignore */
        }
    }, [filter, query, visible]);

    const onResizePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        dragRef.current = { startX: e.clientX, startW: width };
        setResizing(true);
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }, [width]);

    const onResizePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag) return;
        setWidth(clampWidth(drag.startW + (drag.startX - e.clientX)));
    }, []);

    const onResizePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        if (!dragRef.current) return;
        dragRef.current = null;
        setResizing(false);
        try {
            (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
        } catch {
            /* ignore */
        }
        setWidth((current) => {
            const next = clampWidth(current);
            try {
                localStorage.setItem(WIDTH_STORAGE_KEY, String(next));
            } catch {
                /* ignore */
            }
            return next;
        });
    }, []);

    if (!isOpen) return null;

    const panel = (
        <aside
            className={`app-console-drawer${isDocked ? ' is-docked' : ' is-floating'}${isDark ? ' is-dark' : ' is-light'}${resizing ? ' is-resizing' : ''}`}
            style={{ width }}
            role="complementary"
            aria-label={tUi("日志")}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
        >
            <div
                className="app-console-resize-handle"
                onPointerDown={onResizePointerDown}
                onPointerMove={onResizePointerMove}
                onPointerUp={onResizePointerUp}
                onPointerCancel={onResizePointerUp}
                title={tUi("拖动调整宽度")}
            />
            <header className="app-console-header">
                <h3>{tUi("日志")}</h3>
                <div className="app-console-actions">
                    <button
                        type="button"
                        onClick={() => {
                            if (searchOpen && query) setQuery('');
                            setSearchOpen((v) => !v);
                        }}
                        className={`app-console-icon-btn${searchOpen || query ? ' is-active' : ''}`}
                        title={tUi("搜索")}
                        aria-label={tUi("搜索")}
                        aria-pressed={searchOpen || Boolean(query)}
                    >
                        <Search size={13} />
                    </button>
                    <button
                        type="button"
                        onClick={handleCopy}
                        className="app-console-icon-btn"
                        title={copied ? tUi("已复制") : tUi("复制")}
                        aria-label={copied ? tUi("已复制") : tUi("复制")}
                    >
                        {copied ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                    <button
                        type="button"
                        onClick={() => clearAppConsoleEntries()}
                        className="app-console-icon-btn"
                        title={tUi("清空")}
                        aria-label={tUi("清空")}
                    >
                        <Trash2 size={13} />
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        className="app-console-icon-btn is-close"
                        title={tUi("关闭")}
                        aria-label={tUi("关闭")}
                    >
                        <X size={14} />
                    </button>
                </div>
            </header>
            <div className="app-console-tabs" role="radiogroup" aria-label={tUi("日志级别")}>
                {FILTERS.map((item) => {
                    const active = filter === item.id;
                    const badge = item.id === 'warn' ? counts.warn : item.id === 'error' ? counts.error : 0;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={active ? 'is-active' : undefined}
                            onClick={() => setFilter(item.id)}
                        >
                            <span>{tUi(item.label)}</span>
                            {badge > 0 ? <em className={`is-${item.id}`}>{badge}</em> : null}
                        </button>
                    );
                })}
            </div>
            {(searchOpen || query) && (
                <label className="app-console-search">
                    <Search size={12} aria-hidden />
                    <input
                        ref={searchInputRef}
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={tUi("筛选关键字…")}
                        aria-label={tUi("筛选日志")}
                    />
                    {query ? (
                        <button
                            type="button"
                            className="app-console-search-clear"
                            onClick={() => setQuery('')}
                            aria-label={tUi("清空搜索")}
                        >
                            <X size={11} />
                        </button>
                    ) : null}
                </label>
            )}
            <div
                ref={scrollerRef}
                onScroll={handleScroll}
                className="app-console-scroll flex-1 min-h-0 overflow-y-auto select-text"
            >
                {visible.length === 0 ? (
                    <p className="app-console-empty">
                        {query.trim() ? tUi("没有匹配的日志") : tUi("暂无输出")}
                    </p>
                ) : (
                    visible.map((entry) => {
                        const showBadge = entry.level !== 'log';
                        return (
                            <div key={entry.id} className={`app-console-entry is-${entry.level}`}>
                                <div className="app-console-entry-meta">
                                    <time className="app-console-time">{formatTime(entry.ts)}</time>
                                    {showBadge ? (
                                        <span className={`app-console-level ${levelClass(entry.level, isDark)}`}>
                                            <i className={`app-console-dot is-${entry.level}`} aria-hidden />
                                            {levelLabel(entry.level)}
                                        </span>
                                    ) : null}
                                </div>
                                <pre className={`app-console-text ${levelClass(entry.level, isDark)}`}>
                                    {entry.text}
                                </pre>
                            </div>
                        );
                    })
                )}
            </div>
        </aside>
    );

    return createPortal(panel, dockTarget ?? document.body);
};

export default ConsolePanel;
