import { useEffect, useRef, useState } from 'react';
import type { CanvasNode, NodeSettings } from '../../types';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { saveModelSettings } from '../../utils/modelSettingsMemory';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import { readMetasoContextIrPoll, readMiniMaxH3MetasoTaskId } from '../../hooks/useGeneration/minimaxH3MetasoRequestAdapter';
import { prepareMetasoH3Request, queryMetasoTask, readMetasoResponse, resolveMetasoH3Connection, type MetasoH3Input } from '../../hooks/useGeneration/metasoH3Service';
import { MetasoBalanceButton } from './MetasoBalanceButton';
import { NodeParamDropdown, type NodeDropdownActive } from './NodeParamDropdown';

type IrState = { taskId: string; status: string; prompt?: string; error?: string };

export function MetasoH3Settings({ node, isDark, busy, getInput, updateNode }: {
    node: CanvasNode; isDark: boolean; busy: boolean; getInput: () => MetasoH3Input;
    updateNode: (id: string, patch: Partial<CanvasNode>) => void;
}) {
    const settings = node.settings || {};
    const [ir, setIr] = useState<IrState | null>((settings.metasoIrResult as IrState) || null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [copied, setCopied] = useState(false);
    const [activeMenu, setActiveMenu] = useState<NodeDropdownActive>(null);
    const controller = useRef<AbortController | null>(null);
    const postStarted = useRef(false);
    const latest = useRef({ getInput, updateNode });
    latest.current = { getInput, updateNode };
    const patch = (values: Partial<NodeSettings>) => {
        const input = latest.current.getInput();
        latest.current.updateNode(node.id, { settings: { ...input.node.settings, ...values } });
    };
    const saveIr = (value: IrState) => {
        setIr(value);
        const input = latest.current.getInput();
        latest.current.updateNode(node.id, { settings: { ...input.node.settings, metasoIrResult: value } });
    };
    useEffect(() => { setIr((settings.metasoIrResult as IrState) || null); }, [settings.metasoIrResult]);
    useEffect(() => () => { if (!postStarted.current) controller.current?.abort(); }, []);
    // 只在参数面板打开时查询，关闭后保留任务 ID，下次打开继续。
    useEffect(() => {
        if (!ir?.taskId || ir.status !== 'running') return;
        const abort = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let attempts = 0;
        const poll = async () => {
            try {
                const input = latest.current.getInput();
                const result = readMetasoContextIrPoll(await queryMetasoTask(resolveMetasoH3Connection(input.node.settings), ir.taskId, abort.signal));
                if (abort.signal.aborted) return;
                if (result.status === 'succeeded' || result.status === 'failed') {
                    saveIr({ taskId: ir.taskId, ...result });
                } else if (++attempts < 120) timer = setTimeout(poll, 3000);
                else { setError('任务仍在处理，可稍后继续查询'); setIr({ ...ir, status: 'paused' }); }
            } catch (e) {
                if (!abort.signal.aborted) { setError((e as Error).message); setIr({ ...ir, status: 'paused' }); }
            }
        };
        timer = setTimeout(poll, 1000);
        return () => { abort.abort(); clearTimeout(timer); };
    }, [ir?.taskId, ir?.status]);
    const preview = async () => {
        if (controller.current || busy || ir?.status === 'running' || ir?.status === 'submitting') return;
        const abort = new AbortController(); controller.current = abort;
        setSubmitting(true); setError(''); setCopied(false);
        saveIr({ taskId: '', status: 'submitting' });
        try {
            const input = latest.current.getInput();
            const connection = resolveMetasoH3Connection(input.node.settings);
            const request = await prepareMetasoH3Request(input, connection, 'context-ir');
            abort.signal.throwIfAborted();
            // 已提交的付费请求即使关闭面板也要保存返回的任务 ID，避免重复提交。
            postStarted.current = true;
            const body = await readMetasoResponse(await fetchWithTauriProxy(request.endpoint, {
                method: 'POST', headers: { Authorization: `Bearer ${connection.apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(request.payload), signal: abort.signal,
            }));
            if (abort.signal.aborted) return;
            const taskId = readMiniMaxH3MetasoTaskId(body);
            if (!taskId) throw new Error('Context IR 未返回任务 ID，原提示词已保留');
            saveIr({ taskId, status: 'running' });
        } catch (e) {
            saveIr({ taskId: '', status: 'failed', error: abort.signal.aborted ? '已停止准备素材，可重新预览' : (e as Error).message });
        }
        finally { controller.current = null; postStarted.current = false; if (!abort.signal.aborted) setSubmitting(false); }
    };
    const field = `w-full rounded-xl border px-2 py-1.5 text-[11px] outline-none ${isDark ? 'border-white/10 bg-black/20 text-zinc-200' : 'border-black/10 bg-white text-zinc-800'}`;
    const dropdownProps = {
        scopeId: `${node.id}-metaso`, isDark, activeDropdown: activeMenu, setActiveDropdown: setActiveMenu,
        disabled: busy, menuPlacement: 'auto' as const, menuZIndex: 10210, maxMenuHeight: 240,
        className: 'w-full min-w-0 [&_.node-dropdown-button]:rounded-xl [&_.node-dropdown-button]:px-3 [&_.node-dropdown-button]:py-2 [&_.node-dropdown-button]:text-[11px]',
    };
    const regeneration = Boolean(settings.metasoRegenerationMode);
    return <div className={`qiaodoumayi-gen-size-section mt-3 space-y-3 border-t pt-3 text-[11px] ${isDark ? 'border-white/10 text-zinc-400' : 'border-black/10 text-zinc-600'}`} onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
        {!regeneration && <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0"><span>请求通道</span><NodeParamDropdown {...dropdownProps} dropdownType="channel" ariaLabel="秘塔请求通道" value={settings.metasoFastMode ? 'priority' : 'normal'} options={[{ value: 'normal', label: '普通通道' }, { value: 'priority', label: '优先通道 · 2 倍计费' }]} onSelect={(value) => {
                const metasoFastMode = value === 'priority'; patch({ metasoFastMode }); saveModelSettings('minimax-h3-metaso', { metasoFastMode });
            }} /></div>
            <div className="space-y-1 min-w-0"><span>提示词优化 · Context IR</span><NodeParamDropdown {...dropdownProps} dropdownType="context-ir" ariaLabel="秘塔 Context IR" value={settings.metasoContextIr || 'default'} options={[{ value: 'default', label: '跟随账户' }, { value: 'on', label: '开启 · ¥0.05/次' }, { value: 'off', label: '关闭' }]} onSelect={(value) => {
                const metasoContextIr = value as 'default' | 'on' | 'off'; patch({ metasoContextIr }); saveModelSettings('minimax-h3-metaso', { metasoContextIr });
            }} /></div>
        </div>}
        {settings.metasoMixedReferences && !regeneration && <p>首尾帧与参考图一起使用；图片总数含首尾帧，最多 9 张。</p>}
        {regeneration && <div className="space-y-2">
            <div className="space-y-1"><span>768P → 2K 再生成</span><NodeParamDropdown {...dropdownProps} dropdownType="source" ariaLabel="秘塔再生成来源" value={settings.metasoRegenerationMode!} options={[{ value: 'task', label: '使用任务 ID' }, { value: 'video', label: '使用源视频' }]} onSelect={(value) => patch({ metasoRegenerationMode: value as 'task' | 'video' })} /></div>
            {settings.metasoRegenerationMode === 'task' ? <><input aria-label="秘塔源任务 ID" className={field} placeholder="填写已完成的 H3 768P 任务 ID" value={settings.metasoSourceTaskId || ''} disabled={busy} onChange={(e) => patch({ metasoSourceTaskId: e.target.value })} /><p>需账号白名单；源任务须属于当前账号、已成功，且在 7 天内。</p></> : <>
                <input aria-label="秘塔源视频地址" className={field} placeholder="原始 H3 768P 视频 URL" value={settings.metasoBaseVideo || ''} disabled={busy} onChange={(e) => patch({ metasoBaseVideo: e.target.value })} />
                {node.content && <button type="button" className="underline" disabled={busy} onClick={() => patch({ metasoBaseVideo: String(settings._pendingRemoteResultUrl || settings.generatedImages?.[0]?.fullUrl || node.content) })}>使用当前节点视频</button>}
                <div className="space-y-1"><span>原始生成方式</span><NodeParamDropdown {...dropdownProps} dropdownType="source-mode" ariaLabel="秘塔源视频生成方式" value={settings.metasoMixedReferences ? 'mixed' : settings.veoFramesMode ? 'frames' : 'reference'} options={[{ value: 'reference', label: '文生 / 多模态参考' }, { value: 'frames', label: '首帧 / 首尾帧' }, { value: 'mixed', label: '首尾帧 + 参考图' }]} onSelect={(value) => patch({ veoFramesMode: value !== 'reference', metasoMixedReferences: value === 'mixed' })} /></div>
                <p>使用源视频生成时的最终提示词和全部原始素材。仅支持符合 H3 768P 规格的原片；比例与时长沿用源视频。</p>
            </>}
            <p>设置完成后，点击节点生成按钮提交。再生成按独立价格计费。</p>
        </div>}
        {!regeneration && <details><summary className="cursor-pointer select-none">Context IR 预览与结果</summary><div className="mt-2 space-y-2">
            <p>单独优化当前提示词与参考素材，¥0.05/次；预览不会生成视频或自动替换原文。</p>
            <button type="button" className={`${field} hover:opacity-80 disabled:opacity-40`} disabled={busy || submitting || ir?.status === 'running' || ir?.status === 'submitting'} onClick={() => void preview()}>{submitting || ir?.status === 'submitting' ? '提交中…' : ir?.status === 'running' ? '正在优化…' : '生成优化预览'}</button>
            {ir?.taskId && <p className="break-all">任务 {ir.taskId}</p>}
            {ir?.status === 'paused' && <button type="button" className="underline" onClick={() => { setError(''); setIr({ ...ir, status: 'running' }); }}>继续查询</button>}
            {ir?.status === 'failed' && <p role="alert" className="text-red-400">{ir.error}</p>}
            {ir?.prompt && <><textarea aria-label="秘塔优化提示词结果" className={`${field} min-h-28 resize-y`} readOnly value={ir.prompt} /><button type="button" className="underline underline-offset-4" onClick={() => {
                void copyTextToClipboard(ir.prompt!).then(() => setCopied(true)).catch(() => setError('复制失败，请选中结果手动复制'));
            }}>{copied ? '已复制' : '复制优化提示词'}</button><p>使用优化结果后，可将 Context IR 设为关闭，避免再次优化。</p></>}
        </div></details>}
        {error && <p role="alert" className="text-red-400 break-words">{error}</p>}
        <MetasoBalanceButton settings={settings} />
    </div>;
}
