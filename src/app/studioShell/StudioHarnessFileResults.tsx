import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Copy, FolderOpen, Image, Music2, Table2, Video } from 'lucide-react';
import type { ChatLocalSkillFileEdit } from '../../types';
import { LocalSkillCodeView } from '../../components/panels/LocalSkillCodeView';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import { isAbsoluteLocalPath, readLocalSkillText, resolveLocalSkillClickTarget, revealLocalSkillPath } from '../../utils/localSkillWorkspace';
import { loadLocalSkillPreview, releaseLocalSkillPreview, type LocalSkillLoadedPreview } from '../../utils/localSkillPreview';
import { toastError } from '../../utils/toastStore';
import { tUi } from '../../i18n/uiLanguage';
import { useStudioContentTheme } from './studioContentTheme';
import { parseStudioCodeDiff, studioCodeDiffLines } from './StudioHomeCodeDiff';
import { harnessDelimitedPreview, harnessFileLabel, harnessFileSummary, harnessFileType, harnessResultFiles, type HarnessResultFile } from './studioHarnessFilePresentation';
import './studioHarnessFileResults.css';

function FileBadge({ path }: { path: string }) {
    const { kind, tag } = harnessFileType(path);
    const Icon = kind === 'image' ? Image : kind === 'sheet' ? Table2 : kind === 'video' ? Video : kind === 'audio' ? Music2 : null;
    return <span className={`harness-file-badge is-${kind}`} aria-hidden="true">
        <svg viewBox="0 0 24 28" width="22" height="26"><path d="M4 1h10l7 7v16a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V4a3 3 0 0 1 3-3Z" fill="currentColor"/><path d="M14 1v5a2 2 0 0 0 2 2h5Z" fill="white" opacity=".4"/>{!Icon && <text x="11.5" y="20" textAnchor="middle" fill="white" fontFamily="system-ui, sans-serif" fontWeight="700" fontSize={kind === 'code' ? 8 : tag.length > 3 ? 5 : 6}>{kind === 'code' ? '</>' : tag}</text>}</svg>
        {Icon && <Icon className="harness-file-badge__symbol" size={12} strokeWidth={2.2} />}
    </span>;
}

async function readResultText(root: string, path: string, full = false) {
    return readLocalSkillText(root, path, { coding: true, full, limit: full ? undefined : 80, access: isAbsoluteLocalPath(path) ? 'full' : 'workspace', fresh: true });
}

async function readTable(root: string, path: string) {
    const { stat } = await import('@tauri-apps/plugin-fs');
    const info = await stat(resolveLocalSkillClickTarget(root, path));
    if (info.size > 8 * 1024 * 1024) throw new Error('文件较大，请打开完整预览');
    const file = await readResultText(root, path, true);
    return harnessDelimitedPreview(file.content, /\.tsv$/i.test(path) ? '\t' : ',');
}

function FileCardSummary({ file, root }: { file: HarnessResultFile; root: string }) {
    const fallback = harnessFileSummary(file);
    const [table, setTable] = useState<{ key: string; text: string }>();
    const ref = useRef<HTMLElement>(null);
    const key = `${root}:${file.path}:${file.edit?.undoId || ''}`;
    useEffect(() => {
        if (!root || !/\.(csv|tsv)$/i.test(file.path)) return;
        let cancelled = false;
        const load = () => void readTable(root, file.path).then(value => {
            if (!cancelled) setTable({ key, text: `主表 ${value.rowCount.toLocaleString()} 行 × ${value.columnCount} 列` });
        }).catch(() => { /* Keep the saved excerpt/type when the file is unavailable. */ });
        if (typeof IntersectionObserver === 'undefined') { load(); return () => { cancelled = true; }; }
        const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); load(); } });
        if (ref.current) observer.observe(ref.current);
        return () => { cancelled = true; observer.disconnect(); };
    }, [root, file.path, key]);
    return <small ref={ref}>{table?.key === key ? table.text : fallback}</small>;
}

