import { RoundedSelect } from '../../components/UI/RoundedSelect';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Film, RefreshCw } from 'lucide-react';
import type { HistoryItem } from '../../types';
import { applyMediaReply, mediaUrl, requireReply, workbenchRequest, type MediaJob } from './jimengWorkbench';
import { DirectorPanel } from './DirectorPanel';
import './jimengWorkbench.css';

const JOBS_KEY = 'atelier.jimeng-workbench.jobs.v1';
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);
function readJobs(): MediaJob[] {
    try { const value = JSON.parse(localStorage.getItem(JOBS_KEY) || '[]'); return Array.isArray(value) ? value.filter(j => j.request?.submitId && j.request?.projectId) : []; } catch { return []; }
}

export default function JimengWorkbenchWorkspace({ host, onBack, setHistory, onSendToCanvas }: {
    host: HTMLElement | null; onBack: () => void; setHistory: Dispatch<SetStateAction<HistoryItem[]>>; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    const [projects, setProjects] = useState<any[]>([]), [cursor, setCursor] = useState('');
    const [projectId, setProjectId] = useState(() => localStorage.getItem('atelier.jimeng-workbench.project') || '');
    const [nodes, setNodes] = useState<any[]>([]), [more, setMore] = useState(false);
    const [jobs, setJobs] = useState<MediaJob[]>(readJobs), jobsRef = useRef(jobs);
    const [busy, setBusy] = useState(''), lock = useRef(false), [notice, setNotice] = useState(''), [error, setError] = useState('');
    const validProject = projects.some(p => p.projectId === projectId);
    const saveJobs = (next: MediaJob[]) => { localStorage.setItem(JOBS_KEY, JSON.stringify(next)); jobsRef.current = next; setJobs(next); };
    const updateJob = (job: MediaJob) => saveJobs([job, ...jobsRef.current.filter(j => j.request.submitId !== job.request.submitId)]);
    const act = async (label: string, action: () => Promise<void>) => {
        if (lock.current) return;
        lock.current = true; setBusy(label); setError(''); setNotice('');
        try { await action(); } catch (e) { setError(errorText(e)); } finally { lock.current = false; setBusy(''); }
    };
    const loadProjects = async (nextCursor = '') => {
        const data = requireReply(await workbenchRequest({ action: 'projects', cursor: nextCursor }));
        setProjects(old => nextCursor ? [...old, ...data.items] : data.items);
        setCursor(data.hasMore ? data.nextCursor : '');
    };
    const loadNodes = async (offset = 0) => {
        const data = requireReply(await workbenchRequest({ action: 'nodes', projectId, offset }));
        setNodes(old => offset ? [...old, ...data.items] : data.items); setMore(data.hasMore);
    };
    useEffect(() => { void act('正在读取即梦画布…', () => loadProjects()); }, []);
    useEffect(() => { setNodes([]); if (projectId && validProject) void act('正在读取素材…', () => loadNodes()); }, [projectId, validProject]);
    const query = async (job: MediaJob) => {
        const reply = await workbenchRequest({ action: 'query', projectId: job.request.projectId, submitId: job.request.submitId, kind: job.kind });
        updateJob(applyMediaReply(job, reply));
    };
    useEffect(() => {
        const timer = window.setInterval(() => {
            const job = jobsRef.current.find(j => j.phase === 'submitted');
            if (job && !lock.current) void act('正在查询处理进度…', () => query(job));
        }, 15000);
        return () => window.clearInterval(timer);
    }, []);
    const approve = async (job: MediaJob) => {
        const { ask } = await import('@tauri-apps/plugin-dialog');
        if (!await ask(`${job.label}：最多使用 ${job.ceiling} 积分。是否继续？`, { title: '确认即梦积分', kind: 'warning' })) return;
        const pending = { ...job, phase: 'submitted' as const }; updateJob(pending);
        try { updateJob(applyMediaReply(pending, await workbenchRequest({ ...job.request, creditCeiling: job.ceiling }))); }
        catch (e) { updateJob({ ...pending, error: `提交结果待确认：${errorText(e)}。请查询原任务。` }); }
    };
    const saveResult = async (url: string, outputKind: 'image' | 'video', id: string, label: string, send: boolean) => {
        const { getBlobFromUrl } = await import('../../hooks/useGeneration/helpers');
        const blob = await getBlobFromUrl(mediaUrl(url), { compressForApi: false });
        if (!send) {
            const { downloadBlobToUserFolder } = await import('../../utils/lightboxDownload');
            const saved = await downloadBlobToUserFolder(blob, `${label}.${outputKind === 'image' ? 'png' : 'mp4'}`, outputKind);
            if (!saved.ok) throw new Error(saved.error || '保存未完成'); setNotice(saved.hint); return;
        }
        const { storeModelMedia, outputModelHistory } = await import('../hd2dOptimize/hd2dOptimizeRuntime');
        const media = await storeModelMedia(blob, `${label}.${outputKind === 'image' ? 'png' : 'mp4'}`, id);
        const item: HistoryItem = { ...outputModelHistory(media), id, type: outputKind, url: media.url || mediaUrl(url), time: new Date().toLocaleTimeString(), timestamp: Date.now(), status: 'completed', progress: 100, modelName: `即梦 · ${label}`, prompt: label };
        setHistory(old => [item, ...old.filter(i => i.id !== id)]);
        const { persistHistoryToStorage } = await import('../../utils/historyPersistence');
        await persistHistoryToStorage([item], { force: true });
        if (await onSendToCanvas?.([item]) === false) throw new Error('已保存历史，发送到画布未完成，请重试');
        setNotice('结果已保存并发送到当前画布。');
    };
    if (!host) return null;
    return createPortal(<section className="jm-workbench">
        <header><button onClick={onBack} aria-label="返回工具箱"><ArrowLeft size={18} /></button><div><h1><Film size={22} /> 即梦工作台</h1><p>即梦画布 CLI · 素材处理与导演台</p></div></header>
        <div className="jm-row"><label>即梦画布<RoundedSelect aria-label="即梦画布" disabled={!!busy} value={validProject ? projectId : ''} onValueChange={selectedValue => { localStorage.setItem('atelier.jimeng-workbench.project', selectedValue); setProjectId(selectedValue); }}><option value="">选择操作的即梦画布</option>{projects.map(p => <option key={p.projectId} value={p.projectId}>{p.name}</option>)}</RoundedSelect></label><button disabled={!!busy} onClick={() => void act('正在刷新画布…', () => loadProjects())}><RefreshCw size={15} />刷新</button>{cursor && <button disabled={!!busy} onClick={() => void act('正在读取更多画布…', () => loadProjects(cursor))}>更多画布</button>}</div>
        {busy && <p role="status">{busy}</p>}{error && <p role="alert" className="jm-error">{error}</p>}{notice && <p role="status">{notice}</p>}
        {more && <button disabled={!!busy} onClick={() => void act('正在读取更多素材…', () => loadNodes(nodes.length))}>更多素材</button>}
        <DirectorPanel key={projectId} projectId={validProject ? projectId : ''} nodes={nodes} busy={!!busy} act={act} refresh={loadNodes} onMedia={saveResult} canSend={!!onSendToCanvas} />
        {!!jobs.length && <section className="jm-card"><h2>处理记录</h2>{jobs.map(job => <article className="jm-job" key={job.request.submitId}><div className="jm-row"><strong>{job.label}</strong><span>{({ submitted: '处理中 / 待确认', confirmation: '待确认积分', failed: '未完成', succeeded: '已完成' })[job.phase]}</span><small>{projects.find(p => p.projectId === job.request.projectId)?.name || job.request.projectId}</small>{job.phase === 'confirmation' && <button disabled={!!busy} onClick={() => void act('正在确认积分…', () => approve(job))}>确认最多 {job.ceiling} 积分</button>}{job.phase === 'confirmation' && <button disabled={!!busy} onClick={() => void act('正在放弃报价…', async () => updateJob({ ...job, phase: 'failed', error: '已放弃报价，未提交处理' }))}>放弃报价</button>}{job.phase === 'submitted' && <button disabled={!!busy} onClick={() => void act('正在查询原任务…', () => query(job))}>查询进度</button>}</div>{job.error && <p className="jm-error">{job.error}</p>}{job.urls?.map((url, i) => <div key={url} className="jm-result">{job.kind === 'image' ? <img src={mediaUrl(url)} alt={job.label} /> : <video src={mediaUrl(url)} controls preload="metadata" />}<div className="jm-row"><button disabled={!!busy} onClick={() => void act('正在保存结果…', () => saveResult(url, job.kind, `${job.request.submitId}-${i}`, job.label, false))}>下载</button><button disabled={!!busy || !onSendToCanvas} onClick={() => void act('正在发送到画布…', () => saveResult(url, job.kind, `${job.request.submitId}-${i}`, job.label, true))}>发送到画布</button></div></div>)}</article>)}</section>}
    </section>, host);
}
