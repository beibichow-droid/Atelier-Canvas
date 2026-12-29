import { ArchiveRestore, ChevronDown, ChevronRight, ChevronUp, FolderGit2, MessageSquare, MessagesSquare, Plus } from 'lucide-react';
import { StudioBusyDots } from './StudioBusyDots';
import type { ProjectMeta } from '../../utils/projectStore';
import { StudioProjectTree } from './StudioProjectTree';
import { useEffect, useRef, useState, type DragEvent, type HTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { toastError, toastInfo } from '../../utils/toastStore';
import { formatStudioProjectTime, goStudioHome, useStudioShellValue } from './studioShellStore';
import { setStudioHomeProductMode, useStudioHomeProductMode } from './studioHomeMode';
import {
    bindStudioHomeLocalSkillRoot,
    unregisterStudioHomeLocalSkillWorkspace,
    cancelStudioHomeLocalSkill,
    getStudioHomeLocalSkillCreatedFiles,
    getStudioHomeConversationDirectory,
    revealStudioHomeConversationFolder,
    type StudioThreadOutput,
    openStudioHomeLocalSkillRoot,
    removeStudioHomeLocalSkillThread,
    createStudioHomeLocalSkillThread,
    useStudioHomeLocalSkillNavigation,
} from './studioHomeLocalSkill';
import { sameLocalSkillRoot } from '../../utils/localSkillRoots';
import { loadStudioBots, studioBotWorkspaceRoots, useStudioBots } from './studioBots';
import { beginNewStudioHomeChat, cancelStudioHomeChat, openStudioHomeChat, removeStudioHomeChatThread, useStudioHomeChatThreadId } from './studioHomeChat';
import { StudioConversationMenu, type ConversationMenuHandle } from './StudioConversationMenu';
import { conversationWorkspaceKey, conversationWorkspaceTitle, deriveConversationList, moveConversationBefore, previewConversationThreads, selectHomeSidebarThreads, updateConversationView, useConversationView, type ConversationWorkspace } from './studioConversationListState';
import { useStudioActivity } from './studioActivity';
import {
    archiveStudioHomeThread,
    removeStudioHomeThread,
    renameStudioHomeThread,
    useStudioHomeThreads,
    isStudioHomeConversation,
    type StudioHomeThread,
} from './studioHomeThreads';
import { stopLocalSkillThreadProcesses, useBusyLocalSkillThreads } from '../../utils/localSkillProcesses';
import './studioConversationList.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


import { saveThreadToLibrary } from './contentLibraryDialogStore';

type ConversationAction = 'rename' | 'delete' | 'copy-path' | 'reveal' | 'archive' | 'save-library';

function StudioConversationRow({
    thread,
    active,
    plain = false,
    onOpen,
    onAction,
    busy = false,
    now,
    drag,
}: {
    thread: StudioHomeThread;
    active: boolean;
    plain?: boolean;
    onOpen: () => void;
    onAction: (action: ConversationAction) => void;
    busy?: boolean;
    now: number;
    drag?: HTMLAttributes<HTMLDivElement>;
}) {
    useUiLanguage();
    const menuRef = useRef<ConversationMenuHandle>(null);
    const pinned = !!thread.pinned;
    const openMenu = (event: { preventDefault(): void; clientX: number; clientY: number }) => {
        event.preventDefault();
        menuRef.current?.openAt(event.clientX, event.clientY);
    };
    const menu = <StudioConversationMenu ref={menuRef} label={tUi("对话操作 {0}", thread.title)} items={[
        { id: 'save-library', label: '保存到项目库' },
        { id: 'rename', label: '重命名' },
        ...(thread.archived ? [{ id: 'archive', label: '恢复对话', icon: <ArchiveRestore size={16} /> }] : []),
        ...(thread.rootPath ? [{ id: 'copy-path', label: '复制路径' }, { id: 'reveal', label: '在资源管理器中打开' }] : []),
        { id: 'delete', label: '删除对话' },
    ]} onChoose={action => onAction(action as ConversationAction)} />;

    return (
        <div {...drag} className={`studio-tree-canvas${plain ? ' is-plain' : ''}${pinned ? ' is-pinned' : ''}${active && !thread.archived ? ' is-active' : ''}${busy ? ' is-busy' : ''}${thread.archived ? ' is-archived' : ''}`} onContextMenu={openMenu}>
            <button
                type="button"
                className={`studio-project-item${active ? ' is-active' : ''}`}
                title={`${thread.title}\n${thread.rootPath ? `${thread.rootPath}\n` : ''}${thread.archived ? tUi("已归档") : formatStudioProjectTime(thread.updatedAt, now)}`}
                onClick={onOpen}
                disabled={!!thread.archived}
            >
                {plain ? null : (
                    <span className="studio-nav-ic">
                        <MessageSquare size={15} strokeWidth={1.75} />
                    </span>
                )}
                <span className="studio-project-name">{thread.title}</span>
                {busy ? <StudioBusyDots /> : <span className="studio-project-date">{thread.archived ? tUi("已归档") : formatStudioProjectTime(thread.updatedAt, now)}</span>}
            </button>
            {thread.archived ? <button type="button" className="studio-tree-action studio-conversation-restore" title={tUi("恢复对话")} aria-label={tUi("恢复对话 {0}", thread.title)} onClick={() => onAction('archive')}><ArchiveRestore size={14} /></button> : null}
            {menu}
        </div>
    );
}

export function StudioConversationList({ canvases = [], onChanged = () => {}, pinnedHost }: {
    canvases?: ProjectMeta[];
    onChanged?: () => void;
    pinnedHost?: HTMLElement | null;
}) {
    useUiLanguage();
    const threads = useStudioHomeThreads();
    const activity = useStudioActivity();
    const busyProcesses = useBusyLocalSkillThreads();
    const homeLanding = useStudioShellValue('homeLanding');
    const studioView = useStudioShellValue('view');
    const mode = useStudioHomeProductMode();
    const localSkill = useStudioHomeLocalSkillNavigation();
    const chatThreadId = useStudioHomeChatThreadId();
    const view = useConversationView();
    const [now, setNow] = useState(Date.now);
    const dragging = useRef<{ kind: 'thread' | 'workspace'; id: string; group?: string; pinned?: boolean } | null>(null);
    const [picking, setPicking] = useState(false);
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [edit, setEdit] = useState<{ kind: 'rename' | 'delete' | 'archive' | 'workspace-rename' | 'workspace-remove'; id: string } | null>(null);
    const [name, setName] = useState('');
    const [deleteFiles, setDeleteFiles] = useState(true);
    const [fileLoadFailed, setFileLoadFailed] = useState(false);
    const [createdFiles, setCreatedFiles] = useState<StudioThreadOutput[]>([]);
    const [loadingFiles, setLoadingFiles] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [deleteError, setDeleteError] = useState('');
    const editingWorkspace = !!edit?.kind.startsWith('workspace-');
    const editing = edit && !editingWorkspace ? threads.find((thread) => thread.id === edit.id) : undefined;
    const bots = useStudioBots(), botRoots = studioBotWorkspaceRoots(bots);
    const workspaces = localSkill.workspaces.filter(path => !botRoots.some(root => sameLocalSkillRoot(root, path)) || bots.sharedWorkspaces?.some(root => sameLocalSkillRoot(root, path)) || sameLocalSkillRoot(localSkill.rootPath, path) || threads.some(thread => thread.kind === 'local-skill' && isStudioHomeConversation(thread) && sameLocalSkillRoot(thread.rootPath, path)));
    useEffect(() => { void loadStudioBots(); }, []);
    const list = deriveConversationList(selectHomeSidebarThreads(threads, workspaces), workspaces, view, '', 'home');
    const workspaceTitle = (path: string) => conversationWorkspaceTitle(path, view.workspaceNames);
    useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(timer); }, []);
    useEffect(() => {
        if (list.workspaceOrder.join('\0') !== view.workspaceOrder.join('\0') || list.threadOrder.join('\0') !== view.threadOrder.join('\0')) {
            updateConversationView({ workspaceOrder: list.workspaceOrder, threadOrder: list.threadOrder });
        }
    }, [threads, workspaces.join('\0'), view.workspaceOrder, view.threadOrder]);

    useEffect(() => {
        if (!edit) return;
        const dialog = dialogRef.current;
        dialog?.showModal();
        if (edit.kind === 'rename' || edit.kind === 'workspace-rename') dialog?.querySelector('input')?.select();
        return () => { dialog?.close(); };
    }, [edit]);

    useEffect(() => {
        let current = true;
        setDeleteFiles(true);
        setFileLoadFailed(false);
        setCreatedFiles([]);
        setDeleteError('');
        const thread = edit?.kind === 'delete' ? threads.find(item => item.id === edit.id) : undefined;
        const load = thread?.kind === 'local-skill' && thread.rootPath;
        setLoadingFiles(!!load);
        if (load) void getStudioHomeLocalSkillCreatedFiles(thread.rootPath!, thread.id).then(files => {
            if (current) setCreatedFiles(files);
        }).catch(error => { if (current) { setFileLoadFailed(true); setDeleteError(error instanceof Error ? error.message : '无法读取本地作品清单，请重试。'); } })
            .finally(() => { if (current) setLoadingFiles(false); });
        return () => { current = false; };
    }, [edit]);

    const threadBusy = (thread: StudioHomeThread) => thread.kind === 'chat' ? activity.chat.has(thread.id)
        : activity.skill.has(thread.id) || busyProcesses.has(thread.id);
    const activeId = homeLanding || studioView !== 'home'
        ? ''
        : mode === 'local-skill'
            ? localSkill.threadId
            : chatThreadId;

    const openThread = (thread: StudioHomeThread) => {
        if (thread.archived || !isStudioHomeConversation(thread)) return;
        setStudioHomeProductMode(thread.kind);
        if (thread.kind === 'chat') openStudioHomeChat(thread.id);
        if (thread.kind === 'local-skill' && thread.rootPath) {
            openStudioHomeLocalSkillRoot(thread.rootPath, thread.id, workspaces.some(path => sameLocalSkillRoot(path, thread.rootPath)));
        }
        goStudioHome(false);
    };

    const discardThread = async (thread: StudioHomeThread) => {
        if (thread.kind === 'local-skill' && thread.rootPath) {
            const retained = await removeStudioHomeLocalSkillThread(thread.rootPath, thread.id, deleteFiles ? createdFiles : undefined);
            if (retained.length) {
                const paths = retained.slice(0, 3).join('、') + (retained.length > 3 ? '…' : '');
                toastInfo(tUi("对话已删除，已保留 {0} 个有改动的文件（{1}）。", retained.length, paths));
            }
            return;
        }
        if (thread.kind === 'chat') removeStudioHomeChatThread(thread.id);
        removeStudioHomeThread(thread.id);
    };
    const archiveThread = (thread: StudioHomeThread) => {
        archiveStudioHomeThread(thread.id);
        if (thread.id !== activeId) return;
        const fallback = threads.find(item => item.id !== thread.id && item.kind === thread.kind && !item.archived && isStudioHomeConversation(item));
        if (fallback) openThread(fallback);
        else { setStudioHomeProductMode('chat'); beginNewStudioHomeChat(); goStudioHome(); }
    };

    const onAction = (thread: StudioHomeThread, action: ConversationAction) => {
        if (action === 'save-library') { saveThreadToLibrary(thread.kind === 'local-skill' ? 'harness' : 'chat', thread.id); return; }
        if (action === 'rename') {
            setName(thread.title);
            setEdit({ kind: 'rename', id: thread.id });
        } else if (action === 'copy-path' || action === 'reveal') {
            if (!thread.rootPath) return;
            void getStudioHomeConversationDirectory(thread.rootPath, thread.id, action === 'reveal').then(async directory => {
                if (action === 'reveal') await revealStudioHomeConversationFolder(directory);
                else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(directory);
                else throw new Error('当前环境无法复制路径');
            }).catch(error => toastError(error instanceof Error ? error.message : String(error)));
        } else if (action === 'delete') setEdit({ kind: 'delete', id: thread.id });
        else if (action === 'archive') {
            if (!thread.archived && threadBusy(thread)) setEdit({ kind: 'archive', id: thread.id });
            else if (thread.archived) archiveStudioHomeThread(thread.id, false);
            else archiveThread(thread);
        }
    };

    const submit = async () => {
        if (!edit || (!editing && !editingWorkspace) || submitting) return;
        setSubmitting(true);
        setDeleteError('');
        try {
            if (edit.kind === 'workspace-rename') {
                if (!name.trim()) return;
                updateConversationView({ workspaceNames: { ...view.workspaceNames, [conversationWorkspaceKey(edit.id)]: name.trim() } });
            } else if (edit.kind === 'workspace-remove') {
                unregisterStudioHomeLocalSkillWorkspace(edit.id);
            } else if (edit.kind === 'rename') {
                if (!name.trim()) return;
                renameStudioHomeThread(edit.id, name);
            } else if (edit.kind === 'archive') {
                if (editing!.kind === 'local-skill') { cancelStudioHomeLocalSkill(editing!.id); stopLocalSkillThreadProcesses(editing!.id); }
                else cancelStudioHomeChat(editing!.id);
                archiveThread(editing!);
            } else {
                await discardThread(editing!);
            }
            setEdit(null);
        } catch (error) {
            setDeleteError(error instanceof Error ? error.message : `删除失败：${String(error)}`);
        } finally { setSubmitting(false); }
    };

    const toggleMembership = (field: 'collapsedWorkspaces' | 'expandedThreadLists', key: string) => {
        updateConversationView({ [field]: view[field].includes(key) ? view[field].filter(item => item !== key) : [...view[field], key] });
    };
    const startDrag = (event: DragEvent<HTMLDivElement>, entry: NonNullable<typeof dragging.current>) => {
        dragging.current = entry;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', entry.id);
    };
    const threadDrag = (thread: StudioHomeThread, group: string): HTMLAttributes<HTMLDivElement> => ({
        draggable: view.orderBy === 'manual' && !thread.archived,
        onDragStart: event => { event.stopPropagation(); startDrag(event, { kind: 'thread', id: thread.id, group, pinned: !!thread.pinned }); },
        onDragEnd: () => { dragging.current = null; },
        onDragOver: event => {
            if (view.orderBy === 'manual' && !thread.archived && dragging.current?.kind === 'thread' && dragging.current.group === group && dragging.current.pinned === !!thread.pinned) { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move'; }
        },
        onDrop: event => {
            if (view.orderBy !== 'manual' || thread.archived || dragging.current?.kind !== 'thread' || dragging.current.group !== group || dragging.current.pinned !== !!thread.pinned) return;
            event.preventDefault(); event.stopPropagation();
            updateConversationView({ threadOrder: moveConversationBefore(threads.map(item => item.id), view.threadOrder, dragging.current.id, thread.id) });
            dragging.current = null;
        },
    });
    const renderThread = (thread: StudioHomeThread, group: string, plain = false) => <StudioConversationRow key={thread.id} thread={thread} plain={plain} active={thread.id === activeId} busy={threadBusy(thread)} now={now}
        drag={threadDrag(thread, group)} onOpen={() => openThread(thread)} onAction={action => onAction(thread, action)} />;
    const renderWorkspace = (group: ConversationWorkspace) => {
        const expanded = !view.collapsedWorkspaces.includes(group.key);
        const listed = view.expandedThreadLists.includes(group.key);
        const visible = previewConversationThreads(group.threads, listed, activeId, threadBusy);
        return <div className="studio-tree-project" key={group.key}>
            <div className="studio-tree-folder" draggable={view.orderBy === 'manual'}
                onDragStart={event => startDrag(event, { kind: 'workspace', id: group.key })} onDragEnd={() => { dragging.current = null; }}
                onDragOver={event => { if (view.orderBy === 'manual' && dragging.current?.kind === 'workspace') { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } }}
                onDrop={event => {
                    if (view.orderBy !== 'manual' || dragging.current?.kind !== 'workspace') return;
                    event.preventDefault();
                    updateConversationView({ workspaceOrder: moveConversationBefore(workspaces.map(conversationWorkspaceKey), view.workspaceOrder, dragging.current.id, group.key) });
                    dragging.current = null;
                }}>
                <button type="button" className="studio-tree-folder-title" aria-expanded={expanded} title={group.path} onClick={() => toggleMembership('collapsedWorkspaces', group.key)}>
                    <FolderGit2 size={14.5} strokeWidth={1.65} />
                    <span className="studio-tree-folder-name">{group.name}</span>
                    {group.threads.length > 0 && <em className="studio-tree-count">{group.threads.length}</em>}
                    {expanded ? <ChevronDown size={12} strokeWidth={1.7} className="studio-tree-chevron" /> : <ChevronRight size={12} strokeWidth={1.7} className="studio-tree-chevron" />}
                </button>
                <button type="button" className="studio-tree-action studio-conversation-create" title={tUi("在当前工作区新建对话")} aria-label={tUi("在 {0} 新建对话", group.name)}
                    onClick={() => { if (!expanded) toggleMembership('collapsedWorkspaces', group.key); createStudioHomeLocalSkillThread(group.path); goStudioHome(false); }}><Plus size={14.5} strokeWidth={1.75} /></button>
                <StudioConversationMenu label={tUi("工作区操作 {0}", group.name)} items={[{ id: 'workspace-rename', label: '重命名工作区' }, { id: 'workspace-remove', label: '移除工作区' }]}
                    onChoose={kind => { setName(group.name); setEdit({ kind: kind as 'workspace-rename' | 'workspace-remove', id: group.path }); }} />
            </div>
            {expanded && <div className="studio-tree-children studio-skill-threads">
                {visible.map(thread => renderThread(thread, group.key, true))}
                {group.threads.length > visible.length || listed && group.threads.length > 5 ? <button type="button" className="studio-tree-more" onClick={() => toggleMembership('expandedThreadLists', group.key)}>{listed ? <ChevronUp size={12} strokeWidth={1.8} /> : <ChevronDown size={12} strokeWidth={1.8} />}<span>{listed ? tUi("收起显示") : tUi("展开显示（{0}）", group.threads.length - visible.length)}</span></button> : null}
                {group.children.map(renderWorkspace)}
            </div>}
        </div>;
    };
    const createInCurrentWorkspace = () => {
        const path = workspaces.find(item => sameLocalSkillRoot(item, localSkill.rootPath)) || workspaces[0];
        if (!path) {
            toastError('先添加一个工作区，再新建对话');
            return;
        }
        const key = conversationWorkspaceKey(path);
        if (view.collapsedWorkspaces.includes(key)) toggleMembership('collapsedWorkspaces', key);
        createStudioHomeLocalSkillThread(path);
        goStudioHome(false);
    };
    const chatExpanded = !view.collapsedWorkspaces.includes('homepage-chat');
    const createChat = () => {
        if (!chatExpanded) toggleMembership('collapsedWorkspaces', 'homepage-chat');
        setStudioHomeProductMode('chat');
        beginNewStudioHomeChat();
        goStudioHome(false);
    };
    const addWorkspace = async () => {
        if (picking) return;
        setPicking(true);
        try { const path = await bindStudioHomeLocalSkillRoot(); if (path) { setStudioHomeProductMode('local-skill'); goStudioHome(false); } }
        catch (error) { toastError(error instanceof Error ? error.message : '无法选择工作区'); }
        finally { setPicking(false); }
    };
    const renaming = edit?.kind === 'rename' || edit?.kind === 'workspace-rename';
    const chatListed = view.expandedThreadLists.includes('homepage-chat');
    const visibleChats = previewConversationThreads(list.ungrouped, chatListed, activeId, threadBusy);

    return (
        <>
            <StudioProjectTree canvases={canvases} onChanged={onChanged} pinnedHost={pinnedHost}
                conversationCreate={{ items: [
                    { id: 'workspace', label: '添加 Harness 工作区', disabled: picking },
                    { id: 'workspace-thread', label: '在当前工作区新建对话', disabled: !workspaces.length },
                    { id: 'chat', label: '新建普通对话' },
                ], onChoose: id => {
                    if (id === 'workspace') void addWorkspace();
                    else if (id === 'workspace-thread') createInCurrentWorkspace();
                    else if (id === 'chat') createChat();
                } }}
                workspaceContent={view.groupBy !== 'flat' && list.groups.length > 0 ? <div className="studio-conversation-list studio-workspace-groups">
                    <div className="studio-tree-subhead"><span>{tUi('工作区')}</span></div>
                    {list.groups.map(renderWorkspace)}
                </div> : null}
                conversationContent={<div className="studio-conversation-list">
                    {view.groupBy === 'flat' ? <>
                        <div className="studio-tree-subhead"><span>{tUi('对话')}</span></div>
                        {list.visible.map(thread => renderThread(thread, 'flat'))}
                    </> : <>
                        <div className="studio-chat-group studio-tree-project is-chat-section">
                            <div className="studio-tree-folder is-chat-folder">
                                <button type="button" className="studio-tree-folder-title" aria-expanded={chatExpanded} title={chatExpanded ? tUi("折叠对话") : tUi("展开对话")} onClick={() => toggleMembership('collapsedWorkspaces', 'homepage-chat')}>
                                    <MessagesSquare size={14.5} strokeWidth={1.65} />
                                    <span className="studio-tree-folder-name">{tUi("对话")}</span>
                                    {list.ungrouped.length > 0 && <em className="studio-tree-count">{list.ungrouped.length}</em>}
                                    {chatExpanded ? <ChevronDown size={12} strokeWidth={1.7} className="studio-tree-chevron" /> : <ChevronRight size={12} strokeWidth={1.7} className="studio-tree-chevron" />}
                                </button>
                                <button type="button" className="studio-tree-action" title={tUi("新建对话")} aria-label={tUi("新建对话")} onClick={createChat}><Plus size={14.5} strokeWidth={1.75} /></button>
                            </div>
                            {chatExpanded && <div className="studio-tree-children studio-skill-threads">
                                {visibleChats.map(thread => renderThread(thread, 'chat', true))}
                                {(list.ungrouped.length > visibleChats.length || chatListed && list.ungrouped.length > 5) && <button type="button" className="studio-tree-more" onClick={() => toggleMembership('expandedThreadLists', 'homepage-chat')}>{chatListed ? <ChevronUp size={12} strokeWidth={1.8} /> : <ChevronDown size={12} strokeWidth={1.8} />}<span>{chatListed ? tUi("收起显示") : tUi("展开显示（{0}）", list.ungrouped.length - visibleChats.length)}</span></button>}
                            </div>}
                        </div>
                    </>}
                    {!list.visible.length && view.archivedFilter === 'only' && <p className="studio-conversation-empty">{tUi("没有已归档的对话")}</p>}
                </div>}
            />
            {edit && (editing || editingWorkspace) && createPortal(
                <dialog
                    ref={dialogRef}
                    className="studio-project-dialog"
                    aria-labelledby="studio-conversation-dialog-title"
                    onCancel={(event) => { event.preventDefault(); if (!submitting) setEdit(null); }}
                >
                    <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
                        <h2 id="studio-conversation-dialog-title">{editingWorkspace ? renaming ? tUi("重命名工作区") : tUi("移除工作区") : renaming ? tUi("重命名对话") : edit.kind === 'archive' ? tUi("停止并归档对话") : tUi("删除对话")}</h2>
                        {renaming ? (
                            <label>{editingWorkspace ? tUi("工作区名称") : tUi("对话名称")}<input type="text" autoFocus value={name} onChange={(event) => setName(event.currentTarget.value)} /></label>
                        ) : (
                            <p>
                                {editingWorkspace ? tUi("确定移除「{0}」？仅移除工作区记录，保留对话及本地文件；对话仍可在列表中找到。", workspaceTitle(edit.id))
                                    : edit.kind === 'archive' ? tUi("「{0}」仍有任务或后台进程在运行，确定停止并归档？", editing!.title)
                                        : editing!.kind === 'local-skill'
                                            ? tUi("确定删除「{0}」及其本地对话存档？", editing!.title)
                                            : tUi("确定删除「{0}」？对话记录将被清空，无法撤销。", editing!.title)}
                            </p>
                        )}
                        {edit.kind === 'delete' && editing?.kind === 'local-skill' && (
                            <div className="studio-thread-cleanup">
                                <label>
                                    <input type="checkbox" checked={deleteFiles} disabled={submitting || loadingFiles}
                                        onChange={event => { setDeleteFiles(event.currentTarget.checked); setDeleteError(''); }} />
                                    {tUi("同时删除本次对话生成的作品")}</label>
                                <p>{loadingFiles ? tUi("正在读取文件记录…") : fileLoadFailed ? tUi('无法读取本地作品清单，请重试。') : createdFiles.length
                                    ? tUi("以下是本次对话生成的作品。工作区里的其他文件会保留。")
                                    : tUi("没有可核实的作品记录。未登记的文件会保留。")}</p>
                                {!!createdFiles.length && <details open={deleteFiles}>
                                    <summary>{tUi("查看 ")}{createdFiles.length}{tUi(" 个文件")}</summary>
                                    <p className="studio-thread-cleanup-root">{editing.rootPath}</p>
                                    <ul>{createdFiles.map(file => <li key={file.relPath}>{file.relPath}</li>)}</ul>
                                </details>}
                                {deleteFiles && !!createdFiles.length && <p className="studio-project-error">{tUi("有写入记录的文本作品如已改动，会保留在原处。删除的作品无法恢复。")}</p>}
                            </div>
                        )}
                        {deleteError && <p className="studio-project-error" role="alert">{deleteError}</p>}
                        <div className="studio-project-dialog-actions">
                            <button type="button" disabled={submitting} onClick={() => setEdit(null)}>{tUi("取消")}</button>
                            <button type="submit" className={edit.kind === 'delete' || edit.kind === 'workspace-remove' ? 'is-danger' : 'is-primary'} disabled={submitting || (renaming && !name.trim()) || (edit.kind === 'delete' && editing?.kind === 'local-skill' && (loadingFiles || deleteFiles && fileLoadFailed))}>
                                {submitting ? tUi("正在处理…") : edit.kind === 'workspace-remove' ? tUi("移除工作区") : edit.kind === 'archive' ? tUi("停止并归档") : edit.kind === 'delete' ? editing?.kind === 'local-skill' && deleteFiles && createdFiles.length > 0 ? tUi("删除对话和文件") : tUi("删除对话") : tUi("保存")}
                            </button>
                        </div>
                    </form>
                </dialog>,
                document.body,
            )}
        </>
    );
}
