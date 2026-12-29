import { HARNESS_BROWSER_OPEN } from '../workspaceBrowser/workspaceBrowserAgent';
import { sendStudioFileToCanvas } from '../../stores/studioCanvasSendStore';
import { HARNESS_IMAGES_OPEN } from './studioHarnessImages';
import { conversationScopeKey } from '../../utils/conversationBinding';
import { registerTeachingModeSaver } from '../../utils/teachingModeSwitch';
import { readHarnessPluginConfig } from '../../utils/studioHarnessPlugins';
import { StudioHomeProcesses, StudioHomeProcessPreview } from './StudioHomeProcesses';
import { undoStudioHomeLocalSkillEdits } from './studioHomeLocalSkill';
import { ArrowRight, Bookmark, Plus } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toastError } from '../../utils/toastStore';
import { StudioHarnessWorkspaceDialog } from './StudioHarnessWorkspaceDialog';
import { renderStudioMarkdown } from '../../utils/studioMarkdown';
import type { ProjectMeta } from '../../utils/projectStore';
import type { ChatLocalSkillFileEdit } from '../../types';
import { acquireChatMediaIo, revokeChatComposerEphemeralPreviews } from '../../utils/chatLocalMedia';
import { ChatLocalSkillFilesDrawer, collectLocalSkillSessionRelPaths } from '../../components/panels/ChatLocalSkillFilesDrawer';
import { resolveLocalSkillClickTarget, revealLocalSkillPath } from '../../utils/localSkillWorkspace';
import { localSkillWorkspaceName } from '../../utils/localSkillRoots';
import { HomeDotBackground } from './HomeDotBackground';
import { StudioCenterNav } from './StudioCenterNav';
import { StudioHomeChatThread } from './StudioHomeChatThread';
import './studioHarness.css';
import './studioHomeLanding.css';
import './studioHomeChat.css';
import { StudioHarnessSettings } from './StudioHarnessSettings';
import { CanvasAgentRuntimeApproval } from '../../components/Canvas/CanvasAgentRuntimeApproval';
import { StudioHarnessGoal, StudioHarnessQuestions, StudioHarnessTasks } from './StudioHarnessTasks';
import { useStudioHarnessSettings } from '../../utils/studioHarnessSettings';
import { openProviderWebsite } from '../../features/apiAccess/openProviderWebsite';
import { StudioHarnessMeter } from './StudioHarnessMeter';
import { StudioPreviewDivider } from './StudioPreviewDivider';
import { StudioHomeComposer, STUDIO_HOME_PROMPT_NODE_ID } from './StudioHomeComposer';
import { getGenNodePromptEditorElement } from '../../utils/genNodePromptContentEditable';
import { dispatchGenPromptAtMentionApply } from '../../utils/atMentionPromptApply';
import { StudioDocumentPreview } from './StudioDocumentPreview';
import type { StudioHomeChatAttachment } from './studioHomeChatMessages';
import { useStudioHomeDraft } from './studioHomeDrafts';
import { StudioHomeWorkspaceSwitch } from './StudioHomeWorkspaceSwitch';
import { saveThreadToLibrary } from './contentLibraryDialogStore';
import { StudioProjectCard } from './StudioProjectCard';
import { StudioHomeIndex } from './StudioHomeIndex';
import { useStudioLibraryOrganize } from './useStudioLibraryOrganize';
import { sortStudioHomeCanvases } from './studioProjectTreeStore';
import {
    beginNewStudioHomeChat,
    cancelStudioHomeChat,
    sendStudioHomeChat,
    regenerateStudioHomeChat,
    removeStudioHomeChatMessage,
    setStudioHomeChatModel,
    setStudioHomeHistoryCount,
    setStudioHomeReasoningEffort,
    setStudioHomeGeminiApiFormat,
    setStudioHomeWebSearch,
    setStudioHomePlatformGroup,
    useStudioHomeChat,
} from './studioHomeChat';
import {
    answerStudioHomeLocalSkillQuestions,
    pauseStudioHomeLocalSkillGoal,
    resumeStudioHomeLocalSkillGoal,
    bindStudioHomeLocalSkillRoot,
    prepareStudioHomeLocalSkillWorkspace,
    cancelStudioHomeLocalSkill,
    closeStudioHomeLocalSkillCode,
    previewStudioHomeLocalSkillPath,
    previewStudioHomeLocalSkillProcess,
    reviewStudioHomeLocalSkillFile,
    sendStudioHomeLocalSkill,
    removeStudioHomeLocalSkillMessage,
    editAndForkStudioHomeLocalSkill,
    resumeStudioHomeLocalSkillQueue,
    removeStudioHomeLocalSkillQueued,
    sendNowStudioHomeLocalSkillQueued,
    setStudioHomeCanvasSkill,
    setStudioHomeSkillPackage,
    setStudioHomeLocalSkillModel,
    setStudioHomeLocalSkillPermission,
    setStudioHomeLocalSkillPreset,
    openStudioHomeLocalSkillRoot,
    studioHomeWorkspaceRoot,
    useStudioHomeLocalSkill,
} from './studioHomeLocalSkill';
import { useStudioHomeProductMode } from './studioHomeMode';
import { createStudioCanvas, goStudioHome, goStudioProjects, useStudioShellValue } from './studioShellStore';
import { useStudioProjectCovers } from './useStudioProjectCovers';
import { useStudioContentTheme } from './studioContentTheme';
import { readStudioHomeTool, saveStudioHomeTool, StudioHomeToolsHeader, StudioHomeToolsPane, StudioHomeTrajectory, type StudioHomeTool } from './StudioHomeTools';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { Queue, QueueHeader, QueueItem, QueueItemMarker, QueueItemRemove, QueueItemSendNow, QueueItemText, QueueList } from '../../components/panels/queue/Queue';


