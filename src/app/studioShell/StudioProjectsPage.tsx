import { useProjectPrivacy, privateProjectName } from '../../utils/projectPrivacy';
import { Cloud, Folder, FolderPlus, LayoutGrid, List, Plus, RefreshCw, Search, X } from 'lucide-react';
import { useContext, useState, type CSSProperties } from 'react';
import { StudioContentLibraryCard, StudioLibraryFilters, useContentLibrary, type LibraryFilter } from './StudioContentLibraryCards';
import type { ProjectMeta } from '../../utils/projectStore';
import { getProjectOssSyncedAt } from '../../utils/projectOssBackup';
import { StudioCenterNav } from './StudioCenterNav';
import { createStudioCanvas, formatStudioProjectTime, openStudioCloudProject, openStudioProject } from './studioShellStore';
import { useStudioProjectCovers } from './useStudioProjectCovers';
import { StudioCoverImage } from './StudioCoverImage';
import { StudioBackToTop } from './StudioBackToTop';
import { StudioProjectMenu } from './StudioProjectMenu';
import { StudioProjectPanelContext } from './StudioProjectPanelContext';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';
import './studioProjects.css';
import { PhotoCraftLibrary } from '../../features/photocraft/PhotoCraftLibrary';
import { openPhotoCraft } from '../../features/photocraft/session';
import { PHOTOCRAFT_RECORDS_CHANGED } from '../../features/photocraft/cloudStorage';
import { WORKSPACE_CLOUD_CHANGED } from '../../features/projectWorkspace/workspaceOssBackup';
import { WorkspaceLibrary, openWorkspaceProject } from '../../features/projectWorkspace/WorkspaceLibrary';
import { createWorkspaceProject } from '../../features/projectWorkspace/workspaceProjects';
import { sortStudioCanvases } from './studioProjectTreeStore';
import { useStudioLibraryOrganize } from './useStudioLibraryOrganize';