function FileHoverContent({ file, root, diffOnly }: { file: HarnessResultFile; root: string; diffOnly: boolean }) {
    const type = harnessFileType(file.path);
    const diff = diffOnly || type.kind === 'code' || type.kind === 'document' ? parseStudioCodeDiff(file.edit?.preview || '') : null;
    const [loaded, setLoaded] = useState<LocalSkillLoadedPreview | null>(null);
    const [table, setTable] = useState<ReturnType<typeof harnessDelimitedPreview>>();
    const [error, setError] = useState('');
    useEffect(() => {
        if (diff) return;
        let cancelled = false;
        let preview: LocalSkillLoadedPreview | null = null;
        const load = async () => {
            if (!root) throw new Error('打开工作区后可查看完整预览');
            if (/\.(csv|tsv)$/i.test(file.path)) {
                const result = await readTable(root, file.path);
                if (!cancelled) setTable(result);
            } else if (type.kind === 'image' || type.kind === 'video' || type.kind === 'audio') {
                preview = await loadLocalSkillPreview({ rootPath: root, relPath: file.path, renderMarkdown: value => value, coding: true });
                if (cancelled) releaseLocalSkillPreview(preview); else setLoaded(preview);
            } else if (type.kind === 'code' || type.kind === 'document') {
                const result = await readResultText(root, file.path);
                if (!cancelled) setLoaded({ kind: 'text', relPath: file.path, raw: result.content, html: '' });
            } else setError('打开文件查看完整内容');
        };
        void load().catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause)); });
        return () => { cancelled = true; releaseLocalSkillPreview(preview); };
    }, [root, file.path, file.edit?.preview, diffOnly, type.kind]);
    if (diff) return <><LocalSkillCodeView compact label={tUi('代码差异预览')} lines={studioCodeDiffLines(diff, file.edit?.created)} />{diff.truncated && <p className="harness-file-popover__note">{tUi('差异摘要已截断，点击文件查看完整内容')}</p>}</>;
    if (table) return <div className="harness-file-table"><table><tbody>{table.rows.map((row, i) => <tr key={i}>{row.map((cell, j) => i === 0 ? <th key={j}>{cell}</th> : <td key={j}>{cell}</td>)}</tr>)}</tbody></table><p>{tUi('主表 {0} 行 × {1} 列 · 前 6 行 / 列', table.rowCount.toLocaleString(), table.columnCount)}</p></div>;
    if (loaded?.kind === 'image') return <img className="harness-file-image" src={loaded.src} alt={harnessFileLabel(file.path, root)} />;
    if (loaded?.kind === 'video') return <video className="harness-file-image" src={loaded.src} controls muted preload="metadata" />;
    if (loaded?.kind === 'audio') return <audio className="w-full" src={loaded.src} controls preload="metadata" aria-label={harnessFileLabel(file.path, root)} />;
    if (loaded?.kind === 'text') return <><div className="harness-file-popover__note">{tUi('当前文件预览')}</div><LocalSkillCodeView compact content={loaded.raw} label={tUi('文件内容预览')} /></>;
    return <p className="harness-file-popover__note" role="status">{error || (loaded?.kind === 'error' || loaded?.kind === 'other' ? loaded.message : '') || tUi('正在读取预览…')}</p>;
}

type Anchor = { file: HarnessResultFile; element: HTMLElement; diffOnly: boolean };
function popoverPosition(element: HTMLElement, menu = false): CSSProperties {
    const rect = element.getBoundingClientRect();
    const group = element.closest('.harness-files')?.getBoundingClientRect();
    const width = Math.min(menu ? 190 : 900, menu ? 190 : group?.width || 900, window.innerWidth - 24);
    const above = rect.top - 16, below = window.innerHeight - rect.bottom - 16;
    const up = !menu && (above >= 360 || above > below);
    const maxHeight = Math.max(70, Math.min(menu ? 260 : 410, Math.max(above, below)));
    return { position: 'fixed', width, maxHeight, left: Math.max(12, Math.min(menu ? rect.right - width : group?.left ?? rect.left, window.innerWidth - width - 12)), ...(up ? { bottom: window.innerHeight - rect.top + 6 } : { top: Math.min(rect.bottom + 6, window.innerHeight - maxHeight - 12) }) };
}

const FILES_COLLAPSED = 4;
/** An expanded list grows in pages; a run that writes hundreds of files should not mount them all at once. */
const FILES_PAGE = 60;

