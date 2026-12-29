import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowDown, ArrowUp, ChevronDown, Download, Eye, EyeOff, History, Layers, Loader2, Plus, RotateCcw, Scan, Scissors, Trash2, Upload, X } from 'lucide-react';
import type { HistoryItem } from '../../types';
import { apiConfigManager } from '../../config';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { createLayerSplitDraft } from '../../app/studioShell/studioLayerSplit';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import type { FalToolCanvasSender } from '../../app/studioShell/StudioFalToolWorkspace';
import { createHistoryTimeFields } from '../../utils/historySort';
import { addDeletedHistoryIds, addDeletedHistoryUrls, ensureHistorySqliteMigrated, persistHistoryToStorage } from '../../utils/historyPersistence';
import { teachingTag } from '../../utils/teachingMode';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { useStudioSidebarTheme } from '../../app/studioShell/studioSidebarTheme';
import { studioDesignTheme } from '../../app/studioShell/studioDesignThemes';
import { shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { withToolVisionChatModels } from '../../utils/toolVisionModels';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { getModelSettings, saveModelSettings } from '../../utils/modelSettingsMemory';
import { isRepairImageModel, newRepairLayer, readRepairDraft, repairImageControls, REPAIR_DRAFT_KEY, REPAIR_MAX_LAYERS, REPAIR_EXTRACTION_VERSION, type RepairProject, type RepairLayer, type RepairMedia, type RepairView } from './cutoutRepair';
import { exportRepairPsd, loadRepairImage, repairBlob, repairMediaUrl, saveRepairMedia, positionedRepairImage } from './repairMedia';
import { analyzeRepair, runRepair } from './repairRun';
import { REPAIR_WORKFLOW } from './repairWorkflow';
import { RepairStage } from './RepairStage';
import './cutoutRepair.css';

function RepairThumb({ media, name }: { media?: RepairMedia; name: string }) {
    const [url, setUrl] = useState('');
    useEffect(() => { let active = true; setUrl(''); if (media) void repairMediaUrl(media).then(u => { if (active) setUrl(u); }).catch(() => {}); return () => { active = false; }; }, [media?.url, media?.assetId]);
    return <span className="cr-thumb">{url ? <img src={url} alt={name} /> : <Layers size={18} />}</span>;
}

function RepairStatus({ busy, text, count, onStop }: { busy: boolean; text: string; count: number; onStop?: () => void }) {
    const [seconds, setSeconds] = useState(0);
    useEffect(() => {
        setSeconds(0);
        if (!busy) return;
        const started = Date.now(), timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
        return () => window.clearInterval(timer);
    }, [busy]);
    return <footer className="cr-status" aria-label="抠补处理状态">
        {busy ? <Loader2 className="cr-spin" size={14} aria-hidden="true" /> : <Scan size={14} aria-hidden="true" />}
        <span role="status" title={text}>{text}</span>
        <small>{busy ? `已用时 ${seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`}` : count ? `${count} 张结果已保存` : '草稿自动保存'}</small>
        {busy && onStop && <button onClick={onStop}>停止后续任务</button>}
    </footer>;
}

export default function CutoutRepairWorkspace({ host, runEditImage, history, setHistory, onBack, onSendToCanvas }: {
    host: HTMLElement | null; runEditImage: EditImageRunner; history: HistoryItem[];
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>; onBack: () => void; onSendToCanvas?: FalToolCanvasSender;
}) {
    const [project, setProject] = useState<RepairProject | null>(readRepairDraft);
    const [selected, setSelected] = useState('');
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState('');
    const [view, setView] = useState<RepairView>('source');
    const [layersOpen, setLayersOpen] = useState(true);
    const [propertiesOpen, setPropertiesOpen] = useState(true);
    const layerList = useRef<HTMLDivElement>(null);
    const [notice, setNotice] = useState('');
    const [historyOpen, setHistoryOpen] = useState(false);
    const [revision, setRevision] = useState(0);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    useOpenRouterSendPlatform();
    const picker = useRef<HTMLInputElement>(null);
    const controller = useRef<AbortController | null>(null);
    const lock = useRef(false);
    const alive = useRef(true);
    const projectRef = useRef(project); projectRef.current = project;
    const isDark = studioDesignTheme(useStudioSidebarTheme().mode)?.tone !== 'light';
    const report = (text: string) => {
        if (!alive.current) return;
        setStatus(text);
    };
    useEffect(() => { setView('source'); }, [project?.id]);
    useEffect(() => {
        const list = layerList.current, row = list?.querySelector<HTMLElement>('.cr-layer.is-selected');
        if (!list || !row || !layersOpen) return;
        const top = row.offsetTop, bottom = top + row.offsetHeight + (selected === 'background' ? 0 : 48);
        if (top < list.scrollTop) list.scrollTop = top;
        else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }, [selected, layersOpen, project?.layers]);
    useEffect(() => apiConfigManager.subscribe(() => setRevision(r => r + 1)), []);
    useEffect(() => { alive.current = true; return () => { alive.current = false; controller.current?.abort(); }; }, []);
    useEffect(() => {
        if (!project) return;
        try { localStorage.setItem(REPAIR_DRAFT_KEY, JSON.stringify(project)); }
        catch { setNotice('当前草稿保存失败，请先导出已完成图层。'); }
    }, [project]);
    const images = useMemo(() => apiConfigManager.getConfigsByType('Image').filter(isRepairImageModel), [revision]);
    const chats = useMemo(() => withToolVisionChatModels(
        apiConfigManager.getConfigsByType('Chat').filter(c => c.enabled !== false),
        [project?.chatModelId],
        { requireImages: true },
    ), [revision, project?.chatModelId]);
    const image = images.find(c => c.id === project?.imageModelId);
    const chat = chats.find(c => c.id === project?.chatModelId);
    const imageControls = repairImageControls(image?.id || '', project || undefined);
    const layer = project?.layers.find(l => l.id === selected);
    const completed = project?.layers.filter(l => l.enabled && l.output) || [];
    const enabled = project?.layers.filter(l => l.enabled) || [];
    const resultCount = completed.length + (project?.background ? 1 : 0);
    const records = history.filter(h => h.type === 'image' && h.status === 'completed' && (h.url || h._assetId || h._ossRemoteUrl)).slice(0, 60);
    const sessions = [...new Map(history.filter(h => h.studioTool === 'cutout-repair' && h.cutoutRepairProject)
        .map(h => [h.cutoutRepairProject!.id, h.cutoutRepairProject!] as const).reverse()).values()].reverse();
    const patch = (value: Partial<RepairProject>) => { if (!lock.current) setProject(p => p ? { ...p, ...value } : p); };
    const deleteSession = (sessionId: string) => {
        const removed = history.filter(item => item.studioTool === 'cutout-repair' && (item.cutoutRepairProject?.id === sessionId || item.sourceNodeId === sessionId));
        if (!removed.length) return;
        const ids = new Set(removed.map(item => String(item.id)));
        addDeletedHistoryIds(ids);
        addDeletedHistoryUrls(removed);
        setHistory(list => list.filter(item => !ids.has(String(item.id))));
        setNotice('已删除这条抠补记录');
    };
    const selectImageModel = (imageModelId: string) => {
        const memory = getModelSettings(imageModelId);
        const controls = repairImageControls(imageModelId, { imageResolution: memory?.gptImage2Resolution || memory?.resolution,
            imageQuality: memory?.gptImageQuality });
        patch({ imageModelId, imageResolution: controls.resolution, imageQuality: controls.quality });
    };
    const changeImageSetting = (field: 'imageResolution' | 'imageQuality', value: string) => {
        if (!image || lock.current) return;
        patch({ [field]: value });
        saveModelSettings(image.id, field === 'imageResolution' ? { resolution: value, gptImage2Resolution: value } : { gptImageQuality: value });
    };
    const selectLayer = (id: string) => { setSelected(id); setLayersOpen(true); setPropertiesOpen(true); };
    const changeLayer = (id: string, value: Partial<RepairLayer>, affectsPixels = true) => setProject(p => p && !lock.current ? { ...p,
        backgroundDirty: affectsPixels ? true : p.backgroundDirty,
        backgroundError: affectsPixels ? undefined : p.backgroundError,
        layers: p.layers.map(l => l.id === id ? { ...l, ...value, matte: affectsPixels ? undefined : l.matte, dirty: affectsPixels ? true : l.dirty, error: affectsPixels ? undefined : l.error } : l) } : p);
    const moveLayer = (id: string, direction: number) => setProject(p => {
        if (!p) return p;
        const layers = [...p.layers], index = layers.findIndex(l => l.id === id), to = index + direction;
        if (to < 0 || to >= layers.length) return p;
        [layers[index], layers[to]] = [layers[to], layers[index]]; return { ...p, layers };
    });
    const begin = () => {
        if (lock.current) return false;
        if (isStorageTransactionActive()) { setNotice('存储位置变更进行中，请稍后再试。'); return false; }
        lock.current = true; setBusy(true); setHistoryOpen(false); setNotice(''); return true;
    };
    const end = () => { lock.current = false; controller.current = null; if (alive.current) { setBusy(false); setStatus(''); } };
    const errorText = (e: unknown) => sanitizeGenerationApiErrorMessage(e instanceof Error ? e.message : typeof e === 'string' ? e : '操作未完成');

    const clearCurrentImage = () => {
        if (!project || !begin()) return;
        try {
            localStorage.removeItem(REPAIR_DRAFT_KEY);
            setProject(null); setSelected(''); setActiveDropdown(null);
            setLayersOpen(true); setPropertiesOpen(true);
            setNotice('已清空当前图，生成历史已保留。');
        } catch { setNotice('当前草稿清空失败，请重试。'); }
        finally { end(); }
    };

    const importImage = async (input: File | HistoryItem) => {
        if (!begin()) return;
        setStatus('正在保存原图…');
        try {
            if (input instanceof File && !/^image\/(png|jpeg|webp)$/.test(input.type)) throw new Error('请使用 PNG、JPG 或 WebP 图片');
            const url = input instanceof File ? URL.createObjectURL(input) : await repairMediaUrl({ url: input.originalUrl || input._ossRemoteUrl || input.url, assetId: input._assetId });
            let source: HTMLCanvasElement;
            try { source = await loadRepairImage({ url }); }
            finally { if (input instanceof File) URL.revokeObjectURL(url); }
            if (source.width * source.height > 16_777_216) throw new Error('原图超过 1600 万像素，请缩小后导入。');
            const id = crypto.randomUUID();
            const name = input instanceof File ? input.name.replace(/\.[^.]+$/, '') : (input.prompt || '图片').slice(0, 60);
            const media = await saveRepairMedia(await repairBlob(source), `${name}-原图`, id);
            if (!alive.current) return;
            const previous = createLayerSplitDraft();
            const next: RepairProject = { version: 1, id, name, source: media, width: source.width, height: source.height,
                layers: [], instruction: '', extract: true, fill: true,
                imageModelId: images.find(c => c.id === (project?.imageModelId || previous.imageModelId))?.id
                    || images.find(c => /gpt-image-2\.5/.test(c.modelName))?.id || images.find(c => /gpt-image-2/.test(c.modelName))?.id || images[0]?.id || '',
                chatModelId: chats.find(c => c.id === (project?.chatModelId || previous.chatModelId))?.id || chats[0]?.id || '',
                imageGroup: project?.imageGroup || previous.imageGroup, chatGroup: project?.chatGroup || previous.chatGroup,
                imageResolution: project?.imageResolution, imageQuality: project?.imageQuality };
            setProject(next); setSelected(''); setHistoryOpen(false);
        } catch (e) { if (alive.current) setNotice(errorText(e)); }
        finally { end(); }
    };

    const analyze = async () => {
        if (!project || !chat || !begin()) return;
        const snapshot = project, target = layer, c = new AbortController(); controller.current = c;
        setView('source'); report('LLM 正在识别目标与遮挡关系…');
        try {
            const layers = await analyzeRepair(snapshot, chat, c.signal, report, target);
            if (!alive.current || c.signal.aborted || projectRef.current?.id !== snapshot.id) return;
            setProject({ ...snapshot, layers: target ? snapshot.layers.map(l => l.id === target.id ? layers[0] : l) : layers,
                background: target ? snapshot.background : undefined, backgroundDirty: true, backgroundError: undefined }); setSelected(layers[0].id);
            const message = target ? `已识别「${layers[0].name}」，框选位置与其他图层已保留，可开始抠补。` : `已识别 ${layers.length} 个目标。可拖动调整框，或修改每层要求后开始抠补。`;
            report(message); setNotice(message);
        } catch (e) { if (alive.current) { const message = c.signal.aborted ? '已停止识别' : errorText(e); setNotice(message); report(message); } }
        finally { end(); }
    };

    const generate = async (only?: string) => {
        if (!project || !image || !enabled.length || !begin()) return;
        let working = structuredClone(project);
        const c = new AbortController(); controller.current = c;
        report('开始执行精细抠补规范 · 看图规划、图层提取、背景重建');
        const id = crypto.randomUUID(), started = Date.now();
        const pending: HistoryItem = { id, type: 'image', url: '', prompt: '智能抠补', modelName: image.modelName,
            studioTool: 'cutout-repair', status: 'generating', progress: 0, sourceNodeId: working.id, ...teachingTag(), ...createHistoryTimeFields(started) };
        setHistory(h => [pending, ...h]);
        const errors: string[] = [];
        let reviewWarning = '', backgroundRecord: HistoryItem | undefined;
        const current = () => alive.current && !c.signal.aborted && projectRef.current?.id === working.id;
        try {
            await ensureHistorySqliteMigrated();
            await runRepair({ project: working, config: image, chatConfig: chat, run: runEditImage, signal: c.signal, only,
                onStatus: message => { if (current()) report(message); },
                onPlan: layers => {
                    if (!current()) return;
                    working = { ...working, layers: working.layers.map(l => ({ ...l, description: layers.find(plan => plan.id === l.id)?.description ?? l.description })) };
                    setProject(working);
                },
                onMatte: (layerId, media) => {
                    if (!current()) return;
                    working = { ...working, layers: working.layers.map(l => l.id === layerId ? { ...l, matte: media, matteVersion: REPAIR_EXTRACTION_VERSION } : l) };
                    setProject(working);
                },
                onLayer: async (layerId, media) => {
                    if (!current()) return;
                    working = layerId === 'background' ? { ...working, background: media, backgroundDirty: false, backgroundError: undefined }
                        : { ...working, backgroundDirty: true, layers: working.layers.map(l => l.id === layerId ? { ...l, output: media, dirty: false, error: undefined } : l) };
                    const url = await repairMediaUrl(media);
                    if (!current()) return;
                    setProject(working);
                    if (layerId === 'background') setView('composite');
                    const name = layerId === 'background' ? '修复背景' : working.layers.find(l => l.id === layerId)!.name;
                    const result: HistoryItem = { ...pending, id: `${id}-${layerId}`, prompt: `智能抠补 · ${name}`, status: 'completed', progress: 100,
                        url, originalUrl: media.url || undefined, _assetId: media.assetId, width: working.width, height: working.height,
                        ...(media.assetId ? {} : { _ossRemoteUrl: media.url, _globalOssUrlOnly: true, ossUploaded: true }),
                        durationMs: Date.now() - started, cutoutRepairProject: structuredClone(working),
                        apiConfig: { modelId: image.id, baseUrl: apiConfigManager.getResolvedModelBaseUrl(image.id), apiKey: '' } };
                    // Save full metadata before the shared history setter compacts its in-memory copy.
                    await persistHistoryToStorage([result], { force: true });
                    if (layerId === 'background') backgroundRecord = result;
                    setHistory(h => [result, ...h]);
                },
                onReview: async warning => {
                    if (!current()) return;
                    reviewWarning = warning ? errorText(warning) : '';
                    working = { ...working, backgroundDirty: Boolean(warning), backgroundError: reviewWarning || undefined };
                    setProject(working);
                    if (backgroundRecord) {
                        const updated = { ...backgroundRecord, cutoutRepairProject: structuredClone(working) };
                        await persistHistoryToStorage([updated], { force: true });
                        setHistory(h => h.map(item => item.id === updated.id ? updated : item));
                    }
                },
                onError: (layerId, message) => {
                    if (!current()) return;
                    const safe = errorText(message); errors.push(safe);
                    working = layerId === 'background' ? { ...working, backgroundDirty: true, backgroundError: safe }
                        : { ...working, layers: working.layers.map(l => l.id === layerId ? { ...l, error: safe, dirty: true } : l) };
                    report(`${layerId === 'background' ? '背景' : working.layers.find(l => l.id === layerId)?.name} · ${safe}`);
                    setProject(working); setNotice(`${layerId === 'background' ? '背景' : working.layers.find(l => l.id === layerId)?.name}：${safe}`);
                } });
            if (current()) {
                const message = errors.length ? `有 ${errors.length} 项未完成，成功图层已保留，可单独重做。`
                    : reviewWarning ? `背景已保存，建议复查：${reviewWarning}` : '抠补完成。左键移动图层，或导出 PSD。';
                setNotice(message); report(message);
                if (working.background || working.layers.some(l => l.output)) setView('composite');
            }
            setHistory(h => errors.length ? h.map(item => item.id === id ? { ...item, status: 'failed', errorMsg: errors.join('\n'), cutoutRepairProject: working } : item) : h.filter(item => item.id !== id));
        } catch (e) {
            const message = c.signal.aborted ? '已停止后续任务，已完成图层已保留。' : errorText(e);
            if (alive.current) { setNotice(message); report(message); }
            setHistory(h => h.map(item => item.id === id ? { ...item, status: 'failed', errorMsg: message, cutoutRepairProject: working } : item));
        } finally { end(); }
    };

    const exportFile = async (kind: 'psd' | 'png') => {
        if (!project || !begin()) return;
        setStatus('正在导出…');
        try {
            const media = selected === 'background' ? project.background : layer?.output;
            if (kind === 'png' && !media) throw new Error('当前图层还未生成');
            const blob = kind === 'psd' ? await exportRepairPsd(project) : await repairBlob(await positionedRepairImage(media!, selected === 'background' ? undefined : layer?.offset));
            const result = await downloadBlobToUserFolder(blob, `${project.name}-${kind === 'psd' ? '智能抠补' : layer?.name || '修复背景'}.${kind}`, 'image');
            if (!result.ok) throw new Error(result.error);
            setNotice(`${kind.toUpperCase()} 已导出 · ${result.hint}`);
        } catch (e) { setNotice(errorText(e)); } finally { end(); }
    };

    const send = async () => {
        if (!project || !onSendToCanvas || !begin()) return;
        try {
            const list = [];
            for (const l of completed) {
                const media = l.offset?.x || l.offset?.y ? await saveRepairMedia(await repairBlob(await positionedRepairImage(l.output!, l.offset)), l.name, `${project.id}-${l.id}-moved-${Date.now()}`) : l.output!;
                list.push({ name: l.name, media });
            }
            if (project.background) list.push({ name: '修复背景', media: project.background });
            const items = await Promise.all(list.map(async ({ name, media }): Promise<HistoryItem> => ({ id: crypto.randomUUID(), type: 'image',
                ...createHistoryTimeFields(Date.now()), status: 'completed', url: await repairMediaUrl(media), originalUrl: media.url || undefined,
                _assetId: media.assetId, prompt: `${project.name} · ${name}`, modelName: '智能抠补', width: project.width, height: project.height, progress: 100 })));
            await onSendToCanvas(items); setNotice('已发送到画布');
        } catch (e) { setNotice(errorText(e)); } finally { end(); }
    };

    if (!host) return null;
    return createPortal(<section className="cr-workspace" aria-label="智能抠补">
        <header className="cr-header"><button className="cr-icon" onClick={onBack} aria-label="返回工具"><ArrowLeft size={18} /></button>
            <Scissors size={18} /><strong>智能抠补</strong><span className="cr-subtitle">识别 · 提取 · 补全</span>
            <div className="cr-view-tabs" role="group" aria-label="预览方式">
                {([['source', '原图 / 框选'], ['composite', '合成预览'], ['layer', '当前图层']] as const).map(([key, label]) =>
                    <button key={key} aria-pressed={view === key} onClick={() => setView(key)} disabled={!project || (key !== 'source' && !resultCount)}>{label}</button>)}
            </div><div className="cr-header-spacer" />
            <button onClick={() => setHistoryOpen(v => !v)} disabled={busy}><History size={15} />历史 / 素材</button>
            <button onClick={() => picker.current?.click()} disabled={busy}><Upload size={15} />{project ? '更换原图' : '上传图片'}</button>
            <button onClick={() => void send()} disabled={busy || !resultCount || !onSendToCanvas}>发送到画布</button>
            <button className="cr-primary" onClick={() => void exportFile('psd')} disabled={busy || !resultCount}><Download size={15} />导出 PSD</button>
            <input hidden ref={picker} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { if (e.target.files?.[0]) void importImage(e.target.files[0]); e.target.value = ''; }} />
        </header>
        <div className="cr-body"><RepairStage project={project} selected={selected} busy={busy} view={view} onView={setView} onSelect={selectLayer}
            onOffset={(id, offset) => changeLayer(id, { offset }, false)}
            onImport={file => void importImage(file)} onBox={(id, box) => changeLayer(id, { box })}
            onAdd={box => { if (!project || project.layers.length >= REPAIR_MAX_LAYERS) return; const l = newRepairLayer(box, `目标 ${project.layers.length + 1}`); patch({ layers: [...project.layers, l], backgroundDirty: true }); selectLayer(l.id); }} />
            <aside className="cr-sidebar"><div className="cr-source"><RepairThumb media={project?.source} name="原图" /><div><small>原图</small><strong>{project?.name || '还未导入图片'}</strong><span>{project ? `${project.width} × ${project.height} px` : 'PNG / JPG / WebP'}</span></div>
                <button className="cr-icon" aria-label="清空当前图" title="清空当前图及图层，保留生成历史" disabled={busy || !project} onClick={clearCurrentImage}><Trash2 size={15} /></button></div>
                <section className="cr-layers-panel" aria-label="图层面板"><div className="cr-plan-head">
                    <button className="cr-section-toggle" aria-expanded={layersOpen} aria-controls="cr-layers-content" onClick={() => setLayersOpen(v => !v)}><ChevronDown size={14} /><strong>图层</strong><span>{project?.layers.length || 0} 个目标</span></button>
                    <button className="cr-icon" aria-label="增加目标框" disabled={busy || !project || project.layers.length >= REPAIR_MAX_LAYERS} onClick={() => { if (!project) return; const l = newRepairLayer([.25, .25, .75, .75], `目标 ${project.layers.length + 1}`); patch({ layers: [...project.layers, l], backgroundDirty: true }); selectLayer(l.id); }}><Plus size={16} /></button></div>
                <div id="cr-layers-content" hidden={!layersOpen}><div className="cr-layer-list" ref={layerList} role="group" aria-label="图层列表">
                    {!project?.layers.length && <p className="cr-hint">让 LLM 识别画面，或在左侧框选要提取的目标。</p>}
                    {project?.layers.map((l, index) => <div className={`cr-layer ${selected === l.id ? 'is-selected' : ''}`} key={l.id}>
                        <button className="cr-layer-main" aria-pressed={selected === l.id} onClick={() => selectLayer(l.id)}><RepairThumb media={l.output} name={l.name} /><span><strong>{l.name}</strong><small>{l.error ? '生成失败，可重试' : l.output ? l.dirty ? '已调整 · 待重做' : !l.matte ? '旧版结果 · 可升级重做' : '透明图层已保存' : '待处理'} · {index + 1}</small></span></button>
                        <button className="cr-icon" aria-label={`${l.visible ? '隐藏' : '显示'} ${l.name}`} disabled={busy} onClick={() => changeLayer(l.id, { visible: !l.visible }, false)}>{l.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
                    </div>)}
                    <div className={`cr-layer cr-background ${selected === 'background' ? 'is-selected' : ''}`}>
                        <button className="cr-layer-main" aria-pressed={selected === 'background'} disabled={!project} onClick={() => selectLayer('background')}><RepairThumb media={project?.background} name="修复背景" /><span><strong>完整背景</strong><small>{project?.backgroundError ? project.background ? '背景已保留 · 建议复查' : '修复未完成 · 请重做' : project?.background ? project.backgroundDirty ? '目标有变更 · 待重做' : '背景已保存' : '移除选中目标，补齐遮挡区域'}</small></span></button>
                        <button className="cr-icon" aria-label={`${project?.backgroundVisible === false ? '显示' : '隐藏'} 完整背景`} disabled={busy || !project} onClick={() => patch({ backgroundVisible: project?.backgroundVisible === false })}>{project?.backgroundVisible === false ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                    </div>
                </div>
                {(layer || selected === 'background') && <div className="cr-properties"><div className="cr-editor-title">
                    <button className="cr-section-toggle" aria-expanded={propertiesOpen} aria-controls="cr-layer-properties" onClick={() => setPropertiesOpen(v => !v)}><ChevronDown size={13} /><span>图层属性 · {layer?.name || '完整背景'}</span></button>
                    {layer && <div>
                    <button className="cr-icon" aria-label="图层上移" disabled={busy || project!.layers[0].id === layer.id} onClick={() => moveLayer(layer.id, -1)}><ArrowUp size={14} /></button>
                    <button className="cr-icon" aria-label="图层下移" disabled={busy || project!.layers[project!.layers.length - 1]?.id === layer.id} onClick={() => moveLayer(layer.id, 1)}><ArrowDown size={14} /></button>
                    <button className="cr-icon" aria-label="删除目标" disabled={busy} onClick={() => { patch({ layers: project!.layers.filter(l => l.id !== layer.id), backgroundDirty: true }); setSelected(''); }}><Trash2 size={14} /></button></div>}</div>
                <div id="cr-layer-properties" hidden={!propertiesOpen}>{layer && <div className="cr-layer-editor">
                    <input aria-label="目标名称" value={layer.name} disabled={busy} onChange={e => changeLayer(layer.id, { name: e.target.value })} />
                    <textarea aria-label="目标说明" value={layer.description} disabled={busy} placeholder="描述要提取的对象，尤其是框内有多个对象时" onChange={e => changeLayer(layer.id, { description: e.target.value })} rows={2} />
                    <textarea aria-label="本层补充要求" value={layer.notes} disabled={busy} placeholder="本层要求，例如：保留发丝，补齐被遮住的衣摆" onChange={e => changeLayer(layer.id, { notes: e.target.value })} rows={2} />
                    <label><input type="checkbox" checked={layer.enabled} disabled={busy} onChange={e => changeLayer(layer.id, { enabled: e.target.checked })} />参与本次抠补</label>
                    <label><input type="checkbox" checked={layer.complete} disabled={busy} onChange={e => changeLayer(layer.id, { complete: e.target.checked })} />补全目标被遮挡的部分</label>
                    {layer.error && <p className="cr-error">{errorText(layer.error)}</p>}
                    <div className="cr-row"><button disabled={busy || !image || !layer.enabled} onClick={() => void generate(layer.id)}><RotateCcw size={14} />{layer.output ? '重做这一层' : '仅生成这一层'}</button><button disabled={busy || !layer.output} onClick={() => void exportFile('png')}><Download size={14} />PNG</button></div>
                </div>}
                {selected === 'background' && <div className="cr-layer-editor"><p className="cr-hint">按原图框选范围与看图计划重建背景，保留修复范围以外的原图。移动图层不会改变背景的修复位置。</p>{project?.backgroundError && <p className="cr-error">{errorText(project.backgroundError)}</p>}<div className="cr-row"><button disabled={busy || !image || !enabled.length} onClick={() => void generate('background')}><RotateCcw size={14} />仅补背景</button><button disabled={busy || !project?.background} onClick={() => void exportFile('png')}><Download size={14} />PNG</button></div></div>}
                </div></div>}
                </div></section>
                <div className="cr-settings"><textarea aria-label="整体拆层要求" placeholder="整体要求，例如：分别提取人物和武器，保留光效" rows={2} disabled={busy || !project} value={project?.instruction || ''} onChange={e => patch({ instruction: e.target.value, layers: project!.layers.map(l => ({ ...l, matte: undefined, dirty: true })), backgroundDirty: true })} />
                    <div className="cr-model"><span>看图</span><ChatModelDropdown scopeId="cutout-repair" dropdownType="repair-chat" value={project?.chatModelId || ''} models={chats} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={id => patch({ chatModelId: id })} disabled={busy || !project} showChannelBar channelKind="chat" logoKind="chat" menuPlacement="above" buttonVariant="transparent" buttonTitle="LLM 看图模型" />
                        {chat && shouldShowGatewayKeyPicker(chat, apiConfigManager.getGlobalBaseUrl()) && <PlatformGroupPicker platformGroup={project!.chatGroup} modelId={chat.id} modelConfigId={chat.id} modelName={chat.modelName} isDark={isDark} compact buttonVariant="bare" menuPlacement="above" showModelKeyOption persistModelSettings={false} onGroupChange={chatGroup => patch({ chatGroup })} />}</div>
                    <div className="cr-model"><span>绘图</span><ChatModelDropdown scopeId="cutout-repair" dropdownType="repair-image" value={project?.imageModelId || ''} models={images} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={selectImageModel} disabled={busy || !project} showChannelBar channelKind="gen" logoKind="image" menuPlacement="above" buttonVariant="transparent" buttonTitle="绘图模型" />
                        {image && shouldShowGatewayKeyPicker(image, apiConfigManager.getGlobalBaseUrl()) && <PlatformGroupPicker platformGroup={project!.imageGroup} modelId={image.id} modelConfigId={image.id} modelName={image.modelName} isDark={isDark} compact buttonVariant="bare" menuPlacement="above" showModelKeyOption persistModelSettings={false} onGroupChange={imageGroup => patch({ imageGroup })} />}</div>
                    {image && <div className="cr-image-params">
                        {imageControls.resolutions.length > 0 && <NodeParamDropdown scopeId="cutout-repair" dropdownType="repair-resolution" ariaLabel="绘图分辨率" disabled={busy} value={imageControls.resolution} options={imageControls.resolutions.map(value => ({ value, label: value.toUpperCase() }))} onSelect={value => changeImageSetting('imageResolution', value)} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} menuPlacement="auto" menuClassName="cr-param-menu" />}
                        {imageControls.qualityOptions.length > 0 && <NodeParamDropdown scopeId="cutout-repair" dropdownType="repair-quality" ariaLabel="绘图思考程度" disabled={busy} value={imageControls.quality || ''} options={imageControls.qualityOptions} onSelect={value => changeImageSetting('imageQuality', value)} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} menuPlacement="auto" menuClassName="cr-param-menu" />}
                    </div>}
                    {!images.length && <p className="cr-error">请在 API 设置中启用绘图模型。</p>}
                    {project && !image && images.length > 0 && <p className="cr-error">请选择可用的绘图模型。</p>}
                    <div className="cr-options"><label><input type="checkbox" checked={project?.extract ?? true} disabled={busy || !project} onChange={e => patch({ extract: e.target.checked })} />提取目标</label><label><input type="checkbox" checked={project?.fill ?? true} disabled={busy || !project} onChange={e => patch({ fill: e.target.checked })} />补全背景</label></div>
                    <div className="cr-actions"><button disabled={busy || !project || !chat} title={layer ? '只分析当前框选，保留其他图层' : '分析整张图片并规划目标图层'} onClick={() => void analyze()}><Scan size={15} />{layer ? '识别当前' : '识别整图'}</button><button className="cr-primary" disabled={busy || !image || !enabled.length || (!project?.extract && !project?.fill)} onClick={() => void generate()}><Scissors size={15} />开始抠补</button></div>
                    <details className="cr-rules"><summary>精细抠补规范 <span>v4</span></summary><ol>{REPAIR_WORKFLOW.map(rule => <li key={rule}>{rule}</li>)}</ol><p>先由看图模型规划提取与背景重建。每个目标直接提取一张彩色图层，勾选补全遮挡时另调用一次绘图。补背景直接参考原图，并在保存前检查；明确不合格时最多修正一次，仍失败则保留已有成果。</p></details>
                    <p className="cr-footnote">语义拆层 · 原图参照 · PSD 保留图层位置</p>
                </div>
            </aside>
        </div>
        <RepairStatus busy={busy} text={busy ? status || '正在处理…' : notice || '先识别或框选目标，再开始抠补。'} count={resultCount}
            onStop={controller.current ? () => { controller.current?.abort(); report('正在停止；已提交的绘图请求返回后结束…'); } : undefined} />
        {historyOpen && <div className="cr-history" role="dialog" aria-label="抠补历史与素材"><div className="cr-plan-head"><strong>历史与素材</strong><button className="cr-icon" aria-label="关闭历史" onClick={() => setHistoryOpen(false)}><X size={18} /></button></div>
            {sessions.length > 0 && <><p>继续抠补</p><div className="cr-history-sessions">{sessions.map(p => <div className="cr-session" key={p.id}><button disabled={busy} onClick={() => { setProject(structuredClone(p)); setSelected(''); setHistoryOpen(false); }}><RepairThumb media={p.source} name={p.name} /><span>{p.name}</span></button><button className="cr-icon" aria-label={`删除抠补记录 ${p.name}`} title="删除这条抠补记录" disabled={busy} onClick={() => deleteSession(p.id)}><Trash2 size={14} /></button></div>)}</div></>}
            <p>从生成记录选原图</p><div className="cr-history-grid">{records.map(item => <button key={item.id} disabled={busy} onClick={() => void importImage(item)}><RepairThumb media={{ url: item.originalUrl || item._ossRemoteUrl || item.url, assetId: item._assetId }} name={item.prompt || '图片'} /><span>{item.prompt || '图片'}</span></button>)}</div>
        </div>}
    </section>, host);
}
