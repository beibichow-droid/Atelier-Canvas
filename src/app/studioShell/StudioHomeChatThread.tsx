import { renderStudioMarkdown, renderStudioMarkdownStreaming } from '../../utils/studioMarkdown';
import { OpenRouterReplyDetails } from '../../components/UI/OpenRouterReplyDetails';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, GitFork, Loader2, Quote, RotateCcw, Square, Trash2, Volume2 } from 'lucide-react';
import { resolveStudioDeepSeekSpeech, studioSpeechPlaybackState, subscribeStudioSpeechPlayback, toggleStudioSpeechPlayback } from './studioDeepSeekSpeech';
import { createPortal } from 'react-dom';
import { LightboxHost } from '../LightboxHost';
import { buildChatMediaLightboxItem } from '../../utils/chatLocalMedia';
import { ChatConversationLocator, buildChatQueryLocatorItems } from '../../components/panels/ChatConversationLocator';
import { studioHomeQuestionScrollTop } from './StudioHomeConversationLocator';
import type { StudioHarnessSettings } from '../../utils/studioHarnessSettings';
import { StudioHomeLocalSkillActivity } from './StudioHomeLocalSkillActivity';
import { ChatPendingThinking } from '../../components/panels/ChatThinkingMotion';
import { ChatUserMediaStrip, type ChatFile } from '../../components/panels/ChatUserMediaStrip';
import type { ChatLocalSkillFileEdit } from '../../types';
import {
    collectLocalSkillMentionContextPaths,
    hydrateLocalSkillChatImageLinks,
    linkifyLocalSkillMarkdownHtml,
    resolveLocalSkillMentionPath,
    studioFileAnchorPath,
} from '../../utils/localSkillChatLinks';
import { resolveLocalSkillClickTarget, toLocalSkillRelPath } from '../../utils/localSkillWorkspace';
import { flashStudioDownloadLink, readStudioDownloadClick, saveStudioChatDownload } from './studioChatDownload';
import { copyMarkdownCodeBlockFromEvent, copyTextToClipboard, foldMarkdownCodeBlockFromEvent } from '../../utils/copyTextToClipboard';
import { toastError, toastLoading, toastSuccess, removeToast } from '../../utils/toastStore';
import type { StudioHomeChatMessage } from './studioHomeChat';
import { canEditHarnessMessage, quoteStudioLocalSkillMessage, studioLocalSkillAnswerContent, type StudioHomeLocalSkillMessage, type StudioHomeLocalSkillQuote } from './studioHomeLocalSkillMessages';
import { StudioMessageQuote } from './StudioMessageQuote';
import { useStudioContentTheme } from './studioContentTheme';
import { StudioDocumentCard } from './StudioDocumentPreview';
import { StudioWorkspaceAudioCard } from './StudioWorkspaceAudioCard';
import { StudioHarnessImages } from './StudioHarnessImagePanel';
import { harnessWorkspaceImageHints, useHarnessImages } from './studioHarnessImages';
import type { LocalSkillInlineThumbHint } from '../../utils/localSkillChatLinks';
import type { StudioHomeChatAttachment } from './studioHomeChatMessages';
import { isFailedStudioHomeChatMessage } from './studioHomeChatMessages';
import { isRemoteHttpUrl, isTauriAssetProtocolUrl } from '../../utils/canvasStorageMode';
import { STUDIO_THREAD_WINDOW_THRESHOLD, studioThreadWindow } from './studioThreadWindow';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type ThreadMessage = StudioHomeChatMessage | StudioHomeLocalSkillMessage;

function isLocalSkillMessage(message: ThreadMessage): message is StudioHomeLocalSkillMessage {
    return 'localSkillEdits' in message || 'toolSteps' in message || 'statusDetail' in message || 'agentMindTrace' in message || 'imageGenerations' in message;
}

function toChatFiles(files: NonNullable<ThreadMessage['files']>): ChatFile[] {
    return files.map((file) => ({
        name: file.name,
        _assetId: file._assetId,
        type: file.isImage ? 'image/png' : file.isVideo ? 'video/mp4' : 'application/octet-stream',
        isImage: file.isImage,
        isVideo: file.isVideo,
        preview: file.preview,
        url: file.url || file._ossRemoteUrl,
        _ossRemoteUrl: file._ossRemoteUrl,
    }));
}

