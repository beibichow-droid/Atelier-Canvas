import { ChevronDown, ChevronsDownUp, ChevronsUpDown, Columns3, Folder, FolderOpen, FolderTree, LayoutGrid, Minus, Plus, RefreshCw, Search, Square } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { WorkspaceFileTile, type WorkspaceTileLayout } from './WorkspaceFileTile';
import { filterWorkspaceFiles, groupFilesByFolder, type WorkspaceFile } from './workspaceFiles';
import { diskGroupTitle, isAssetFolderGroup } from './workspaceDiskFiles';
import type { AssetGroup } from './workspaceAssetGroups';
import { WorkspaceHoverCard } from './WorkspaceHoverCard';
import { WorkspaceJustifiedMedia } from './WorkspaceJustifiedMedia';
import { WorkspaceMediaStrip } from './WorkspaceMediaStrip';

type GridStyle = 'square' | 'masonry';
const GRID_STYLE_KEY = 'qiaodoumayi_project_workspace_grid_style';
const HOVER_DELAY_MS = 450;
/** 素材卡里的缩略图高度，对齐小卡片，不撑满整行。 */
const CARD_ROW = 88;
/** 瀑布流行高，随底部缩放。 */
const MASONRY_ROW = 140;

function documentLabel(file: WorkspaceFile, groupTitle: string): string {
    if (!/^设定\.md$/i.test(file.name)) return file.name;
    const owner = diskGroupTitle(groupTitle).trim();
    return owner ? `${owner}·设定` : file.name;
}

function assetName(file: WorkspaceFile, groupTitle: string): string {
    const fromFile = file.name.replace(/\.[^.]+$/, '');
    if (!isAssetFolderGroup(groupTitle)) return fromFile || diskGroupTitle(groupTitle);
    const short = diskGroupTitle(groupTitle).split(/[·•]/)[0].trim();
    return /^(himg|hvid|resource)[-_0-9a-f]/i.test(fromFile) ? short : fromFile || short;
}

function readGridStyle(): GridStyle {
    try { return localStorage.getItem(GRID_STYLE_KEY) === 'masonry' ? 'masonry' : 'square'; } catch { return 'square'; }
}

const ZOOM_STEPS = [0.6, 0.8, 1, 1.25, 1.5];
/** 宫格基准格子 120px（Flova 方格）；缩放同时作用于宫格、瀑布流和列表里的素材行。 */
const GRID_BASE = 120;

/**
 * 左栏：按分组列出工作区文件和画布节点。
 * 列表 = 一行一个文件（导航栏样式）；宫格 = 缩略图卡片。分组可折叠，折叠状态只在本次打开内保留。
 */