function sendStudioFileToCanvasWithToast(payload: { rootPath: string; relPath: string }): Promise<void> {
    return sendStudioFileToCanvas(payload).catch(error => { toastError(error instanceof Error ? error.message : '发送到画布失败'); });
}

export function StudioHomePage({ projects }: { projects: ProjectMeta[] }) {
    const uiLanguage = useUiLanguage();
    const mode = useStudioHomeProductMode();
    const preferences = useStudioHarnessSettings();
    const [harnessSettingsOpen, setHarnessSettingsOpen] = useState(false);
    const [workspaceDialogOpen, setWorkspaceDialogOpen] = useState(false);
    const [preparingWorkspace, setPreparingWorkspace] = useState(false);
    const preparing = useRef(false);
    const closeHarnessSettings = useCallback(() => setHarnessSettingsOpen(false), []);
    const [webPreview, setWebPreview] = useState('');
    const [browserRequestId, setBrowserRequestId] = useState(0);
    const [imageRequestId, setImageRequestId] = useState<string>();
    const homeLanding = useStudioShellValue('homeLanding');
    const chat = useStudioHomeChat();
    const localSkill = useStudioHomeLocalSkill();
    const active = mode === 'local-skill' ? localSkill : chat;
    const draftScope = homeLanding ? 'home' : conversationScopeKey('studio-home', mode === 'local-skill' ? localSkill.rootPath : '', active.threadId);
    const draftKey = `${mode}:${draftScope}`;
    const { value, setValue, files, setFiles, quotedFrom, setQuotedFrom } = useStudioHomeDraft(draftKey);
    // 子组件的缩略图解析在 useEffect 里读闸门；这里用 layout effect 先占住，避免首页会话漏掉本地预览。
    useLayoutEffect(() => acquireChatMediaIo(), []);
    useEffect(() => registerTeachingModeSaver(async () => {
        if (value.trim() || files.length || quotedFrom) throw new Error('首页对话中还有未发送的草稿，请先发送或清空后再切换，避免草稿丢失。');
    }), [value, files, quotedFrom]);
    const [attachmentPreview, setAttachmentPreview] = useState<StudioHomeChatAttachment | null>(null);
    const [hiddenPreviewToken, setHiddenPreviewToken] = useState<number | null>(null);
    const { file: projectTree, ready: projectTreeReady } = useStudioLibraryOrganize(projects);
    const homeProjects = useMemo(() => projectTreeReady ? sortStudioHomeCanvases(projects, projectTree).slice(0, 3) : [], [projects, projectTree, projectTreeReady]);
    const covers = useStudioProjectCovers(homeProjects);
    useEffect(() => {
        if (quotedFrom && !localSkill.messages.some(message => message.id === quotedFrom.messageId)) setQuotedFrom(null);
    }, [quotedFrom, localSkill.messages]);
    const chatting = !homeLanding;
    const { isDark } = useStudioContentTheme();
    const [tools, setTools] = useState<{ scope: string; tool: StudioHomeTool | null }>({ scope: draftScope, tool: readStudioHomeTool(draftScope) });
    const [threadView, setThreadView] = useState<'conversation' | 'trajectory'>('conversation');
    const toolPane = mode === 'local-skill' && chatting && tools.scope === draftScope ? tools.tool : null;
    const setToolPane = useCallback((tool: StudioHomeTool | null) => {
        setTools({ scope: draftScope, tool });
        saveStudioHomeTool(draftScope, tool);
    }, [draftScope]);
    useEffect(() => {
        setAttachmentPreview(null);
        setWebPreview('');
        setHiddenPreviewToken(null);
        setTools({ scope: draftScope, tool: readStudioHomeTool(draftScope) });
        setThreadView('conversation');
        setImageRequestId(undefined);
    }, [draftScope, mode === 'local-skill' ? localSkill.rootPath : undefined]);
    const hasPreview = mode === 'local-skill' && !!localSkill.codePreview && !!localSkill.rootPath;
    const codePreviewVisible = !toolPane && hasPreview && hiddenPreviewToken !== localSkill.codePreview?.openedAt;
    const previewVisible = !!toolPane || !!attachmentPreview || codePreviewVisible;
    const openTool = useCallback((tool: StudioHomeTool) => {
        setWebPreview('');
        setAttachmentPreview(null);
        setHiddenPreviewToken(localSkill.codePreview?.openedAt || null);
        setToolPane(tool);
    }, [setToolPane, localSkill.codePreview?.openedAt]);
    useEffect(() => {
        const showBrowser = (event: Event) => { if ((event as CustomEvent).detail?.scope === draftScope && mode === 'local-skill' && chatting) openTool('browser'); };
        window.addEventListener(HARNESS_BROWSER_OPEN, showBrowser);
        return () => window.removeEventListener(HARNESS_BROWSER_OPEN, showBrowser);
    }, [draftScope, mode, chatting, openTool]);
    useEffect(() => {
        const showImages = (event: Event) => {
            const detail = (event as CustomEvent<{ scope: string; requestId?: string }>).detail;
            if (detail?.scope !== draftScope || mode !== 'local-skill' || !chatting) return;
            setImageRequestId(detail.requestId); openTool('images');
        };
        window.addEventListener(HARNESS_IMAGES_OPEN, showImages);
        return () => window.removeEventListener(HARNESS_IMAGES_OPEN, showImages);
    }, [draftScope, mode, chatting, openTool]);
    const closeTools = () => {
        setWebPreview('');
        setToolPane(null);
        setAttachmentPreview(null);
        setHiddenPreviewToken(localSkill.codePreview?.openedAt || null);
    };
    useEffect(() => {
        if (mode !== 'local-skill' || !chatting) return;
        const shortcuts = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
            if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
            const key = event.key.toLowerCase();
            const tool = key === 'p' ? 'files' : key === 't' ? 'browser' : key === '`' ? 'terminal' : null;
            if (tool) { event.preventDefault(); openTool(tool); }
        };
        window.addEventListener('keydown', shortcuts);
        return () => window.removeEventListener('keydown', shortcuts);
    }, [mode, chatting, openTool]);
    const openAttachment = useCallback((file: StudioHomeChatAttachment) => {
        setToolPane(null);
        setWebPreview('');
        setHiddenPreviewToken(localSkill.codePreview?.openedAt || null);
        setAttachmentPreview(file);
    }, [setToolPane, localSkill.codePreview?.openedAt]);
    const reviewFile = useCallback((edit: ChatLocalSkillFileEdit) => {
        setToolPane(null); setHiddenPreviewToken(null); setWebPreview(''); setAttachmentPreview(null);
        void reviewStudioHomeLocalSkillFile(edit);
    }, [setToolPane]);
    const openPath = useCallback((relPath: string) => {
        setToolPane(null); setHiddenPreviewToken(null); setWebPreview(''); setAttachmentPreview(null);
        void previewStudioHomeLocalSkillPath(localSkill.rootPath, relPath);
    }, [setToolPane, localSkill.rootPath]);
    const workspaceRoot = studioHomeWorkspaceRoot(localSkill.rootPath);
    const workspaceLabel = workspaceRoot ? localSkillWorkspaceName(workspaceRoot) : '';

    const submit = async (text: string, interrupt?: boolean) => {
        if (preparing.current) return;
        let targetThreadId = localSkill.threadId;
        if (mode === 'local-skill' && !localSkill.rootPath) {
            preparing.current = true;
            setPreparingWorkspace(true);
            try { targetThreadId = await prepareStudioHomeLocalSkillWorkspace(); }
            catch (error) { toastError(error instanceof Error ? error.message : '创建工作区失败，输入内容已保留'); return; }
            finally { preparing.current = false; setPreparingWorkspace(false); }
        }
        const freshChat = homeLanding && mode === 'chat';
        goStudioHome(false);
        const outgoing = files;
        const editor = getGenNodePromptEditorElement(STUDIO_HOME_PROMPT_NODE_ID);
        if (editor) dispatchGenPromptAtMentionApply(editor, { text: '', cursor: 0 });
        setValue('');
        setFiles([]);
        setQuotedFrom(null);
        if (freshChat) beginNewStudioHomeChat();
        const send = mode === 'local-skill' ? sendStudioHomeLocalSkill(text, outgoing, targetThreadId, { interrupt, quotedFrom: quotedFrom || undefined }) : sendStudioHomeChat(text, outgoing);
        void send.finally(() => {
            revokeChatComposerEphemeralPreviews(outgoing);
        });
    };

    const tasks = [...localSkill.messages].reverse().find(message => message.plan !== undefined)?.plan || [];
    const openWeb = useCallback((href: string) => {
        try {
            const url = new URL(href);
            if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
            if (preferences.linkOpening === 'external') { void openProviderWebsite(url.href); return; }
            setAttachmentPreview(null);
            setHiddenPreviewToken(localSkill.codePreview?.openedAt || null);
            setWebPreview(url.href);
            setBrowserRequestId(value => value + 1);
            setToolPane('browser');
        } catch { /* invalid link */ }
    }, [preferences.linkOpening, localSkill.codePreview?.openedAt, setToolPane]);
    const applySuggestion = useCallback((text: string) => {
        setValue(text);
        const editor = getGenNodePromptEditorElement(STUDIO_HOME_PROMPT_NODE_ID);
        if (editor) {
            dispatchGenPromptAtMentionApply(editor, { text, cursor: text.length });
            editor.focus();
        }
    }, [setValue]);
    const emptyChatState = useMemo(() => {
        if (!chatting || active.messages.length > 0 || active.sending) return undefined;
        return mode === 'local-skill'
            ? {
                mode: 'local-skill' as const,
                title: workspaceLabel ? tUi('要在 {0} 里完成什么？', workspaceLabel) : tUi('准备好开始了'),
                subtitle: tUi('描述你的任务，工作区工具随时待命'),
                suggestions: [
                    { label: tUi('分析当前工作区'), prompt: tUi('分析当前工作区') },
                    { label: tUi('写一篇文案'), prompt: tUi('写一篇文案') },
                    { label: tUi('生成参考图'), prompt: tUi('生成一张参考图') },
                    { label: tUi('创建 Skill'), prompt: tUi('创建一个 Skill') },
                ],
                onSelectSuggestion: applySuggestion,
            }
            : {
                mode: 'chat' as const,
                title: tUi('今天想聊点什么？'),
                subtitle: tUi('写下想法、附上参考文件，或直接从下面开始'),
                suggestions: [
                    { label: tUi('梳理创作思路'), prompt: tUi('帮我梳理一个创作思路') },
                    { label: tUi('润色一段文案'), prompt: tUi('把这段文案润色得更自然') },
                    { label: tUi('优化图片提示词'), prompt: tUi('帮我优化图片生成提示词') },
                    { label: tUi('总结内容重点'), prompt: tUi('总结这段内容的重点') },
                ],
                onSelectSuggestion: applySuggestion,
            };
    }, [chatting, active.messages.length, active.sending, mode, workspaceLabel, applySuggestion, uiLanguage]);

    const title = mode === 'local-skill'
        ? (workspaceLabel ? `我们要在 ${workspaceLabel} 中构建什么？` : '开始创作，工作区会自动准备好')
        : '今天要做点什么？';

    return (
        <div style={{ '--local-skill-font-size': `${preferences.fontSize}px` } as React.CSSProperties} className={`studio-page${mode === 'local-skill' ? ' is-local-skill' : ''}${chatting ? ' is-chatting' : ' studio-page--home-landing'}${chatting && mode === 'chat' ? ' is-muse-chat' : ''}${hasPreview ? ' has-preview' : ''}${previewVisible ? ' is-previewing' : ''}`}>
            {workspaceDialogOpen && <StudioHarnessWorkspaceDialog onClose={() => setWorkspaceDialogOpen(false)} />}
            {chatting && mode !== 'local-skill' ? <StudioHomeWorkspaceSwitch projects={projects} origin="home" /> : chatting ? null : (
                <>
                    <HomeDotBackground emphasizePointer />
                    <StudioCenterNav view="home" />
                </>
            )}
            <div className={`studio-home${chatting ? ' is-chatting' : ''}${mode === 'local-skill' ? ' is-local-skill' : ''}`}>
                {chatting && mode !== 'local-skill' && <button type="button" className="scl-save-entry scl-chat-save" onClick={() => saveThreadToLibrary('chat', active.threadId)}><Bookmark size={13} strokeWidth={1.7} aria-hidden="true" /><span>保存到项目库</span></button>}
                {chatting ? (
                    <>
                        {mode === 'local-skill' && <div className="studio-home-session-bar">
                            <StudioHomeWorkspaceSwitch projects={projects} origin="home" localSkill onCreateWorkspace={() => setWorkspaceDialogOpen(true)} onHomeBrowser={() => openTool('browser')} />
                            <StudioHomeToolsHeader
                                rootPath={localSkill.rootPath}
                                threadId={localSkill.threadId}
                                messages={localSkill.messages}
                                expanded={previewVisible}
                                onToggle={() => previewVisible ? closeTools() : openTool('start')}
                                onOpen={openTool}
                                view={threadView}
                                onViewChange={setThreadView}
                                leadingAction={<button type="button" className="scl-save-entry studio-harness-save-pill" onClick={() => saveThreadToLibrary('harness', localSkill.threadId)}><Bookmark size={13} strokeWidth={1.7} aria-hidden="true" /><span>{tUi("保存到项目库")}</span></button>}
                            />
                        </div>}
                        <div className="studio-home-workspace">
                            {mode === 'local-skill' && threadView === 'conversation' && <StudioHarnessTasks key={localSkill.threadId} steps={tasks} stopped={!localSkill.sending} />}
                            {mode === 'local-skill' && threadView === 'trajectory' ? <StudioHomeTrajectory messages={localSkill.messages} /> : <StudioHomeChatThread
                                footer={mode === 'local-skill' ? <StudioHomeProcesses threadId={localSkill.threadId} onPreview={(...args) => { setToolPane(null); setWebPreview(''); setAttachmentPreview(null); previewStudioHomeLocalSkillProcess(...args); }} /> : undefined}
                                messages={active.messages}
                                generationScope={mode === 'local-skill' ? draftScope : `studio-chat:${chat.threadId}`}
                                onOpenAttachment={openAttachment}
                                onQuote={mode === 'local-skill' ? setQuotedFrom : undefined}
                                onOpenWeb={mode === 'local-skill' ? openWeb : undefined}
                                transcriptView={mode === 'local-skill' ? preferences.transcriptView : undefined}
                                showCode={mode === 'local-skill' ? preferences.showCode : undefined}
                                sending={active.sending}
                                onRegenerate={mode === 'chat' ? regenerateStudioHomeChat : undefined}
                                onDelete={mode === 'chat' ? removeStudioHomeChatMessage : removeStudioHomeLocalSkillMessage}
                                onEditAndFork={mode === 'local-skill' ? (id, text) => editAndForkStudioHomeLocalSkill(id, text, localSkill.threadId) : undefined}
                                workspaceRoot={mode === 'local-skill' ? localSkill.rootPath : undefined}
                                onUndoEdits={mode === 'local-skill' ? undoStudioHomeLocalSkillEdits : undefined}
                                onReviewFile={mode === 'local-skill' ? reviewFile : undefined}
                                onOpenPath={mode === 'local-skill' && localSkill.rootPath ? openPath : undefined}
                                preset={mode === 'local-skill' ? localSkill.preset : undefined}
                                hideImageDetail={mode === 'local-skill'}
                                speechModelId={active.modelId}
                                museLayout={chatting && mode === 'chat'}
                                emptyState={emptyChatState}
                            />}
                        </div>
                    </>
                ) : (
                    <div className="studio-home-heading">
                        <span className="studio-home-orb" aria-hidden />
                        <h1 className="studio-home-title">{tUi(title)}</h1>
                    </div>
                )}

                {mode === 'local-skill' && !!localSkill.queuedCount ? <div className="studio-composer-hint" role="status"><Queue><QueueHeader>{tUi("已排队 {0} 条", localSkill.queuedCount)}{!localSkill.sending && <button type="button" className="mq-header-btn" onClick={resumeStudioHomeLocalSkillQueue}>{tUi("继续处理")}</button>}<button type="button" className="mq-header-btn" onClick={() => cancelStudioHomeLocalSkill()}>{tUi("取消队列")}</button></QueueHeader><QueueList>{(localSkill.pendingInputs || []).map(item => <QueueItem key={item.id}><QueueItemMarker /><QueueItemText>{item.text}</QueueItemText><QueueItemSendNow onClick={() => sendNowStudioHomeLocalSkillQueued(item.id, localSkill.threadId)} /><QueueItemRemove onClick={() => removeStudioHomeLocalSkillQueued(item.id, localSkill.threadId)} /></QueueItem>)}</QueueList></Queue></div> : null}
                {mode === 'local-skill' && chatting && <>
                    <StudioHarnessGoal goal={localSkill.goal} sending={localSkill.sending} onPause={pauseStudioHomeLocalSkillGoal} onResume={resumeStudioHomeLocalSkillGoal} />
                    {localSkill.questions && <StudioHarnessQuestions key={localSkill.questions.id} request={localSkill.questions} onAnswer={answerStudioHomeLocalSkillQuestions} onCancel={() => cancelStudioHomeLocalSkill()} />}
                    <CanvasAgentRuntimeApproval placement="inline" isDark={isDark} />
                </>}
                <StudioHomeComposer
                    key={draftKey}
                    value={value}
                    onChange={setValue}
                    files={files}
                    onFilesChange={setFiles}
                    onOpenAttachment={openAttachment}
                    quotedFrom={mode === 'local-skill' ? quotedFrom : null}
                    onClearQuote={() => setQuotedFrom(null)}
                    modelId={active.modelId}
                    onModelChange={mode === 'local-skill' ? setStudioHomeLocalSkillModel : setStudioHomeChatModel}
                    reasoningEffort={chat.effort}
                    onReasoningChange={setStudioHomeReasoningEffort}
                    geminiApiFormat={chat.geminiFormat}
                    onGeminiApiFormatChange={setStudioHomeGeminiApiFormat}
                    webSearchEnabled={chat.webSearchEnabled}
                    onWebSearchChange={setStudioHomeWebSearch}
                    sending={active.sending}
                    voiceEnabled={mode !== 'local-skill' || readHarnessPluginConfig(conversationScopeKey('studio-home', localSkill.rootPath, localSkill.threadId)).voiceEnabled}
                    placement={chatting ? 'thread' : 'home'}
                    hasMessages={active.messages.length > 0}
                    productMode={mode}
                    workspaceLabel={workspaceLabel}
                    workspacePath={workspaceRoot}
                    preparingWorkspace={preparingWorkspace}
                    onCreateWorkspace={() => setWorkspaceDialogOpen(true)}
                    onPickWorkspace={() => void bindStudioHomeLocalSkillRoot()}
                    onSelectWorkspace={(path) => openStudioHomeLocalSkillRoot(path)}
                    permission={localSkill.permission}
                    onPermissionChange={setStudioHomeLocalSkillPermission}
                    preset={localSkill.preset}
                    onPresetChange={setStudioHomeLocalSkillPreset}
                    onOpenHarnessSettings={() => setHarnessSettingsOpen(true)}
                    platformGroup={chat.platformGroup}
                    onPlatformGroupChange={setStudioHomePlatformGroup}
                    historyCount={chat.historyCount}
                    onHistoryChange={setStudioHomeHistoryCount}
                    onSubmit={submit}
                    onCancel={mode === 'local-skill' ? cancelStudioHomeLocalSkill : cancelStudioHomeChat}
                    canvasSkillId={localSkill.canvasSkillId}
                    onCanvasSkillChange={setStudioHomeCanvasSkill}
                    skillPackageId={localSkill.skillPackageId}
                    onSkillPackageChange={setStudioHomeSkillPackage}
                    skillPackageRoot={localSkill.rootPath || undefined}
                    skillPackageScope={localSkill.rootPath ? conversationScopeKey('studio-home', localSkill.rootPath, localSkill.threadId) : undefined}
                />
                {mode === 'local-skill' && chatting ? (
                    <StudioHarnessMeter
                        messages={localSkill.messages}
                        mode={preferences.performanceUsage}
                        sending={localSkill.sending}
                    />
                ) : null}

                {chatting ? null : (
                    <>
                        <div className="studio-recent">
                            <button type="button" className="studio-card-new" onClick={createStudioCanvas}>
                                <Plus size={20} strokeWidth={1.75} />
                                <span>{tUi("新建项目")}</span>
                            </button>
                            {homeProjects.map(project => (
                                <StudioProjectCard
                                    key={project.id}
                                    project={project}
                                    cover={covers[project.id]?.url}
                                />
                            ))}
                        </div>
                        <button type="button" className="studio-all-projects" onClick={goStudioProjects}>
                            {tUi("所有项目 ")}<ArrowRight size={13} strokeWidth={1.75} />
                        </button>
                        <StudioHomeIndex />
                    </>
                )}
            </div>
            {harnessSettingsOpen && mode === 'local-skill' && <StudioHarnessSettings scope={conversationScopeKey('studio-home', localSkill.rootPath, localSkill.threadId)} rootPath={localSkill.rootPath} value={localSkill.preset} modelId={localSkill.modelId} busy={localSkill.sending} onChange={setStudioHomeLocalSkillPreset} onClose={closeHarnessSettings} onCreateWithAgent={() => { closeHarnessSettings(); setStudioHomeLocalSkillPreset('cordis'); setValue('请帮我创建一个自定义 Agent 预设，先询问我的用途，再组合已有会话插件并保存。'); }} />}
            {toolPane && <><StudioPreviewDivider /><StudioHomeToolsPane key={`${draftScope}:${localSkill.rootPath}`} tool={toolPane} threadId={localSkill.threadId} rootPath={localSkill.rootPath} messages={localSkill.messages} isDark={isDark} initialUrl={webPreview} browserRequestId={browserRequestId} imageRequestId={imageRequestId} browserOccluded={harnessSettingsOpen} onOpen={openTool} onClose={closeTools} onPickWorkspace={() => void bindStudioHomeLocalSkillRoot()} onPreview={url => { setToolPane(null); setWebPreview(''); setAttachmentPreview(null); setHiddenPreviewToken(null); previewStudioHomeLocalSkillProcess(url); }} /></>}
            {attachmentPreview ? <><StudioPreviewDivider /><StudioDocumentPreview file={attachmentPreview} onClose={() => setAttachmentPreview(null)} /></> : null}
            {!toolPane && !attachmentPreview && mode === 'local-skill' && localSkill.codePreview && localSkill.rootPath ? (
                <>
                {previewVisible ? <StudioPreviewDivider /> : null}
                {localSkill.codePreview.previewUrl ? <StudioHomeProcessPreview url={localSkill.codePreview.previewUrl} onClose={closeStudioHomeLocalSkillCode} /> : <ChatLocalSkillFilesDrawer
                    key={`${localSkill.threadId}:${localSkill.rootPath}`}
                    coding
                    rootPath={localSkill.rootPath}
                    isDark={isDark}
                    inline
                    rightOffset={0}
                    sessionRelPaths={collectLocalSkillSessionRelPaths(localSkill.messages)}
                    request={{
                        relPath: localSkill.codePreview.relPath,
                        token: localSkill.codePreview.openedAt,
                        producedText: localSkill.codePreview.content || undefined,
                    }}
                    renderMarkdown={renderStudioMarkdown}
                    onSendLocalSkillImageToCanvas={sendStudioFileToCanvasWithToast}
                    onClose={closeStudioHomeLocalSkillCode}
                    onRevealInExplorer={(rel) => {
                        void revealLocalSkillPath(resolveLocalSkillClickTarget(localSkill.rootPath, rel));
                    }}
                />}
                </>
            ) : null}
        </div>
    );
}
