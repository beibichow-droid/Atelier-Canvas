import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Folder, LoaderCircle, Search, X } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { privateProjectName, useProjectPrivacy } from '../../utils/projectPrivacy';
import { listProjects, type ProjectMeta } from '../../utils/projectStore';
import { readStudioProjects } from '../../app/studioShell/studioProjectTreeStore';
import { groupCanvasTransferTargets, sendContentToCanvas, type CanvasTransferContent, type CanvasTransferProject } from '../../app/projectPersistence/canvasTransfer';
import { NodeParamDropdown, type NodeDropdownActive } from '../UI/NodeParamDropdown';
import { StudioFileThumbnail } from '../../app/studioShell/StudioFileThumbnail';
import { useStudioProjectCovers } from '../../app/studioShell/useStudioProjectCovers';
import { loadStudioProjectCover } from '../../app/studioShell/studioProjectCover';
import type { WorkspaceVideoImport } from '../../features/projectWorkspace/workspaceVideoPrompt';
import { analyzeWorkspaceVideoPrompts, type WorkspaceVideoMatchModel } from '../../features/projectWorkspace/workspaceVideoPromptMatching';
import type { WorkspaceFile } from '../../features/projectWorkspace/workspaceFiles';

function CanvasTransferThumbnail({ canvas, privacy }: { canvas: ProjectMeta; privacy: boolean }) {
    const holder = useRef<HTMLSpanElement>(null);
    const [visible, setVisible] = useState(false);
    const covers = useStudioProjectCovers(visible && !privacy ? [canvas] : []);
    const cover = covers[canvas.id];

    useEffect(() => {
        if (privacy || !holder.current) return;
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
        }, { root: holder.current.closest('[data-canvas-transfer-list]'), rootMargin: '80px 0px' });
        observer.observe(holder.current);
        return () => observer.disconnect();
    }, [canvas.id, privacy]);

    return <span ref={holder} className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg" aria-hidden="true">
        <StudioFileThumbnail url={privacy ? null : cover?.url} name={canvas.name} size={44} showTitle={false}
            isVideo={cover?.isVideo} fallback={privacy ? '◇' : canvas.name.slice(0, 1) || '画'}
            onForceRetry={privacy ? undefined : () => loadStudioProjectCover(canvas.id, canvas.updatedAt, { force: true })} />
    </span>;
}

type Props = {
    isDark: boolean;
    sourceId: string | null;
    onClose: () => void;
    onSuccess: (message: string) => void;
} & (
    | { content: CanvasTransferContent; assertCanWrite: (targetId: string) => void; workspace?: never }
    | { workspace: {
        currentCanvas: ProjectMeta;
        videoPrompt?: { rootPath: string; files: readonly WorkspaceFile[]; model: WorkspaceVideoMatchModel; chatDocuments?: readonly (readonly string[])[] };
        send: (target: ProjectMeta, video?: WorkspaceVideoImport) => Promise<string | void>;
    } }
);