type ThreadProps = {
    messages: ThreadMessage[];
    footer?: ReactNode;
    sending?: boolean;
    workspaceRoot?: string;
    onUndoEdits?: (edits: ChatLocalSkillFileEdit[]) => Promise<void>;
    onReviewFile?: (edit: ChatLocalSkillFileEdit) => void;
    onOpenPath?: (relPath: string) => void;
    onRegenerate?: (id: string) => void;
    onDelete?: (id: string) => void;
    onEditAndFork?: (id: string, text: string) => Promise<unknown>;
    onOpenAttachment?: (file: StudioHomeChatAttachment) => void;
    onQuote?: (quote: StudioHomeLocalSkillQuote) => void;
    preset?: string;
    onOpenWeb?: (url: string) => void;
    transcriptView?: StudioHarnessSettings['transcriptView'];
    showCode?: boolean;
    generationScope?: string;
    isolateGenerationScope?: boolean;
    /** 隐藏图片下方的「查看生成详情」。 */
    hideImageDetail?: boolean;
    /** 官渠 DeepSeek 模型 id：有值时回复下方显示朗读按钮。 */
    speechModelId?: string;
    /** 首页纯对话采用 Muse 风格气泡、居中时间戳与悬浮操作条。 */
    museLayout?: boolean;
    /** 仅首页对话视图传入，用于渲染极简空会话状态。 */
    emptyState?: {
        mode?: 'chat' | 'local-skill';
        title: string;
        subtitle: string;
        suggestions?: Array<string | { label: string; prompt: string }>;
        onSelectSuggestion?: (text: string) => void;
    };
};

function formatMuseTimestamp(timestamp: number): string {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return '';
    const now = new Date();
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
    if (sameDay) return `${hh}:${mm}`;
    if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日 ${hh}:${mm}`;
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${hh}:${mm}`;
}

function messageTimestamp(message: ThreadMessage): number {
    return 'timestamp' in message && typeof message.timestamp === 'number' && Number.isFinite(message.timestamp) ? message.timestamp : 0;
}

