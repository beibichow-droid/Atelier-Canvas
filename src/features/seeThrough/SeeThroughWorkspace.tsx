import { LocalModelDownloadPanel } from '../../components/UI/LocalModelDownloadPanel';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowDown, ArrowUp, Download, Eye, EyeOff, History, Layers2, Loader2, Send, Square, Trash2, Upload, X } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { apiConfigManager } from '../../config';
import type { ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown, type NodeParamOption } from '../../components/UI/NodeParamDropdown';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { goStudioCanvas } from '../../app/studioShell/studioShellStore';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { assetStore } from '../../utils/assetStore';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { teachingDraftKey } from '../../utils/teachingMode';
import { filterDeletedHistoryItems, loadAllHistoryPages } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { scheduleHistoryThumbnailSave } from '../../utils/scheduleHistoryThumbnailSave';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { generateNodeDownloadFileName } from '../../utils/downloadFileName';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { localModelCommand, type LocalModelStatus } from '../../services/localModels';
import { localMediaUrl } from '../localEdit/localEditRuntime';
import { useLocalMediaUrl } from '../localEdit/LocalEditStage';
import type { LocalMedia } from '../localEdit/localEdit';
import { DEFAULT_SEE_THROUGH, SEE_THROUGH_CONFIG, SEE_THROUGH_MODELS, moveCharacterLayer, type CharacterLayer, type SeeThroughOptions } from './seeThrough';
import { deleteCharacterHistory, exportCharacterPsd, prepareCharacterLocal, runCharacterLocal, saveCharacterLayer, type CharacterInstallProgress } from './seeThroughRuntime';
import './seeThrough.css';

type Draft = { version: 1; source?: LocalMedia; width: number; height: number;
    options: SeeThroughOptions; layers: CharacterLayer[] };
const draftKey = () => teachingDraftKey('qiaodoumayi_see_through_v1');
function readDraft(): Draft {
    const fallback: Draft = { version: 1, width: 0, height: 0, options: { ...DEFAULT_SEE_THROUGH }, layers: [] };
    try {
        const saved = JSON.parse(localStorage.getItem(draftKey()) || 'null') as Draft | null;
        if (saved?.version === 1 && Array.isArray(saved.layers)) return { ...fallback,
            source: saved.source, width: saved.width, height: saved.height, layers: saved.layers, options: { ...fallback.options, ...saved.options } };
    } catch { /* Keep the tool usable when no valid draft exists. */ }
    return fallback;
}
function LayerImage({ layer }: { layer: LocalMedia }) {
    const { url, error } = useLocalMediaUrl(layer);
    return url ? <img src={url} alt={layer.name || ''} draggable={false} /> : error ? <span role="alert">{error}</span> : null;
}
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));

