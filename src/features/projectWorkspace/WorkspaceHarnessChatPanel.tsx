import { ChevronLeft, ChevronRight, History, MessageSquarePlus, Trash2, X } from 'lucide-react';
import { CanvasAgentRuntimeApproval } from '../../components/Canvas/CanvasAgentRuntimeApproval';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChatPanelAttachmentFile, SetChatFilesFn } from '../../components/panels/chatAttachmentFiles';
import { StudioHomeChatThread } from '../../app/studioShell/StudioHomeChatThread';
import { StudioHarnessQuestions } from '../../app/studioShell/StudioHarnessTasks';
import { useStudioHarnessSettings } from '../../utils/studioHarnessSettings';
import { conversationScopeKey } from '../../utils/conversationBinding';
import { CREATIVE_DESK_PRESET } from '../../utils/sessionHarness';
import { undoLocalSkillWrite } from '../../utils/localSkillWorkspace';
import { toastError } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { ChatLocalSkillFileEdit } from '../../types';
import { WorkspaceConfirmDialog } from './WorkspaceConfirmDialog';
import { WorkspaceHarnessComposer } from './WorkspaceHarnessComposer';
import type { WorkspaceChatReference } from './workspaceChatReference';
import { sendWorkspaceMessage } from './workspaceHarnessRunner';
import {
    answerWorkspaceQuestions, bumpWorkspaceFiles, cancelWorkspaceThread, closeWorkspaceThread, createWorkspaceThread,
    deleteWorkspaceThreadForever, patchWorkspaceThread, removeWorkspaceMessage, saveWorkspaceThreadNow,
    selectWorkspaceThread, setWorkspaceChatSettings, useWorkspaceHarness,
} from './workspaceHarnessStore';

function formatTime(ts: number): string {
    const date = new Date(ts);
    return date.toDateString() === new Date().toDateString()
        ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : date.toLocaleDateString([], { month: '2-digit', day: '2-digit' });
}

