import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { requireReply, workbenchRequest, mediaUrl } from '../../jimengWorkbench/jimengWorkbench';
import { DIRECTOR_JOB_KEY, newDirectorBuild, readJimengDirector, runDirectorBuild, type DirectorBuildJob } from '../jimengDirectorBridge';
import type { Director3DPersistedState } from '../director3dPersistence';
import { NodeParamDropdown, type NodeDropdownActive } from '../../../components/UI/NodeParamDropdown';

export interface JimengDirectorHandle {
    assertReady: (mode: 'scene' | 'camera') => void;
    publish: (scene: Director3DPersistedState, title: string, signal: AbortSignal) => Promise<void>;
}
interface Props {
    scene: Director3DPersistedState;
    busy: boolean;
    onApply: (scene: Director3DPersistedState) => void;
    onComplete?: () => void;
    onWorkingChange?: (working: boolean) => void;
    onSendImage?: (url: string, name: string) => void | Promise<void>;
    onSendMedia?: (url: string, kind: 'image' | 'video', name: string) => void | Promise<void>;
}
const readJob = (): DirectorBuildJob | null => {
    try {
        const job = JSON.parse(localStorage.getItem(DIRECTOR_JOB_KEY) || 'null');
        return job && typeof job.projectId === 'string' && Array.isArray(job.batches) && Number.isInteger(job.nextBatch) ? job : null;
    } catch { return null; }
};
const inputClass = 'rounded-xl border border-white/10 bg-[#252525] px-3 py-2 text-xs text-zinc-200 transition-colors hover:bg-white/10 disabled:opacity-40';