export default function SendToCanvasModal(props: Props) {
    const { isDark, sourceId, workspace, onClose, onSuccess } = props;
    useUiLanguage();
    const privacy = useProjectPrivacy();
    const dialogRef = useRef<HTMLDialogElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const scopeId = useId();
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const sendingRef = useRef(false);
    const analysisRef = useRef<AbortController>();
    const [projects, setProjects] = useState<CanvasTransferProject[]>([]);
    const [projectId, setProjectId] = useState('');
    const [targetId, setTargetId] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState('');
    const [analyzing, setAnalyzing] = useState(false);
    const [analysisFailed, setAnalysisFailed] = useState(false);

    useEffect(() => () => analysisRef.current?.abort(), []);

    useEffect(() => { if (listRef.current) listRef.current.scrollTop = 0; }, [projectId, query]);

    useEffect(() => {
        const dialog = dialogRef.current!;
        const previousFocus = document.activeElement as HTMLElement | null;
        dialog.showModal();
        let cancelled = false;
        void Promise.all([readStudioProjects(), listProjects()]).then(([tree, canvases]) => {
            if (cancelled) return;
            const current = workspace?.currentCanvas;
            const available = current && !canvases.some(canvas => canvas.id === current.id) ? [...canvases, current] : canvases;
            const groups = groupCanvasTransferTargets(tree, available, workspace ? null : sourceId);
            setProjects(groups);
            setProjectId(tree.find(project => project.canvasIds.includes(sourceId || '') && groups.find(group => group.id === project.id)?.canvases.length)?.id
                || groups.find(group => group.canvases.length)?.id || groups[0]?.id || '');
        }).catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : '无法读取项目目录'); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; dialog.close(); previousFocus?.focus(); };
    }, [sourceId, workspace]);

    const selectedProject = projects.find(project => project.id === projectId);
    const canvases = (selectedProject?.canvases || []).filter(canvas => canvas.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
    const selectedCanvas = selectedProject?.canvases.find(canvas => canvas.id === targetId);
    const close = () => {
        if (sendingRef.current && !analysisRef.current) return;
        analysisRef.current?.abort();
        onClose();
    };
    const send = async (materialsOnly = false) => {
        if (!selectedCanvas || sendingRef.current) return;
        sendingRef.current = true;
        setSending(true);
        setError('');
        setAnalysisFailed(false);
        let analysis: AbortController | undefined;
        try {
            if (workspace) {
                let video: WorkspaceVideoImport | undefined;
                if (workspace.videoPrompt && !materialsOnly) {
                    const { rootPath, files, model, chatDocuments } = workspace.videoPrompt;
                    analysis = new AbortController();
                    analysisRef.current = analysis;
                    setAnalyzing(true);
                    video = await analyzeWorkspaceVideoPrompts(rootPath, files, model, analysis.signal, chatDocuments);
                    analysis.signal.throwIfAborted();
                    const missing = video?.clips.flatMap(clip => clip.imagePaths).filter(path => !path).length || 0;
                    if (missing) throw new Error(tUi('还有 {0} 张参考图未匹配', missing));
                    analysisRef.current = undefined;
                    setAnalyzing(false);
                }
                const message = await workspace.send(selectedCanvas, video);
                if (message) onSuccess(message);
            } else {
                const { content, assertCanWrite } = props;
                const id = selectedCanvas.id;
                const result = await sendContentToCanvas({ content, sourceId, targetId: id, assertCanWrite: () => assertCanWrite(id) });
                onSuccess(tUi('已发送 {0} 项内容到「{1}」', result.count, privateProjectName(result.name, privacy, '未命名画布')));
            }
            onClose();
        } catch (reason) {
            if (analysis?.signal.aborted) return;
            setAnalysisFailed(!!analysisRef.current);
            setError(reason instanceof Error ? reason.message : '发送失败，请重试');
        } finally {
            analysisRef.current = undefined;
            setAnalyzing(false);
            sendingRef.current = false;
            setSending(false);
        }
    };
    const fieldClass = `w-full rounded-xl border px-3 py-2.5 text-sm outline-none focus:border-zinc-400 ${isDark ? 'border-white/10 bg-white/5 text-zinc-100' : 'border-zinc-200 bg-zinc-50 text-zinc-900'}`;

    return createPortal(
        <dialog ref={dialogRef} aria-labelledby="send-to-canvas-title" aria-describedby="send-to-canvas-description"
            className={`m-auto w-[440px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-24px)] overflow-hidden rounded-2xl border p-0 shadow-2xl backdrop:bg-black/45 open:flex open:flex-col ${isDark ? 'border-white/10 bg-[#202020] text-zinc-100' : 'border-zinc-200 bg-white text-zinc-900'}`}
            onCancel={event => { event.preventDefault(); if (activeDropdown) setActiveDropdown(null); else close(); }}
            onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) close(); }}
            onPointerDown={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}
            onKeyDown={event => event.stopPropagation()}>
            <div className="flex shrink-0 items-center justify-between px-5 pt-5">
                <h2 id="send-to-canvas-title" className="text-base font-semibold">{tUi(workspace ? '发送到画布' : '发送到其他画布')}</h2>
                <button type="button" aria-label={tUi('关闭')} disabled={sending && !analyzing} onClick={close} className="rounded-lg p-1.5 opacity-60 hover:opacity-100 disabled:opacity-25"><X size={18} /></button>
            </div>
            <p id="send-to-canvas-description" className="shrink-0 px-5 pt-2 text-xs opacity-60">{tUi('复制到指定项目的画布，保留当前内容')}</p>
            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-5" style={{ colorScheme: isDark ? 'dark' : 'light' }}>
                <div className="shrink-0 space-y-2 text-xs"><label htmlFor={`${scopeId}-project`} className="flex items-center gap-1.5 opacity-70"><Folder size={13} />{tUi('目标项目')}</label>
                    <NodeParamDropdown id={`${scopeId}-project`} scopeId={scopeId} dropdownType="canvas-transfer-project"
                        ariaLabel="目标项目" value={projectId} unmatchedLabel={tUi(loading ? '正在加载...' : '暂无项目')}
                        options={projects.map(project => ({ value: project.id, label: privateProjectName(project.name, privacy) }))}
                        translateLabels={false} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown}
                        disabled={loading || sending || !projects.length} trackAnchorAnimation={false}
                        menuPlacement="auto" maxMenuHeight={240} menuClassName="settings-model-select-menu"
                        className="w-full [&_.node-dropdown-button]:rounded-xl [&_.node-dropdown-button]:px-3 [&_.node-dropdown-button]:py-2.5 [&_.node-dropdown-button]:text-sm"
                        onSelect={id => { setProjectId(id); setTargetId(null); setQuery(''); }} />
                </div>
                <div className="relative shrink-0"><Search size={14} className="pointer-events-none absolute left-3 top-3 opacity-40" />
                    <input aria-label={tUi('搜索画布')} placeholder={tUi('搜索画布')} className={`${fieldClass} pl-9`} value={query} disabled={sending} onChange={event => { setQuery(event.target.value); setTargetId(null); }} />
                </div>
                <div ref={listRef} role="group" aria-label={tUi('目标画布')} data-canvas-transfer-list data-scrollable="true"
                    className="custom-scrollbar nowheel min-h-0 max-h-48 space-y-1 overflow-y-auto overscroll-y-contain pr-1"
                    style={{ scrollbarGutter: 'stable' }} onWheel={event => event.stopPropagation()}>
                    {canvases.map(canvas => <button type="button" key={canvas.id} aria-pressed={targetId === canvas.id} disabled={sending}
                        className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left text-sm transition-colors ${targetId === canvas.id ? isDark ? 'border-white/25 bg-white/10' : 'border-zinc-400 bg-zinc-100' : 'border-transparent hover:bg-zinc-500/10'}`}
                        onClick={() => setTargetId(canvas.id)}>
                        <CanvasTransferThumbnail canvas={canvas} privacy={privacy} />
                        <span className="min-w-0 flex-1 space-y-1"><span className="block truncate" title={privateProjectName(canvas.name, privacy, '未命名画布')}>{privateProjectName(canvas.name, privacy, '未命名画布')}</span><span className="block text-xs opacity-40">{workspace && canvas.id === workspace.currentCanvas.id ? tUi('当前画布') : tUi('{0} 个节点', canvas.nodeCount)}</span></span>
                        {targetId === canvas.id && <Check size={16} className="shrink-0 opacity-70" />}</button>)}
                    {!loading && !canvases.length && <p className="py-6 text-center text-xs opacity-50">{tUi(query ? '没有匹配的画布' : workspace ? '该项目下没有画布' : '该项目下没有其他画布')}</p>}
                </div>
                {workspace?.videoPrompt && !error && <p role={analyzing ? 'status' : undefined} className="flex shrink-0 items-center gap-1.5 border-t border-current/10 pt-3 text-xs opacity-70">
                    {analyzing && <LoaderCircle size={13} className="animate-spin" aria-hidden />}
                    {tUi(analyzing ? '正在识别提示词并匹配素材…' : '自动识别视频提示词并连接素材')}
                </p>}
                {error && <p role="alert" className="shrink-0 text-xs text-red-400">{tUi(error)}</p>}
                <div className="flex shrink-0 justify-end gap-2 pt-1">
                    <button type="button" disabled={sending && !analyzing} className="rounded-xl px-4 py-2 text-sm opacity-60 hover:opacity-100 disabled:opacity-25" onClick={close}>{tUi('取消')}</button>
                    {analysisFailed && <button type="button" disabled={sending || !selectedCanvas} onClick={() => void send(true)}
                        className="rounded-xl px-4 py-2 text-sm opacity-70 hover:opacity-100 disabled:opacity-25">{tUi('只发送素材')}</button>}
                    <button type="button" disabled={loading || sending || !selectedCanvas} onClick={() => void send()} className={`rounded-xl px-4 py-2 text-sm font-medium disabled:opacity-30 ${isDark ? 'bg-zinc-100 text-zinc-900' : 'bg-zinc-900 text-white'}`}>{tUi(analyzing ? '分析中…' : sending ? '正在发送...' : analysisFailed ? '重试' : '发送')}</button>
                </div>
            </div>
        </dialog>, document.body,
    );
}
