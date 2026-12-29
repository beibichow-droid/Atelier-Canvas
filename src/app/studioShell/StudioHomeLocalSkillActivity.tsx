import { StudioHarnessReadFiles } from './StudioHarnessReadFiles';
import './studioHomeCodeDiff.css';
import { Brain, FilePenLine, FileSearch, FileText, LoaderCircle, Search, Terminal } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HarnessElapsed } from './StudioHarnessElapsed';
import type { StudioHarnessSettings } from '../../utils/studioHarnessSettings';
import type { ChatAgentToolStep, ChatLocalSkillFileEdit } from '../../types';
import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';
import type { LocalSkillCodeDraft } from '../../utils/localSkillCodeStream';
import { collectLocalSkillMentionContextPaths, studioFileAnchorPath } from '../../utils/localSkillChatLinks';
import { flashStudioDownloadLink, readStudioDownloadClick, saveStudioChatDownload } from './studioChatDownload';
import { formatHarnessElapsed, harnessActionSummary, harnessProgressRows, type HarnessProgressRow } from './studioHarnessProgress';
import { presetPlugins, resolveSessionPreset, SESSION_PLUGINS } from '../../utils/sessionHarness';
import { isRemoteHttpUrl, isTauriAssetProtocolUrl } from '../../utils/canvasStorageMode';
import { foldMarkdownCodeBlockFromEvent } from '../../utils/copyTextToClipboard';
import { StudioHarnessFileResults } from './StudioHarnessFileResults';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type Activity = { id: string } & (
    { kind: 'text'; text: string } | { kind: 'steps'; steps: ChatAgentToolStep[] } |
    { kind: 'edit'; edit: ChatLocalSkillFileEdit } | { kind: 'draft'; draft: LocalSkillCodeDraft; failed: boolean } |
    { kind: 'command'; step: ChatAgentToolStep }
);

export function buildStudioLocalSkillActivity(message: StudioHomeLocalSkillMessage): Activity[] {
    const steps = message.toolSteps || [];
    const edits = (message.localSkillEdits || []).filter(edit => !edit.undone);
    const writeSteps = steps.filter(step => ['write_file', 'edit_file'].includes(step.tool) && step.ok && step.status !== 'running');
    const editsByStep = new Map(edits.map((edit, index) => [edit.toolCallId || writeSteps[index]?.id || edit.undoId, edit]));
    const drafts = new Map((message.codeDrafts || []).map(draft => [draft.id, draft]));
    const stepsById = new Map(steps.map(step => [step.id, step]));
    const seen = new Set<string>();
    const result: Activity[] = [];
    const addStep = (id: string) => {
        if (seen.has(id)) return;
        seen.add(id);
        const edit = editsByStep.get(id), draft = drafts.get(id), step = stepsById.get(id);
        if (edit) {
            if (edit.added || edit.removed || edit.created) result.push({ id, kind: 'edit', edit });
        } else if (draft) result.push({ id, kind: 'draft', draft, failed: step?.status === 'error' });
        else if (step?.tool === 'run_command' || step?.tool === 'win_bash') result.push({ id, kind: 'command', step });
        else if (step && !['report_memory_usage', 'update_plan', 'task_result'].includes(step.tool)) {
            const previous = result[result.length - 1];
            if (previous?.kind === 'steps') previous.steps.push(step);
            else result.push({ id, kind: 'steps', steps: [step] });
        }
    };
    for (const trace of message.agentMindTrace || []) {
        if (trace.kind === 'thought' && trace.preview) result.push({ id: trace.id, kind: 'text', text: trace.preview });
        else if (trace.kind !== 'plan') addStep(trace.id);
    }
    for (const step of steps) addStep(step.id);
    for (const [id] of editsByStep) addStep(id);
    for (const [id] of drafts) addStep(id);
    return result;
}

function rowIcon(verb: string) {
    if (verb === '思考') return Brain;
    if (verb === '运行命令' || verb === '运行代码') return Terminal;
    if (verb.startsWith('搜索')) return Search;
    if (verb === '读取') return FileSearch;
    if (verb === '写入') return FilePenLine;
    return FileText;
}

function ProgressRow({ icon: Icon, row, failed }: { icon: typeof Brain; row: HarnessProgressRow; failed: boolean }) {
    useUiLanguage();
    return <>
        <Icon size={14} />
        <b>{row.verb}</b>
        <span>{row.detail}</span>
        {row.elapsedMs !== undefined ? <small className="harness-row__duration">{formatHarnessElapsed(row.elapsedMs)}</small> : null}
        {failed ? <small>{tUi("失败")}</small> : null}
    </>;
}

function logTitle(message: StudioHomeLocalSkillMessage, streaming: boolean, elapsed: ReactNode) {
    const label = streaming || message.outcome === 'running' ? '深度求索中'
        : message.outcome === 'failed' ? '执行失败'
        : message.outcome === 'submitted' ? '生图任务已提交'
        : message.outcome === 'cancelled' || message.outcome === 'interrupted' ? '已停止'
        : message.outcome && !['completed', 'answered'].includes(message.outcome) ? ({ partial: '部分完成', blocked: '任务受阻', needs_input: '等待回答', limit: '已暂停' } as Record<string, string>)[message.outcome] || '已结束'
        : '已完成';
    return <>{label}，用时 {elapsed}</>;
}

