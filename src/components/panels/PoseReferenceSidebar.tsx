import React, { memo, useId, useMemo, useState, useRef, useEffect, useLayoutEffect, useDeferredValue } from 'react';
import { createPortal } from 'react-dom';
import { X, Search, Plus, Folder, FolderOpen, Upload, Star, ChevronDown, ChevronRight, Trash2, ImageIcon, Eye, EyeOff, ArrowDownAZ, ArrowUpAZ, Expand, Loader2, RefreshCw, LayoutGrid, RectangleHorizontal, RectangleVertical, List, Film, Music, File } from 'lucide-react';
import type { PoseReferenceItem } from '../../config/poseReferenceLibrary';
import type { EagleFolder } from '../../services/eagleService';
import { findEagleFolderById } from '../../services/eagleService';
import { VirtualList } from '../UI/VirtualList';
import { Lightbox } from '../UI/Lightbox';
import { EagleFilePreview } from './EagleFilePreview';
import { NodeParamDropdown, type NodeDropdownActive } from '../UI/NodeParamDropdown';
import './PoseReferenceSidebar.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface PoseReferenceSidebarProps {
    isOpen: boolean;
    isDark: boolean;
    items: PoseReferenceItem[];
    loading: boolean;
    error: string | null;
    folderPath: string | null;
    folderPaths: string[];
    isTauri: boolean;
    favoritedIds: Set<string>;
    dataSource?: 'local' | 'eagle';
    eagleFolders?: EagleFolder[];
    currentEagleFolderId?: string | null;
    eagleTotalCount?: number;
    eagleLoadCount?: number;
    onShowAllEagle?: () => void;
    onClose: () => void;
    onChooseFolder: () => void;
    onSwitchFolder: (path: string) => void;
    onRemoveCurrentFolder: () => void;
    onClearFolder: () => void;
    onSelectFiles?: (files: File[]) => void;
    onInsertPose: (item: PoseReferenceItem) => void | Promise<void>;
    onToggleFavorite: (id: string) => void;
    onConnectEagle?: (refresh?: boolean) => void;
    onSwitchEagleFolder?: (folderId: string) => void;
    onSwitchToLocal?: () => void;
    getPreviewUrl?: (item: PoseReferenceItem) => Promise<string | null>;
    getContentUrl?: (item: PoseReferenceItem) => Promise<string | null>;
    onRevealFile?: (item: PoseReferenceItem) => Promise<void>;
}

const EAGLE_FOLDER_COLORS: Record<string, string> = { red: '#ef5350', orange: '#f5a623', yellow: '#d5bd36', green: '#36bd62', blue: '#4a9eff', purple: '#ac7ee1', gray: '#96999e' };
const EagleFolderRow: React.FC<{
    folder: EagleFolder;
    currentId: string | null;
    onSelect?: (id: string) => void;
    disabled: boolean;
}> = ({ folder, currentId, onSelect, disabled }) => {
    useUiLanguage();
    const [expanded, setExpanded] = useState(Boolean(folder.isExpand));
    const hasChildren = Boolean(folder.children?.length);
    const count = expanded ? folder.imageCount : folder.descendantImageCount ?? folder.imageCount;
    return <>
        <div className="pose-wall-folder-row" data-selected={folder.id === currentId}>
            {hasChildren ? <button type="button" className="pose-wall-chevron" aria-label={`${expanded ? '折叠' : '展开'} ${folder.name}`} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button> : <span className="pose-wall-chevron" />}
            <button type="button" className="pose-wall-nav-item" aria-label={folder.name} aria-current={folder.id === currentId ? 'page' : undefined} disabled={disabled} onClick={() => onSelect?.(folder.id)} title={folder.name}>{expanded ? <FolderOpen size={16} style={{ color: EAGLE_FOLDER_COLORS[folder.iconColor || ''] }} /> : <Folder size={16} style={{ color: EAGLE_FOLDER_COLORS[folder.iconColor || ''] }} />}<span>{folder.name}</span>{count != null && <small>{count.toLocaleString()}</small>}</button>
        </div>
        {expanded && <div className="pose-wall-folder-children">{folder.children?.map(child => <EagleFolderRow key={child.id} folder={child} currentId={currentId} onSelect={onSelect} disabled={disabled} />)}</div>}
    </>;
};

