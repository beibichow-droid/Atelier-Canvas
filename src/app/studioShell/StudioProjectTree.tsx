import { RoundedSelect } from '../../components/UI/RoundedSelect';
import { useProjectPrivacy, privateProjectName } from '../../utils/projectPrivacy';
import { ChevronDown, ChevronRight, ChevronUp, Folder, FolderOpen, Inbox, Pin, Plus, Search, SquarePen } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ProjectMeta } from '../../utils/projectStore';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { StudioFolderMenu } from './StudioFolderMenu';
import { StudioCanvasRow } from './StudioCanvasRow';
import type { StudioCanvasMenuAction } from './StudioCanvasMenu';
import { closeStudioProject, copyStudioCanvasPath, deleteStudioProject, renameStudioProject, revealStudioCanvasInExplorer } from './studioProjectActions';
import { canOfferCloudMediaCleanup, type ProjectDeleteProgress } from '../../utils/projectCloudMediaCleanup';
import { openStudioProject, useStudioShellValue } from './studioShellStore';
import { useStudioActivity } from './studioActivity';
import { StudioOrganizeMenu, type StudioOrganizeMode } from './StudioOrganizeMenu';
import { adoptUnassignedCanvases, appendStudioWorkspace, createStudioProjectCanvas, DEFAULT_STUDIO_CANVAS_NAME, moveStudioCanvas, nextStudioDefaultName, pickStudioCanvases, preferredStudioProject, readStudioProjectsFile, reorderStudioProjects, STUDIO_PROJECTS_CHANGED_EVENT, writeStudioProjects, togglePinnedCanvasId, type StudioProject } from './studioProjectTreeStore';
import { startStudioTreeDrag } from './studioTreeDrag';
import { sortStudioCanvases, reorderStudioCanvasOrder, reconcileStudioCanvasOrder } from './studioProjectTreeStore';
import { StudioConversationMenu, type ConversationMenuItem } from './StudioConversationMenu';
import { openStudioSearch } from './studioSearchState';
import { useStudioProjectCovers } from './useStudioProjectCovers';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const UNASSIGNED_PROJECT_ID = '__unassigned__';
type Edit = { kind: 'rename' | 'move' | 'remove' | 'release' | 'rename-canvas' | 'delete-canvas'; id: string };