function CodeDraftCard({ draft, streaming }: { draft: LocalSkillCodeDraft; streaming: boolean }) {
    useUiLanguage();
    const [open, setOpen] = useState(streaming);
    const codeRef = useRef<HTMLPreElement>(null);
    const follow = useRef(true);
    useEffect(() => { if (follow.current && codeRef.current) codeRef.current.scrollTop = codeRef.current.scrollHeight; }, [draft.content]);
    return <details className="harness-code-draft" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
        <summary><FilePenLine size={14} /><span title={draft.path}>{draft.path}</span><small>{streaming ? tUi("正在接收代码 · 尚未写入") : tUi("代码草稿 · 尚未写入")} · {draft.content ? draft.content.split('\n').length : 0}{tUi(" 行")}</small></summary>
        <pre ref={codeRef} onScroll={event => { const el = event.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}><code>{draft.content || '等待代码内容…'}</code></pre>
    </details>;
}

export function StudioHomeLocalSkillActivity({ message, streaming, renderMarkdown, onReviewFile, onOpenPath, onUndoEdits, workspaceRoot = '', preset, transcriptView = 'standard', showCode = true, onOpenWeb }: {
    message: StudioHomeLocalSkillMessage; streaming: boolean; renderMarkdown: (text: string) => string;
    workspaceRoot?: string;
    preset?: string;
    transcriptView?: StudioHarnessSettings['transcriptView'];
    showCode?: boolean;
    onOpenWeb?: (url: string) => void;
    onUndoEdits?: (edits: ChatLocalSkillFileEdit[]) => Promise<void>;
    onReviewFile?: (edit: ChatLocalSkillFileEdit) => void; onOpenPath?: (path: string) => void;
}) {
    useUiLanguage();
    const progress = harnessProgressRows(message);
    const summary = harnessActionSummary(progress);
    const presetChoice = preset ? resolveSessionPreset(preset) : null;
    const plugins = presetChoice ? (message.presetPlugins || presetPlugins(presetChoice.id)).map((id) => SESSION_PLUGINS.find((item) => item.id === id)).filter((item): item is (typeof SESSION_PLUGINS)[number] => Boolean(item)) : [];
    const [undoing, setUndoing] = useState(false);
    const [logOpen, setLogOpen] = useState(false);
    const latest = progress[progress.length - 1];
    const latestLine = (latest?.content?.trim().split(/\r?\n/).pop() || latest?.detail || '').trim();
    const processRef = useRef<HTMLDivElement>(null);
    const processPinned = useRef(true);
    useEffect(() => { if (streaming && processPinned.current && processRef.current) processRef.current.scrollTop = processRef.current.scrollHeight; }, [message.agentMindTrace, message.toolSteps, streaming]);
    // Ticks inside a leaf so the progress list does not re-render every second.
    const elapsed = <HarnessElapsed since={message.timestamp} until={message.endedAt} live={streaming} />;
    const edits = (message.localSkillEdits || []).filter(edit => !edit.undone && (edit.added || edit.removed || edit.created));
    return <div className="studio-home-activity" onClick={event => {
        if (foldMarkdownCodeBlockFromEvent(event.target)) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        const download = readStudioDownloadClick(event.target);
        if (download) {
            event.preventDefault();
            event.stopPropagation();
            flashStudioDownloadLink(event.target);
            void saveStudioChatDownload({
                fileName: download.fileName,
                href: download.href,
                workspaceRoot,
                contextPaths: collectLocalSkillMentionContextPaths(message),
            });
            return;
        }
        const anchor = (event.target as Element).closest('a');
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
                if (path && onOpenPath) onOpenPath(path);
                return;
            }
        }
        const target = (event.target as Element).closest('[data-local-skill-path]');
        if (target && onOpenPath) { event.preventDefault(); onOpenPath(target.getAttribute('data-local-skill-path') || ''); }
    }}>
        {showCode && plugins.length ? (
            <details className="harness-plugins">
                <summary>{tUi("会话插件 · ")}{presetChoice?.builtin && (!message.presetTitle || message.presetTitle === presetChoice.title) ? tUi(presetChoice.title) : message.presetTitle || presetChoice?.title} · {plugins.length}</summary>
                <div className="harness-plugin-grid">
                    {plugins.map((plugin) => (
                        <div key={plugin.id} className="harness-plugin-card">
                            <strong>{plugin.title}</strong>
                            <span>{plugin.description}</span>
                        </div>
                    ))}
                </div>
            </details>
        ) : null}
        {!!message.plan?.length ? <details className="studio-home-activity__exploration"><summary>{message.plan.filter(step => step.status === 'done').length}/{message.plan.length}{tUi(" 步完成")}{message.plan.find(step => step.status === 'running') ? ` · ${message.plan.find(step => step.status === 'running')!.text}` : ''}</summary>{message.plan.map((step, index) => <div key={index}>{step.status === 'done' ? '✓' : step.status === 'running' ? '◉' : '○'} {step.text}</div>)}</details> : null}
        {progress.length || streaming ? (
            <details className="harness-log" open={logOpen} onToggle={(event) => setLogOpen(event.currentTarget.open)}>
                <summary>
                    {streaming ? <LoaderCircle size={13} className="studio-home-activity__spinner" /> : null}
                    {streaming && !logOpen ? <>
                        <span className="harness-log__label">{latest?.verb || tUi("思考中")}</span>
                        <span className="harness-log__latest">{latestLine.length > 140 ? `…${latestLine.slice(-140)}` : latestLine || tUi("等待模型响应或工具结果…")}</span>
                        <small className="harness-log__elapsed">{elapsed}</small>
                    </> : <span>{logTitle(message, streaming, elapsed)}</span>}
                </summary>
                {summary ? <details className="harness-log__summary"><summary>{tUi("行动摘要")}</summary>{summary}</details> : null}
                <div className="harness-log__process" ref={processRef} onScroll={event => { const el = event.currentTarget; processPinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
                {progress.map((row) => {
                    if (row.content) {
                        const thinking = row.elapsedMs !== undefined ? formatHarnessElapsed(row.elapsedMs)
                            : row.status === 'running' && row.startedAt ? <HarnessElapsed since={row.startedAt} live={streaming} /> : null;
                        const Icon = row.verb === '思考' ? Brain : FileText;
                        return <details key={row.id} className={`harness-reasoning${row.status === 'error' ? ' is-error' : ''}`}><summary><Icon size={13} /><b>{row.verb}</b>{transcriptView !== 'compact' && <span className="harness-reasoning__preview">{row.detail}</span>}{thinking !== null && <small>{thinking}</small>}{row.status === 'running' && <LoaderCircle size={12} className="studio-home-activity__spinner" />}</summary><div className="chat-md chat-markdown" dangerouslySetInnerHTML={{ __html: renderMarkdown(row.content) }} /></details>;
                    }
                    const Icon = rowIcon(row.verb);
                    const failed = row.status === 'error' || row.ok === false;
                    const edit = message.localSkillEdits?.find((item) => !item.undone && (item.toolCallId === row.id || item.undoId === row.id));
                    const className = `harness-row${failed ? ' is-error' : ''}${row.status === 'running' ? ' is-running' : ''}`;
                    if (showCode && edit && onReviewFile) {
                        return <button key={row.id} type="button" className={className} onClick={() => onReviewFile(edit)}><ProgressRow icon={Icon} row={row} failed={failed} /></button>;
                    }
                    const step = message.toolSteps?.find(item => item.id === row.id);
                    if (transcriptView !== 'compact' && step?.preview) return <details key={row.id} className="harness-step-detail" open={transcriptView === 'verbose'}><summary className={className}><ProgressRow icon={Icon} row={row} failed={failed} /></summary><pre>{step.preview}</pre></details>;
                    return <div key={row.id} className={className}><ProgressRow icon={Icon} row={row} failed={failed} /></div>;
                })}
                {streaming && !progress.length ? <p role="status">{tUi("等待模型响应或工具结果…")}</p> : null}
                </div>
            </details>
        ) : null}
        <StudioHarnessReadFiles steps={message.toolSteps || []} workspaceRoot={workspaceRoot} onOpenPath={onOpenPath} />
        {showCode && message.codeDrafts?.filter(draft => !message.localSkillEdits?.some(edit => !edit.undone && edit.toolCallId === draft.id)).map(draft => <CodeDraftCard key={draft.id} draft={draft} streaming={streaming} />)}
        {showCode && <StudioHarnessFileResults edits={edits} artifacts={message.taskResult?.status === 'completed' ? message.taskResult.artifacts : []} workspaceRoot={workspaceRoot} onOpenPath={onOpenPath} onReviewFile={onReviewFile} />}
        {showCode && !streaming && message.localSkillEdits?.some(edit => !edit.undone) && onUndoEdits ? <button type="button" className="studio-home-code-diff__layout" disabled={undoing} onClick={() => { setUndoing(true); void onUndoEdits(message.localSkillEdits || []).finally(() => setUndoing(false)); }}>{tUi("撤销本轮修改")}</button> : null}
        {!streaming && message.outcome && !['completed', 'answered', 'running', 'submitted'].includes(message.outcome) ? <div className="studio-home-activity__status" role="status">{tUi(({ running: '', cancelled: '已停止', failed: '执行失败', limit: '步数用尽 · 发送“继续”接着处理', interrupted: '上次运行已中断 · 继续前会核实执行结果', partial: '部分完成 · 请查看结果与未完成项', blocked: '任务受阻 · 请查看具体原因', needs_input: '等待补充信息', completed: '', answered: '', submitted: '' })[message.outcome])}</div> : null}
    </div>;
}