export function StudioHomeChatThread({
    messages,
    footer,
    sending = false,
    workspaceRoot,
    onReviewFile,
    onUndoEdits,
    onOpenPath,
    onRegenerate,
    onDelete,
    onEditAndFork,
    onOpenAttachment,
    onQuote,
    preset,
    onOpenWeb,
    transcriptView,
    showCode,
    generationScope,
    isolateGenerationScope,
    hideImageDetail,
    speechModelId,
    museLayout = false,
    emptyState,
}: ThreadProps) {
    const canSpeak = Boolean(resolveStudioDeepSeekSpeech(speechModelId));
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
    useEffect(() => setEditing(null), [generationScope]);
    const deleteDialogRef = useRef<HTMLDialogElement>(null);
    const deleting = onDelete && !sending && messages.some(message => message.id === deleteId);
    useEffect(() => {
        if (!deleting) { setDeleteId(null); return; }
        const dialog = deleteDialogRef.current;
        dialog?.showModal();
        return () => dialog?.close();
    }, [deleting, deleteId]);
    const [mediaPreview, setMediaPreview] = useState<ReturnType<typeof buildChatMediaLightboxItem> | null>(null);
    const openMedia = useCallback((file: ChatFile, displaySrc: string) => {
        const item = buildChatMediaLightboxItem(file, displaySrc);
        if (item.url) setMediaPreview(item);
    }, []);
    useEffect(() => {
        if (!copiedId) return;
        const timer = setTimeout(() => setCopiedId(null), 1800);
        return () => clearTimeout(timer);
    }, [copiedId]);
    const scrollRef = useRef<HTMLDivElement>(null);
    const followBottom = useRef(true);
    const [scrollState, setScrollState] = useState({ atTop: true, atBottom: true, canScroll: false });
    const firstId = messages[0]?.id;
    const locatorItems = useMemo(() => buildChatQueryLocatorItems(messages, sending), [messages, sending]);
    const lastId = messages[messages.length - 1]?.id;
    const locatorItemsRef = useRef(locatorItems);
    locatorItemsRef.current = locatorItems;
    const navigationLanding = useRef<{ id: string } | null>(null);
    const latestQuestionId = locatorItems[locatorItems.length - 1]?.id;
    const previousQuestionId = useRef(latestQuestionId);
    // Long threads mount only rows near the viewport; the rest become spacers of their measured height.
    const rowHeights = useRef(new Map<string, number>());
    const [heightsVersion, setHeightsVersion] = useState(0);
    const [view, setView] = useState({ top: 0, height: 0 });
    const windowing = messages.length > STUDIO_THREAD_WINDOW_THRESHOLD;
    const ids = useMemo(() => messages.map(message => message.id), [messages]);
    // heightsVersion stands in for the mutable height map.
    const layout = useMemo(() => studioThreadWindow(ids, rowHeights.current, view, [ids.length - 1]), [ids, view, heightsVersion]);
    const layoutRef = useRef(layout);
    layoutRef.current = layout;
    const syncView = useCallback(() => {
        const el = scrollRef.current;
        if (!el || el.scrollHeight === 0) return;
        // Quantized so ordinary scrolling inside the overscan band does not re-render the thread.
        const top = Math.round(el.scrollTop / 120) * 120, height = el.clientHeight;
        setView(prev => prev.top === top && prev.height === height ? prev : { top, height });
    }, []);

    const updateScrollState = useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        const { scrollTop, scrollHeight, clientHeight } = el;
        const canScroll = scrollHeight > clientHeight + 2;
        const atTop = scrollTop < 10;
        const atBottom = scrollTop + clientHeight >= scrollHeight - 10;
        const landing = navigationLanding.current;
        if (landing && !locatorItemsRef.current.some(item => item.id === landing.id)) navigationLanding.current = null;
        setScrollState((prev) => (
            prev.atTop === atTop && prev.atBottom === atBottom && prev.canScroll === canScroll
                ? prev
                : { atTop, atBottom, canScroll }
        ));
    }, []);

    useEffect(() => {
        followBottom.current = true;
        navigationLanding.current = null;
        setMediaPreview(null);
    }, [firstId]);

    const rowObserver = useRef<ResizeObserver | null>(null);
    const observedRows = useRef(new Set<Element>());
    const scrollRaf = useRef(0);
    const resizeRaf = useRef(0);
    const windowingRef = useRef(windowing);
    windowingRef.current = windowing;
    useEffect(() => () => {
        if (scrollRaf.current) cancelAnimationFrame(scrollRaf.current);
        if (resizeRaf.current) cancelAnimationFrame(resizeRaf.current);
    }, []);
    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        const observer = new ResizeObserver(entries => {
            let changed = false;
            for (const entry of entries) {
                const id = entry.target.getAttribute('data-message-id');
                if (!id) continue;
                const box = entry.borderBoxSize?.[0]?.blockSize;
                const height = box && box > 0 ? box : entry.contentRect.height;
                const previous = rowHeights.current.get(id);
                if (height > 0 && (previous === undefined || Math.abs(previous - height) >= 1)) { rowHeights.current.set(id, height); changed = true; }
            }
            if (changed && windowingRef.current) setHeightsVersion(version => version + 1);
            if (!resizeRaf.current) {
                resizeRaf.current = requestAnimationFrame(() => {
                    resizeRaf.current = 0;
                    if (followBottom.current) el.scrollTop = el.scrollHeight;
                    updateScrollState();
                    syncView();
                });
            }
        });
        rowObserver.current = observer;
        observer.observe(el);
        updateScrollState();
        syncView();
        const observed = observedRows.current;
        return () => { observer.disconnect(); observed.clear(); rowObserver.current = null; };
    }, [updateScrollState, syncView]);

    // Rows mount and unmount as the window moves; keep the observer on exactly the mounted ones.
    useLayoutEffect(() => {
        const el = scrollRef.current, observer = rowObserver.current;
        if (!el || !observer) return;
        for (const row of observedRows.current) {
            if (row.parentElement !== el) { observer.unobserve(row); observedRows.current.delete(row); }
        }
        for (const row of Array.from(el.children)) {
            if (!row.hasAttribute('data-message-id') || observedRows.current.has(row)) continue;
            observer.observe(row);
            observedRows.current.add(row);
        }
    });

    useEffect(() => {
        const live = new Set(ids);
        for (const id of rowHeights.current.keys()) if (!live.has(id)) rowHeights.current.delete(id);
    }, [ids]);

    useEffect(() => {
        const newQuestion = previousQuestionId.current !== latestQuestionId && latestQuestionId && (!previousQuestionId.current || locatorItems.some(item => item.id === previousQuestionId.current));
        if (newQuestion) { followBottom.current = true; navigationLanding.current = null; }
        previousQuestionId.current = latestQuestionId;
        const frame = requestAnimationFrame(() => {
            const el = scrollRef.current;
            if (el && followBottom.current) el.scrollTop = el.scrollHeight;
            updateScrollState();
        });
        return () => cancelAnimationFrame(frame);
    }, [messages, latestQuestionId, updateScrollState]);

    const scrollToTop = useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        followBottom.current = false;
        navigationLanding.current = { id: locatorItemsRef.current[0]?.id || '' };
        el.scrollTop = 0;
        updateScrollState();
    }, [updateScrollState]);

    const scrollToBottom = useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        navigationLanding.current = null;
        followBottom.current = true;
        el.scrollTop = el.scrollHeight;
        updateScrollState();
    }, [updateScrollState]);

    const resumeReader = () => { navigationLanding.current = null; };
    const harnessImages = useHarnessImages();
    const imageHints = useMemo(() => {
        const fromFiles = messages.flatMap(message => (message.files || []).filter(file => file.isImage).map(file => ({
            name: file.name, preview: file.preview, url: file.url, _ossRemoteUrl: file._ossRemoteUrl, assetId: file._assetId,
        })));
        return [...fromFiles, ...harnessWorkspaceImageHints(harnessImages, workspaceRoot || '')];
    }, [messages, harnessImages, workspaceRoot]);

    return (
        <div className={`studio-home-thread-wrap${museLayout ? ' is-muse-thread' : ''}${locatorItems.length > 1 ? ' has-locator' : ''}`}>
        <div ref={scrollRef} className={`studio-home-thread sketch-chat-messages${museLayout ? ' is-muse-thread' : ''}${windowing ? ' is-windowed' : ''}${isDark ? ' sketch-chat-panel-dark sketch-chat-messages-dark' : ''}`}
            onScroll={() => {
                if (scrollRaf.current) return;
                scrollRaf.current = requestAnimationFrame(() => {
                    scrollRaf.current = 0;
                    const el = scrollRef.current;
                    if (!el) return;
                    if (!navigationLanding.current) followBottom.current = el.scrollHeight - el.clientHeight - el.scrollTop < 48;
                    updateScrollState();
                    if (windowingRef.current) syncView();
                });
            }}
            onWheel={resumeReader} onTouchStart={resumeReader} onPointerDown={resumeReader}
            onKeyDown={event => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) resumeReader(); }}
        >
            {messages.length === 0 && !sending && emptyState ? (
                <div className="studio-chat-empty">
                    <span className="studio-chat-empty__mark" aria-hidden="true" />
                    <h2 className="studio-chat-empty__title">{emptyState.title}</h2>
                    <p className="studio-chat-empty__subtitle">{emptyState.subtitle}</p>
                    {emptyState.suggestions?.length ? (
                        <div className="studio-chat-empty__chips" role="group" aria-label={tUi('快捷开始')}>
                            {emptyState.suggestions.map((suggestion) => {
                                const label = typeof suggestion === 'string' ? suggestion : suggestion.label;
                                const prompt = typeof suggestion === 'string' ? suggestion : suggestion.prompt;
                                return (
                                    <button
                                        key={label}
                                        type="button"
                                        className="studio-chat-empty__chip"
                                        onClick={() => emptyState.onSelectSuggestion?.(prompt)}
                                    >
                                        {label}
                                    </button>
                                );
                            })}
                        </div>
                    ) : null}
                </div>
            ) : null}
            {layout.slots.map(slot => {
                if (slot.kind === 'gap') return <div key={slot.key} className="studio-home-thread-gap" aria-hidden="true" style={{ height: slot.height }} />;
                const message = messages[slot.index];
                const prevMessage = slot.index > 0 ? messages[slot.index - 1] : null;
                const ts = museLayout ? messageTimestamp(message) : 0;
                const prevTs = museLayout && prevMessage ? messageTimestamp(prevMessage) : 0;
                const showTimestamp = Boolean(museLayout && ts > 0 && (!prevTs || ts - prevTs >= 600_000));
                return <StudioHomeMessage
                key={message.id} message={message} isDark={isDark} sending={sending}
                museLayout={museLayout}
                timestampLabel={showTimestamp ? formatMuseTimestamp(ts) : undefined}
                streaming={sending && message.role === 'assistant' && message.id === lastId}
                isLast={message.id === lastId} copied={copiedId === message.id} onCopied={setCopiedId}
                workspaceRoot={workspaceRoot}
                onReviewFile={onReviewFile}
                onUndoEdits={onUndoEdits}
                onOpenPath={onOpenPath}
                onRegenerate={onRegenerate}
                onDelete={onDelete ? setDeleteId : undefined}
                onEditAndFork={onEditAndFork ? async (id) => { const message = messages.find(message => message.id === id); if (message) setEditing({ id, text: message.content }); } : undefined}
                onOpenAttachment={onOpenAttachment}
                onOpenMedia={openMedia}
                speechModelId={canSpeak ? speechModelId : undefined}
                onQuote={onQuote}
                preset={preset}
                onOpenWeb={onOpenWeb}
                transcriptView={transcriptView}
                showCode={showCode}
                generationScope={generationScope}
                isolateGenerationScope={isolateGenerationScope}
                hideImageDetail={hideImageDetail}
                imageHints={imageHints}
            />;
            })}
            {footer}
        </div>
        <ChatConversationLocator items={locatorItems} isDark={isDark} onJump={(item) => {
            const scroll = scrollRef.current;
            if (!scroll) return;
            const land = () => {
                const row = Array.from(scroll.children).find(el => el.getAttribute('data-message-id') === item.id);
                if (!row) return false;
                followBottom.current = false;
                scroll.scrollTop = studioHomeQuestionScrollTop(scroll, row);
                navigationLanding.current = { id: item.id };
                updateScrollState();
                return true;
            };
            const index = ids.indexOf(item.id);
            if (index < 0) return;
            if (!land()) {
                // The question is outside the mounted window: start from its estimated offset.
                followBottom.current = false;
                navigationLanding.current = { id: item.id };
                scroll.scrollTop = layout.offsets[index];
                syncView();
            }
            if (!windowing) return;
            // Rows near the target replace their estimated heights as they mount and shift it;
            // keep re-landing until it holds still (or give up after ~30 frames).
            let attempts = 0, steady = 0;
            const settle = () => {
                if (navigationLanding.current?.id !== item.id) return;
                const row = Array.from(scroll.children).find(el => el.getAttribute('data-message-id') === item.id);
                // Re-landing moves the window, whose re-render lands a frame later; only stop after the row
                // has stayed at its landing spot for a few frames in a row.
                const target = row ? studioHomeQuestionScrollTop(scroll, row) : layoutRef.current.offsets[index];
                if (Math.abs(target - scroll.scrollTop) < 1) steady += 1;
                else { steady = 0; scroll.scrollTop = target; syncView(); updateScrollState(); }
                if (steady >= 3 || ++attempts >= 40) return;
                requestAnimationFrame(settle);
            };
            requestAnimationFrame(settle);
        }} />
        {scrollState.canScroll ? (
            <div className="sketch-chat-scroll-nav absolute z-10 pointer-events-none flex">
                {!scrollState.atTop ? (
                    <button type="button" className="sketch-chat-scroll-btn pointer-events-auto" title={tUi("快速到顶部")} aria-label={tUi("快速到顶部")} onClick={scrollToTop}>
                        <ChevronUp size={14} />
                    </button>
                ) : null}
                {!scrollState.atBottom ? (
                    <button type="button" className="sketch-chat-scroll-btn pointer-events-auto" title={tUi("快速到底部")} aria-label={tUi("快速到底部")} onClick={scrollToBottom}>
                        <ChevronDown size={14} />
                    </button>
                ) : null}
            </div>
        ) : null}
        {mediaPreview && createPortal(<LightboxHost key={mediaPreview.id} item={mediaPreview} showPromptCopy={false}
            onClose={() => setMediaPreview(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
        {editing && onEditAndFork && createPortal(<HarnessMessageEdit initial={editing} onClose={() => setEditing(null)} onSubmit={onEditAndFork} />, document.body)}
        {deleting && createPortal(
            <dialog ref={deleteDialogRef} className="studio-project-dialog" aria-labelledby="studio-message-delete-title"
                onCancel={event => { event.preventDefault(); setDeleteId(null); }}>
                <form onSubmit={event => { event.preventDefault(); if (deleteId) onDelete?.(deleteId); setDeleteId(null); }}>
                    <h2 id="studio-message-delete-title">{tUi('删除消息')}</h2>
                    <p>{workspaceRoot !== undefined
                        ? tUi('删除这条消息和相关引用，后续对话将使用剩余消息。已生成的素材和本地文件保留，此操作无法撤销。')
                        : tUi('仅删除这条消息及其附件引用，不再将它发送给模型。其他消息保留，此操作无法撤销。')}</p>
                    <div className="studio-project-dialog-actions">
                        <button type="button" autoFocus onClick={() => setDeleteId(null)}>{tUi('取消')}</button>
                        <button type="submit" className="is-danger">{tUi('确认删除')}</button>
                    </div>
                </form>
            </dialog>, document.body,
        )}
        </div>
    );
}


function HarnessMessageEdit({ initial, onClose, onSubmit }: { initial: { id: string; text: string }; onClose: () => void; onSubmit: (id: string, text: string) => Promise<unknown> }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [text, setText] = useState(initial.text);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const submitting = useRef(false);
    useEffect(() => { const el = dialog.current; el?.showModal(); return () => el?.close(); }, []);
    return <dialog ref={dialog} className="studio-project-dialog" aria-labelledby="harness-message-edit-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
        <form onSubmit={event => {
            event.preventDefault();
            if (submitting.current || !text.trim()) return;
            submitting.current = true; setBusy(true); setError('');
            void onSubmit(initial.id, text).then(onClose).catch(error => setError(error instanceof Error ? error.message : String(error))).finally(() => { submitting.current = false; setBusy(false); });
        }}>
            <h2 id="harness-message-edit-title">{tUi('编辑并分叉重发')}</h2>
            <p>{tUi('以这条消息之前的对话创建新分支，保留原会话。已经执行的文件写入和命令不会撤销。')}</p>
            <textarea autoFocus className="harness-message-edit-input" aria-label={tUi('编辑消息')} value={text} disabled={busy} onChange={event => setText(event.target.value)} onKeyDown={event => {
                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); }
            }} />
            {error && <p role="alert" className="studio-project-error">{error}</p>}
            <div className="studio-project-dialog-actions"><button type="button" disabled={busy} onClick={onClose}>{tUi('取消')}</button><button type="submit" className="is-primary" disabled={busy || !text.trim()}>{tUi(busy ? '正在创建分支…' : '创建分支并发送')}</button></div>
        </form>
    </dialog>;
}

