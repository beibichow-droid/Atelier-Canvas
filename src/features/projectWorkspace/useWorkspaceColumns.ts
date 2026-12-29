import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

/** 文件栏与对话栏存像素宽度，预览栏取剩余空间并保底 320px。 */
const KEY = 'qiaodoumayi_project_workspace_columns';
const MIN_CATALOG = 220, MIN_PREVIEW = 320, MIN_CHAT = 320;
type Columns = { catalog: number; chat: number };
const DEFAULT: Columns = { catalog: 300, chat: 400 };

function read(): Columns {
    try {
        const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<Columns> | null;
        if (raw && Number.isFinite(raw.catalog) && Number.isFinite(raw.chat)) return { catalog: raw.catalog!, chat: raw.chat! };
    } catch { /* 读不到就用默认宽度 */ }
    return DEFAULT;
}

export function clampWorkspaceColumns(columns: Columns, total: number): Columns {
    const room = Math.max(0, total - MIN_PREVIEW);
    const catalog = Math.max(MIN_CATALOG, Math.min(columns.catalog, room - MIN_CHAT));
    const chat = Math.max(MIN_CHAT, Math.min(columns.chat, room - catalog));
    return { catalog: Math.round(catalog), chat: Math.round(chat) };
}

/** 两条 6px 分隔条；拖动时只改 CSS 变量，不重渲染三栏内容。双击恢复默认。 */
export function useWorkspaceColumns() {
    const root = useRef<HTMLDivElement | null>(null);
    const [columns, setColumns] = useState(read);
    const live = useRef(columns);
    const apply = useCallback((next: Columns) => {
        live.current = next;
        root.current?.style.setProperty('--pw-catalog-w', `${next.catalog}px`);
        root.current?.style.setProperty('--pw-chat-w', `${next.chat}px`);
    }, []);
    useEffect(() => {
        const el = root.current;
        if (!el) return;
        const fit = () => apply(clampWorkspaceColumns(live.current, el.clientWidth));
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(el);
        return () => observer.disconnect();
    }, [apply]);
    useEffect(() => {
        apply(columns);
        try { localStorage.setItem(KEY, JSON.stringify(columns)); } catch { /* 存不下不影响使用 */ }
    }, [apply, columns]);

    const startDrag = (edge: 'catalog' | 'chat') => (event: ReactPointerEvent<HTMLElement>) => {
        if (event.button !== 0 || !root.current) return;
        event.preventDefault();
        const handle = event.currentTarget;
        handle.setPointerCapture(event.pointerId);
        const startX = event.clientX, start = live.current, total = root.current.clientWidth;
        const move = (e: PointerEvent) => {
            const delta = e.clientX - startX;
            apply(clampWorkspaceColumns(edge === 'catalog' ? { ...start, catalog: start.catalog + delta } : { ...start, chat: start.chat - delta }, total));
        };
        const end = () => {
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', end);
            handle.removeEventListener('pointercancel', end);
            setColumns(live.current);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
    };
    const reset = () => setColumns(root.current ? clampWorkspaceColumns(DEFAULT, root.current.clientWidth) : DEFAULT);
    return { root, startDrag, reset };
}