export function StudioProjectTree({ canvases, onChanged, pinnedHost, workspaceContent, conversationContent, conversationCreate }: {
    canvases: ProjectMeta[];
    onChanged: () => void;
    pinnedHost?: HTMLElement | null;
    workspaceContent?: ReactNode;
    conversationContent?: ReactNode;
    conversationCreate?: { items: ConversationMenuItem[]; onChoose: (id: string) => void };
}) {
    useUiLanguage();
    const privacy = useProjectPrivacy();
    const activeCanvasId = useStudioShellValue('activeCanvasId');
    const view = useStudioShellValue('view');
    const activity = useStudioActivity();
    const [projects, setProjects] = useState<StudioProject[]>([]);
    const [pinnedCanvasIds, setPinnedCanvasIds] = useState<string[]>([]);
    const [savedCanvasOrder, setCanvasOrder] = useState<string[]>([]);
    const canvasOrder = useMemo(() => reconcileStudioCanvasOrder(canvases, savedCanvasOrder), [canvases, savedCanvasOrder]);
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const loadRevision = useRef(0);
    const pendingWrites = useRef(0);
    const writeQueue = useRef<Promise<void>>(Promise.resolve());
    const [unassignedCollapsed, setUnassignedCollapsed] = useState(() => {
        try { return localStorage.getItem('studio-unassigned-collapsed') === '1'; } catch { return false; }
    });
    const [pinnedCollapsed, setPinnedCollapsed] = useState(() => {
        try { return localStorage.getItem('studio-pinned-collapsed') === '1'; } catch { return false; }
    });
    const [collapsed, setCollapsed] = useState(() => {
        try { return localStorage.getItem('studio-projects-collapsed') === '1'; } catch { return false; }
    });
    const [organize, setOrganize] = useState<StudioOrganizeMode>(() => {
        try { return localStorage.getItem('studio-project-organize') === 'list' ? 'list' : 'project'; } catch { return 'project'; }
    });
    const pressCleanup = useRef<(() => void) | null>(null);
    const [expandedLists, setExpandedLists] = useState<string[]>([]);
    const [edit, setEdit] = useState<Edit | null>(null);
    const [name, setName] = useState('');
    const [destination, setDestination] = useState('');
    const [deleteCloudMedia, setDeleteCloudMedia] = useState(false);
    const [cloudCleanupAvailable, setCloudCleanupAvailable] = useState(false);
    const [deleteProgress, setDeleteProgress] = useState<ProjectDeleteProgress | null>(null);
    const assignedIds = useMemo(() => new Set(projects.flatMap(p => p.canvasIds)), [projects]);
    const projectIdByCanvas = useMemo(() => new Map(projects.flatMap(p => p.canvasIds.map(id => [id, p.id] as const))), [projects]);
    const pinnedSet = useMemo(() => new Set(pinnedCanvasIds), [pinnedCanvasIds]);
    const pinnedCanvases = useMemo(() => pickStudioCanvases(canvases, pinnedCanvasIds), [canvases, pinnedCanvasIds]);
    const visibleCanvases = useMemo(() => {
        const visible = pinnedCollapsed ? [] : [...pinnedCanvases];
        if (collapsed) return visible;
        if (organize === 'list') return [...visible, ...canvases.filter(canvas => !pinnedSet.has(canvas.id))];
        const take = (id: string, rows: ProjectMeta[]) => {
            const sorted = sortStudioCanvases(rows.filter(canvas => !pinnedSet.has(canvas.id)), canvasOrder);
            visible.push(...(expandedLists.includes(id) ? sorted : sorted.filter((canvas, index) => index < 5 || canvas.id === activeCanvasId || activity.canvas.has(canvas.id))));
        };
        for (const project of projects) {
            if (!project.collapsed) take(project.id, canvases.filter(canvas => project.canvasIds.includes(canvas.id)));
        }
        if (!unassignedCollapsed) take('', canvases.filter(canvas => !assignedIds.has(canvas.id)));
        return visible;
    }, [activeCanvasId, activity.canvas, assignedIds, canvases, canvasOrder, collapsed, expandedLists, organize, pinnedCanvases, pinnedCollapsed, pinnedSet, projects, unassignedCollapsed]);
    const covers = useStudioProjectCovers(privacy ? [] : visibleCanvases);
    const dialogRef = useRef<HTMLDialogElement>(null);
    const returnFocusRef = useRef<HTMLElement | null>(null);
    const load = async (reset = false) => {
        if (busyRef.current || pendingWrites.current) return;
        const revision = ++loadRevision.current;
        if (reset) setLoaded(false);
        try {
            const next = await readStudioProjectsFile();
            if (revision !== loadRevision.current) return;
            setProjects(next.projects);
            setPinnedCanvasIds(next.pinnedCanvasIds);
            setCanvasOrder(next.canvasOrder || []);
            setLoaded(true); setError('');
        } catch (cause) {
            if (revision !== loadRevision.current) return;
            setLoaded(false);
            setError(cause instanceof Error ? cause.message : '项目目录读取失败');
        }
    };
    useEffect(() => {
        const reload = () => void load();
        const changeDirectory = () => void load(true);
        reload();
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changeDirectory);
        window.addEventListener(STUDIO_PROJECTS_CHANGED_EVENT, reload);
        window.addEventListener('focus', reload);
        return () => {
            loadRevision.current += 1;
            window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changeDirectory);
            window.removeEventListener(STUDIO_PROJECTS_CHANGED_EVENT, reload);
            window.removeEventListener('focus', reload);
        };
    }, []);
    useEffect(() => {
        if (!edit) return;
        const dialog = dialogRef.current;
        dialog?.showModal();
        dialog?.querySelector('input')?.select();
        return () => { dialog?.close(); returnFocusRef.current?.focus({ preventScroll: true }); };
    }, [edit]);

    const begin = (next: Edit) => {
        returnFocusRef.current = document.activeElement as HTMLElement;
        setName(next.kind === 'rename' ? (next.id === UNASSIGNED_PROJECT_ID ? nextStudioDefaultName(projects.map(p => p.name), '未归档画布') : projects.find(p => p.id === next.id)!.name) : next.kind === 'rename-canvas' ? canvases.find(c => c.id === next.id)?.name || '' : '');
        setDestination(projects.find(p => p.canvasIds.includes(next.id))?.id || '');
        setDeleteCloudMedia(false);
        setDeleteProgress(null);
        setCloudCleanupAvailable(next.kind === 'delete-canvas' ? canOfferCloudMediaCleanup() : false);
        setError('');
        setEdit(next);
    };
    const persist = (next: StudioProject[], nextPins = pinnedCanvasIds, nextOrder = canvasOrder) => {
        loadRevision.current += 1;
        pendingWrites.current += 1;
        const write = writeQueue.current.then(() => writeStudioProjects(next, nextPins, nextOrder));
        writeQueue.current = write.catch(() => {}).finally(() => { pendingWrites.current -= 1; });
        return write;
    };
    const commit = async (next: StudioProject[], nextPins = pinnedCanvasIds, nextOrder = canvasOrder) => {
        setProjects(next);
        setPinnedCanvasIds(nextPins);
        setCanvasOrder(nextOrder);
        try { await persist(next, nextPins, nextOrder); }
        catch (error) {
            setProjects(projects);
            setPinnedCanvasIds(pinnedCanvasIds);
            setCanvasOrder(savedCanvasOrder);
            throw error;
        }
    };
    useEffect(() => {
        if (!loaded || busy || canvasOrder.length === savedCanvasOrder.length) return;
        setCanvasOrder(canvasOrder);
        void persist(projects, pinnedCanvasIds, canvasOrder).catch(() => setError('画布顺序未能保存，下次启动可能恢复原状'));
    }, [loaded, busy, canvasOrder, savedCanvasOrder, projects, pinnedCanvasIds]);
    const setOrganizeMode = (mode: StudioOrganizeMode) => {
        setOrganize(mode);
        try { localStorage.setItem('studio-project-organize', mode); } catch { /* Current view remains usable. */ }
    };
    const toggleProject = (id: string) => {
        const next = projects.map(p => p.id === id ? { ...p, collapsed: !p.collapsed } : p);
        setProjects(next);
        setError('');
        void persist(next).catch(() => setError('展开状态未能保存，下次启动可能恢复原状'));
    };
    const togglePinned = () => {
        const next = !pinnedCollapsed;
        setPinnedCollapsed(next);
        try { localStorage.setItem('studio-pinned-collapsed', next ? '1' : '0'); } catch { /* Current view remains usable. */ }
    };
    const toggleUnassigned = () => {
        const next = !unassignedCollapsed;
        setUnassignedCollapsed(next);
        try { localStorage.setItem('studio-unassigned-collapsed', next ? '1' : '0'); } catch { /* Current view remains usable. */ }
    };
    const run = async (operation: () => Promise<void>) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        setError('');
        try { await operation(); }
        catch (cause) { setError(cause instanceof Error ? cause.message : '操作失败，请重试'); }
        finally { busyRef.current = false; setBusy(false); }
    };
    const attachCanvas = async (canvasId: string, projectId: string) => {
        try { await commit(moveStudioCanvas(projects, canvasId, projectId).map(p => p.id === projectId ? { ...p, collapsed: false } : p)); }
        catch {
            onChanged();
            setDestination(projectId);
            setEdit({ kind: 'move', id: canvasId });
            throw new Error('画布已保存到“未归档画布”，项目归属保存失败，请重试移动');
        }
        onChanged();
    };
    const createDefaultWorkspace = () => run(async () => {
        const canvasId = await createStudioProjectCanvas(DEFAULT_STUDIO_CANVAS_NAME);
        try { await commit(appendStudioWorkspace(projects, canvasId).projects); }
        catch {
            onChanged();
            throw new Error('画布已保存到“未归档画布”，项目归属保存失败，请重试移动');
        }
        setCollapsed(false);
        onChanged();
        openStudioProject(canvasId, DEFAULT_STUDIO_CANVAS_NAME);
    });
    const createDefaultCanvas = (projectId: string) => run(async () => {
        const project = projects.find(p => p.id === projectId);
        if (!project) return;
        const canvasName = nextStudioDefaultName(
            canvases.filter(c => project.canvasIds.includes(c.id)).map(c => c.name),
            DEFAULT_STUDIO_CANVAS_NAME,
        );
        const canvasId = await createStudioProjectCanvas(canvasName);
        await attachCanvas(canvasId, projectId);
        openStudioProject(canvasId, canvasName);
    });
    const looseCanvasIds = () => canvases.filter(canvas => !assignedIds.has(canvas.id) && !pinnedSet.has(canvas.id)).map(canvas => canvas.id);
    const createInboxCanvas = () => run(async () => {
        const preferred = preferredStudioProject(projects);
        const siblingIds = new Set(preferred ? preferred.canvasIds : looseCanvasIds());
        const canvasName = nextStudioDefaultName(
            canvases.filter(canvas => siblingIds.has(canvas.id)).map(canvas => canvas.name),
            DEFAULT_STUDIO_CANVAS_NAME,
        );
        const canvasId = await createStudioProjectCanvas(canvasName);
        if (preferred) {
            try { await commit(appendStudioWorkspace(projects, canvasId).projects); }
            catch {
                onChanged();
                throw new Error('画布已保存到“未归档画布”，项目归属保存失败，请重试移动');
            }
        } else {
            setUnassignedCollapsed(false);
            try { localStorage.setItem('studio-unassigned-collapsed', '0'); } catch { /* Current view remains usable. */ }
        }
        onChanged();
        openStudioProject(canvasId, canvasName);
    });
    const submit = () => run(async () => {
        if (!edit || (!['move', 'remove', 'release', 'delete-canvas'].includes(edit.kind) && !name.trim())) return;
        if (edit.kind === 'remove' || edit.kind === 'release') {
            await commit(edit.kind === 'remove' ? projects.filter(p => p.id !== edit.id) : projects.map(p => p.id === edit.id ? { ...p, canvasIds: [] } : p));
            setUnassignedCollapsed(false);
            try { localStorage.setItem('studio-unassigned-collapsed', '0'); } catch { /* Current view remains usable. */ }
        } else if (edit.kind === 'rename') {
            await commit(edit.id === UNASSIGNED_PROJECT_ID
                ? adoptUnassignedCanvases(projects, looseCanvasIds(), name.trim())
                : projects.map(p => p.id === edit.id ? { ...p, name: name.trim() } : p));
        } else if (edit.kind === 'rename-canvas') {
            await renameStudioProject(edit.id, name);
            onChanged();
        } else if (edit.kind === 'delete-canvas') {
            try {
                await deleteStudioProject(edit.id, {
                    deleteCloudMedia,
                    onProgress: setDeleteProgress,
                });
            } finally {
                setDeleteProgress(null);
            }
            await commit(
                projects.map(p => ({ ...p, canvasIds: p.canvasIds.filter(id => id !== edit.id) })),
                pinnedCanvasIds.filter(id => id !== edit.id),
            );
            onChanged();
        } else if (edit.kind === 'move') {
            const targetId = destination === '__new-project__' ? crypto.randomUUID() : destination;
            const next = destination === '__new-project__'
                ? [...projects, { id: targetId, name: canvases.find(c => c.id === edit.id)?.name || '未命名项目', canvasIds: [], collapsed: false }]
                : projects;
            await commit(moveStudioCanvas(next, edit.id, targetId).map(p => p.id === targetId ? { ...p, collapsed: false } : p));
        }
        setEdit(null);
    });
    useEffect(() => () => pressCleanup.current?.(), []);
    const beginTreePress = (id: string, kind: 'project' | 'canvas' | 'pinned', event: ReactPointerEvent<HTMLElement>) => {
        if (event.button !== 0 || (event.pointerType === 'touch' && !event.isPrimary) || busy || !loaded) return;
        if ((event.target as HTMLElement).closest('.studio-tree-action, .studio-tree-pin, .studio-folder-menu, .studio-canvas-menu-trigger')) return;
        pressCleanup.current?.();
        const row = event.currentTarget.closest<HTMLElement>('[data-tree-drag-id]')!;
        pressCleanup.current = startStudioTreeDrag(row, {
            clientX: event.clientX, clientY: event.clientY, pointerId: event.pointerId, pointerType: event.pointerType,
        }, drop => {
            if (drop.placement === 'inside') {
                if (kind !== 'canvas') return;
                void run(async () => {
                    await commit(moveStudioCanvas(projects, id, drop.id).map(p => p.id === drop.id ? { ...p, collapsed: false } : p));
                    setExpandedLists(current => current.includes(drop.id) ? current : [...current, drop.id]);
                    if (!drop.id) {
                        setUnassignedCollapsed(false);
                        try { localStorage.setItem('studio-unassigned-collapsed', '0'); } catch { /* Current view remains usable. */ }
                    }
                });
                return;
            }
            if (kind === 'project') {
                const next = reorderStudioProjects(projects, id, drop.id, drop.placement);
                if (next !== projects) void run(() => commit(next));
            } else if (kind === 'pinned') {
                void run(() => commit(projects, reorderStudioCanvasOrder(pinnedCanvases, pinnedCanvasIds, id, drop.id, drop.placement)));
            } else {
                void run(() => commit(projects, pinnedCanvasIds, reorderStudioCanvasOrder(canvases, canvasOrder, id, drop.id, drop.placement)));
            }
        });
    };
    const onCanvasAction = (canvas: ProjectMeta, action: StudioCanvasMenuAction, projectId?: string) => {
        if (action === 'pin') {
            const nextPins = togglePinnedCanvasId(pinnedCanvasIds, canvas.id);
            if (nextPins.includes(canvas.id)) {
                setPinnedCollapsed(false);
                try { localStorage.setItem('studio-pinned-collapsed', '0'); } catch { /* Current view remains usable. */ }
            }
            void run(() => commit(projects, nextPins));
        }
        else if (action === 'rename') begin({ kind: 'rename-canvas', id: canvas.id });
        else if (action === 'move') begin({ kind: 'move', id: canvas.id });
        else if (action === 'move-to') void run(async () => {
            const targetId = projectId === '__new-project__' ? crypto.randomUUID() : projectId || '';
            const next = projectId === '__new-project__'
                ? [...projects, { id: targetId, name: canvas.name || '未命名项目', canvasIds: [], collapsed: false }]
                : projects;
            await commit(moveStudioCanvas(next, canvas.id, targetId).map(p => p.id === targetId ? { ...p, collapsed: false } : p));
            if (!targetId) {
                setUnassignedCollapsed(false);
                try { localStorage.setItem('studio-unassigned-collapsed', '0'); } catch { /* Current view remains usable. */ }
            }
        });
        else if (action === 'copy-path') void run(async () => { await copyStudioCanvasPath(canvas.id); });
        else if (action === 'reveal') void run(() => revealStudioCanvasInExplorer(canvas.id));
        else if (action === 'close') void run(() => closeStudioProject(canvas.id));
        else begin({ kind: 'delete-canvas', id: canvas.id });
    };
    // 行回调保持稳定引用，配合 StudioCanvasRow 的 memo 避免整列表重渲染
    const latestRowHandlers = useRef({ onCanvasAction, beginTreePress });
    latestRowHandlers.current = { onCanvasAction, beginTreePress };
    const rowAction = useCallback((canvas: ProjectMeta, action: StudioCanvasMenuAction, projectId?: string) => latestRowHandlers.current.onCanvasAction(canvas, action, projectId), []);
    const rowPress = useCallback((id: string, kind: 'canvas' | 'pinned', event: ReactPointerEvent<HTMLElement>) => latestRowHandlers.current.beginTreePress(id, kind, event), []);
    const children = (id: string, rows: ProjectMeta[]) => {
        const showAll = expandedLists.includes(id);
        const sorted = sortStudioCanvases(rows.filter(canvas => !pinnedSet.has(canvas.id)), canvasOrder);
        const visible = showAll ? sorted : sorted.filter((canvas, index) => index < 5 || canvas.id === activeCanvasId || activity.canvas.has(canvas.id));
        return <div className="studio-tree-children">
            {visible.map(canvas => (
                <StudioCanvasRow
                    key={canvas.id}
                    canvas={canvas}
                    privacy={privacy}
                    cover={covers[canvas.id]}
                    pinned={false}
                    dragGroup={`canvas:${id}`}
                    onPress={rowPress}
                    assignedProjectId={id}
                    projects={projects}
                    active={view === 'canvas' && activeCanvasId === canvas.id}
                    disabled={busy || !loaded}
                    busy={activity.canvas.has(canvas.id)}
                    onAction={rowAction}
                />
            ))}
            {(sorted.length > visible.length || showAll && sorted.length > 5) && <button type="button" className="studio-tree-more" onClick={() => setExpandedLists(showAll ? expandedLists.filter(key => key !== id) : [...expandedLists, id])}>{showAll ? <ChevronUp size={12} strokeWidth={1.8} /> : <ChevronDown size={12} strokeWidth={1.8} />}<span>{showAll ? tUi("收起显示") : tUi("展开显示（{0}）", sorted.length - visible.length)}</span></button>}
            {sorted.length === 0 && rows.length === 0 && <div className="studio-tree-empty">{tUi("暂无画布，在项目菜单中新建")}</div>}
        </div>;
    };
    const assigned = assignedIds;
    const unassigned = canvases.filter(canvas => !assigned.has(canvas.id) && !pinnedSet.has(canvas.id));
    const orderedProjects = [...projects].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
    const listCanvases = sortStudioCanvases(canvases.filter(canvas => !pinnedSet.has(canvas.id)), canvasOrder);
    const title = edit?.kind === 'remove' ? '移除项目' : edit?.kind === 'release' ? '移出全部画布' : edit?.kind === 'rename' ? '重命名项目' : edit?.kind === 'rename-canvas' ? '重命名画布' : edit?.kind === 'delete-canvas' ? '删除画布' : '移动画布';
    const pinnedSection = pinnedCanvases.length > 0 ? (
        <div className="studio-pinned-list">
            <div className="studio-pinned-heading">
                <button type="button" aria-expanded={!pinnedCollapsed} onClick={togglePinned}>
                    <Pin size={12} strokeWidth={1.75} className="studio-pinned-heading-ic" />
                    <span>{tUi("置顶")}</span>
                    <em className="studio-tree-count">{pinnedCanvases.length}</em>
                    {pinnedCollapsed ? <ChevronRight size={12} strokeWidth={1.8} /> : <ChevronDown size={12} strokeWidth={1.8} />}
                </button>
            </div>
            {!pinnedCollapsed && <div className="studio-pinned-items">
                {pinnedCanvases.map(canvas => (
                    <StudioCanvasRow
                        key={canvas.id}
                        canvas={canvas}
                        privacy={privacy}
                        cover={covers[canvas.id]}
                        pinned
                        inPinnedSection
                        dragGroup="pinned"
                        onPress={rowPress}
                        pressKind="pinned"
                        assignedProjectId={projectIdByCanvas.get(canvas.id) || ''}
                        projects={projects}
                        active={view === 'canvas' && activeCanvasId === canvas.id}
                        disabled={busy || !loaded}
                        busy={activity.canvas.has(canvas.id)}
                        onAction={rowAction}
                    />
                ))}
            </div>}
        </div>
    ) : null;

    return <>
        {pinnedHost && pinnedSection ? createPortal(pinnedSection, pinnedHost) : null}
        <div className="studio-section studio-project-tree">
        <div className="studio-tree-heading">
            <button type="button" aria-expanded={!collapsed} onClick={() => {
                setCollapsed(!collapsed);
                try { localStorage.setItem('studio-projects-collapsed', collapsed ? '0' : '1'); } catch { /* Current view remains usable. */ }
            }}><span>{tUi("项目")}</span>{collapsed ? <ChevronRight size={12} strokeWidth={1.9} /> : <ChevronDown size={12} strokeWidth={1.9} />}</button>
            <button type="button" className="studio-tree-action" title={tUi("全局搜索 (Ctrl+K)")} aria-label={tUi("全局搜索")} aria-haspopup="dialog" onClick={openStudioSearch}><Search size={14} strokeWidth={1.75} /></button>
            <StudioOrganizeMenu mode={organize} onChange={setOrganizeMode} />
            <StudioConversationMenu label={tUi("新建项目或对话")} icon={<Plus size={15.5} strokeWidth={1.75} />} items={[
                { id: 'canvas-project', label: '新建画布项目', disabled: !loaded || busy },
                ...(conversationCreate?.items || []),
            ]} onChoose={id => {
                setCollapsed(false);
                try { localStorage.setItem('studio-projects-collapsed', '0'); } catch { /* Current view remains usable. */ }
                if (id === 'canvas-project') void createDefaultWorkspace();
                else conversationCreate?.onChoose(id);
            }} />
        </div>
        {!edit && error && <div className="studio-tree-error" role="alert">{error}{!loaded && <button type="button" onClick={() => void load()}>{tUi("重试")}</button>}</div>}
        {!collapsed && <div className="studio-project-list" onScroll={event => event.currentTarget.toggleAttribute('data-scrolled', event.currentTarget.scrollTop > 0)}>
            {workspaceContent}
            {!loaded && !error && <div className="studio-tree-empty">{tUi("正在读取项目…")}</div>}
            {organize === 'list' ? listCanvases.map(canvas => (
                <StudioCanvasRow
                    dragGroup="list"
                    onPress={rowPress}
                    key={canvas.id}
                    canvas={canvas}
                    privacy={privacy}
                    cover={covers[canvas.id]}
                    pinned={false}
                    assignedProjectId={projectIdByCanvas.get(canvas.id) || ''}
                    projects={projects}
                    active={view === 'canvas' && activeCanvasId === canvas.id}
                    disabled={busy || !loaded}
                    busy={activity.canvas.has(canvas.id)}
                    onAction={rowAction}
                />
            )) : orderedProjects.map(project => {
                const ids = new Set(project.canvasIds);
                const projectCanvases = canvases.filter(canvas => ids.has(canvas.id));
                const count = projectCanvases.filter(canvas => !pinnedSet.has(canvas.id)).length;
                return <div className="studio-tree-project" key={project.id} data-project-id={project.id} data-canvas-drop-project={project.id} data-tree-drag-id={project.id} data-tree-drag-group={project.pinned ? 'project:pinned' : 'project'}>
                    <div className="studio-tree-folder" onPointerDown={event => beginTreePress(project.id, 'project', event)}>
                        <button type="button" className="studio-tree-folder-title" aria-expanded={!project.collapsed} disabled={busy || !loaded} onClick={() => toggleProject(project.id)} title={tUi("{0}，长按可上下拖动", privateProjectName(project.name, privacy))}>
                            {project.collapsed ? <Folder size={14.5} strokeWidth={1.65} /> : <FolderOpen size={14.5} strokeWidth={1.65} />}
                            <span className="studio-tree-folder-name">{privateProjectName(project.name, privacy)}</span>
                            {project.pinned && <Pin size={11} className="studio-tree-folder-pin" aria-label={tUi("已置顶")} />}
                            {count > 0 && <em className="studio-tree-count">{count}</em>}
                            {project.collapsed ? <ChevronRight size={12} strokeWidth={1.7} className="studio-tree-chevron" /> : <ChevronDown size={12} strokeWidth={1.7} className="studio-tree-chevron" />}
                        </button>
                        <StudioFolderMenu project={project} disabled={busy || !loaded} onAction={action => {
                            if (action === 'pin') void run(() => commit(projects.map(p => p.id === project.id ? { ...p, pinned: !p.pinned } : p)));
                            else if (action === 'fold') toggleProject(project.id);
                            else if (action === 'canvas') void createDefaultCanvas(project.id);
                            else begin({ kind: action, id: project.id });
                        }} />
                        <button type="button" className="studio-tree-action" aria-label={tUi("重命名项目 {0}", privateProjectName(project.name, privacy))} title={tUi("重命名项目")} disabled={busy || !loaded} onClick={() => begin({ kind: 'rename', id: project.id })}><SquarePen size={14} strokeWidth={1.65} /></button>
                    </div>
                    {!project.collapsed && children(project.id, projectCanvases)}
                </div>;
            })}
            {organize === 'project' && unassigned.length > 0 && <div className="studio-tree-project is-inbox" data-canvas-drop-project="">
                <div className="studio-tree-folder is-inbox">
                    <button type="button" className="studio-tree-folder-title" aria-expanded={!unassignedCollapsed} onClick={toggleUnassigned}>
                        <Inbox size={14.5} strokeWidth={1.65} />
                        <span className="studio-tree-folder-name">{tUi("未归档画布")}</span>
                        <em className="studio-tree-count">{unassigned.length}</em>
                        {unassignedCollapsed ? <ChevronRight size={12} strokeWidth={1.7} className="studio-tree-chevron" /> : <ChevronDown size={12} strokeWidth={1.7} className="studio-tree-chevron" />}
                    </button>
                    <StudioFolderMenu
                        inbox
                        project={{ id: UNASSIGNED_PROJECT_ID, name: '未归档画布', canvasIds: unassigned.map(canvas => canvas.id), collapsed: unassignedCollapsed }}
                        disabled={busy || !loaded}
                        onAction={action => {
                            if (action === 'pin') void run(() => commit(adoptUnassignedCanvases(projects, looseCanvasIds(), nextStudioDefaultName(projects.map(p => p.name), '未归档画布'), true)));
                            else if (action === 'fold') toggleUnassigned();
                            else if (action === 'canvas') void createInboxCanvas();
                        }}
                    />
                    <button type="button" className="studio-tree-action" aria-label={tUi("重命名未归档画布")} title={tUi("重命名项目")} disabled={busy || !loaded} onClick={() => begin({ kind: 'rename', id: UNASSIGNED_PROJECT_ID })}><SquarePen size={14} strokeWidth={1.65} /></button>
                </div>
                {!unassignedCollapsed && children('', unassigned)}
            </div>}
            {conversationContent}
            {loaded && !workspaceContent && !conversationContent && projects.length === 0 && unassigned.length === 0 && pinnedCanvases.length === 0 && <div className="studio-tree-empty">{tUi("点击 ＋ 创建项目和画布")}</div>}
        </div>}
        {edit && createPortal(<dialog ref={dialogRef} className="studio-project-dialog" aria-labelledby="studio-tree-dialog-title" onCancel={event => { event.preventDefault(); if (!busy) setEdit(null); }}>
            <form onSubmit={event => { event.preventDefault(); void submit(); }}>
                <h2 id="studio-tree-dialog-title">{tUi(title)}</h2>
                {edit.kind === 'delete-canvas' ? (
                    <>
                        <p>
                            {tUi("确定删除「")}
                            {privateProjectName(canvases.find(c => c.id === edit.id)?.name, privacy, '未命名画布')}
                            {deleteCloudMedia
                                ? tUi("」？本地画布及仅被此画布引用的本人 OSS 云端素材将被永久删除，无法撤销。")
                                : tUi("」？本地画布及其素材将被删除，无法撤销。云端副本不受影响。")}
                        </p>
                        {cloudCleanupAvailable && (
                            <label className="studio-project-check">
                                <input
                                    type="checkbox"
                                    checked={deleteCloudMedia}
                                    disabled={busy}
                                    onChange={(event) => setDeleteCloudMedia(event.target.checked)}
                                />
                                <span className="studio-project-check-copy">
                                    <strong>{tUi("同时删除云端 OSS 素材")}</strong>
                                    <small>{tUi("自动保留其他画布仍在引用的文件，以及已公开分享的快照")}</small>
                                </span>
                            </label>
                        )}
                    </>
                ) : edit.kind === 'remove' || edit.kind === 'release' ? <p>{edit.kind === 'remove' ? tUi("移除") : tUi("移出")}「{privateProjectName(projects.find(p => p.id === edit.id)?.name, privacy)}」{edit.kind === 'remove' ? tUi("项目分组") : tUi("中的全部画布")}{tUi("？画布和素材不会被删除，仍可在“未归档画布”中打开。")}</p> : edit.kind === 'move' ? <label>{tUi("所属项目")}<RoundedSelect autoFocus value={destination} onValueChange={selectedValue => setDestination(selectedValue)} disabled={busy}><option value="">{tUi("未归档画布")}</option><option value="__new-project__">{tUi("新建同名项目")}</option>{projects.map(p => <option key={p.id} value={p.id}>{privateProjectName(p.name, privacy)}</option>)}</RoundedSelect></label> : <label>{edit.kind === 'rename-canvas' ? tUi("画布名称") : tUi("项目名称")}<input type={privacy ? 'password' : 'text'} autoFocus value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>}
                {edit.kind === 'move' && destination === '__new-project__' && <p>{tUi("以这张历史画布的名称创建项目，保留原画布内容，并可继续添加其他画布。")}</p>}
                {edit.kind === 'delete-canvas' && deleteProgress && (() => {
                    const pct = deleteProgress.total > 0
                        ? Math.min(100, Math.round((deleteProgress.current / deleteProgress.total) * 100))
                        : null;
                    return (
                        <div className="studio-project-progress" role="status" aria-live="polite">
                            <div className="studio-project-progress-row">
                                <span>{tUi(deleteProgress.message)}</span>
                                {pct !== null && <em>{`${pct}%`}</em>}
                            </div>
                            <div className="studio-project-progress-track">
                                <div
                                    className={`studio-project-progress-fill${pct === null ? ' is-indeterminate' : ''}`}
                                    style={pct !== null ? { width: `${pct}%` } : undefined}
                                />
                            </div>
                        </div>
                    );
                })()}
                {error && <p className="studio-project-error" role="alert">{error}</p>}
                <div className="studio-project-dialog-actions"><button type="button" disabled={busy} onClick={() => setEdit(null)}>{tUi("取消")}</button><button type="submit" className={edit.kind === 'delete-canvas' || edit.kind === 'remove' ? 'is-danger' : 'is-primary'} disabled={busy || (!['move', 'remove', 'release', 'delete-canvas'].includes(edit.kind) && !name.trim())}>{busy ? tUi("处理中…") : edit.kind === 'remove' ? tUi("移除项目") : edit.kind === 'release' ? tUi("移出画布") : edit.kind === 'delete-canvas' ? tUi("删除") : tUi("保存")}</button></div>
            </form>
        </dialog>, document.body)}
    </div>
    </>;
}