function usePosePreview(item: PoseReferenceItem, getPreviewUrl: PoseReferenceSidebarProps['getPreviewUrl']) {
    const [url, setUrl] = useState(item.imageUrl);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let cancelled = false;
        setUrl(item.imageUrl);
        setFailed(false);
        if (!item.imageUrl) {
            void Promise.resolve().then(() => getPreviewUrl?.(item)).catch(() => null).then(resolved => {
                if (cancelled) return;
                setUrl(resolved || '');
                setFailed(!resolved);
            });
        }
        return () => { cancelled = true; };
    }, [item, getPreviewUrl, attempt]);
    return { url, failed, fail: () => setFailed(true), retry: () => setAttempt(value => value + 1) };
}

const PoseCard = memo(function PoseCard({ item, getPreviewUrl, favorite, showNames, enlarge, onFavorite, onInsert, onPreview, onDrag }: {
    item: PoseReferenceItem;
    getPreviewUrl: PoseReferenceSidebarProps['getPreviewUrl'];
    favorite: boolean;
    showNames: boolean;
    enlarge: boolean;
    onFavorite: (id: string) => void;
    onInsert: (item: PoseReferenceItem) => void | Promise<void>;
    onPreview: (item: PoseReferenceItem) => void;
    onDrag: (dragging: boolean) => void;
}) {
    useUiLanguage();
    const media = usePosePreview(item, getPreviewUrl);
    const canInsert = item.kind !== 'file';
    const MediaIcon = item.kind === 'video' ? Film : item.kind === 'audio' ? Music : item.kind === 'file' ? File : ImageIcon;
    const dragFrame = useRef<number | null>(null);
    useEffect(() => () => { if (dragFrame.current != null) cancelAnimationFrame(dragFrame.current); }, []);
    return <div className="pose-wall-card" data-pose-id={item.id} draggable={canInsert}
        onDragStart={event => {
            if (!canInsert) { event.preventDefault(); return; }
            event.dataTransfer.setData('application/json', JSON.stringify({ type: 'pose-reference', itemId: item.id, title: item.title, filePath: item.filePath, imageUrl: item.imageUrl || undefined, mediaType: item.kind }));
            event.dataTransfer.effectAllowed = 'copy';
            // 等浏览器取得拖动快照后再让出画布，避免同步改变命中区域取消原生拖放。
            dragFrame.current = requestAnimationFrame(() => onDrag(true));
        }} onDragEnd={() => { if (dragFrame.current != null) cancelAnimationFrame(dragFrame.current); onDrag(false); }}>
        <button type="button" draggable={canInsert} className="pose-wall-image" aria-label={tUi("预览 {0}", item.title)} title={[item.title, item.ext?.toUpperCase(), item.tags?.join(' · '), item.annotation].filter(Boolean).join('\n')} onClick={() => onPreview(item)}>
            {media.url && !media.failed ? <img src={media.url} alt={item.title} draggable={canInsert} decoding="async" style={{ objectFit: enlarge ? 'contain' : 'scale-down' }} onError={media.fail} /> : <span className="pose-wall-placeholder"><MediaIcon size={28} /><span>{item.ext?.toUpperCase() || (media.failed ? tUi("预览暂不可用") : tUi("加载中…"))}</span></span>}
        </button>
        {media.failed && !item.noThumbnail && <button type="button" className="pose-wall-retry" aria-label={tUi("重试 {0}", item.title)} onClick={media.retry}><RefreshCw size={13} />{tUi("重试")}</button>}
        {item.ext && <span className="pose-wall-file-type"><MediaIcon size={11} />{item.ext.toUpperCase()}</span>}
        <button type="button" className="pose-wall-card-action pose-wall-favorite" data-active={favorite} aria-label={`${favorite ? '取消收藏' : '收藏'} ${item.title}`} title={favorite ? tUi("取消收藏") : tUi("收藏")} aria-pressed={favorite} onClick={() => onFavorite(item.id)}><Star size={14} fill={favorite ? 'currentColor' : 'none'} /></button>
        {canInsert && <button type="button" className="pose-wall-card-action pose-wall-insert" aria-label={tUi("插入画布 {0}", item.title)} title={tUi("插入画布")} onClick={() => void onInsert(item)}><Plus size={16} /></button>}
        {showNames && <div className="pose-wall-caption"><span title={item.title}>{item.title}</span><small title={item.category}>{item.category || tUi("未分类")}</small></div>}
    </div>;
});

