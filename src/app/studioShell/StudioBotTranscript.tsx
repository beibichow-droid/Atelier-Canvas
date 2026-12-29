import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Copy, FileText, Globe, LoaderCircle, MessagesSquare, Reply } from 'lucide-react';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import { ChatUserMediaStrip } from '../../components/panels/ChatUserMediaStrip';
import { acquireChatMediaIo, buildChatMediaLightboxItem } from '../../utils/chatLocalMedia';
import { renderStudioMarkdown } from '../../utils/studioMarkdown';
import { toastError, toastLoading, toastSuccess, removeToast } from '../../utils/toastStore';
import { HARNESS_AGENTS_CHANGED, readHarnessAgents, type HarnessChild } from '../../utils/studioHarnessAgents';
import { BotAvatar } from './StudioBotAvatar';
import { botRunScope } from './studioBotRuntime';
import { botIsRunning, botIsWorking, type BotProfile, type BotRun, type BotTask } from './studioBots';
import { BOT_MEDIA_FILE, BOT_AUDIO_FILE, botChatText, botRunNotice, botRunResources, botTranscriptEntries, formatBotArtifactName, type BotResource } from './studioBotPresentation';
import { StudioBotRunAudio } from './StudioBotRunAudio';
import { botMentionParts } from './StudioBotMentionInput';
import { studioFileAnchorPath } from '../../utils/localSkillChatLinks';
import { StudioBotRunImages } from './StudioBotRunImages';
import { StudioHarnessImages } from './StudioHarnessImagePanel';
import { useHarnessImages } from './studioHarnessImages';
import { LightboxHost, preloadLightbox } from '../LightboxHost';
import { useStudioContentTheme } from './studioContentTheme';

export const BOT_STATUS: Record<string, string> = { running: '工作中', waiting: '等待生成', needs_input: '等你回复', completed: '已完成', failed: '需要处理', stopped: '已停止' };
const report = (error: unknown) => toastError(String(error));
// 已完成的消息文本不变，缓存渲染结果，避免流式输出和输入时反复解析整段历史
const markdownCache = new Map<string, string>();
const cachedMarkdown = (text: string) => {
    let html = markdownCache.get(text);
    if (html === undefined) {
        html = renderStudioMarkdown(text);
        if (markdownCache.size > 400) markdownCache.delete(markdownCache.keys().next().value!);
        markdownCache.set(text, html);
    }
    return html;
};
const markdown = (text: string) => <div className="studio-bot-markdown" dangerouslySetInnerHTML={{ __html: cachedMarkdown(text) }} />;

export const BotUserMessage = memo(function BotUserMessage({ task, profiles, onOpen }: { task: BotTask; profiles: BotProfile[]; onOpen?: (resource: BotResource) => void }) {
    const { isDark } = useStudioContentTheme();
    const [preview, setPreview] = useState<{ index: number; item: ReturnType<typeof buildChatMediaLightboxItem> } | null>(null);
    const images = useMemo(() => task.files.filter(file => file.isImage || file.isVideo).map(file => ({ ...file, type: file.type || (file.isVideo ? 'video/mp4' : 'image/png') })), [task.files]);
    const media = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => images.length ? acquireChatMediaIo() : undefined, [images.length]);
    const navigate = useCallback((delta: number) => {
        if (!preview || images.length < 2) return;
        const index = (preview.index + delta + images.length) % images.length, file = images[index];
        const item = buildChatMediaLightboxItem(file, file.url || file.content || file.preview || '');
        if (item.url) setPreview({ index, item });
    }, [preview, images]);
    const close = () => {
        setPreview(null);
        if (preview) media.current?.querySelectorAll<HTMLElement>('.sketch-chat-user-media-thumb')[preview.index]?.focus({ preventScroll: true });
    };
    useEffect(() => {
        if (!preview || images.length < 2) return;
        const keydown = (event: KeyboardEvent) => {
            if (event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement)?.closest('input, textarea, [contenteditable="true"]')) return;
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault(); event.stopPropagation();
            navigate(event.key === 'ArrowLeft' ? -1 : 1);
        };
        window.addEventListener('keydown', keydown);
        return () => window.removeEventListener('keydown', keydown);
    }, [preview, images.length, navigate]);
    return <div className="studio-bot-sent-message">
        {!!task.references?.length && <div className="studio-bot-message-references">{task.references.map(ref => <details key={ref.conversationId}><summary><MessagesSquare size={13} />{ref.title}</summary><pre>{ref.excerpt}</pre></details>)}</div>}
        {images.length > 0 && <div ref={media} className={`studio-bot-sent-files${isDark ? ' sketch-chat-message-dark' : ''}`} onPointerEnter={preloadLightbox} onFocusCapture={preloadLightbox}><ChatUserMediaStrip files={images} isDark={isDark} onOpenLightbox={(file, displaySrc) => { const item = buildChatMediaLightboxItem(file, displaySrc); if (item.url) setPreview({ index: images.indexOf(file), item }); }} /></div>}
        {task.files.some(file => !file.isImage && !file.isVideo) && <div className="studio-bot-sent-documents">{task.files.map((file, index) => !file.isImage && !file.isVideo && <button type="button" className="studio-bot-sent-file" key={index} onClick={() => onOpen?.({ kind: 'attachment', file, rootPath: task.rootPath })}><FileText size={15} />{file.name}</button>)}</div>}
        <div className="studio-bot-user-message">{botMentionParts(task.prompt, profiles).map(part => part.bot ? <span key={part.start} className="studio-bot-sent-mention" title={`${part.bot.name} · ${part.bot.role}`}><BotAvatar look={part.bot.avatar} size={19} />{part.text}</span> : <span key={part.start}>{part.text}</span>)}</div>
        {preview && createPortal(<>
            <LightboxHost key={`${task.id}:${preview.index}`} item={preview.item} quickOpen fastBackdrop showPromptCopy={false} fitBottomExtra={images.length > 1 ? 56 : undefined} onClose={close} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />
            {images.length > 1 && <nav className="sketch-lightbox harness-image-gallery-navigation is-fast" aria-label="浏览本条消息图片"><div className="sketch-lightbox-pill">
                <button type="button" className="sketch-lightbox-icon-btn" aria-label="上一张图片" title="上一张（←）" onClick={() => navigate(-1)}><ChevronLeft size={17} /></button>
                <span className="harness-image-gallery-position" role="status" aria-live="polite">{preview.index + 1} <span>/ {images.length}</span></span>
                <button type="button" className="sketch-lightbox-icon-btn" aria-label="下一张图片" title="下一张（→）" onClick={() => navigate(1)}><ChevronRight size={17} /></button>
            </div></nav>}
        </>, document.body)}
    </div>;
});