/** 会话标签：可关闭（关闭只是收起，会话进历史），横向溢出时左右箭头滚动。 */
function ThreadTabs() {
    useUiLanguage();
    const store = useWorkspaceHarness();
    const strip = useRef<HTMLDivElement>(null);
    const [overflow, setOverflow] = useState({ left: false, right: false });
    const open = store.index.threads.filter(thread => thread.open);
    useEffect(() => {
        const el = strip.current;
        if (!el) return;
        const measure = () => setOverflow({ left: el.scrollLeft > 1, right: el.scrollWidth - el.clientWidth - el.scrollLeft > 1 });
        measure();
        el.addEventListener('scroll', measure, { passive: true });
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => { el.removeEventListener('scroll', measure); observer.disconnect(); };
    }, [open.length]);
    useEffect(() => {
        strip.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [store.index.activeId]);
    return (
        <div className="pw-tabs">
            {overflow.left ? <button type="button" className="pw-tabs__nav" aria-label={tUi('向左滚动')} onClick={() => strip.current?.scrollBy({ left: -160, behavior: 'smooth' })}><ChevronLeft size={14} /></button> : null}
            <div ref={strip} className="pw-tabs__strip" role="tablist" aria-label={tUi('会话')}>
                {open.map(thread => {
                    const selected = thread.id === store.index.activeId;
                    const sending = store.threads[thread.id]?.sending;
                    return (
                        <div key={thread.id} className={`pw-tab${selected ? ' is-active' : ''}`} role="presentation">
                            <button type="button" role="tab" aria-selected={selected} onClick={() => selectWorkspaceThread(thread.id)}>
                                {sending ? <span className="pw-tab__dot" aria-label={tUi('执行中')} /> : null}
                                <span>{thread.title}</span>
                            </button>
                            <button type="button" className="pw-tab__close" aria-label={tUi('关闭 {0}', thread.title)} onClick={() => closeWorkspaceThread(thread.id)}><X size={12} /></button>
                        </div>
                    );
                })}
            </div>
            {overflow.right ? <button type="button" className="pw-tabs__nav" aria-label={tUi('向右滚动')} onClick={() => strip.current?.scrollBy({ left: 160, behavior: 'smooth' })}><ChevronRight size={14} /></button> : null}
        </div>
    );
}

/** 历史：全部会话按最近更新排序，已关闭的标签也在这里，可重新打开或彻底删除。 */
function ThreadHistory({ onClose }: { onClose: () => void }) {
    useUiLanguage();
    const store = useWorkspaceHarness();
    const [query, setQuery] = useState('');
    const [deleting, setDeleting] = useState<string | null>(null);
    const rows = useMemo(() => [...store.index.threads]
        .filter(thread => !query.trim() || thread.title.toLowerCase().includes(query.trim().toLowerCase()))
        .sort((a, b) => b.updatedAt - a.updatedAt), [store.index.threads, query]);
    const target = store.index.threads.find(thread => thread.id === deleting);
    return (
        <div className="pw-history" role="dialog" aria-label={tUi('对话历史')}>
            <div className="pw-history__head">
                <input type="search" value={query} placeholder={tUi('搜索对话')} aria-label={tUi('搜索对话')} autoFocus onChange={event => setQuery(event.target.value)} />
            </div>
            <div className="pw-history__list">
                {!rows.length ? <p className="pw-empty">{tUi('没有匹配的对话')}</p> : rows.map(thread => (
                    <div key={thread.id} className={`pw-history__row${thread.id === store.index.activeId ? ' is-active' : ''}`}>
                        <button type="button" onClick={() => { selectWorkspaceThread(thread.id); onClose(); }}>
                            <span>{thread.title}</span>
                            <small>{formatTime(thread.updatedAt)}{thread.open ? '' : ` · ${tUi('已关闭')}`}</small>
                        </button>
                        <button type="button" className="pw-history__delete" aria-label={tUi('删除 {0}', thread.title)} onClick={() => setDeleting(thread.id)}><Trash2 size={13} /></button>
                    </div>
                ))}
            </div>
            {target ? (
                <WorkspaceConfirmDialog title={tUi('删除这段对话？')} description={tUi('「{0}」的消息记录会被删除，工作区里已生成的文件保留。', target.title)}
                    confirmText={tUi('删除')} onCancel={() => setDeleting(null)}
                    onConfirm={() => { void deleteWorkspaceThreadForever(target.id); setDeleting(null); }} />
            ) : null}
        </div>
    );
}

export function WorkspaceHarnessChatPanel({ isDark, references, files, onFiles, onRemoveReference, onReferencesSent, onOpenPath, onCollapse, seed }: {
    isDark: boolean;
    /** 待发送附件；左栏引用的画布图片也会放进来。 */
    files: ChatPanelAttachmentFile[];
    onFiles: SetChatFilesFn;
    references: readonly WorkspaceChatReference[];
    onRemoveReference: (id: string) => void;
    onReferencesSent: () => void;
    /** 回复里点到的工作区文件，在中栏打开。 */
    onOpenPath: (relPath: string) => void;
    onCollapse?: () => void;
    seed?: { id: number; text: string } | null;
}) {
    useUiLanguage();
    const store = useWorkspaceHarness();
    const preferences = useStudioHarnessSettings();
    const [historyOpen, setHistoryOpen] = useState(false);
    const activeId = store.index.activeId;
    const view = activeId ? store.threads[activeId] : undefined;
    const scope = store.rootPath && activeId ? conversationScopeKey('studio-home', store.rootPath, activeId) : undefined;

    const send = (text: string) => {
        if (!activeId || !view?.loaded) return false;
        const pathRefs = references.filter(ref => ref.media?.kind !== 'audio');
        const refText = pathRefs.length ? `\n\n【本轮引用的项目文件】\n${pathRefs.map(ref => `- ${ref.name}：${ref.hint}`).join('\n')}` : '';
        void sendWorkspaceMessage(activeId, `${text}${refText}`.trim(), files, references.flatMap(ref => ref.media ? [ref.media] : []));
        onFiles(() => []);
        onReferencesSent();
        return true;
    };

    const undoEdits = async (edits: ChatLocalSkillFileEdit[]) => {
        if (!activeId || !view || view.sending) { toastError('请等待当前任务结束后再撤销'); return; }
        try {
            for (const edit of [...edits].reverse()) {
                if (edit.undone || !edit.undoId) continue;
                await undoLocalSkillWrite(edit.undoId);
                const latest = store.threads[activeId] ?? view;
                patchWorkspaceThread(activeId, {
                    codexThreadId: undefined,
                    messages: latest.messages.map(message => ({ ...message, localSkillEdits: message.localSkillEdits?.map(item => (item.undoId === edit.undoId ? { ...item, undone: true } : item)) })),
                    apiHistory: latest.apiHistory ? [...latest.apiHistory, { role: 'user', content: `用户已撤销 ${edit.relPath} 的这次修改。后续操作先确认当前文件，不要自动重做被撤销的改动。` }] : undefined,
                });
            }
            await saveWorkspaceThreadNow(activeId);
            bumpWorkspaceFiles();
        } catch (error) { toastError(error instanceof Error ? error.message : '撤销失败'); }
    };

    return (
        <section className="pw-chat" data-testid="project-workspace-chat" aria-label={tUi('对话')}>
            <header className="pw-chat__head">
                {onCollapse ? <button type="button" className="pw-icon-btn" aria-label={tUi('收起对话')} onClick={onCollapse}><ChevronRight size={15} /></button> : null}
                <ThreadTabs />
                <button type="button" className="pw-icon-btn" aria-label={tUi('新建对话')} onClick={createWorkspaceThread}><MessageSquarePlus size={15} /></button>
                <button type="button" className={`pw-icon-btn${historyOpen ? ' is-active' : ''}`} aria-label={tUi('对话历史')} aria-expanded={historyOpen} onClick={() => setHistoryOpen(value => !value)}><History size={15} /></button>
                {historyOpen ? <ThreadHistory onClose={() => setHistoryOpen(false)} /> : null}
            </header>
            <div className="pw-chat__body">
                {store.loading || (view && !view.loaded) ? <p className="pw-empty" role="status">{tUi('正在读取对话…')}</p>
                    : store.error ? <p className="pw-empty is-error" role="alert">{store.error}</p>
                        : !view?.messages.length ? (
                            <div className="pw-chat__welcome">
                                <strong>{tUi('创作台')}</strong>
                                <p>{tUi('对话、生成的文件和素材都保存在这个项目的工作区目录里，与画布侧栏的 Chat 互不影响。')}</p>
                                {store.rootPath ? <code title={store.rootPath}>{store.rootPath}</code> : null}
                            </div>
                        ) : (
                            <StudioHomeChatThread key={scope || activeId} messages={view.messages} sending={view.sending}
                                workspaceRoot={store.rootPath || undefined} generationScope={scope} isolateGenerationScope hideImageDetail preset={store.index.settings.preset || CREATIVE_DESK_PRESET}
                                transcriptView={preferences.transcriptView} showCode={preferences.showCode}
                                onDelete={id => activeId && removeWorkspaceMessage(activeId, id)}
                                onUndoEdits={undoEdits}
                                onOpenPath={onOpenPath} />
                        )}
            </div>
            {view?.questions && activeId ? (
                <div className="pw-chat__questions">
                    <StudioHarnessQuestions key={view.questions.id} request={view.questions}
                        onAnswer={answers => answerWorkspaceQuestions(activeId, answers)} onCancel={() => cancelWorkspaceThread(activeId)} />
                </div>
            ) : null}
            {/* 画布操作、命令等授权卡（工作台没有画布浮层，内联在输入框上方） */}
            <CanvasAgentRuntimeApproval placement="inline" isDark={isDark} />
            <WorkspaceHarnessComposer settings={store.index.settings} onSettings={setWorkspaceChatSettings}
                references={references} onRemoveReference={onRemoveReference} files={files} onFiles={onFiles}
                busy={!!view?.sending} isDark={isDark} onSend={send} scope={scope} rootPath={store.rootPath} onCancel={() => activeId && cancelWorkspaceThread(activeId)}
                notice={view?.sending && view.statusDetail ? <p className="pw-harness-composer__status" role="status">{view.statusDetail}</p> : null} seed={seed} draftKey={activeId || store.rootPath || 'desk'} />
        </section>
    );
}
