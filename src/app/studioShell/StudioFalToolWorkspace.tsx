import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import type { CanvasNode, HistoryItem } from '../../types';
import { createHistoryTimeFields } from '../../utils/historySort';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { FIBO2_EDIT_FAL_MODEL_NAME } from '../../utils/fibo2EditFal';
import { resolveVirtualTryOnFalModelName } from '../../utils/virtualTryOnFal';
import { createFalToolDraft, falToolInputError, falToolRecipe, type FalTool } from './studioFalTools';
import { runStudioFalTool } from './studioFalToolsRun';
import StudioFalToolPage from './StudioFalToolPage';

export type FalToolCanvasSender = (items: HistoryItem[]) => Promise<unknown>;
export default function StudioFalToolWorkspace({ kind, host, history, setHistory, onBack, getCanvasNodes, onSendToCanvas }: {
    kind: FalTool; host: HTMLElement | null; history: HistoryItem[];
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>; onBack: () => void; getCanvasNodes: () => CanvasNode[]; onSendToCanvas?: FalToolCanvasSender;
}) {
    const [draft, setDraft] = useState(() => createFalToolDraft(kind));
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const [taskId, setTaskId] = useState('');
    const running = useRef(false);
    const controller = useRef<AbortController | null>(null);
    const videoUrls = useRef(new Set<string>());
    useEffect(() => {
        const current = draft.primary?.url;
        for (const url of videoUrls.current) {
            if (url !== current && !busy) { URL.revokeObjectURL(url); videoUrls.current.delete(url); }
        }
        if (current?.startsWith('blob:')) videoUrls.current.add(current);
    }, [draft.primary?.url, busy]);
    useEffect(() => () => { controller.current?.abort(); for (const url of videoUrls.current) URL.revokeObjectURL(url); videoUrls.current.clear(); }, []);
    const submit = async (prompt = draft.prompt) => {
        if (running.current) return;
        const submittedDraft = { ...draft, prompt };
        const invalid = falToolInputError(kind, submittedDraft);
        if (invalid || isStorageTransactionActive()) {
            setNotice(invalid || '存储位置变更进行中，请稍后再生成。'); return;
        }
        running.current = true; setBusy(true); setNotice('');
        const request = new AbortController(); controller.current = request;
        const id = crypto.randomUUID(); setTaskId(id);
        const started = Date.now();
        const pending: HistoryItem = { id, type: kind === 'relight' ? 'video' : 'image', url: '',
            prompt: prompt.trim() || (kind === 'instruct' ? '指令改图' : kind === 'product' ? '商品合图' : '光照重置'),
            modelName: `Fal / ${kind === 'instruct' ? FIBO2_EDIT_FAL_MODEL_NAME : kind === 'product' ? resolveVirtualTryOnFalModelName(draft.model, draft.mode) : `fal-ai/id-v2v${draft.relightMode === 'relight' ? '/relight' : ''}`}`,
            studioTool: kind, studioFalRecipe: falToolRecipe(submittedDraft), sourceNodeId: id,
            ...createHistoryTimeFields(started), status: 'generating', progress: 5 };
        setHistory(prev => [pending, ...prev]);
        try {
            const results = await runStudioFalTool(kind, submittedDraft, id, progress => {
                if (!request.signal.aborted) setHistory(prev => prev.map(item => item.id === id ? { ...item, progress } : item));
            }, request.signal);
            request.signal.throwIfAborted();
            const durationMs = Date.now() - started;
            setHistory(prev => {
                const completed = results.map((result, index): HistoryItem => ({ ...pending, ...result, id: index ? `${id}_${index}` : id,
                    status: 'completed', progress: 100, durationMs, generationTime: `${(durationMs / 1000).toFixed(1)}s` }));
                return [...completed, ...prev.filter(item => item.id !== id)];
            });
        } catch (error) {
            const message = request.signal.aborted ? '工具已关闭，已停止请求和轮询。' : error instanceof Error ? error.message : '生成未完成，请检查素材和参数。';
            if (!request.signal.aborted) setNotice(message);
            setHistory(prev => prev.map(item => item.id === id ? { ...item, status: 'failed', progress: 100, errorMsg: message } : item));
        } finally { running.current = false; controller.current = null; if (!request.signal.aborted) setBusy(false); }
    };
    // Keep the draft and job alive when another toolbox page is visible; media UI itself unmounts.
    return host && createPortal(<StudioFalToolPage kind={kind} draft={draft} setDraft={setDraft} busy={busy} notice={notice} setNotice={setNotice}
        onGenerate={submit} taskId={taskId} history={history} onBack={onBack} getCanvasNodes={getCanvasNodes} onSendToCanvas={onSendToCanvas} />, host);
}