export function useBotChildren(scope: string, enabled = true) {
    const [children, setChildren] = useState<HarnessChild[]>([]);
    useEffect(() => {
        if (!enabled) { setChildren([]); return; }
        let live = true;
        const refresh = () => { void readHarnessAgents(scope).then(value => { if (live) setChildren(value.children); }).catch(report); };
        refresh(); window.addEventListener(HARNESS_AGENTS_CHANGED, refresh);
        return () => { live = false; window.removeEventListener(HARNESS_AGENTS_CHANGED, refresh); };
    }, [scope, enabled]);
    return children;
}

function RunResults({ task, run, onOpen }: { task: BotTask; run: BotRun; onOpen?: (resource: BotResource) => void }) {
    const scope = botRunScope(task, run), records = useHarnessImages(), children = useBotChildren(scope, run.steps.some(step => step.tool === 'subagent'));
    const resources = botRunResources(task, run);
    const saved = new Set(records.filter(row => row.item.harnessImage?.scope === scope && run.images.some(ref => ref.historyIds.includes(row.item.id))).flatMap(row => row.item.harnessImage?.workspaceFiles || []));
    const imageFiles = resources.filter(resource => resource.path && BOT_MEDIA_FILE.test(resource.path) && !saved.has(resource.path));
    const audioFiles = resources.filter(resource=>resource.path && BOT_AUDIO_FILE.test(resource.path));
    const documents = resources.filter(resource => !resource.path || !BOT_MEDIA_FILE.test(resource.path) && !BOT_AUDIO_FILE.test(resource.path));
    return <div className="studio-bot-delivery">
        {onOpen && documents.length > 0 && <div className="studio-bot-resource-list">{documents.map(resource => {
            const label = resource.url ? '网页预览' : formatBotArtifactName(resource.path || '');
            const ext = resource.url ? 'WEB' : (resource.path?.split('.').pop()?.toUpperCase() || 'FILE');
            const isWeb = resource.kind === 'browser';
            const tone = isWeb ? 'is-web' : /MD|TXT|MARKDOWN|PROMPT/i.test(ext) ? 'is-doc' : /HTML?/i.test(ext) ? 'is-html' : /PDF|DOC/i.test(ext) ? 'is-accent' : 'is-file';
            if (isWeb) {
                return <div className="studio-bot-action-card" key={resource.url || resource.path} title={resource.url}>
                    <div className="studio-bot-action-card-head">
                        <span className={`studio-bot-resource-icon ${tone}`}><Globe size={18} /></span>
                        <span className="studio-bot-resource-meta"><strong>{label}</strong><small>{resource.url?.replace(/^https?:\/\//i, '').split('/')[0] || '外部链接'}</small></span>
                    </div>
                    <button type="button" className="studio-bot-action-card-btn" onClick={() => onOpen(resource)}>打开预览</button>
                </div>;
            }
            return <button type="button" className="studio-bot-doc-card" key={resource.path} title={resource.path} onClick={() => onOpen(resource)}>
                <div className={`studio-bot-doc-card-preview ${tone}`} aria-hidden="true">
                    <span className="studio-bot-doc-sheet">
                        <i className="is-title" />
                        <i />
                        <i className="is-short" />
                        <i className="is-block" />
                    </span>
                </div>
                <div className="studio-bot-doc-card-footer">
                    <span className={`studio-bot-resource-icon ${tone}`}><FileText size={16} /></span>
                    <span className="studio-bot-resource-meta"><strong>{label}</strong><small>{ext}</small></span>
                </div>
            </button>;
        })}</div>}
        {run.images.length > 0 && <StudioHarnessImages compact hideDetail visualOnly scope={scope} references={run.images} />}
        <StudioBotRunImages generated={[]} files={imageFiles} revision={run.finishedAt} onOpen={onOpen} />
        <StudioBotRunAudio files={audioFiles} onOpen={onOpen} />
        {children.map(child => <details className="studio-bot-child-result" key={child.id}><summary><span className={`studio-bot-step-dot is-${child.status}`} /><span>{child.name}</span><small>{BOT_STATUS[child.status]}</small><ChevronDown size={12} /></summary><p>{child.task}</p>{markdown(botChatText(child.result || '正在执行分配的任务…', task))}</details>)}
        {(botIsRunning(run.status) || run.status === 'failed' || run.status === 'stopped') && <p className="studio-bot-detail" role={run.status === 'failed' ? 'alert' : 'status'}>{botIsWorking(run.status) && <LoaderCircle size={12} className="studio-bot-spin" />}{botIsRunning(run.status) ? BOT_STATUS[run.status] : botRunNotice(run) || BOT_STATUS[run.status]}</p>}
    </div>;
}

function BotThinking({ text, duration, live }: { text: string; duration: number; live: boolean }) {
    const viewport = useRef<HTMLDivElement>(null), follow = useRef(true);
    const [open, setOpen] = useState(false);
    useLayoutEffect(() => {
        if (open && live && follow.current && viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
    }, [text, open, live]);
    return <details className="studio-bot-thinking" onToggle={event => setOpen(event.currentTarget.open)}><summary><ChevronDown size={12} />{live ? '思考中' : '思考过程'}{duration > 0 && <span>· {Math.max(1, Math.round(duration / 1000))}s</span>}</summary><div ref={viewport} tabIndex={0} aria-label="思考过程内容" onScroll={event => { const node = event.currentTarget; follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 20; }}>{text}</div></details>;
}

function BotMessageActions({ text, onQuote }: { text: string; onQuote?: (text: string) => void }) {
    const [copied, setCopied] = useState(false);
    return <div className="studio-bot-msg-actions" aria-label="消息操作">
        <button type="button" title={copied ? '已复制' : '复制'} aria-label="复制消息" onClick={() => {
            void copyTextToClipboard(text).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1400);
            }).catch(() => undefined);
        }}>{copied ? <Check size={13} /> : <Copy size={13} />}</button>
        {onQuote && <button type="button" title="引用追问" aria-label="引用追问" onClick={() => onQuote(text)}><Reply size={13} /></button>}
    </div>;
}