export const JimengDirectorPanel = forwardRef<JimengDirectorHandle, Props>(({ scene, busy, onApply, onComplete, onWorkingChange, onSendImage, onSendMedia }, ref) => {
    const [projectId, setProjectId] = useState(() => readJob()?.projectId || scene.jimengDirector?.projectId || '');
    const [nodeId, setNodeId] = useState(() => { const pending = readJob(); return pending ? pending.nodeId || '' : scene.jimengDirector?.nodeId || ''; });
    const [projects, setProjects] = useState<{ projectId: string; name: string; webUrl?: string }[]>([]), [cursor, setCursor] = useState('');
    const [nodes, setNodes] = useState<{ nodeId: string; title: string }[]>([]), [more, setMore] = useState(false);
    const [workspace, setWorkspace] = useState<'staging' | 'performance'>(scene.jimengDirector?.workspace ?? 'performance');
    const [working, setWorking] = useState(false), lock = useRef(false), mounted = useRef(true);
    const [status, setStatus] = useState(''), [error, setError] = useState(''), [warnings, setWarnings] = useState<string[]>([]);
    const [job, setJob] = useState(readJob), jobRef = useRef(job);
    const [output, setOutput] = useState<{ url: string; kind: 'image' | 'video' } | null>(null);
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const controller = useRef<AbortController | null>(null);
    const disabled = busy || working;
    const save = (next: DirectorBuildJob) => {
        localStorage.setItem(DIRECTOR_JOB_KEY, JSON.stringify(next)); jobRef.current = next;
        if (mounted.current) { setJob(next); if (next.nodeId) setNodeId(next.nodeId); }
    };
    const clearJob = () => { localStorage.removeItem(DIRECTOR_JOB_KEY); jobRef.current = null; setJob(null); };
    const apply = (result: Awaited<ReturnType<typeof readJimengDirector>>) => {
        if (!mounted.current) return;
        setWarnings(result.warnings); setProjectId(result.scene.jimengDirector!.projectId); setNodeId(result.scene.jimengDirector!.nodeId);
        setWorkspace(result.scene.jimengDirector!.workspace); setOutput(null); onApply(result.scene);
        setStatus(`已读回保存版本 ${result.scene.jimengDirector!.savedDraftVersion}，可编辑场景已导入。光照和材质效果可能与即梦不同。`);
    };
    const act = async (fn: () => Promise<void>) => {
        if (lock.current || busy) return;
        lock.current = true; setWorking(true); onWorkingChange?.(true); setError('');
        try { await fn(); } catch (e) { if (mounted.current) { setError(e instanceof Error ? e.message : String(e)); setStatus(jobRef.current ? '本次保存未完成，原任务已保留，可恢复后继续。' : '本次操作未完成'); } }
        finally { lock.current = false; if (mounted.current) { setWorking(false); onWorkingChange?.(false); } }
    };
    const loadProjects = async (next = '') => {
        const data = requireReply(await workbenchRequest({ action: 'projects', cursor: next }));
        if (!mounted.current) return;
        setProjects(old => next ? [...old, ...data.items] : data.items); setCursor(data.hasMore ? data.nextCursor : '');
    };
    const loadNodes = async (offset = 0) => {
        const data = requireReply(await workbenchRequest({ action: 'nodes', projectId, offset }));
        if (!mounted.current) return;
        setNodes(old => offset ? [...old, ...data.items] : data.items); setMore(data.hasMore);
    };
    useEffect(() => {
        mounted.current = true; void act(() => loadProjects());
        return () => { mounted.current = false; controller.current?.abort(); };
    }, []);
    useImperativeHandle(ref, () => ({ assertReady: mode => {
        if (lock.current) throw new Error('即梦操作尚未完成，请稍候');
        if (jobRef.current) throw new Error('请先恢复或核对上次任务，避免重复创建导演台');
        if (!projects.some(p => p.projectId === projectId)) throw new Error('请先选择有权限的即梦画布');
        if (mode === 'camera') newDirectorBuild(scene, projectId, '镜头预检');
    }, publish: async (generated, title, signal) => {
        if (jobRef.current) throw new Error('请先恢复或核对上次任务，避免重复创建导演台');
        if (!projects.some(p => p.projectId === projectId)) throw new Error('请先选择有权限的即梦画布');
        setError(''); setWarnings([]); setOutput(null);
        const pending = newDirectorBuild(generated, projectId, title);
        save(pending);
        try {
            const result = await runDirectorBuild(pending, scene, save, signal, workbenchRequest, text => { if (mounted.current) setStatus(text); });
            signal.throwIfAborted();
            if (mounted.current) { apply(result); clearJob(); }
        } catch (e) {
            if (mounted.current) setStatus(signal.aborted ? '已停止，原任务已保留，可恢复后继续。' : '本次保存未完成，原任务已保留，可恢复后继续。');
            throw e;
        }
    } }));
    const resume = () => act(async () => {
        if (!jobRef.current) return;
        const abort = new AbortController(); controller.current = abort;
        const result = await runDirectorBuild(jobRef.current, scene, save, abort.signal, workbenchRequest, setStatus);
        abort.signal.throwIfAborted(); if (mounted.current) { apply(result); clearJob(); if (!result.warnings.length) onComplete?.(); }
    });
    const render = (kind: 'image' | 'video') => act(async () => {
        const data = requireReply(await workbenchRequest({ action: 'director-export', projectId, nodeId, workspace, kind, frame: 0, longEdge: '1280', storyboard: kind === 'video' }));
        if (!data.mediaUrl) throw new Error('即梦没有返回导出文件');
        setOutput({ url: mediaUrl(data.mediaUrl), kind });
    });
    const dropdownProps = { scopeId: 'jimeng-director', isDark: true, activeDropdown, setActiveDropdown, translateLabels: false,
        menuPlacement: 'auto' as const, trackAnchorAnimation: false, maxMenuHeight: 280, menuZIndex: 100100,
        buttonClassName: '!rounded-xl !border-white/10 !bg-[#252525] !px-3 !py-2 !text-zinc-200',
        menuClassName: 'jimeng-director-select-menu !rounded-2xl !border-white/10', };
    return <section className="mt-3 space-y-3 rounded-2xl border border-white/10 p-4 text-xs text-zinc-400" aria-label="即梦导演台 CLI">
        <p>LLM 生成基础白模和运镜，经即梦保存、读回后导入本地。运镜按采样关键帧同步。请先选择即梦画布；新生成会创建独立导演台。</p>
        <div className="flex flex-wrap gap-2">
            <NodeParamDropdown {...dropdownProps} dropdownType="project" ariaLabel="即梦画布" className="min-w-0 flex-1" disabled={disabled || !!job} value={projectId}
                options={[{ value: '', label: '选择即梦画布' }, ...projects.map(p => ({ value: p.projectId, label: p.name }))]}
                onSelect={value => { setProjectId(value); setNodeId(''); setNodes([]); setMore(false); setOutput(null); }} />
            <button type="button" className={inputClass} disabled={disabled} onClick={() => void act(() => loadProjects())}>刷新画布</button>
            <button type="button" className={inputClass} disabled={disabled || !projectId} onClick={() => void act(async () => {
                const url = projects.find(p => p.projectId === projectId)?.webUrl || (scene.jimengDirector?.projectId === projectId ? scene.jimengDirector.webUrl : undefined);
                if (!url || !/^https:\/\/jimeng\.jianying\.com\//.test(url)) throw new Error('请先刷新即梦画布链接');
                const { openUrl } = await import('@tauri-apps/plugin-opener'); await openUrl(url);
            })}>在即梦中打开</button>
            {cursor && <button type="button" className={inputClass} disabled={disabled} onClick={() => void act(() => loadProjects(cursor))}>更多画布</button>}
        </div>
        <div className="flex flex-wrap gap-2">
            <NodeParamDropdown {...dropdownProps} dropdownType="node" ariaLabel="即梦导演台节点" className="min-w-0 flex-1" disabled={disabled} value={nodeId}
                options={[{ value: '', label: '选择已有导演台' }, ...(nodeId && !nodes.some(n => n.nodeId === nodeId) ? [{ value: nodeId, label: nodeId }] : []),
                    ...nodes.filter((n: any) => n.type === 'external').map(n => ({ value: n.nodeId, label: `${n.title || '导演台'} · ${n.nodeId.slice(-6)}` }))]}
                onSelect={value => { setNodeId(value); setOutput(null); }} />
            <button type="button" className={inputClass} disabled={disabled || !projectId} onClick={() => void act(() => loadNodes())}>读取节点</button>
            {more && <button type="button" className={inputClass} disabled={disabled} onClick={() => void act(() => loadNodes(nodes.length))}>更多节点</button>}
            <NodeParamDropdown {...dropdownProps} dropdownType="workspace" ariaLabel="即梦导演台工作区" disabled={disabled} value={workspace}
                options={[{ value: 'performance', label: '演出' }, { value: 'staging', label: '摆拍' }]}
                onSelect={value => { setWorkspace(value as typeof workspace); setOutput(null); }} />
            <button type="button" className={inputClass} disabled={disabled || !nodeId} onClick={() => void act(async () => {
                const result = await readJimengDirector(projectId, nodeId, scene, workspace); apply(result); if (mounted.current && !result.warnings.length) onComplete?.();
            })}>导入可编辑场景</button>
        </div>
        {job && <div className={`space-y-2 rounded-xl p-3 ${disabled ? 'bg-white/5 text-zinc-300' : 'bg-amber-500/10 text-amber-200'}`}><p>{disabled ? '正在同步' : '原任务已保留'}：{job.title} · 已保存 {job.nextBatch}/{job.batches.length} 批。{!disabled && '可恢复原任务继续。'}</p>
            <button type="button" className={inputClass} disabled={disabled} onClick={() => void resume()}>恢复原任务</button>{' '}
            <button type="button" className={inputClass} disabled={disabled} onClick={() => { if (window.confirm('确认已在即梦核对原任务？结束记录不会删除远端草稿；之后生成会创建新的导演台。')) clearJob(); }}>已核对，结束原任务记录</button>
        </div>}
        <div className="flex flex-wrap gap-2"><button type="button" className={inputClass} disabled={disabled || !nodeId} onClick={() => void render('image')}>导出即梦截图</button><button type="button" className={inputClass} disabled={disabled || !nodeId || workspace !== 'performance'} onClick={() => void render('video')}>导出即梦视频</button></div>
        {output && <div>{output.kind === 'image' ? <img className="max-h-40" src={output.url} alt="即梦镜头预览" /> : <video className="max-h-40" src={output.url} controls />}
            <div className="mt-2 flex gap-2"><button type="button" className={inputClass} disabled={disabled} onClick={() => void act(async () => {
                const { getBlobFromUrl } = await import('../../../hooks/useGeneration/helpers');
                const { downloadBlobToUserFolder } = await import('../../../utils/lightboxDownload');
                const blob = await getBlobFromUrl(output.url, { compressForApi: false });
                const result = await downloadBlobToUserFolder(blob, `即梦导演台.${output.kind === 'image' ? 'png' : 'mp4'}`, output.kind);
                if (!result.ok) throw new Error(result.error || '下载未完成');
            })}>下载文件</button>
                {(onSendMedia || output.kind === 'image' && onSendImage) && <button type="button" className={inputClass} disabled={disabled} onClick={() => void act(async () => {
                    if (onSendMedia) await onSendMedia(output.url, output.kind, '即梦导演台');
                    else await onSendImage?.(output.url, '即梦导演台');
                    setStatus('导出结果已发送到当前画布');
                })}>发送到当前画布</button>}</div>
        </div>}
        {status && <p role="status">{status}</p>}{warnings.length > 0 && <><ul className="list-inside list-disc text-amber-200">{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul><button type="button" className={inputClass} onClick={onComplete}>返回场景</button></>}{error && <p role="alert" className="whitespace-pre-wrap text-red-300">{error}</p>}
        <p className="text-[10px] text-zinc-500">导入会替换当前布景，可撤销。导出的图片和视频来自即梦保存版本；本地后续编辑请使用本地导演台导出。</p>
    </section>;
});
JimengDirectorPanel.displayName = 'JimengDirectorPanel';