export function WorkspaceFileCatalog({ files, groups: assetGroups, layout, rootPath, revision, selectedId, loading, onSelect, onOpen, onRefresh, onReveal, onToggleNavigator, onFolderMenu, onDragFile }: {
    files: readonly WorkspaceFile[];
    /** 资产组（角色、场景、道具各一组）；不传时按文件夹分组。 */
    groups?: readonly AssetGroup[];
    layout: WorkspaceTileLayout;
    rootPath: string | null;
    revision: number;
    selectedId: string | null;
    loading?: boolean;
    onSelect: (id: string) => void;
    /** 双击素材：打开灯箱。 */
    onOpen?: (id: string, anchor: HTMLElement) => void;
    onRefresh: () => void;
    onReveal?: () => void;
    onToggleNavigator?: () => void;
    /** 右键文件夹。 */
    onFolderMenu?: (group: AssetGroup, point: { x: number; y: number }) => void;
    onDragFile?: (file: WorkspaceFile, event: React.DragEvent) => void;
}) {
    useUiLanguage();
    const [query, setQuery] = useState('');
    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
    const [zoomIndex, setZoomIndex] = useState(2);
    const [gridStyle, setGridStyleState] = useState<GridStyle>(readGridStyle);
    const setGridStyle = (next: GridStyle) => { setGridStyleState(next); try { localStorage.setItem(GRID_STYLE_KEY, next); } catch { /* 不记忆 */ } };
    const [hover, setHover] = useState<{ id: string; anchor: HTMLElement } | null>(null);
    const hoverTimer = useRef<ReturnType<typeof setTimeout>>();
    // 宫格才有悬停信息卡（列表里鼠标经过太频繁）；滚动时立即收起。
    const onHover = useCallback((id: string | null, anchor: HTMLElement | null) => {
        clearTimeout(hoverTimer.current);
        if (!id || !anchor) { setHover(null); return; }
        hoverTimer.current = setTimeout(() => setHover({ id, anchor }), HOVER_DELAY_MS);
    }, []);
    useEffect(() => () => clearTimeout(hoverTimer.current), []);
    const hoverFile = hover ? files.find(file => file.id === hover.id) : undefined;
    const groups = useMemo<AssetGroup[]>(() => {
        if (!assetGroups) return groupFilesByFolder(filterWorkspaceFiles(files, query));
        const shown = new Set(filterWorkspaceFiles(files, query).map(file => file.id));
        return assetGroups.map(group => ({ ...group, files: group.files.filter(file => shown.has(file.id)) })).filter(group => group.files.length);
    }, [assetGroups, files, query]);
    // 瀑布流仍按文件平铺；列表和宫格都按文件夹排。
    const flat = useMemo(() => {
        const all = groups.flatMap(group => group.files);
        return [...all.filter(file => file.kind !== 'document'), ...all.filter(file => file.kind === 'document')];
    }, [groups]);
    const zoom = ZOOM_STEPS[zoomIndex];
    const toggle = (key: string) => setCollapsed(current => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    });
    const allCollapsed = groups.length > 0 && groups.every(group => collapsed.has(group.key));
    const handleFoldAll = () => setCollapsed(allCollapsed ? new Set() : new Set(groups.map(group => group.key)));

    return (
        <section className="pw-catalog" data-testid="project-workspace-catalog" aria-label={tUi('项目文件')}>
            <header className="pw-pane-head">
                {onToggleNavigator ? <button type="button" className="pw-icon-btn" aria-label={tUi('导航栏')} onClick={onToggleNavigator}><FolderTree size={15} /></button> : null}
                <strong>{tUi('项目文件')}</strong>
                <span className="pw-pane-head__count">{files.length}</span>
                <span className="pw-pane-head__spacer" />
                {layout === 'grid' ? (
                    <div className="pw-grid-style" role="radiogroup" aria-label={tUi('宫格样式')}>
                        <button type="button" role="radio" aria-checked={gridStyle === 'square'} className={`pw-icon-btn${gridStyle === 'square' ? ' is-active' : ''}`} aria-label={tUi('方格')} onClick={() => setGridStyle('square')}><Square size={14} /></button>
                        <button type="button" role="radio" aria-checked={gridStyle === 'masonry'} className={`pw-icon-btn${gridStyle === 'masonry' ? ' is-active' : ''}`} aria-label={tUi('瀑布流')} onClick={() => setGridStyle('masonry')}><Columns3 size={14} /></button>
                    </div>
                ) : null}
                {layout !== 'grid' && groups.length ? (
                    <button type="button" className="pw-icon-btn" aria-label={tUi(allCollapsed ? '全部展开' : '全部折叠')} aria-pressed={allCollapsed} onClick={handleFoldAll}>
                        {allCollapsed ? <ChevronsUpDown size={14} /> : <ChevronsDownUp size={14} />}
                    </button>
                ) : null}
                <button type="button" className="pw-icon-btn" aria-label={tUi('刷新文件')} disabled={loading} onClick={onRefresh}><RefreshCw size={14} className={loading ? 'pw-spin' : undefined} /></button>
                {onReveal ? <button type="button" className="pw-icon-btn" aria-label={tUi('打开工作区文件夹')} onClick={onReveal}><FolderOpen size={14} /></button> : null}
            </header>
            <label className="pw-search">
                <Search size={14} aria-hidden />
                <input type="search" value={query} placeholder={tUi('搜索项目文件')} aria-label={tUi('搜索项目文件')} onChange={event => setQuery(event.target.value)} />
            </label>
            <div className="pw-catalog__scroll" style={{ '--pw-tile': `${Math.round(GRID_BASE * zoom)}px` } as CSSProperties} onScroll={() => onHover(null, null)}>
                {!groups.length ? (
                    <p className="pw-empty">{query ? tUi('没有匹配的文件') : loading ? tUi('正在读取工作区…') : tUi('这里还没有文件。让右侧对话写文档或生成素材，或在画布上创建文字、图片节点。')}</p>
                ) : layout === 'grid' && gridStyle !== 'masonry' ? (
                    <div className="pw-asset-grid">
                        {flat.map(file => {
                            const groupTitle = groups.find(group => group.files.some(item => item.id === file.id))?.title || file.group;
                            return file.kind === 'document' ? (
                                <div key={file.id} className="pw-asset-tile" data-pw-file-id={file.id}>
                                    <span className="pw-asset-tile__name" title={file.relPath || file.name}>{documentLabel(file, groupTitle)}</span>
                                    <button type="button" className={`pw-doc-card${file.id === selectedId ? ' is-selected' : ''}`} data-pw-file-id={file.id} aria-label={documentLabel(file, groupTitle)} onClick={() => onSelect(file.id)}
                                        draggable={!!onDragFile} onDragStart={onDragFile ? event => onDragFile(file, event) : undefined}>
                                        <span className="pw-doc-card__page" aria-hidden />
                                    </button>
                                </div>
                            ) : (
                                <div key={file.id} className="pw-asset-tile">
                                    <span className="pw-asset-tile__name" title={assetName(file, groupTitle)}>{assetName(file, groupTitle)}</span>
                                    <WorkspaceFileTile file={file} rootPath={rootPath} revision={revision} layout="media" style={{ width: '100%', height: Math.round(GRID_BASE * zoom) }}
                                        selected={file.id === selectedId} onSelect={onSelect} onOpen={onOpen} onHover={onHover} onDragStart={onDragFile} />
                                </div>
                            );
                        })}
                    </div>
                ) : layout === 'grid' && gridStyle === 'masonry' ? (
                    <div className="pw-group__items is-masonry">
                        <WorkspaceJustifiedMedia files={flat} rowHeight={Math.round(MASONRY_ROW * zoom)} rootPath={rootPath} revision={revision}
                            selectedId={selectedId} onSelect={onSelect} onOpen={onOpen} onHover={onHover} onDragFile={onDragFile} />
                    </div>
                ) : groups.map(group => {
                    const closed = collapsed.has(group.key);
                    const documents = group.files.filter(file => file.kind === 'document');
                    const media = group.files.filter(file => file.kind !== 'document');
                    const setting = documents.find(file => /^设定\.md$/i.test(file.name));
                    const extras = documents.filter(file => file !== setting);
                    const mediaLabel = (isAssetFolderGroup(group.title) ? diskGroupTitle(group.title).split(/[·•]/)[0].trim() : media[0]?.name || diskGroupTitle(group.title)).replace(/\.[^.]+$/, '');
                    return (
                        <div key={group.key} className="pw-group" data-group-source={group.source}>
                            <button type="button" className="pw-group__head" aria-expanded={!closed} onClick={() => toggle(group.key)}
                                onContextMenu={onFolderMenu ? event => { event.preventDefault(); event.stopPropagation(); onFolderMenu(group, { x: event.clientX, y: event.clientY }); } : undefined}>
                                <ChevronDown size={13} className={closed ? 'is-closed' : undefined} aria-hidden />
                                {group.source === 'canvas' ? <LayoutGrid size={14} aria-hidden /> : closed ? <Folder size={14} aria-hidden /> : <FolderOpen size={14} aria-hidden />}
                                <span title={group.title}>{tUi(diskGroupTitle(group.title))}</span>
                                <small>{group.files.length}</small>
                            </button>
                            {closed ? null : (
                                <>
                                    {media.length ? (
                                        <div className="pw-media-card">
                                            <div className="pw-media-card__head">
                                                <span>{mediaLabel}</span>
                                                {setting ? <button type="button" className={`pw-setting-chip${setting.id === selectedId ? ' is-selected' : ''}`} data-pw-file-id={setting.id} title={setting.relPath || setting.name} onClick={() => onSelect(setting.id)}>{documentLabel(setting, group.title)}</button> : null}
                                            </div>
                                            <WorkspaceMediaStrip files={media} rowHeight={Math.round(CARD_ROW * zoom)} rootPath={rootPath} revision={revision}
                                                selectedId={selectedId} onSelect={onSelect} onOpen={onOpen} onDragFile={onDragFile} />
                                        </div>
                                    ) : null}
                                    {extras.length ? (
                                        <div className="pw-doc-list">
                                            {extras.map(file => (
                                                <div key={file.id} className="pw-asset-tile" data-pw-file-id={file.id}>
                                                    <span className="pw-asset-tile__name" title={file.name}>{file.name}</span>
                                                    <button type="button" className={`pw-doc-card${file.id === selectedId ? ' is-selected' : ''}`} data-pw-file-id={file.id} aria-label={file.name} onClick={() => onSelect(file.id)}
                                                        draggable={!!onDragFile} onDragStart={onDragFile ? event => onDragFile(file, event) : undefined}>
                                                        <span className="pw-doc-card__page" aria-hidden />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    ) : null}
                                </>
                            )}
                        </div>
                    );
                })}
            </div>
            {hoverFile && hover && layout === 'grid' ? <WorkspaceHoverCard file={hoverFile} anchor={hover.anchor} rootPath={rootPath} /> : null}
            {groups.length ? (
                <footer className="pw-zoom">
                    <button type="button" aria-label={tUi('缩小')} disabled={zoomIndex === 0} onClick={() => setZoomIndex(index => Math.max(0, index - 1))}><Minus size={13} /></button>
                    <span>{Math.round(zoom * 100)}%</span>
                    <button type="button" aria-label={tUi('放大')} disabled={zoomIndex === ZOOM_STEPS.length - 1} onClick={() => setZoomIndex(index => Math.min(ZOOM_STEPS.length - 1, index + 1))}><Plus size={13} /></button>
                </footer>
            ) : null}
        </section>
    );
}