// Completed rows keep their media/activity DOM while the current reply streams.
const StudioHomeMessage = memo(function StudioHomeMessage({
    message, isDark, sending, streaming, isLast, copied, onCopied, museLayout = false, timestampLabel,
    workspaceRoot, onReviewFile, onUndoEdits, onOpenPath, onRegenerate, onDelete, onEditAndFork, onOpenAttachment, onOpenMedia, onQuote, preset, onOpenWeb, transcriptView, showCode, generationScope, isolateGenerationScope, hideImageDetail, imageHints, speechModelId,
}: Omit<ThreadProps, 'messages' | 'footer'> & {
    message: ThreadMessage;
    isDark: boolean;
    streaming: boolean;
    isLast: boolean;
    copied: boolean;
    timestampLabel?: string;
    onCopied: (id: string) => void;
    onOpenMedia: (file: ChatFile, displaySrc: string) => void;
    imageHints?: LocalSkillInlineThumbHint[];
}) {
    useUiLanguage();
    const local = isLocalSkillMessage(message) ? message : null;
    const failed = isFailedStudioHomeChatMessage(message);
    const pending = message.role === 'assistant' && !message.content && streaming;
    const hasMind = Boolean(local?.agentMindTrace?.length || local?.toolSteps?.length);
    const body = hasMind
        ? studioLocalSkillAnswerContent(local!)
        : message.content;
    const assistantRef = useRef<HTMLDivElement>(null);
    const imageScope = isolateGenerationScope ? generationScope : local?.imageSourceScope || generationScope;
    // While streaming, only the unfinished last block is parsed again on each update.
    const renderMarkdown = streaming ? renderStudioMarkdownStreaming : renderStudioMarkdown;
    const lastEditPath = local?.localSkillEdits?.at(-1)?.relPath;
    const renderActivityMarkdown = useCallback(
        (content: string) => workspaceRoot ? linkifyLocalSkillMarkdownHtml(renderMarkdown(content), lastEditPath) : renderMarkdown(content),
        [workspaceRoot, renderMarkdown, lastEditPath],
    );
    const bodyHtml = useMemo(
        () => body ? (workspaceRoot ? linkifyLocalSkillMarkdownHtml(renderMarkdown(body), lastEditPath) : renderMarkdown(body)) : '',
        [body, workspaceRoot, renderMarkdown, lastEditPath],
    );
    const mentionContextPaths = useMemo(
        () => collectLocalSkillMentionContextPaths(local || undefined),
        [message.content, local?.localSkillEdits, local?.agentMindTrace, local?.toolSteps, local?.taskResult],
    );
    const imageLinkKey = [
        message.role,
        workspaceRoot || '',
        streaming ? 'stream' : 'done',
        body,
        mentionContextPaths.join('\n'),
        (imageHints || []).map(hint => `${hint.path || hint.name}|${hint.url || ''}|${hint.preview || ''}`).join('\n'),
    ].join('\0');
    useEffect(() => {
        const root = assistantRef.current;
        if (!root || !workspaceRoot || streaming || message.role !== 'assistant') return;
        const controller = new AbortController();
        void hydrateLocalSkillChatImageLinks(root, workspaceRoot, mentionContextPaths, imageHints, controller.signal);
        return () => controller.abort();
    }, [imageLinkKey]);
    return (
        <div
            data-message-id={message.id}
            className={`sketch-chat-message-row group sketch-chat-message-row--${message.role}${museLayout ? ' is-muse-row' : ''}`}
        >
            {timestampLabel ? <div className="studio-muse-timestamp" aria-label={timestampLabel}>{timestampLabel}</div> : null}
            <div className="sketch-chat-message-wrap">
                {message.role === 'user' ? (
                    <div className="sketch-chat-user-stack">
                        {message.quotedFrom && <StudioMessageQuote quote={message.quotedFrom} />}
                        {message.files?.length ? (
                            <>
                                <ChatUserMediaStrip files={toChatFiles(message.files.filter(file => file.isImage || file.isVideo))} isDark={isDark} onOpenLightbox={onOpenMedia} />
                                <div className="studio-document-cards">
                                    {message.files.filter(file => !file.isImage && !file.isVideo).map((file, index) => (
                                        file.workspaceAudioPath
                                            ? <StudioWorkspaceAudioCard key={`${file.name}-${index}`} name={file.name} path={file.workspaceAudioPath} rootPath={workspaceRoot ?? null} />
                                            : <StudioDocumentCard key={`${file.name}-${index}`} file={file} onOpen={onOpenAttachment} />
                                    ))}
                                </div>
                            </>
                        ) : null}
                        {message.content ? (
                            <div className={`sketch-chat-message sketch-chat-message--user${isDark ? ' sketch-chat-message-dark' : ''}`}>
                                {message.content}
                            </div>
                        ) : null}
                        {(onDelete || onEditAndFork) && <div className="studio-chat-response-actions studio-chat-user-actions">
                            {onEditAndFork && canEditHarnessMessage(message) && <button type="button" title={tUi('编辑并分叉重发')} aria-label={tUi('编辑并分叉重发')} disabled={sending} onClick={() => void onEditAndFork(message.id, message.content)}><GitFork size={15} /></button>}
                            {onDelete && <button type="button" title={tUi('删除消息')} aria-label={tUi('删除消息')} disabled={sending} onClick={() => onDelete(message.id)}>
                                <Trash2 size={15} />
                            </button>}
                        </div>}
                    </div>
                ) : (
                    <div ref={assistantRef} className="sketch-chat-assistant-stack">
                        <OpenRouterReplyDetails info={message.openRouterReply} />
                        {local ? <StudioHomeLocalSkillActivity
                            message={local}
                            streaming={streaming}
                            preset={local.presetId || (streaming ? preset : undefined)}
                            transcriptView={transcriptView}
                            showCode={showCode}
                            onOpenWeb={onOpenWeb}
                            workspaceRoot={workspaceRoot}
                            onReviewFile={onReviewFile} onUndoEdits={!sending && !local.inherited ? onUndoEdits : undefined}
                            onOpenPath={workspaceRoot && onOpenPath ? path => {
                                const target = resolveLocalSkillMentionPath(workspaceRoot, path, collectLocalSkillMentionContextPaths(local));
                                onOpenPath(toLocalSkillRelPath(workspaceRoot, resolveLocalSkillClickTarget(workspaceRoot, target)));
                            } : undefined}
                            renderMarkdown={renderActivityMarkdown}
                        /> : null}
                        {pending && !hasMind && !local ? (
                            <ChatPendingThinking active isDark={isDark} tone="chat" label={message.requestStatus} />
                        ) : body ? (
                            <div
                                className={`chat-markdown prose prose-sm max-w-none select-text${streaming ? ' streaming' : ''}${failed ? ' is-error' : ''}`}
                                dangerouslySetInnerHTML={{ __html: bodyHtml }}
                                onPointerDown={(event) => {
                                    if (event.button !== 0) return;
                                    if (foldMarkdownCodeBlockFromEvent(event.target)) {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        return;
                                    }
                                    if (!(event.target as Element | null)?.closest?.('[data-chat-block-copy]')) return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                    copyMarkdownCodeBlockFromEvent(event.target);
                                }}
                                onClick={(event) => {
                                    const download = readStudioDownloadClick(event.target);
                                    if (download) {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        flashStudioDownloadLink(event.target);
                                        void saveStudioChatDownload({
                                            workspaceRoot: workspaceRoot || '',
                                            fileName: download.fileName,
                                            href: download.href,
                                            contextPaths: collectLocalSkillMentionContextPaths(local || undefined),
                                        });
                                        return;
                                    }
                                    const anchor = (event.target as Element | null)?.closest?.('a');
                                    if (anchor) {
                                        const href = anchor.getAttribute('href') || '';
                                        if (isTauriAssetProtocolUrl(href) || href.startsWith('asset:')) {
                                            event.preventDefault();
                                            event.stopPropagation();
                                            return;
                                        }
                                        const external = isRemoteHttpUrl(href) && !/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::|\/|$)/i.test(href);
                                        if (external && onOpenWeb && !event.ctrlKey && !event.metaKey && !event.shiftKey) { event.preventDefault(); onOpenWeb(href); return; }
                                        if (!external) {
                                            event.preventDefault();
                                            event.stopPropagation();
                                            const path = studioFileAnchorPath(anchor.textContent || '', href);
                                            if (path && workspaceRoot && onOpenPath) {
                                                const target = resolveLocalSkillMentionPath(
                                                    workspaceRoot,
                                                    path,
                                                    collectLocalSkillMentionContextPaths(local || undefined),
                                                );
                                                onOpenPath(toLocalSkillRelPath(workspaceRoot, resolveLocalSkillClickTarget(workspaceRoot, target)));
                                            }
                                            return;
                                        }
                                    }
                                    const pathEl = (event.target as Element | null)?.closest?.('[data-local-skill-path]');
                                    if (pathEl && workspaceRoot && onOpenPath) {
                                        const path = pathEl.getAttribute('data-local-skill-path') || '';
                                        event.preventDefault();
                                        event.stopPropagation();
                                        const target = resolveLocalSkillMentionPath(
                                            workspaceRoot,
                                            path,
                                            collectLocalSkillMentionContextPaths(local || undefined),
                                        );
                                        onOpenPath(toLocalSkillRelPath(workspaceRoot, resolveLocalSkillClickTarget(workspaceRoot, target)));
                                        return;
                                    }
                                    if (foldMarkdownCodeBlockFromEvent(event.target)) {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        return;
                                    }
                                    if (!copyMarkdownCodeBlockFromEvent(event.target)) return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                }}
                            />
                        ) : !hasMind && !local ? (
                            <div className="studio-chat-msg-body is-pending">{tUi("正在回复")}</div>
                        ) : null}
                        {generationScope && imageScope && local?.imageGenerations?.length ? (
                            <StudioHarnessImages compact hideDetail={hideImageDetail} scope={imageScope} references={local.imageGenerations}
                                ownerMessageId={isolateGenerationScope ? message.id : undefined} />
                        ) : null}
                        {!streaming && (message.content || !!local?.imageGenerations?.length || onDelete) && (
                            <div className="studio-chat-response-actions">
                                {message.content && <button type="button" title={copied ? tUi("已复制") : tUi("复制回复")} aria-label={copied ? tUi("已复制") : tUi("复制回复")}
                                    onClick={() => void copyTextToClipboard(message.content).then(() => onCopied(message.id)).catch(() => toastError('复制失败，请重试'))}>
                                    {copied ? <Check size={15} /> : <Copy size={15} />}
                                </button>}
                                {speechModelId && message.role === 'assistant' && message.content && <SpeakReplyButton id={message.id} text={local ? studioLocalSkillAnswerContent(local) || message.content : message.content} modelId={speechModelId} />}
                                {onQuote && (body || !!local?.imageGenerations?.length) && <button type="button" title={tUi("引用回复")} aria-label={tUi("引用回复")} onClick={() => {
                                    const quote = quoteStudioLocalSkillMessage(message, imageScope);
                                    if (quote) onQuote(quote);
                                }}><Quote size={15} /></button>}
                                {onRegenerate && isLast && (
                                    <button type="button" title={tUi("重新回答")} aria-label={tUi("重新回答")} disabled={sending} onClick={() => onRegenerate(message.id)}>
                                        <RotateCcw size={15} />
                                    </button>
                                )}
                                {onDelete && <button type="button" title={tUi('删除消息')} aria-label={tUi('删除消息')} disabled={sending} onClick={() => onDelete(message.id)}>
                                    <Trash2 size={15} />
                                </button>}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
});

/** 朗读回复（DeepSeek TTS）；再次点击停止。 */
function SpeakReplyButton({ id, text, modelId }: { id: string; text: string; modelId: string }) {
    const state = useSyncExternalStore(subscribeStudioSpeechPlayback, () => studioSpeechPlaybackState(id));
    const label = state === 'idle' ? tUi('朗读回复') : tUi('停止朗读');
    return <button type="button" title={label} aria-label={label} onClick={() => {
        const context = resolveStudioDeepSeekSpeech(modelId);
        if (!context) { toastError('当前模型不是官渠 DeepSeek，无法朗读'); return; }
        void toggleStudioSpeechPlayback(id, text, context).catch(error => toastError(error instanceof Error ? error.message : '朗读失败'));
    }}>
        {state === 'loading' ? <Loader2 size={15} className="animate-spin" /> : state === 'playing' ? <Square size={13} /> : <Volume2 size={15} />}
    </button>;
}