export const BotTranscript = memo(function BotTranscript({ task, profiles, onOpen, onQuote }: { task: BotTask; profiles: BotProfile[]; onOpen?: (resource: BotResource) => void; onQuote?: (text: string) => void }) {
    const entries = botTranscriptEntries(task);
    return <div className="studio-bot-transcript">{entries.map(({ run, event }, index) => {
        const bot = profiles.find(profile => profile.id === run.botId) || run.formerBot;
        if (!bot) return null;
        const first = index === 0 || entries[index - 1].run.id !== run.id;
        return <article key={`${run.id}:${event.id}`} aria-label={bot.name} className={`studio-bot-run is-${run.status}${first ? ' is-speaker' : ''}`}>
            <span className="studio-bot-speaker-avatar">{first && <BotAvatar look={bot.avatar} size={26} active={botIsWorking(run.status)} />}</span>
            <div className="studio-bot-message-body" onClick={event => {
                const anchor = (event.target as Element).closest('a'); if (!anchor || !onOpen) return;
                const href = anchor.getAttribute('href') || '', path = /^https?:\/\//i.test(href) ? null : studioFileAnchorPath(anchor.textContent || '', href);
                if (!/^https?:\/\//i.test(href) && !path) return;
                event.preventDefault(); event.stopPropagation();
                onOpen({ kind: path ? 'files' : 'browser', path: path || undefined, url: path ? undefined : href, rootPath: run.rootPath || task.rootPath, runId: run.id });
            }}>
                {event.kind === 'message' && event.text && <div className="studio-bot-bubble-row"><div className="studio-bot-bubble">{markdown(event.text)}</div><BotMessageActions text={event.text} onQuote={onQuote} /></div>}
                {event.kind === 'thinking' && <BotThinking text={event.text} duration={event.duration} live={event.live} />}
                {event.kind === 'delivery' && <RunResults task={task} run={run} onOpen={onOpen} />}
            </div>
        </article>;
    })}</div>;
});