export function StudioProjectsPage({ projects, onProjectsChanged }: { projects: ProjectMeta[]; onProjectsChanged: () => void }) {
    useUiLanguage();
    const privacy = useProjectPrivacy();
    const slot = useContext(StudioProjectPanelContext);
    const cloud = slot?.cloud;
    const upload = slot?.upload;
    const listTab = cloud?.listTab ?? 'local';
    const showCloudSwitch = Boolean(cloud && (cloud.ossAvailable || upload?.available));
    const isCloud = showCloudSwitch && listTab === 'cloud';
    const [filter, setFilter] = useState<LibraryFilter>('canvas');
    const [search, setSearch] = useState('');
    const organize = useStudioLibraryOrganize(projects);
    const [newFolder, setNewFolder] = useState<string | null>(null);
    const [view, setView] = useState<'grid' | 'list'>(() => {
        try { return localStorage.getItem('studio-projects-view') === 'list' ? 'list' : 'grid'; }
        catch { return 'grid'; }
    });
    const changeView = (next: 'grid' | 'list') => {
        setView(next);
        try { localStorage.setItem('studio-projects-view', next); } catch { /* Keep the session preference when storage is unavailable. */ }
    };
    const query = search.trim().toLocaleLowerCase();
    const matches = (name: string) => privateProjectName(name, privacy).toLocaleLowerCase().includes(query);
    const library = useContentLibrary(isCloud);
    const contentRows = library.rows.filter(meta => (isCloud || filter === meta.kind) && matches(meta.name));
    const showCanvas = isCloud || filter === 'canvas';
    const localCanvas = !isCloud && showCanvas;
    const assigned = new Set(organize.file.projects.flatMap(project => project.canvasIds));
    const selectedFolder = organize.file.projects.find(project => project.id === organize.folder);
    const localRows = sortStudioCanvases(projects.filter(project => organize.folder === null ? !assigned.has(project.id) : selectedFolder?.canvasIds.includes(project.id)), organize.file.canvasOrder || []);
    // Search spans the whole library, including canvases already filed in a project.
    const searchedRows = query ? sortStudioCanvases(projects, organize.file.canvasOrder || []) : localRows;
    const rows = showCanvas ? (isCloud ? cloud?.cloudProjects ?? [] : searchedRows).filter(project => matches(project.name)) : [];
    const folders = localCanvas && (!selectedFolder || query) ? organize.file.projects.filter(folder => !query || matches(folder.name)) : [];
    const coverIds = new Set([...rows.map(project => project.id), ...folders.flatMap(folder => folder.canvasIds.slice(-3))]);
    const coverProjects = privacy ? [] : isCloud ? rows.filter((project) => 'hasLocal' in project && project.hasLocal) : projects.filter(project => coverIds.has(project.id));
    const covers = useStudioProjectCovers(coverProjects);
    const empty = isCloud
        ? !cloud?.cloudListFetched
            ? (cloud?.ossMessage || '点击刷新，从云端拉取项目列表')
            : (rows.length === 0 ? '云端暂无项目，请先在本地保存并上传。' : '')
        : (projects.length === 0 ? '还没有保存过的项目。从首页发一句任务，或先新建一张画布。' : '');

    return (
        <div className="studio-page studio-page--projects" onContextMenu={event => event.preventDefault()}>
            <StudioCenterNav view="projects" />
            <div className="studio-projects">
                <header className="studio-library-toolbar" aria-label={tUi("项目库")}>
                    <div className="studio-library-sources" role="group" aria-label={tUi("项目来源")}>
                        <StudioLibraryFilters value={isCloud ? null : filter} onChange={next => { cloud?.setListTab('local'); setFilter(next); }} />
                        {showCloudSwitch && cloud ? (
                            <button type="button" aria-pressed={isCloud} className={isCloud ? 'is-active' : ''} onClick={() => {
                                if (!cloud.enabled) cloud.updateSettings({ enabled: true });
                                cloud.setListTab('cloud');
                            }}>{tUi("云端备份")}</button>
                        ) : null}
                    </div>
                    <div className="studio-library-tools">
                        <label className="studio-library-search">
                            <Search size={14} strokeWidth={1.75} aria-hidden="true" />
                            <input type="search" aria-label={tUi("搜索项目")} placeholder={tUi("搜索项目")} value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setSearch(''); }} />
                            {search ? <button type="button" aria-label={tUi("清空搜索")} onClick={() => setSearch('')}><X size={13} /></button> : null}
                        </label>
                        <div className="studio-library-views" role="group" aria-label={tUi("显示方式")}>
                            <button type="button" aria-label={tUi("网格视图")} title={tUi("网格视图")} aria-pressed={view === 'grid'} onClick={() => changeView('grid')}><LayoutGrid size={15} strokeWidth={1.75} /></button>
                            <button type="button" aria-label={tUi("列表视图")} title={tUi("列表视图")} aria-pressed={view === 'list'} onClick={() => changeView('list')}><List size={16} strokeWidth={1.75} /></button>
                        </div>
                        {localCanvas && <button type="button" className="studio-library-create" disabled={!organize.ready || organize.busy} onClick={() => setNewFolder('')}><FolderPlus size={15} strokeWidth={1.75} />{tUi('新建分组')}</button>}
                        {isCloud && cloud ? (
                            <button
                                type="button"
                                className="studio-library-refresh"
                                onClick={() => { void cloud.refreshCloudList(); void library.refresh(); }}
                                disabled={cloud.ossBusy || library.busy}
                                title={tUi("刷新云端列表，同步显示 OSS 项目")}
                                aria-label={tUi("刷新云端列表，同步显示 OSS 项目")}
                            >
                                <RefreshCw size={14} strokeWidth={1.75} className={cloud.ossBusy && cloud.ossProgress.kind === 'refresh' ? 'studio-spin' : undefined} />
                            </button>
                        ) : !isCloud && (filter === 'photocraft' || filter === 'workspace') ? (
                            <button type="button" className="studio-library-refresh"
                                onClick={() => window.dispatchEvent(new CustomEvent(filter === 'photocraft' ? PHOTOCRAFT_RECORDS_CHANGED : WORKSPACE_CLOUD_CHANGED))}
                                title={tUi(filter === 'photocraft' ? '刷新 PS 工程' : '刷新创作台项目')} aria-label={tUi(filter === 'photocraft' ? '刷新 PS 工程' : '刷新创作台项目')}>
                                <RefreshCw size={14} strokeWidth={1.75} />
                            </button>
                        ) : null}
                        <button type="button" className="studio-library-create is-primary" onClick={() => { if (!isCloud && filter === 'photocraft') openPhotoCraft(); else if (!isCloud && filter === 'workspace') void createWorkspaceProject(tUi('未命名项目')).then(project => openWorkspaceProject(project.key)); else void createStudioCanvas(); }}><Plus size={15} strokeWidth={2} />{tUi(!isCloud && filter === 'photocraft' ? '打开 PS' : '新建项目')}</button>
                    </div>
                </header>
                {library.error ? <p className="scl-error" role="alert">{library.error}</p> : null}
                {localCanvas && <>
                    {selectedFolder && <div className="studio-library-folders-nav" aria-label={tUi('项目分组')}>
                        <button type="button" data-canvas-drop-project="" title={tUi('返回项目库，也可将画布拖到这里移出分组')} onClick={() => organize.setFolder(null)}>{tUi('返回项目库')}</button>
                        <span><Folder size={15} />{privateProjectName(selectedFolder.name, privacy)}</span>
                    </div>}
                    {newFolder !== null && <form className="studio-library-folder-form" onSubmit={event => { event.preventDefault(); organize.createFolder(newFolder); setNewFolder(null); }}>
                        <input autoFocus aria-label={tUi('分组名称')} placeholder={tUi('分组名称')} value={newFolder} onChange={event => setNewFolder(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setNewFolder(null); }} />
                        <button type="submit" disabled={!newFolder.trim() || organize.busy}>{tUi('创建')}</button>
                        <button type="button" onClick={() => setNewFolder(null)}>{tUi('取消')}</button>
                    </form>}
                    {organize.error && <p className="scl-error" role="alert">{organize.error}</p>}
                </>}
                {isCloud && cloud?.ossMessage && cloud.cloudListFetched ? <p className="studio-projects-oss-msg" role="status">{cloud.ossMessage}</p> : null}
                {!isCloud && filter === 'photocraft' ? <PhotoCraftLibrary search={search} view={view} /> : !isCloud && filter === 'workspace' ? <WorkspaceLibrary search={search} view={view} /> : <div className={`studio-projects-grid${view === 'list' ? ' is-list' : ''}`}>
                    {view === 'list' ? <div className="studio-library-list-head" aria-hidden="true"><span>{tUi("预览")}</span><span>{tUi("名称")}</span><span>{tUi("类型")}</span><span>{tUi("内容")}</span><span>{tUi("最近更新")}</span><span>{tUi("状态")}</span><span /></div> : null}
                    {folders.map(folder => (
                        <button type="button" key={`folder-${folder.id}`} className={`studio-library-folder${organize.folder === folder.id ? ' is-selected' : ''}`} data-canvas-drop-project={folder.id} onClick={() => organize.setFolder(folder.id)} aria-label={tUi('打开分组 {0}', privateProjectName(folder.name, privacy))}>
                            <span className="studio-library-folder-preview" aria-hidden="true">
                                {folder.canvasIds.slice(-3).map((id, index) => <span className="studio-library-folder-paper" key={id} style={{ '--paper-index': index } as CSSProperties}>{!privacy && covers[id]?.url ? <StudioCoverImage projectId={id} updatedAt={projects.find(project => project.id === id)?.updatedAt} url={covers[id]!.url!} fallback={<Folder size={28} />} /> : <Folder size={28} />}</span>)}
                                <span className="studio-library-folder-front"><Folder size={32} /></span>
                            </span>
                            <span className="studio-library-folder-name">{privateProjectName(folder.name, privacy)}</span>
                            <span className="studio-library-folder-count">{folder.canvasIds.filter(id => projects.some(project => project.id === id)).length}{tUi(' 张画布')}</span>
                        </button>
                    ))}
                    {isCloud || !showCanvas || query || view === 'list' ? null : <button type="button" className="studio-project-tile studio-project-tile--new" onClick={createStudioCanvas}><span className="studio-project-tile-new-cover" aria-hidden="true"><span className="studio-library-plus"><Plus size={19} strokeWidth={1.75} /></span></span><span className="studio-project-tile-info"><span className="studio-project-tile-title">{tUi("新建项目")}</span><span className="studio-project-tile-time">{tUi("创建空白画布")}</span></span></button>}
                    {!rows.length && !contentRows.length && !folders.length ? <div className="studio-empty" role="status">{library.busy ? tUi('正在读取云端内容…') : query ? tUi('没有找到匹配的项目') : localCanvas && selectedFolder ? tUi('这个项目分组还没有画布') : showCanvas ? empty : `暂无${filter === 'chat' ? '对话' : filter === 'harness' ? 'Harness' : '言绘'}存档，从对应会话的「保存到项目库」开始。`}</div> : null}
                    {rows.map((project) => {
                        const cover = covers[project.id];
                        const hasLocal = !isCloud || Boolean('hasLocal' in project && project.hasLocal);
                        const backedUp = !isCloud && (cloud?.isBackedUpOnOss(project.id) || getProjectOssSyncedAt(project.id) != null);
                        const progress = cloud?.ossBusy && cloud.ossProgress.projectId === project.id ? cloud.ossProgress : null;
                        const tag = isCloud
                            ? (hasLocal ? '本地+云' : '仅云端')
                            : (backedUp ? '云端已备份' : '');
                        return (
                        <div className="studio-project-tile-wrap" key={`${isCloud ? 'cloud' : 'local'}-${project.id}`} data-tree-drag-id={localCanvas ? project.id : undefined} data-tree-drag-group={localCanvas ? `canvas:${organize.folder ?? '__all__'}` : undefined} onPointerDown={localCanvas ? event => organize.press(project.id, event) : undefined}>
                            <button
                                type="button"
                                className="studio-project-tile"
                                onClick={() => {
                                    if (progress) return;
                                    if (hasLocal) openStudioProject(project.id, project.name);
                                    else openStudioCloudProject(project.id, project.name);
                                }}
                                aria-label={`${hasLocal ? '打开' : '从云端打开'} ${privateProjectName(project.name, privacy)}`}
                                aria-busy={progress ? true : undefined}
                            >
                                <span className="studio-project-tile-cover" aria-hidden="true"><span className="studio-project-tile-image">
                                    {!privacy && hasLocal && cover?.url ? <StudioCoverImage projectId={project.id} updatedAt={project.updatedAt} url={cover.url} fallback={<span>{project.name.slice(0, 1) || tUi("画")}</span>} /> : <span>{privacy ? '◇' : project.name.slice(0, 1) || tUi("画")}</span>}
                                </span></span>
                                <span className="scl-canvas-kind">{tUi("画布")}</span>
                                {tag || view === 'list' ? (
                                    <span className={`studio-project-cloud-tag${isCloud && !hasLocal ? ' is-cloud-only' : isCloud ? ' is-local-cloud' : ''}`} title={tUi(tag)}>
                                        {tag ? <Cloud size={10} strokeWidth={2} /> : null}
                                        {tUi(tag || '仅本地')}
                                    </span>
                                ) : null}
                                {progress && progress.kind ? (
                                    <span className="studio-project-oss-progress">
                                        <span className="studio-project-oss-progress-row">
                                            <span>{progress.kind === 'upload' ? tUi("上传中") : progress.kind === 'delete' ? tUi("删除云端") : progress.kind === 'download' ? tUi("同步中") : tUi("处理中")}</span>
                                            <span>{Math.round(progress.percent)}%</span>
                                        </span>
                                        <span className="studio-project-oss-progress-bar"><span style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }} /></span>
                                        {progress.message ? <span className="studio-project-oss-progress-msg">{progress.message}</span> : null}
                                    </span>
                                ) : null}
                                <span className="studio-project-tile-info">
                                    <span className="studio-project-tile-title" title={privateProjectName(project.name, privacy)}>{privateProjectName(project.name, privacy)}</span>
                                    <span className="studio-project-tile-time">{tUi("编辑于 ")}{formatStudioProjectTime(project.updatedAt)} · {project.nodeCount ?? 0}{tUi(" 节点")}</span>
                                </span>
                                {view === 'list' ? <><span className="studio-library-count">{project.nodeCount ?? 0}{tUi(" 节点")}</span><time className="studio-library-updated" dateTime={new Date(project.updatedAt).toISOString()} title={new Date(project.updatedAt).toLocaleString(getUiLocale())}>{formatStudioProjectTime(project.updatedAt)}</time></> : null}
                            </button>
                            <StudioProjectMenu project={project} onChanged={onProjectsChanged} source={isCloud ? 'cloud' : 'local'} hasLocal={hasLocal} />
                        </div>
                    );})}
                    {contentRows.map(meta => <StudioContentLibraryCard key={meta.id} meta={meta} cloud={isCloud} onChanged={() => void library.refresh()} />)}
                </div>}
            </div>
            <StudioBackToTop />
        </div>
    );
}
