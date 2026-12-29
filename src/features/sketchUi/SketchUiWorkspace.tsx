import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, FileImage, FolderOpen, History, Layers, Paintbrush, Plug, RotateCcw, Square, Upload } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { stableDocumentSessionId } from '../../app/canvasAgent/canvasAgentDocumentSession';
import { listProjects, type ProjectMeta } from '../../utils/projectStore';
import { stageConvertFiles } from '../fileConvert/fileConvert';
import { readCanvasMcpImageModels } from '../../app/canvasAgent/canvasMcpHost';
import { readFileAsBlob } from '../../utils/tauriBinaryIpc';
import { makeSketchWorkdir, runSketchAgent, sketchJob } from './sketchBridge';
import { useProductionApiGatewayState } from '../../stores/productionApiGatewayStore';
import { probeSketchCanvas } from './sketchMcp';
import SketchHistoryDialog from './SketchHistoryDialog';
import '../eightDirections/eightDirections.css';
import './sketchUi.css';

type Version = { version: number; planVersion: number; path: string; nodeId?: string; taskId?: string; decision?: string; reason?: string };
type Layer = {
    id: string; name: string; kind: 'image' | 'text' | 'shape'; x: number; y: number; width: number; height: number;
    group?: string; planVersion?: number; prompt?: string; text?: string; color?: string; versions: Version[];
    status: 'planned' | 'pending' | 'approved' | 'rejected'; approvedVersion?: number;
};
type Job = {
    title: string; brief: string; width: number; height: number; styleSkill: string; projectId: string;
    documentSessionId: string; model?: string; channel?: string; revision: number; sourcePath?: string; layers: Layer[]; styleGuide?: string; layoutNotes?: string;
};
const savedKey = 'atelier.sketch-ui.last-workdir';
const AgentConnectionDialog = lazy(() => import('../../components/Header/AgentConnectionDialog'));
const statusText = { planned: '待绘制', pending: '待审图', approved: '已通过', rejected: '需重画' };
const kindText = { image: '绘画', text: '文字', shape: '形状' };
const filename = (p: string) => p.split(/[\\/]/).pop() || p;
const jobFile = (dir: string, file?: string) => !file ? '' : /^([a-z]:[\\/]|[\\/])/i.test(file) ? file : dir + '/' + file;
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);