export function StudioHarnessFileResults({ edits, artifacts = [], workspaceRoot, onOpenPath, onReviewFile }: {
    edits: ChatLocalSkillFileEdit[]; artifacts?: string[]; workspaceRoot: string;
    onOpenPath?: (path: string) => void; onReviewFile?: (edit: ChatLocalSkillFileEdit) => void;
}) {
    const files = harnessResultFiles(edits, artifacts);
    const [shown, setShown] = useState(FILES_COLLAPSED);
    const expanded = shown > FILES_COLLAPSED;
    const setExpanded = (open: boolean) => setShown(open ? FILES_COLLAPSED + FILES_PAGE : FILES_COLLAPSED);
    const [hover, setHover] = useState<Anchor | null>(null);
    const [menu, setMenu] = useState<Anchor | null>(null);
    const hoverTimer = useRef<ReturnType<typeof setTimeout>>();
    const popupRef = useRef<HTMLDivElement>(null), menuRef = useRef<HTMLDivElement>(null);
    const theme = useStudioContentTheme();
    const id = useId();
    const cancelTimer = () => { clearTimeout(hoverTimer.current); };
    const closeHover = () => { cancelTimer(); setHover(null); };
    const queueClose = () => { cancelTimer(); hoverTimer.current = setTimeout(() => setHover(null), 140); };
    const showHover = (file: HarnessResultFile, element: HTMLElement, diffOnly: boolean, immediate = false) => {
        cancelTimer();
        if (menu) return;
        const anchor = { file, element, diffOnly };
        if (immediate) setHover(anchor); else hoverTimer.current = setTimeout(() => setHover(anchor), 250);
    };
    const closeMenu = (restore = false) => { if (restore) menu?.element.focus(); setMenu(null); };
    useEffect(() => () => clearTimeout(hoverTimer.current), []);
    useEffect(() => { clearTimeout(hoverTimer.current); setHover(null); setMenu(null); }, [workspaceRoot]);
    useEffect(() => {
        if (!hover && !menu) return;
        const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); if (hover && popupRef.current?.contains(document.activeElement)) hover.element.focus(); closeHover(); closeMenu(true); } };
        const outside = (event: PointerEvent) => {
            const target = event.target as Node;
            if (menu && !menuRef.current?.contains(target) && !menu.element.contains(target)) closeMenu();
            if (hover && !popupRef.current?.contains(target) && !hover.element.contains(target)) closeHover();
        };
        const reposition = (event: Event) => {
            if (event.target instanceof Node && (popupRef.current?.contains(event.target) || menuRef.current?.contains(event.target))) return;
            // Focusing a file can scroll it into view; keep that keyboard preview anchored.
            if (event.type === 'scroll' && hover?.element === document.activeElement) {
                const rect = hover.element.getBoundingClientRect();
                if (rect.bottom > 0 && rect.top < window.innerHeight) { setHover({ ...hover }); return; }
            }
            closeHover(); closeMenu();
        };
        document.addEventListener('keydown', keydown);
        document.addEventListener('pointerdown', outside);
        window.addEventListener('resize', reposition);
        window.addEventListener('scroll', reposition, true);
        return () => { document.removeEventListener('keydown', keydown); document.removeEventListener('pointerdown', outside); window.removeEventListener('resize', reposition); window.removeEventListener('scroll', reposition, true); };
    }, [hover, menu]);
    useEffect(() => { if (menu) menuRef.current?.querySelector('button')?.focus(); }, [menu]);
    if (!files.length) return null;
    const visible = files.slice(0, shown);
    const editedFiles = files.flatMap(file => file.edit ? [file.edit] : []);
    const visibleEdits = editedFiles.slice(0, shown);
    const more = (total: number) => expanded && total > shown
        ? <button className="harness-files-expand" type="button" onClick={() => setShown(count => count + FILES_PAGE)}>{tUi('再显示 {0} 个文件', Math.min(FILES_PAGE, total - shown))}<ChevronDown size={12} /></button>
        : null;
    const open = (file: HarnessResultFile, review = false) => { closeHover(); closeMenu(); if (review && file.edit && onReviewFile) onReviewFile(file.edit); else if (onOpenPath) onOpenPath(file.path); else if (file.edit) onReviewFile?.(file.edit); };
    const reveal = (file: HarnessResultFile) => { closeMenu(); void revealLocalSkillPath(resolveLocalSkillClickTarget(workspaceRoot, file.path)).catch(error => toastError(String(error))); };
    const copy = (file: HarnessResultFile, contents = false) => {
        closeMenu(true);
        const path = resolveLocalSkillClickTarget(workspaceRoot, file.path);
        void (contents ? readResultText(workspaceRoot, file.path, true).then(file => copyTextToClipboard(file.content)) : copyTextToClipboard(path)).catch(error => toastError(String(error)));
    };
    const hoverProps = (file: HarnessResultFile, diffOnly: boolean) => ({
        onMouseEnter: (event: React.MouseEvent<HTMLElement>) => showHover(file, event.currentTarget, diffOnly),
        onMouseLeave: queueClose,
        onFocus: (event: React.FocusEvent<HTMLElement>) => showHover(file, event.currentTarget, diffOnly, true),
        onBlur: (event: React.FocusEvent<HTMLElement>) => { if (!popupRef.current?.contains(event.relatedTarget as Node)) queueClose(); },
    });
    return <div className="harness-files">
        {!!edits.length && <section className="harness-edit-card" aria-label={tUi('文件改动')}>
            <header><FileBadge path="changes.ts" /><div><strong>{tUi('已编辑 {0} 个文件', new Set(edits.map(edit => edit.relPath)).size)}</strong><span className="harness-file-stats"><b>+{edits.reduce((sum, edit) => sum + edit.added, 0).toLocaleString()}</b><i>-{edits.reduce((sum, edit) => sum + edit.removed, 0).toLocaleString()}</i></span></div></header>
            <div className="harness-edit-card__rows">{visibleEdits.map(edit => <button key={edit.undoId} className="harness-edit-row" type="button" {...hoverProps({ path: edit.relPath, edit }, true)} onClick={() => open({ path: edit.relPath, edit }, true)} aria-label={tUi('查看 {0} 的修改', harnessFileLabel(edit.relPath, workspaceRoot))}>
                <span>{harnessFileLabel(edit.relPath, workspaceRoot)}</span><span className="harness-file-stats"><b>+{edit.added.toLocaleString()}</b><i>-{edit.removed.toLocaleString()}</i></span>
            </button>)}</div>
            {more(editedFiles.length)}
            {editedFiles.length > FILES_COLLAPSED && <button className="harness-files-expand" type="button" aria-expanded={expanded} onClick={() => { closeHover(); setExpanded(!expanded); }}>{expanded ? tUi('收起文件') : tUi('全部 {0} 个文件', editedFiles.length)}<ChevronDown size={12} className={expanded ? 'is-open' : ''} /></button>}
        </section>}
        <div className="harness-file-cards">{visible.map(file => {
            const label = harnessFileLabel(file.path, workspaceRoot), name = label.split('/').pop() || label;
            return <article key={file.path} className="harness-file-card" data-file-kind={harnessFileType(file.path).kind}>
                <button type="button" className="harness-file-card__body" {...hoverProps(file, false)} onClick={() => open(file)} aria-label={tUi('预览 {0}', name)}>
                    <FileBadge path={file.path} /><span><strong>{name}</strong><FileCardSummary file={file} root={workspaceRoot} /></span>
                </button>
                <span className="harness-file-card__actions"><button type="button" disabled={!workspaceRoot} onClick={() => reveal(file)} title={tUi('在文件夹中显示')} aria-label={tUi('在文件夹中显示 {0}', name)}><FolderOpen size={14} /></button><button type="button" aria-label={tUi('{0} 的更多操作', name)} aria-haspopup="menu" aria-expanded={menu?.file.path === file.path} onClick={event => { closeHover(); setMenu(menu?.file.path === file.path ? null : { file, element: event.currentTarget, diffOnly: false }); }}><ChevronDown size={11} /></button></span>
            </article>;
        })}</div>
        {editedFiles.length <= FILES_COLLAPSED && more(files.length)}
        {files.length > FILES_COLLAPSED && editedFiles.length <= FILES_COLLAPSED && <button className="harness-files-expand" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? tUi('收起文件') : tUi('全部 {0} 个文件', files.length)}<ChevronDown size={12} /></button>}
        {hover && createPortal(<div ref={popupRef} className={`harness-file-popover${theme.isDark ? '' : ' is-light'}`} role="dialog" aria-label={tUi('文件预览')} style={{ ...theme.vars, ...popoverPosition(hover.element) } as CSSProperties} onMouseEnter={cancelTimer} onMouseLeave={queueClose} onFocus={cancelTimer} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) queueClose(); }} onWheel={event => event.stopPropagation()}>
            <div className="harness-file-popover__path">{resolveLocalSkillClickTarget(workspaceRoot, hover.file.path)}</div>
            <FileHoverContent key={`${workspaceRoot}:${hover.file.path}:${hover.file.edit?.undoId}:${hover.diffOnly}`} file={hover.file} root={workspaceRoot} diffOnly={hover.diffOnly} />
        </div>, document.body)}
        {menu && createPortal(<div id={id} ref={menuRef} className="harness-file-menu" role="menu" aria-label={tUi('文件操作')} style={{ ...theme.vars, ...popoverPosition(menu.element, true) } as CSSProperties} onKeyDown={event => {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Tab'].includes(event.key)) return;
            if (event.key === 'Tab') { closeMenu(); return; }
            event.preventDefault();
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
        }}>
            <button type="button" role="menuitem" onClick={() => open(menu.file)}>{tUi('预览文件')}</button>
            {menu.file.edit && <button type="button" role="menuitem" disabled={!onReviewFile} onClick={() => open(menu.file, true)}>{tUi('查看修改')}</button>}
            {['document', 'code', 'sheet'].includes(harnessFileType(menu.file.path).kind) && !/\.(docx?|xlsx?|ods)$/i.test(menu.file.path) && <button type="button" role="menuitem" disabled={!workspaceRoot} onClick={() => copy(menu.file, true)}><Copy size={13} />{tUi('复制内容')}</button>}
            <button type="button" role="menuitem" onClick={() => copy(menu.file)}>{tUi('复制路径')}</button>
            <button type="button" role="menuitem" disabled={!workspaceRoot} onClick={() => reveal(menu.file)}>{tUi('在文件夹中显示')}</button>
        </div>, document.body)}
    </div>;
}