function PosePreview({ item, getPreviewUrl, onClose, onInsert }: {
    item: PoseReferenceItem;
    getPreviewUrl: PoseReferenceSidebarProps['getPreviewUrl'];
    onClose: () => void;
    onInsert: () => void;
}) {
    useUiLanguage();
    const media = usePosePreview(item, getPreviewUrl);
    if (!media.url || media.failed) return <div className="pose-wall-preview-status" role="dialog" aria-label={tUi("图片预览")}><button type="button" aria-label={tUi("关闭图片预览")} onClick={onClose}><X size={20} /></button><ImageIcon size={36} /><p>{media.failed ? tUi("暂时无法加载预览") : tUi("正在加载预览…")}</p>{media.failed && <button type="button" onClick={media.retry}>{tUi("重试")}</button>}</div>;
    return <Lightbox item={{ id: item.id, type: 'image', url: media.url, title: item.title, preferDisplayUrls: true }} onClose={onClose} onSendToCanvas={onInsert} showPromptCopy={false} />;
}

const PoseReferenceSidebarComponent: React.FC<PoseReferenceSidebarProps> = ({
    isOpen, isDark, items, loading, error, folderPath, folderPaths, isTauri, favoritedIds,
    dataSource = 'local', eagleFolders = [], currentEagleFolderId = null,
    onClose, onChooseFolder, onSwitchFolder, onRemoveCurrentFolder, onClearFolder,
    onSelectFiles, onInsertPose, onToggleFavorite, onConnectEagle, onSwitchEagleFolder,
    onSwitchToLocal, getPreviewUrl, getContentUrl, onRevealFile, eagleTotalCount, eagleLoadCount, onShowAllEagle,
}) => {
    useUiLanguage();
    const [search, setSearch] = useState('');
    const deferredSearch = useDeferredValue(search);
    const [viewMode, setViewMode] = useState<'all' | 'favorites'>('all');
    const [layoutMode, setLayoutMode] = useState<'grid' | 'landscape' | 'portrait' | 'list'>('grid');
    const [category, setCategory] = useState<string | null>(null);
    const [thumbSize, setThumbSize] = useState(144);
    const [showNames, setShowNames] = useState(true);
    const [enlarge, setEnlarge] = useState(true);
    const [sort, setSort] = useState<'original' | 'asc' | 'desc'>('original');
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const sortScopeId = useId();
    const [preview, setPreview] = useState<PoseReferenceItem | null>(null);
    const [dragging, setDragging] = useState(false);
    const [viewport, setViewport] = useState({ width: 900, height: 600 });
    const dialogRef = useRef<HTMLDivElement>(null);
    const listHostRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const previewRef = useRef(preview);
    previewRef.current = preview;

    useLayoutEffect(() => {
        if (!isOpen || !listHostRef.current) return;
        const host = listHostRef.current;
        const measure = () => setViewport({ width: host.clientWidth, height: host.clientHeight });
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(host);
        return () => observer.disconnect();
    }, [isOpen]);

    useEffect(() => {
        setCategory(null);
        setPreview(null);
        setActiveDropdown(null);
    }, [folderPath, currentEagleFolderId, dataSource]);

    useEffect(() => {
        if (!isOpen) return;
        const previousFocus = document.activeElement as HTMLElement | null;
        searchRef.current?.focus();
        const containFocus = (event: KeyboardEvent) => {
            if (!dialogRef.current?.getClientRects().length) return;
            const sortMenu = document.querySelector<HTMLElement>('.pose-wall-sort-menu');
            if (event.key === 'Escape' && sortMenu) {
                event.preventDefault();
                event.stopImmediatePropagation();
                setActiveDropdown(null);
                dialogRef.current.querySelector<HTMLButtonElement>('.pose-wall-sort button')?.focus({ preventScroll: true });
                return;
            }
            if (event.key === 'Escape' && !document.querySelector('.sketch-lightbox-overlay')) {
                event.preventDefault();
                event.stopImmediatePropagation();
                if (previewRef.current) setPreview(null);
                else onClose();
            }
            if (event.key !== 'Tab' || previewRef.current) return;
            const selector = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]';
            const elements = [...dialogRef.current.querySelectorAll<HTMLElement>(selector), ...(sortMenu?.querySelectorAll<HTMLElement>(selector) ?? [])];
            const focusable = elements.filter(element => element.getClientRects().length);
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        };
        document.addEventListener('keydown', containFocus, true);
        return () => {
            document.removeEventListener('keydown', containFocus, true);
            if (previousFocus?.isConnected) previousFocus.focus();
        };
    }, [isOpen, onClose]);

    useEffect(() => {
        if (!dragging) return;
        const finish = () => setDragging(false);
        window.addEventListener('dragend', finish);
        window.addEventListener('drop', finish);
        return () => { window.removeEventListener('dragend', finish); window.removeEventListener('drop', finish); };
    }, [dragging]);

    const categories = useMemo(() => {
        const counts = new Map<string, number>();
        items.forEach(item => { const key = item.category || '未分类'; counts.set(key, (counts.get(key) || 0) + 1); });
        return [...counts];
    }, [items]);
    const favoriteCount = useMemo(() => items.reduce((count, item) => count + Number(favoritedIds.has(item.id)), 0), [items, favoritedIds]);
    const filteredItems = useMemo(() => {
        const keyword = deferredSearch.trim().toLowerCase();
        const list = items.filter(item => (viewMode !== 'favorites' || favoritedIds.has(item.id)) && (!category || (item.category || '未分类') === category) && (!keyword || `${item.title} ${item.category} ${item.ext || ''} ${item.tags?.join(' ') || ''} ${item.annotation || ''}`.toLowerCase().includes(keyword)));
        if (sort !== 'original') list.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN', { numeric: true }) * (sort === 'asc' ? 1 : -1));
        return list;
    }, [items, deferredSearch, viewMode, category, favoritedIds, sort]);
    const isList = layoutMode === 'list';
    const columns = isList ? 1 : Math.max(1, Math.floor((viewport.width + 12) / (thumbSize + 12)));
    const tileWidth = Math.max(1, (viewport.width - (columns - 1) * 12) / columns);
    const imageHeight = isList ? Math.max(64, thumbSize / 2) : tileWidth / (layoutMode === 'landscape' ? 1.6 : layoutMode === 'portrait' ? .75 : 1);
    const rowHeight = imageHeight + (!isList && showNames ? 44 : 0) + 12;
    const rows = useMemo(() => Array.from({ length: Math.ceil(filteredItems.length / columns) }, (_, index) => ({ id: filteredItems[index * columns].id, items: filteredItems.slice(index * columns, (index + 1) * columns) })), [filteredItems, columns]);
    const currentFolderName = dataSource === 'eagle'
        ? (findEagleFolderById(eagleFolders, currentEagleFolderId || '')?.name || 'Eagle 素材库')
        : (folderPath?.split(/[/\\]/).filter(Boolean).pop() || '本地图片');
    const viewKey = [dataSource, folderPath, currentEagleFolderId, category, deferredSearch, viewMode, layoutMode, sort, columns, thumbSize, showNames].join('|');

    if (!isOpen) return null;

    return <div className={`pose-wall-overlay ${isDark ? 'pose-wall-dark' : 'pose-wall-light'}${dragging ? ' is-dragging' : ''}`} onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
        <div ref={dialogRef} className="pose-wall-dialog" role="dialog" aria-modal="true" aria-labelledby="pose-wall-title" onKeyDown={event => { if (!preview) event.stopPropagation(); }} onWheel={event => event.stopPropagation()} onDragOver={event => event.stopPropagation()} onDrop={event => event.stopPropagation()}>
            <header className="pose-wall-header">
                <div className="pose-wall-heading"><div><h2 id="pose-wall-title">{tUi(dataSource === 'eagle' ? "Eagle 素材库" : "本地素材库")}</h2><p>{tUi("浏览、收藏，将灵感放入画布")}</p></div></div>
                <button type="button" className="pose-wall-icon pose-wall-close" aria-label={tUi(dataSource === 'eagle' ? "关闭 Eagle 素材库" : "关闭本地素材库")} title={tUi("关闭 · Esc")} onClick={onClose}><X size={19} /></button>
            </header>
            <div className="pose-wall-body">
                <aside className="pose-wall-sidebar" data-source={dataSource} aria-label={tUi("素材目录")}>
                    <div className="pose-wall-nav-top">
                        <button type="button" className="pose-wall-nav-item" aria-current={viewMode === 'all' && !category && (dataSource !== 'eagle' || !currentEagleFolderId) ? 'page' : undefined} onClick={() => { setViewMode('all'); setCategory(null); if (dataSource === 'eagle') onShowAllEagle?.(); }}><ImageIcon size={16} /><span>{tUi("全部素材")}</span><small>{dataSource === 'eagle' ? eagleTotalCount ?? items.length : items.length}</small></button>
                        <button type="button" className="pose-wall-nav-item" aria-current={viewMode === 'favorites' ? 'page' : undefined} onClick={() => { setViewMode('favorites'); setCategory(null); if (dataSource === 'eagle') onShowAllEagle?.(); }}><Star size={16} /><span>{tUi("收藏")}</span><small>{favoriteCount}</small></button>
                    </div>
                    {dataSource !== 'eagle' && <div className="pose-wall-directory-title"><span>{tUi("文件夹")}</span><button type="button" className="pose-wall-icon" aria-label={isTauri ? tUi("添加文件夹") : tUi("选择图片")} title={isTauri ? tUi("添加文件夹") : tUi("选择图片")} disabled={loading} onClick={isTauri ? onChooseFolder : () => fileInputRef.current?.click()}><Plus size={16} /></button></div>}
                    <nav className="pose-wall-folders custom-scrollbar">
                        {dataSource === 'eagle' ? eagleFolders.map(folder => <EagleFolderRow key={folder.id} folder={folder} currentId={currentEagleFolderId} onSelect={id => { setViewMode('all'); setCategory(null); onSwitchEagleFolder?.(id); }} disabled={loading} />) : <>
                            {folderPaths.map(path => <button type="button" key={path} className="pose-wall-nav-item" aria-current={path === folderPath ? 'page' : undefined} disabled={loading} title={path} onClick={() => onSwitchFolder(path)}><FolderOpen size={15} /><span>{path.split(/[/\\]/).filter(Boolean).pop() || path}</span></button>)}
                            {categories.length > 0 && <div className="pose-wall-categories"><div className="pose-wall-section-label">{tUi("当前目录分类")}</div>{categories.map(([name, count]) => <button type="button" key={name} className="pose-wall-nav-item" aria-current={category === name ? 'page' : undefined} onClick={() => { setCategory(name); setViewMode('all'); }} title={name}><Folder size={14} /><span>{name}</span><small>{count}</small></button>)}</div>}
                            {!folderPaths.length && !items.length && <p className="pose-wall-directory-empty">{tUi("添加文件夹，开始浏览本地图片。")}</p>}
                        </>}
                    </nav>
                    <div className="pose-wall-sidebar-bottom">
                        <div className="pose-wall-source" aria-label={tUi("素材来源")}>
                            <button type="button" aria-label={tUi("本地文件夹")} title={tUi("本地文件夹")} aria-pressed={dataSource === 'local'} onClick={onSwitchToLocal} disabled={loading && dataSource === 'local'}>{tUi("本地")}</button>
                            {isTauri && onConnectEagle && <button type="button" aria-label={tUi("Eagle 素材库")} title={tUi("Eagle 素材库")} aria-pressed={dataSource === 'eagle'} onClick={() => { if (dataSource !== 'eagle') onConnectEagle(false); }} disabled={loading}>Eagle</button>}
                        </div>
                        <button type="button" className="pose-wall-add" disabled={loading} onClick={dataSource === 'eagle' ? () => onConnectEagle?.() : isTauri ? onChooseFolder : () => fileInputRef.current?.click()}>{loading ? <Loader2 size={15} className="animate-spin" /> : dataSource === 'eagle' ? <RefreshCw size={15} /> : isTauri ? <FolderOpen size={15} /> : <Upload size={15} />}{dataSource === 'eagle' ? tUi("刷新 Eagle") : isTauri ? tUi("添加文件夹") : tUi("选择图片")}</button>
                        {dataSource === 'local' && folderPaths.length > 0 && <div className="pose-wall-folder-actions"><button type="button" disabled={loading} title={tUi("从列表移除当前文件夹，原文件不受影响")} onClick={onRemoveCurrentFolder}><Trash2 size={12} />{tUi("移除当前")}</button><button type="button" disabled={loading} title={tUi("清除文件夹列表，原文件不受影响")} onClick={onClearFolder}>{tUi("清除列表")}</button></div>}
                    </div>
                </aside>
                <main className="pose-wall-main">
                    <div className="pose-wall-toolbar">
                        <label className="pose-wall-search"><Search size={16} /><input ref={searchRef} aria-label={tUi("搜索素材")} placeholder={tUi("搜索名称或分类…")} value={search} onChange={event => setSearch(event.target.value)} />{search && <button type="button" aria-label={tUi("清除搜索")} onClick={() => setSearch('')}><X size={14} /></button>}</label>
                        <div className="pose-wall-view-tools">
                            <div className="pose-wall-layout-switch" role="group" aria-label={tUi("浏览方式")}>
                                <button type="button" className="pose-wall-icon" aria-label={tUi("方格浏览")} title={tUi("方格浏览")} aria-pressed={layoutMode === 'grid'} onClick={() => setLayoutMode('grid')}><LayoutGrid size={15} /></button>
                                <button type="button" className="pose-wall-icon" aria-label={tUi("横向浏览")} title={tUi("横向浏览")} aria-pressed={layoutMode === 'landscape'} onClick={() => setLayoutMode('landscape')}><RectangleHorizontal size={16} /></button>
                                <button type="button" className="pose-wall-icon" aria-label={tUi("竖向浏览")} title={tUi("竖向浏览")} aria-pressed={layoutMode === 'portrait'} onClick={() => setLayoutMode('portrait')}><RectangleVertical size={16} /></button>
                                <button type="button" className="pose-wall-icon" aria-label={tUi("列表浏览")} title={tUi("列表浏览")} aria-pressed={isList} onClick={() => setLayoutMode('list')}><List size={16} /></button>
                            </div>
                            <label className="pose-wall-size" title={tUi("缩略图大小")}><ImageIcon size={14} /><input aria-label={tUi("缩略图大小")} type="range" min={80} max={240} step={8} value={thumbSize} onChange={event => setThumbSize(Number(event.target.value))} /><span>{thumbSize}</span></label>
                            <button type="button" className="pose-wall-icon" aria-label={tUi("显示文件名")} title={isList ? tUi("列表始终显示文件名") : showNames ? tUi("隐藏文件名") : tUi("显示文件名")} aria-pressed={showNames || isList} disabled={isList} onClick={() => setShowNames(!showNames)}>{showNames || isList ? <Eye size={16} /> : <EyeOff size={16} />}</button>
                            <button type="button" className="pose-wall-icon" aria-label={tUi("允许放大小图")} title={tUi("允许放大小图")} aria-pressed={enlarge} onClick={() => setEnlarge(!enlarge)}><Expand size={16} /></button>
                            <div className="pose-wall-sort">{sort === 'desc' ? <ArrowUpAZ size={15} /> : <ArrowDownAZ size={15} />}
                                <NodeParamDropdown scopeId={sortScopeId} dropdownType="sort" value={sort}
                                    options={[{ value: 'original', label: '默认排序' }, { value: 'asc', label: '名称正序' }, { value: 'desc', label: '名称倒序' }]}
                                    isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown}
                                    onSelect={value => setSort(value as typeof sort)} ariaLabel="素材排序"
                                    menuAlign="end" menuPlacement="auto" trackAnchorAnimation={false}
                                    menuClassName="settings-model-select-menu pose-wall-sort-menu" />
                            </div>
                        </div>
                    </div>
                    <div className="pose-wall-location"><FolderOpen size={14} /><span title={folderPath || currentFolderName}>{currentFolderName}{category ? ` / ${category}` : viewMode === 'favorites' ? tUi(" / 收藏") : ''}</span><small>{filteredItems.length}{tUi(dataSource === 'eagle' ? " 项" : " 张")}</small></div>
                    {error && <div className="pose-wall-error" role="alert">{error}</div>}
                    <div ref={listHostRef} className="pose-wall-list-host" data-source={dataSource} data-layout={layoutMode} aria-busy={loading || search !== deferredSearch}>
                        {loading ? <div className="pose-wall-empty" role="status"><Loader2 size={28} className="animate-spin" /><p>{tUi("正在加载素材…")}{dataSource === 'eagle' && eagleLoadCount ? ` ${eagleLoadCount.toLocaleString()}` : ''}</p></div> : !filteredItems.length ? <div className="pose-wall-empty"><ImageIcon size={42} /><h3>{items.length ? tUi("没有找到匹配的素材") : tUi("把本地图片放进你的灵感库")}</h3><p>{items.length ? tUi("换个关键词，或查看全部素材。") : dataSource === 'eagle' ? tUi("连接 Eagle 后，在左侧选择文件夹。") : tUi("选择文件夹后，就可以在这里上下浏览、预览和插入画布。")}</p>{items.length ? <button type="button" onClick={() => { setSearch(''); setCategory(null); setViewMode('all'); }}>{tUi("查看全部素材")}</button> : <button type="button" onClick={dataSource === 'eagle' ? () => onConnectEagle?.() : isTauri ? onChooseFolder : () => fileInputRef.current?.click()}>{dataSource === 'eagle' ? tUi("连接 Eagle") : isTauri ? tUi("添加文件夹") : tUi("选择图片")}</button>}</div> : <VirtualList key={viewKey} items={rows} itemHeight={rowHeight} containerHeight={viewport.height} overscan={2} className="pose-wall-scroll custom-scrollbar" renderItem={row => <div className="pose-wall-row" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, height: rowHeight - 12 }}>{row.items.map(item => <PoseCard key={item.id} item={item} getPreviewUrl={getPreviewUrl} favorite={favoritedIds.has(item.id)} showNames={showNames || isList} enlarge={enlarge} onFavorite={onToggleFavorite} onInsert={onInsertPose} onPreview={setPreview} onDrag={setDragging} />)}</div>} />}
                    </div>
                    <footer className="pose-wall-footer"><span>{tUi("显示 ")}{filteredItems.length} / {items.length}{tUi(dataSource === 'eagle' ? " 项" : " 张")}</span><span>{tUi("点击预览 · ＋ 插入 · 拖入画布")}</span></footer>
                </main>
            </div>
            <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/bmp" multiple hidden onChange={event => { if (event.target.files?.length) onSelectFiles?.(Array.from(event.target.files)); event.target.value = ''; }} />
        </div>
        {preview && createPortal(<div className={`pose-wall-preview ${isDark ? 'pose-wall-dark' : 'pose-wall-light'}`}>{preview.kind && preview.kind !== 'image' ? <EagleFilePreview key={preview.id} item={preview} getContentUrl={getContentUrl} getPreviewUrl={getPreviewUrl} onReveal={onRevealFile} onClose={() => setPreview(null)} onInsert={() => void onInsertPose(preview)} /> : <PosePreview key={preview.id} item={preview} getPreviewUrl={preview.id.startsWith('eagle:') && getContentUrl ? getContentUrl : getPreviewUrl} onClose={() => setPreview(null)} onInsert={() => void onInsertPose(preview)} />}</div>, document.body)}
    </div>;
};

export const PoseReferenceSidebar = memo(PoseReferenceSidebarComponent);
export default PoseReferenceSidebar;