export default function SketchUiWorkspace({ host, projectId, isDark, onHistoryCleared, onBack, onOpenPsd }: {
    host: HTMLElement | null; projectId: string | null; onBack: () => void; onOpenPsd: (path: string) => void;
    isDark: boolean; onHistoryCleared: (ids: string[]) => void;
}) {
    const [canvases, setCanvases] = useState<ProjectMeta[]>([]), [target, setTarget] = useState('');
    const [title, setTitle] = useState(''), [brief, setBrief] = useState(''), [source, setSource] = useState('');
    const [skill, setSkill] = useState('atelier-game-ui-psd'), [model, setModel] = useState('');
    const [models, setModels] = useState<Awaited<ReturnType<typeof readCanvasMcpImageModels>>>([]), [modelError, setModelError] = useState('');
    const [width, setWidth] = useState('750'), [height, setHeight] = useState('1334');
    const [workdir, setWorkdir] = useState(''), [job, setJob] = useState<Job | null>(null);
    const [selected, setSelected] = useState(''), [pickedVersion, setPickedVersion] = useState(0), [reason, setReason] = useState('');
    const [view, setView] = useState<'source' | 'composition' | 'layer'>('source');
    const [imageUrl, setImageUrl] = useState(''), [preview, setPreview] = useState('');
    const [psd, setPsd] = useState(''), [busy, setBusy] = useState(''), [notice, setNotice] = useState('');
    const [agentStatus, setAgentStatus] = useState(''), [running, setRunning] = useState(false);
    const lock = useRef(false), controller = useRef<AbortController | null>(null);
    const initialDir = useRef(localStorage.getItem(savedKey) || '');
    const canvasId = job?.projectId || target || projectId || '';
    const sessionId = job?.documentSessionId || (canvasId ? stableDocumentSessionId(canvasId) : '');
    const [panel, setPanel] = useState<'mcp' | 'history' | null>(null);
    const { settings } = useProductionApiGatewayState();
    const readable = settings.enabled && settings.scopes.includes('read');
    const writable = settings.scopes.includes('run') && settings.scopes.includes('control');
    const [probe, setProbe] = useState<{ id: string; ok: boolean; detail: string } | null>(null);
    const scopeKey = JSON.stringify([canvasId, sessionId]);
    const verified = readable && probe?.id === scopeKey && probe.ok;
    const connectionText = !canvasId ? '未选画布' : !readable ? '未开启' : probe?.id !== scopeKey ? '检查中' : verified ? writable ? '可生成' : '只读' : '未连通';
    const sourcePath = jobFile(workdir, job?.sourcePath || source);
    const layers = job?.layers || [];
    const selectedLayer = layers.find(l => l.id === selected) || layers[layers.length - 1];
    const versions = selectedLayer?.versions || [];
    const version = versions.find(v => v.version === pickedVersion) || versions[versions.length - 1];
    const latest = !!version && version === versions[versions.length - 1] && version.planVersion === selectedLayer?.planVersion;
    const currentModel = models.find(m => m.id === model);
    const picturePath = view === 'source' ? sourcePath : view === 'composition' ? preview : jobFile(workdir, version?.path);
    const approvedImages = layers.filter(l => l.kind === 'image' && l.status === 'approved').length;
    const imageCount = layers.filter(l => l.kind === 'image').length;
    const canExport = !!layers.length && approvedImages === imageCount;
    const validSize = [width, height].every(n => Number.isInteger(+n) && +n > 0 && +n <= 8192) && +width * +height <= 32_000_000;
    function sync(r: Awaited<ReturnType<typeof sketchJob>>) {
        setJob(r.job); setPreview(jobFile(r.workdir, r.previewPath)); setPsd(jobFile(r.workdir, r.psdPath));
    }

    useEffect(() => {
        setProbe(null);
        if (!host || !canvasId || !readable || panel === 'mcp') return;
        let active = true, inFlight = false, retry = 0, delay = 2500;
        const abort = new AbortController();
        async function check() {
            if (inFlight || document.hidden) return;
            window.clearTimeout(retry);
            inFlight = true;
            try {
                const name = await probeSketchCanvas(canvasId, sessionId, AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]));
                if (active) { setProbe({ id: scopeKey, ok: true, detail: name }); delay = 2500; }
            } catch (e) {
                if (active) {
                    setProbe({ id: scopeKey, ok: false, detail: errorText(e) });
                    retry = window.setTimeout(check, delay); delay = Math.min(delay * 2, 30000);
                }
            }
            finally { inFlight = false; }
        }
        void check();
        window.addEventListener('focus', check);
        document.addEventListener('visibilitychange', check);
        return () => { active = false; abort.abort(); window.clearTimeout(retry); window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); };
    }, [host, canvasId, sessionId, scopeKey, readable, writable, panel === 'mcp']);

    useEffect(() => {
        if (!host) return;
        let active = true;
        listProjects().then(rows => { if (active) setCanvases(rows); }).catch(e => { if (active) setNotice(errorText(e)); });
        return () => { active = false; };
    }, [host]);
    useEffect(() => {
        const dir = initialDir.current;
        if (!dir) return;
        let live = true;
        sketchJob('get', dir).then(r => { if (live && initialDir.current === dir) { setWorkdir(dir); sync(r); } })
            .catch(e => { if (live) setNotice('未能恢复上次任务。' + errorText(e)); });
        return () => { live = false; };
    }, []);
    useEffect(() => {
        setImageUrl('');
        if (!host || !picturePath) return;
        let live = true, url = '';
        readFileAsBlob(picturePath).then(blob => { if (live) { url = URL.createObjectURL(blob); setImageUrl(url); } })
            .catch(e => { if (live) setNotice('预览读取失败。' + errorText(e)); });
        return () => { live = false; if (url) URL.revokeObjectURL(url); };
    }, [host, picturePath]);
    useEffect(() => {
        setModels([]); setModelError('');
        if (!host || !canvasId || job) return;
        let live = true;
        readCanvasMcpImageModels(canvasId, stableDocumentSessionId(canvasId)).then(rows => { if (live) setModels(rows); })
            .catch(e => { if (live) setModelError(errorText(e)); });
        return () => { live = false; };
    }, [host, canvasId, !!job]);
    useEffect(() => {
        if (!host || !workdir || !running) return;
        let live = true, reader = false;
        const timer = window.setInterval(async () => {
            if (reader) return;
            reader = true;
            try { const r = await sketchJob('get', workdir); if (live) sync(r); }
            catch (e) { if (live) setNotice(errorText(e)); }
            finally { reader = false; }
        }, 2500);
        return () => { live = false; window.clearInterval(timer); };
    }, [host, workdir, running]);
    useEffect(() => () => controller.current?.abort(), []);

    async function action(label: string, task: () => Promise<void>) {
        if (lock.current) return;
        lock.current = true; setBusy(label); setNotice('');
        try { await task(); } catch (e) { setNotice(errorText(e)); }
        finally { lock.current = false; setBusy(''); }
    }
    function chooseLayer(l: Layer) {
        setSelected(l.id); setPickedVersion(0); setReason(''); setView('layer');
    }
    function clearResult() { setPsd(''); setPreview(''); }
    function adopt(dir: string, r: Awaited<ReturnType<typeof sketchJob>>) {
        initialDir.current = dir; localStorage.setItem(savedKey, dir);
        setWorkdir(dir); sync(r); setSelected(''); setPickedVersion(0); setReason(''); setView('source');
    }
    function newJob() {
        initialDir.current = ''; localStorage.removeItem(savedKey); setWorkdir(''); setJob(null); setSelected('');
        setTitle(''); setBrief(''); setSource(''); setAgentStatus(''); setNotice(''); setReason(''); clearResult(); setView('source');
    }
    const pickImage = () => action('读取草图', async () => {
        const path = await open({ multiple: false, filters: [{ name: '草图', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
        if (typeof path === 'string') { setSource(path); setView('source'); }
    });
    const stageImage = (file?: File) => {
        if (!file || job || busy) return;
        void action('读取草图', async () => {
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('请选择 PNG、JPG 或 WebP 草图。');
            const [path] = await stageConvertFiles([file]); setSource(path); setView('source');
        });
    };
    async function agent(dir: string, stage: 'plan' | 'paint', layerId?: string) {
        const abort = new AbortController(); controller.current = abort; setRunning(true); setAgentStatus('正在连接 Agent…');
        try {
            const summary = await runSketchAgent(dir, { stage, layerId, signal: abort.signal, onStatus: setAgentStatus });
            setAgentStatus(summary || 'Agent 已结束。');
        } finally {
            try { sync(await sketchJob('get', dir)); }
            finally { controller.current = null; setRunning(false); }
        }
    }
    const plan = () => action('规划图层', async () => {
        let dir = workdir;
        if (!job) {
            if (!canvasId || !validSize || !skill.trim() || (!source && !brief.trim())) throw new Error('请填写草图、画布、风格技能和有效的设计尺寸。');
            if (model && !currentModel) throw new Error('指定模型已不在此画布的可用列表中，请重新选择。');
            dir = await makeSketchWorkdir();
            const r = await sketchJob('init', dir, { title: title.trim() || (source ? filename(source).replace(/\.[^.]+$/, '') : '游戏界面'),
                width: +width, height: +height, brief: brief.trim(), model: currentModel?.id, channel: currentModel?.endpointId || currentModel?.channel,
                styleSkill: skill.trim(), projectId: canvasId, documentSessionId: stableDocumentSessionId(canvasId), sourcePath: source || undefined });
            adopt(dir, r);
        }
        await agent(dir, 'plan');
    });
    const paint = (layerId?: string) => action(layerId ? '绘制选中层' : '逐层精绘', async () => {
        clearResult(); await agent(workdir, 'paint', layerId);
    });
    const review = (decision: 'approve' | 'reject') => action('保存审图意见', async () => {
        if (!selectedLayer || !version) return;
        const r = await sketchJob('review', workdir, { layerId: selectedLayer.id, version: version.version, decision,
            reason: reason.trim() || '人工复核通过', expectedRevision: job?.revision, requestId: crypto.randomUUID() });
        sync(r); setReason(''); setNotice(decision === 'approve' ? '已采用此版。' : '已记录退回原因，可仅重画这一层。');
    });
    const compose = () => action('生成整屏预览', async () => {
        const r = await sketchJob('preview', workdir);
        if (!r.previewPath) throw new Error('未收到合成预览。');
        sync(r); setView('composition');
    });
    const exportPsd = () => action('写入分层 PSD', async () => {
        const r = await sketchJob('export', workdir);
        if (!r.psdPath) throw new Error('未收到导出的 PSD 路径。');
        sync(r); setNotice('已写入分层 PSD。');
    });
    const loadExisting = () => action('打开任务', async () => {
        const dir = await open({ directory: true, multiple: false, title: '选择 UI 草图精绘任务目录' });
        if (typeof dir !== 'string') return;
        const r = await sketchJob('get', dir); adopt(dir, r); setAgentStatus('');
    });
    const refresh = () => action('刷新任务', async () => { sync(await sketchJob('get', workdir)); });
    if (!host) return null;
    return createPortal(<section className="ed-workspace sku" aria-label="UI 草图精绘" onPaste={e => {
        const f = e.clipboardData.files[0]; if (!job && f?.type.startsWith('image/')) { e.preventDefault(); stageImage(f); }
    }}>
        <header className="ed-header"><button className="ed-icon" aria-label="返回游戏工具" onClick={onBack}><ArrowLeft size={18}/></button>
            <Paintbrush size={21}/><div><h1>UI 草图精绘</h1><p>游戏工具 · 草图 / 独立图层 / Unity UI</p></div>
            <button aria-label={`连接 MCP · ${connectionText}`} title={probe?.id === scopeKey ? probe.detail : '配置 Agent 与目标画布的连接'} onClick={() => setPanel('mcp')}><Plug size={14}/>连接 MCP <small className="sku-link-state" data-ready={verified || undefined}>{connectionText}</small></button>
            <button onClick={() => setPanel('history')}><History size={14}/>生成历史</button>
            <button onClick={loadExisting} disabled={!!busy}><FolderOpen size={14}/>打开任务</button>
            {job && <button onClick={newJob} disabled={!!busy}>新建任务</button>}
        </header>
        <div className="sku-body"><aside className="sku-input">
            <h2><span>01</span> 草图与风格</h2>
            <fieldset disabled={!!job || !!busy}>
                <label>界面名称<input value={job?.title ?? title} placeholder="例如：副本界面" onChange={e => setTitle(e.target.value)}/></label>
                <label>策划草图与说明<textarea rows={5} value={job?.brief ?? brief} onChange={e => setBrief(e.target.value)} placeholder="粘贴文字线框、界面文案或布局说明，也可以上传草图。" /></label>
                <div className="sku-file" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); stageImage(e.dataTransfer.files[0]); }}>
                    <button type="button" onClick={pickImage} title={sourcePath || undefined}><Upload size={14}/>{sourcePath ? filename(sourcePath) : '选择或拖入草图'}</button>
                    {source && !job && <button aria-label="移除草图" onClick={() => setSource('')}>×</button>}
                </div>
                <label>目标画布<select value={canvasId} onChange={e => setTarget(e.target.value)}>
                    <option value="" disabled>选择一个画布</option>
                    {canvasId && !canvases.some(c => c.id === canvasId) && <option value={canvasId}>{canvasId}</option>}
                    {canvases.map(c => <option key={c.id} value={c.id}>{c.name}{c.id === projectId ? ' · 当前画布' : ''}</option>)}
                </select></label>
                <label>风格技能<input value={job?.styleSkill ?? skill} onChange={e => setSkill(e.target.value)} placeholder="技能名称或 SKILL.md 路径" /></label>
                <label>绘画模型与渠道<select value={job?.model ?? model} onChange={e => setModel(e.target.value)}>
                    <option value="">由 Agent 从画布可用模型中选取</option>
                    {job?.model && <option value={job.model}>{job.model} · {job.channel}</option>}
                    {!job && model && !currentModel && <option value={model}>当前不可用 · {model}</option>}
                    {!job && models.map(m => <option key={m.id} value={m.id}>{m.provider || m.modelName} · {m.channelLabel || m.channel} · {m.id}</option>)}
                </select>{modelError && !job && <small>读取模型列表失败。{modelError}</small>}</label>
                <div className="sku-size"><label>宽度 px<input type="number" min="1" max="8192" value={job?.width ?? width} onChange={e => setWidth(e.target.value)}/></label>
                <label>高度 px<input type="number" min="1" max="8192" value={job?.height ?? height} onChange={e => setHeight(e.target.value)}/></label></div>
            </fieldset>
            {(!job || !layers.length) && <button className="sku-primary" disabled={!!busy || (!job && (!canvasId || !skill.trim() || !validSize || (!!model && !currentModel) || (!source && !brief.trim())))} onClick={plan}>让 Agent 规划图层</button>}
            <p className="sku-muted">{job ? '任务已绑定目标画布。' : '规划只读取草图和风格稿，点击精绘后才提交绘画任务。'}</p>
            {job?.styleGuide && <details open><summary>本稿风格约定</summary><p>{job.styleGuide}</p></details>}
            {job?.layoutNotes && <details><summary>布局说明</summary><p>{job.layoutNotes}</p></details>}
        </aside>
        <main className="sku-stage"><div className="sku-bar"><h2><span>02</span> 设计预览</h2>
            <div className="sku-tabs"><button aria-pressed={view === 'source'} onClick={() => setView('source')}>草图</button>
            <button disabled={!layers.length || !!busy} aria-pressed={view === 'composition'} onClick={compose}>整屏试拼</button>
            <button disabled={!selectedLayer} aria-pressed={view === 'layer'} onClick={() => setView('layer')}>选中层</button></div></div>
            <div className="sku-frame" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); stageImage(e.dataTransfer.files[0]); }}>
                {imageUrl ? <img src={imageUrl} alt={view === 'source' ? '策划草图' : view === 'composition' ? '整屏合成预览' : selectedLayer?.name} /> :
                    view === 'source' && (job?.brief || brief) ? <pre>{job?.brief || brief}</pre> :
                    view === 'layer' && selectedLayer ? <div className="sku-placeholder"><Layers size={30}/><strong>{selectedLayer.name}</strong>
                        <p>{selectedLayer.kind === 'text' ? selectedLayer.text : selectedLayer.kind === 'shape' ? selectedLayer.color : '尚无独立图像候选。'}</p></div> :
                    <div className="sku-placeholder"><FileImage size={34} strokeWidth={1.2}/><strong>从一张策划草图开始</strong><p>上传界面线框图，或在左侧粘贴文本。</p></div>}
            </div>
            <div className="sku-actionbar">{running ? <button onClick={() => { controller.current?.abort(); setAgentStatus('已请求停止。已送出的绘画任务可能仍在画布执行。'); }}><Square size={12}/>停止 Agent</button> :
                <button className="sku-primary" disabled={!!busy || !layers.length || !imageCount || canExport} onClick={() => paint()}><Paintbrush size={14}/>开始逐层精绘</button>}
                <button disabled={!!busy || !canExport} onClick={exportPsd}>导出分层 PSD</button>
                <button disabled={!!busy || !psd} onClick={() => onOpenPsd(psd)}>转 Unity UI →</button>
            </div>
            {psd && <button className="sku-path" title={psd} onClick={() => void action('打开目录', async () => { await invoke('open_folder_in_explorer', { path: psd }); })}><FolderOpen size={13}/>{psd}</button>}
            <p className="sku-muted">精绘可能消耗所选绘画渠道的额度。已通过的图层随任务保留。</p>
        </main>
        <aside className="sku-layers"><div className="sku-bar"><h2><span>03</span> 分层与审图</h2>
            {job && <button className="ed-icon" title="读取最新任务状态" disabled={!!busy} onClick={refresh}><RotateCcw size={14}/></button>}</div>
            <small className="sku-muted">{layers.length} 个图层 · 绘画已通过 {approvedImages}/{imageCount}</small>
            {!layers.length && <p className="sku-muted">规划完成后，这里会列出图层、位置和绘制任务。</p>}
            <div className="sku-list">{[...layers].reverse().map(l => <button key={l.id} aria-pressed={selectedLayer?.id === l.id} onClick={() => chooseLayer(l)}>
                <i>{kindText[l.kind]}</i><b>{l.name}</b><small className={'sku-state-' + l.status}>{l.kind === 'image' ? statusText[l.status] : '可编辑'}</small></button>)}</div>
            {selectedLayer && <div className="sku-detail"><h3>{selectedLayer.name}</h3>
                <small>{[selectedLayer.group, selectedLayer.id].filter(Boolean).join(' / ')} · {selectedLayer.width} × {selectedLayer.height} · ({selectedLayer.x}, {selectedLayer.y})</small>
                <p>{selectedLayer.text || selectedLayer.prompt || selectedLayer.color}</p>
                {selectedLayer.kind === 'image' && <>
                    {!!versions.length && <label>候选版本<select value={version?.version} onChange={e => { setPickedVersion(+e.target.value); setView('layer'); }}>
                        {[...versions].reverse().map(v => <option key={v.version} value={v.version}>v{v.version} · {v.decision === 'approve' ? '通过' : v.decision === 'reject' ? '退回' : '待审'}</option>)}</select></label>}
                    {version?.reason && <p className="sku-feedback">{version.reason}</p>}
                    {version && <><label>审图意见<textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} placeholder="例如：按钮边缘太厚，按风格样张收窄。" /></label>
                        <div className="sku-buttons"><button disabled={!!busy || !latest || selectedLayer.status !== 'pending'} onClick={() => review('approve')}><Check size={13}/>采用此版</button>
                        <button disabled={!!busy || !latest || !reason.trim() || !['pending','approved'].includes(selectedLayer.status)} onClick={() => review('reject')}>退回此版</button></div></>}
                    <button disabled={!!busy || ['pending','approved'].includes(selectedLayer.status)} onClick={() => paint(selectedLayer.id)}><Paintbrush size={13}/>{versions.length ? '只重画这一层' : '只绘制这一层'}</button>
                </>}
            </div>}
        </aside></div>
        <footer className="sku-footer" role="status">{busy && <b>{busy}</b>} {notice || agentStatus || '准备就绪'}
            {workdir && <button title={workdir} onClick={() => void action('打开任务目录', async () => { await invoke('open_folder_in_explorer', { path: workdir }); })}><FolderOpen size={13}/>任务目录</button>}
        </footer>
        {panel === 'history' && <SketchHistoryDialog remembered={!!initialDir.current} onClose={() => setPanel(null)} onCleared={ids => {
            initialDir.current = ''; localStorage.removeItem(savedKey); onHistoryCleared(ids); setNotice('已清除本工具历史，任务文件已保留。');
        }}/>}
        {panel === 'mcp' && <Suspense fallback={null}><AgentConnectionDialog isDark={isDark} canvasActive={!!canvasId}
            sketchUiTarget={{ projectId: canvasId, documentSessionId: sessionId, title: job?.title || title || '游戏界面', styleSkill: job?.styleSkill || skill,
                width: job?.width ?? +width, height: job?.height ?? +height, brief, sourcePath,
                workdir: workdir || undefined, model: job?.model || currentModel?.id, channel: job?.channel || currentModel?.endpointId || currentModel?.channel }}
            onClose={() => setPanel(null)}/></Suspense>}
    </section>, host);
}