export default function SeeThroughWorkspace({ host, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; history: HistoryItem[];
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>; getCanvasNodes: () => CanvasNode[]; onBack: () => void;
    onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    const [draft, setDraft] = useState(readDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [busy, setBusy] = useState(''), [generating, setGenerating] = useState(false), [progress, setProgress] = useState(0);
    const [notice, setNotice] = useState(''), [showOriginal, setShowOriginal] = useState(false), [selected, setSelected] = useState('');
    const [picker, setPicker] = useState<'history' | 'canvas' | 'results' | null>(null), [older, setOlder] = useState<HistoryItem[]>([]);
    const [deletingRecord, setDeletingRecord] = useState('');
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null), [revision, setRevision] = useState(0);
    const [localStatus, setLocalStatus] = useState<LocalModelStatus | null>(null), [localError, setLocalError] = useState('');
    const [installProgress, setInstallProgress] = useState<CharacterInstallProgress | null>(null), preparing = useRef(false);
    const lock = useRef(false), stopped = useRef(false), alive = useRef(true), taskId = useRef('');
    const fileInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null), owner = useRef(`see-through-${crypto.randomUUID()}`);
    const { isDark, vars } = useStudioContentTheme();
    const patch = (value: Partial<Draft>) => setDraft(previous => ({ ...previous, ...value }));
    const options = (value: Partial<SeeThroughOptions>) => patch({ options: { ...draft.options, ...value } });
    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current) throw new Error('角色分层正在处理，请完成后再切换存储位置。'); saveDraft(); }), []);
    useEffect(() => apiConfigManager.subscribe(() => setRevision(value => value + 1)), []);
    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; stopped.current = true;
            if (preparing.current) void localModelCommand('see_through_install_cancel').catch(() => {});
            if (taskId.current) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: taskId.current } }));
            setStudioBusy('canvas', owner.current, false); };
    }, []);
    useEffect(() => {
        const changed = () => { setDraft(readDraft()); setOlder([]); setSelected(''); setNotice(''); setLocalError(''); setLocalStatus(null); setRevision(value => value + 1); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
    }, []);
    useEffect(() => { if (busy) setActiveDropdown(null); }, [busy]);
    useEffect(() => { if (!host) { setPicker(null); setActiveDropdown(null); } }, [host]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => setDeletingRecord(''), [picker]);
    useEffect(() => {
        if (!picker) return; let active = true;
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (active) setOlder(page.items); })
            .catch(error => { if (active) setNotice(errorText(error)); });
        return () => { active = false; };
    }, [picker]);
    useEffect(() => {
        if (!host) { setLocalStatus(null); return; }
        let active = true; setLocalStatus(null); setLocalError('');
        void localModelCommand<LocalModelStatus>('local_models_status', { providerId: SEE_THROUGH_CONFIG.id })
            .then(value => { if (active) setLocalStatus(value); }).catch(error => { if (active) setLocalError(errorText(error)); });
        return () => { active = false; };
    }, [host, revision]);
    const cached = localStatus?.seeThroughModels?.includes(draft.options.lowVram ? 'nf4' : 'bf16') && !localStatus.seeThroughMissingFiles?.length;
    const localVramMib = localStatus?.hardware.vramMib || 0;
    const records = useMemo(() => {
        const merged = new Map(older.map(item => [item.id, item])); history.forEach(item => merged.set(item.id, item));
        return filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...merged.values()]))
            .filter(item => item.type === 'image' && item.status === 'completed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    }, [older, history]);
    const sourceAssets = picker === 'canvas' ? motionCanvasAssets(getCanvasNodes(), 'image') : records.map(motionHistoryAsset);
    const rounds = [...new Set(records.filter(item => item.studioTool === 'see-through').map(item => item.layerSplitGroupId).filter(Boolean))];
    const removeRecord = () => {
        if (!deletingRecord || lock.current || isStorageTransactionActive()) return;
        const ids = deleteCharacterHistory(records, deletingRecord);
        setHistory(previous => previous.filter(item => !ids.has(item.id)));
        setOlder(previous => previous.filter(item => !ids.has(item.id)));
        patch({ layers: draft.layers.filter(layer => !ids.has(layer.id)) });
        if (ids.has(selected)) setSelected('');
        setDeletingRecord(''); setNotice(`已删除这组 ${ids.size} 个图层的历史记录。`);
    };
    const begin = (message: string) => {
        if (lock.current) return false;
        if (isStorageTransactionActive()) { setNotice('存储位置正在变更，请稍后再处理。'); return false; }
        lock.current = true; setBusy(message); setNotice(''); return true;
    };
    const end = () => { lock.current = false; taskId.current = ''; setStudioBusy('canvas', owner.current, false); if (alive.current) { setBusy(''); setGenerating(false); } };
    const prepare = async () => {
        preparing.current = true;
        setInstallProgress({ phase: 'checking', message: '正在检查模型与运行环境…', receivedBytes: 0, totalBytes: 0, root: localStatus?.seeThroughCacheRoot || '' });
        try { await prepareCharacterLocal(draft.options, () => stopped.current || !alive.current, value => { if (alive.current) setInstallProgress(value); }); }
        finally { preparing.current = false; if (alive.current) { setInstallProgress(null); setRevision(value => value + 1); } }
    };
    const download = async () => {
        if (!begin('正在准备 See-through 模型…')) return;
        stopped.current = false; setStudioBusy('canvas', owner.current, true);
        try { await prepare(); if (alive.current) setNotice('See-through 已下载并准备就绪。'); }
        catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const load = async (input: File | MotionAsset) => {
        if (!begin('正在读取原图…')) return;
        try {
            const file = input instanceof File ? input : await readMotionAssetFile(input);
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 36 * 1024 * 1024) throw new Error('请选择不超过 36 MiB 的 PNG、JPEG 或 WebP 图片。');
            const bitmap = await createImageBitmap(file), width = bitmap.width, height = bitmap.height; bitmap.close();
            if (width * height > 16777216) throw new Error('图片超过 1677 万像素，请先缩小图片。');
            await assetStore.init(); const assetId = `character-source-${crypto.randomUUID()}`;
            await assetStore.saveBlobAsset(assetId, file, 'file://character-source');
            if (alive.current) { patch({ source: { url: '', assetId, name: file.name }, width, height, layers: [] }); setSelected(''); setShowOriginal(true); setPicker(null); }
        } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const run = async () => {
        if (!draft.source || !begin('正在准备角色分层…')) return;
        const snapshot = draft, groupId = crypto.randomUUID();
        const incoming: CharacterLayer[] = [];
        stopped.current = false; setGenerating(true); setProgress(0); setStudioBusy('canvas', owner.current, true);
        taskId.current = groupId;
        const onLayer = async (blob: Blob, name: string, index: number) => {
            const saved = await saveCharacterLayer(blob, name, groupId, index, 'See-through · 本地');
            incoming.push(saved);
            setHistory(previous => [saved.history, ...previous.filter(item => item.id !== saved.id)]);
            scheduleHistoryThumbnailSave(saved.id, saved.history.url, setHistory);
            if (alive.current) { patch({ layers: [...incoming] }); setSelected(''); setShowOriginal(false); }
        };
        try {
            const source = await localMediaUrl(snapshot.source!);
            if (stopped.current) return;
            if (!cached) await prepare();
            if (stopped.current || !alive.current) return;
            const file = await readMotionAssetFile({ id: groupId, kind: 'image', name: snapshot.source!.name || '角色', assetId: snapshot.source!.assetId,
                history: { id: groupId, type: 'image', url: source, _assetId: snapshot.source!.assetId, time: '', status: 'completed', progress: 100, modelName: '' } });
            const layers = await runCharacterLocal(SEE_THROUGH_CONFIG, file, snapshot.options, { taskId: groupId, nodeId: owner.current, isCurrent: () => !stopped.current && alive.current,
                onProgress: (value, message) => { if (alive.current) { setProgress(value); setBusy(message || '正在分解角色…'); } } });
            for (let index = 0; index < layers.length; index++) await onLayer(layers[index].blob, layers[index].name, index);
            if (alive.current) setNotice(stopped.current ? '已停止，完成的图层已保存。' : incoming.length ? `已保存 ${incoming.length} 个透明图层。可调整叠放顺序后导出。` : '没有提取到可见部位，原图和之前的结果已保留。');
        } catch (error) { if (alive.current) setNotice(`${errorText(error)}${incoming.length ? ` 已保存 ${incoming.length} 层。` : ''}`); }
        finally { end(); }
    };
    const cancel = () => {
        stopped.current = true; setNotice('正在取消本地任务并释放资源…');
        if (preparing.current) void localModelCommand('see_through_install_cancel').catch(error => { if (alive.current) setNotice(errorText(error)); });
        if (taskId.current) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: taskId.current } }));
    };
    const exportLayers = async (kind: 'psd' | 'zip' | 'png') => {
        if (!draft.layers.length || !begin('正在导出…')) return;
        try {
            let blob: Blob;
            if (kind === 'psd') blob = await exportCharacterPsd(draft.layers);
            else if (kind === 'png') blob = await readMotionAssetFile(motionHistoryAsset((draft.layers.find(layer => layer.id === selected) || draft.layers[0]).history));
            else {
                const { default: JSZip } = await import('jszip'); const zip = new JSZip();
                for (const [index, layer] of draft.layers.entries()) zip.file(`${String(index + 1).padStart(2, '0')}-${layer.name.replace(/[\\/:*?"<>|]/g, '_')}.png`, await readMotionAssetFile(motionHistoryAsset(layer.history)));
                blob = await zip.generateAsync({ type: 'blob' });
            }
            const filename = await generateNodeDownloadFileName({ nodeName: '角色分层', previewType: 'image' }, 0, undefined, kind);
            const result = await downloadBlobToUserFolder(blob, filename, 'image');
            setNotice(result.ok ? result.hint || '已导出。' : result.error || '导出未完成。');
        } catch (error) { setNotice(errorText(error)); } finally { end(); }
    };
    const send = async () => {
        if (!onSendToCanvas || !begin('正在发送到画布…')) return;
        try { await onSendToCanvas(draft.layers.filter(layer => layer.visible).map(layer => ({ ...layer.history, prompt: `角色分层 · ${layer.name}` }))); goStudioCanvas(); }
        catch (error) { setNotice(errorText(error)); } finally { end(); }
    };
    const localProblem = localError || (!localStatus ? '正在检测本地环境…'
        : localStatus.seeThroughCacheRoot === undefined ? '请更新并重启桌面程序以启用模型下载。'
        : !localStatus.seeThroughCacheRoot ? '请先在设置中选择本地缓存目录。' : '');
    const dropdown = (id: string, label: string, value: string, items: NodeParamOption[], onSelect: (value: string) => void) => (
        <NodeParamDropdown scopeId="see-through" dropdownType={id} ariaLabel={label} value={value} options={items} translateLabels={false}
            isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={onSelect} disabled={!!busy}
            menuPlacement="auto" maxMenuHeight={320} className="st-select" buttonClassName="st-select-button" menuClassName="studio-content-menu st-select-menu" />
    );
    const visibleLayers = selected ? draft.layers.filter(layer => layer.id === selected) : [...draft.layers].reverse().filter(layer => layer.visible);
    const frame = showOriginal || !draft.layers.length ? { width: draft.width, height: draft.height } : draft.layers[0];
    return host && createPortal(<section className={`st-workspace${isDark ? '' : ' is-light'}`} style={vars as CSSProperties} aria-label="角色分层工作区">
        <header className="st-header"><button aria-label="返回工具" onClick={onBack}><ArrowLeft size={18} /></button><div><strong>角色分层</strong><span>从一张角色图，到可编辑的透明图层</span></div><a href="https://github.com/shitagaki-lab/see-through" target="_blank" rel="noreferrer">See-through ↗</a></header>
        <div className="st-body"><aside className="st-settings">
            <div className="st-section-title">原图 <small>单个动漫角色效果更好</small></div>
            <div className="st-actions"><button disabled={!!busy} onClick={() => fileInput.current?.click()}><Upload size={14} />上传图片</button><button disabled={!!busy} onClick={() => setPicker('history')}><History size={14} />素材</button></div>
            {draft.source && <p className="st-hint">{draft.source.name} · {draft.width} × {draft.height}</p>}
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden ref={fileInput} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void load(file); }} />
            <div className="st-section-title">本地模型 <small>See-through</small></div>
            {dropdown('local-model', '本地分层模型', draft.options.lowVram ? 'nf4' : 'bf16', SEE_THROUGH_MODELS, value => options({ lowVram: value === 'nf4' }))}
            <p className="st-hint">LayerDiff 3D + Marigold · {draft.options.lowVram ? 'NF4 低显存权重，约 5.3 GiB，需 NVIDIA CUDA。' : '项目原版权重，约 12.5 GiB。'} 沿用现有 Python 与 GPU 设置。</p>
            <div className="st-field"><span>处理分辨率</span>{dropdown('local-resolution', '处理分辨率', String(draft.options.resolution), [512, 768, 1024, 1280].map(value => ({ value: String(value), label: String(value) })), value => options({ resolution: Number(value) }))}</div>
            <p className="st-hint">{localVramMib > 0 ? `当前约 ${Math.round(localVramMib / 1024)}GB 显存。` : ''}全部档位均可选择，{localVramMib > 0 && localVramMib <= 8448 ? '建议从 512 开始，逐级提高。' : '分辨率越高，显存和耗时越大。'} 分层后还原原图可见细节，运行中可查看进度并停止任务。</p>
            <label className="st-field">采样步数<input aria-label="采样步数" type="number" min="1" max="50" disabled={!!busy} value={draft.options.steps} onChange={e => options({ steps: Math.max(1, Math.min(50, Number(e.target.value) || 30)) })} /></label>
            <label className="st-check"><input type="checkbox" checked={draft.options.splitSides} disabled={!!busy} onChange={e => options({ splitSides: e.target.checked })} />细分左右部位</label>
            <div className="st-cache"><span>{cached ? '模型已就绪' : '下载到用户缓存目录'}</span><p className="st-hint">{localStatus?.seeThroughCacheRoot || '读取缓存设置…'}</p><button disabled={!!busy || !!localProblem} onClick={() => void download()}><Download size={14} />{cached ? '检查模型文件' : '下载模型'}</button></div>
            {localProblem && <p className="st-notice" role="status">{localProblem}</p>}
            <details className="st-setup"><summary>模型与下载说明</summary><p>使用 GitHub See-through 项目的分层与深度模型。优先复用已配置的 Python / GPU；缺少环境时准备配套 ComfyUI。权重、依赖和下载缓存均保存到上方目录，支持停止后续传。切换缓存目录后，旧目录内容保留。</p><p>可见区域按原图还原线稿与颜色，遮挡区域保留模型补全。输出恢复原图比例与细节，大图会等比缩小以保持稳定；分区边缘和补全部分仍可能有差异。默认使用固定参考种子，建议先用 512／30 步。</p><button disabled={!!busy} onClick={() => options({ resolution: 512, steps: 30 })}>恢复参考参数（512／30 步）</button><a href="https://github.com/shitagaki-lab/see-through#low-vram-users" target="_blank" rel="noreferrer">查看模型说明 ↗</a><button disabled={!!busy} onClick={() => setRevision(value => value + 1)}>刷新检测</button></details>
            <button className="st-primary" disabled={!!busy || !draft.source || !!localProblem} onClick={() => void run()}>{generating ? <Loader2 size={16} className="animate-spin" /> : <Layers2 size={16} />}{!cached ? '下载并开始分层' : '开始分层'}</button>
            {installProgress && <LocalModelDownloadPanel progress={installProgress} onCancel={cancel} />}
            {generating && !installProgress && <><progress value={progress} max="100" aria-label="角色分层进度" /><p role="status" className="st-hint">{busy} · {progress}%</p><button onClick={cancel}><Square size={12} />停止任务</button></>}
            {notice && <p className="st-notice" role="status">{notice}</p>}
        </aside><main className="st-preview" onDragOver={event => { event.preventDefault(); event.stopPropagation(); }} onDrop={event => {
            event.preventDefault(); event.stopPropagation(); if (busy) return;
            const file = event.dataTransfer.files[0]; if (file) { void load(file); return; }
            try { const data = JSON.parse(event.dataTransfer.getData('application/json')); const item = records.find(row => data.type === 'history-item' && row.id === data.item?.id); if (item) void load(motionHistoryAsset(item)); } catch { /* Unrelated drags do not alter the source. */ }
        }}><div className="st-preview-bar"><button aria-pressed={!!draft.source && (showOriginal || !draft.layers.length)} disabled={!draft.source} onClick={() => { setShowOriginal(true); setSelected(''); }}>原图</button><button aria-pressed={!!draft.layers.length && !showOriginal && !selected} disabled={!draft.layers.length} onClick={() => { setShowOriginal(false); setSelected(''); }}>叠加预览</button><span>{selected ? draft.layers.find(layer => layer.id === selected)?.name : '透明背景'}</span></div>
            <div className="st-stage">{draft.source || draft.layers.length ? <div className="st-frame" style={{ aspectRatio: `${frame.width || 1}/${frame.height || 1}`, '--st-ratio': (frame.width || 1) / (frame.height || 1) } as CSSProperties}>{showOriginal || !draft.layers.length ? draft.source && <LayerImage layer={draft.source} /> : visibleLayers.map(layer => <LayerImage key={layer.id} layer={layer} />)}</div> : <button className="st-empty" onClick={() => fileInput.current?.click()}><Layers2 size={38} strokeWidth={1} /><strong>把角色图放在这里</strong><span>上传图片，或从画布、历史中选择</span></button>}</div>
        </main><aside className="st-layers"><div className="st-section-title">图层 <small>{draft.layers.length}</small><button aria-label="查看分层历史" disabled={!!busy} onClick={() => setPicker('results')}><History size={15} /></button></div><p className="st-hint">从上到下叠放 · 点击查看单层</p>
            <div className="st-layer-list">{draft.layers.map((layer, index) => <div className={`st-layer${selected === layer.id ? ' is-selected' : ''}`} key={layer.id}><button className="st-layer-select" onClick={() => { setSelected(layer.id); setShowOriginal(false); }}><span className="st-thumb"><LayerImage layer={layer} /></span><span>{layer.name}</span></button><button aria-label={`${layer.visible ? '隐藏' : '显示'}${layer.name}`} disabled={!!busy} onClick={() => patch({ layers: draft.layers.map(item => item.id === layer.id ? { ...item, visible: !item.visible } : item) })}>{layer.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button><div className="st-layer-order"><button aria-label={`上移${layer.name}`} disabled={!!busy || index === 0} onClick={() => patch({ layers: moveCharacterLayer(draft.layers, index, -1) })}><ArrowUp size={12} /></button><button aria-label={`下移${layer.name}`} disabled={!!busy || index === draft.layers.length - 1} onClick={() => patch({ layers: moveCharacterLayer(draft.layers, index, 1) })}><ArrowDown size={12} /></button></div></div>)}</div>
            <div className="st-export"><button disabled={!!busy || !draft.layers.length} onClick={() => void exportLayers('psd')}><Download size={14} />导出分层 PSD</button><button disabled={!!busy || !draft.layers.length} onClick={() => void exportLayers('zip')}>全部 PNG</button><button disabled={!!busy || !selected} onClick={() => void exportLayers('png')}>当前层 PNG</button><button disabled={!!busy || !draft.layers.some(layer => layer.visible) || !onSendToCanvas} onClick={() => void send()}><Send size={14} />发送可见层到画布</button></div>
        </aside></div>
        <dialog ref={dialog} className="st-picker" onCancel={() => setPicker(null)}><div className="st-picker-head"><div className="st-tabs">{(['history', 'canvas', 'results'] as const).map(tab => <button key={tab} aria-pressed={picker === tab} onClick={() => setPicker(tab)}>{tab === 'history' ? '图片历史' : tab === 'canvas' ? '当前画布' : '分层记录'}</button>)}</div><button aria-label="关闭素材" onClick={() => setPicker(null)}><X size={18} /></button></div>
        {deletingRecord && <div className="st-picker-confirm" role="group" aria-label="确认删除分层记录"><p>删除这组 {records.filter(item => item.studioTool === 'see-through' && item.layerSplitGroupId === deletingRecord).length} 个图层的历史记录？<small>已经发送到画布的图片会保留。</small></p><button onClick={() => setDeletingRecord('')}>取消</button><button onClick={removeRecord}>删除记录</button></div>}
        <div className="st-picker-grid">{picker === 'results' ? rounds.map(id => {
            const items = records.filter(item => item.layerSplitGroupId === id && item.studioTool === 'see-through').sort((a, b) => (a.layerSplitIndex || 0) - (b.layerSplitIndex || 0));
            return <div className="st-record" key={id}><button className="st-record-open" onClick={() => { patch({ source: undefined, width: 0, height: 0, layers: items.map(item => ({ id: item.id, name: (item.prompt || '').replace(/^角色分层 · /, ''), url: item.originalUrl || item.url, assetId: item._assetId, width: item.width || 1024, height: item.height || 1024, visible: true, history: item })) }); setShowOriginal(false); setSelected(''); setPicker(null); }}><StudioGenerationMedia entry={studioHistoryImageEntry(items[0])} /><span>{items.length} 个图层 · {new Date(items[0].timestamp || 0).toLocaleString()}</span></button><button className="st-record-delete" aria-label={`删除分层记录（${items.length} 个图层）`} title="删除这组分层记录" onClick={() => setDeletingRecord(id!)}><Trash2 size={14} /></button></div>;
        }) : sourceAssets.slice(0, 200).map(asset => <button key={asset.id} onClick={() => void load(asset)}>{asset.history ? <StudioGenerationMedia entry={studioHistoryImageEntry(asset.history)} /> : asset.thumbnail ? <img src={asset.thumbnail} alt="" /> : <Layers2 size={24} />}<span>{asset.name}</span></button>)}</div>{!(picker === 'results' ? rounds : sourceAssets).length && <p className="st-hint">暂无可用素材。</p>}</dialog>
    </section>, host);
}
