import { LocalModelDownloadPanel, type LocalModelDownloadProgress } from '../../components/UI/LocalModelDownloadPanel';
import { useEffect, useMemo, useRef, useState, type Dispatch, type DragEvent, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Check, ChevronDown, Cpu, Download, FolderOpen, History, ImagePlus, Loader2, Lock, Unlock, Maximize2, RefreshCw, RotateCcw, Send, Shuffle, Sparkles, Square, Upload, X } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import type { CanvasNode, HistoryItem } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { localModelCommand, type LocalModelStatus } from '../../services/localModels';
import { ImageComparisonSlider } from '../../components/UI/ImageComparisonSlider';
import { NodeParamDropdown, type NodeDropdownActive, type NodeParamOption } from '../../components/UI/NodeParamDropdown';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { motionHistoryAsset, readMotionAssetFile } from '../../app/studioShell/studioMotionAssets';
import { goStudioCanvas } from '../../app/studioShell/studioShellStore';
import { LightboxHost, preloadLightbox } from '../../app/LightboxHost';
import type { LightboxItem } from '../../components/UI/Lightbox';
import { filterDeletedHistoryItems, loadAllHistoryPages, ensureHistorySqliteMigrated, persistHistoryToStorage } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { scheduleHistoryThumbnailSave } from '../../utils/scheduleHistoryThumbnailSave';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { generateNodeDownloadFileName } from '../../utils/downloadFileName';
import { createTaskCompletionNotifier } from '../../utils/taskCompletionNotification';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { parseWashHistoryDrop, washImageSize as imageSize } from '../imageWash/imageWash';
import { UPSCALE_CONFIG, UPSCALE_DEFAULTS, UPSCALE_PRESETS, UPSCALE_SETTINGS_KEY, UPSCALE_SIZES, UPSCALE_STYLES, UPSCALE_MODES, readUpscaleOptions, runUpscale, storeUpscaleResult, upscaleTarget, upscaleUnavailable, type UpscaleOptions } from './imageUpscale';
import './imageUpscale.css';

type Input = { file: File; url: string; width: number; height: number };
type Output = { id: string; blob: Blob; url: string; width: number; height: number; options: UpscaleOptions; durationMs: number; saved?: HistoryItem };
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);

export default function ImageUpscaleWorkspace({ host, history, setHistory, onBack, onSendToCanvas }: {
    host: HTMLElement | null; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [input, setInput] = useState<Input | null>(null);
    const [output, setOutput] = useState<Output | null>(null);
    const [options, setOptions] = useState(readUpscaleOptions);
    const [status, setStatus] = useState<LocalModelStatus | null>(null);
    const [statusError, setStatusError] = useState('');
    const [revision, setRevision] = useState(0);
    const [busy, setBusy] = useState<'' | 'import' | 'prepare' | 'run' | 'save' | 'configure'>('');
    const [progress, setProgress] = useState<{ value: number | null; message: string }>({ value: null, message: '' });
    const [downloading, setDownloading] = useState(false);
    const [installProgress, setInstallProgress] = useState<LocalModelDownloadProgress | null>(null);
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [view, setView] = useState<'compare' | 'original' | 'result'>('compare');
    const [preview, setPreview] = useState<LightboxItem | null>(null);
    const [showHistory, setShowHistory] = useState(false);
    const [older, setOlder] = useState<HistoryItem[]>([]);
    const [query, setQuery] = useState('');
    const [onlyResults, setOnlyResults] = useState(false);
    const [limit, setLimit] = useState(40);
    const [historyError, setHistoryError] = useState('');
    const [dragging, setDragging] = useState(false);
    const alive = useRef(true), locked = useRef(false), urls = useRef(new Set<string>());
    const control = useRef({ taskId: '', cancelled: false, preparing: false });
    const fileInput = useRef<HTMLInputElement>(null), previewButton = useRef<HTMLButtonElement>(null), historyButton = useRef<HTMLButtonElement>(null);
    const publish = useRef<HistoryItem | null>(null);
    const own = (blob: Blob) => { const url = URL.createObjectURL(blob); urls.current.add(url); return url; };
    const release = (url?: string) => { if (url) { URL.revokeObjectURL(url); urls.current.delete(url); } };
    const cancel = () => { control.current.cancelled = true; if (alive.current) setProgress({ value: null, message: '正在停止，请稍候…' }); if (control.current.preparing) void localModelCommand('image_upscale_install_cancel').catch(() => {}); if (control.current.taskId) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: control.current.taskId } })); };
    const end = () => { locked.current = false; if (alive.current) setBusy(''); };
    const unavailable = statusError || upscaleUnavailable(status);
    const creative = options.engine === 'creative' && options.optimization !== 'poster';
    const redraw = creative && options.creativity > -10;
    const compatibilityOnly = status?.imageUpscaleCreativeSupported === false;
    const amd = status?.hardware.backend === 'rocm' || status?.hardware.backend === 'vulkan';
    const vulkan = amd && !redraw;
    const acceleration = amd ? (redraw ? 'AMD ROCm' : 'Vulkan GPU') : status?.hardware.backend === 'cuda' ? 'NVIDIA CUDA' : '本机 GPU';
    const modelFiles = [`upscale_models/${options.upscaler === 'anime' ? 'RealESRGAN_x4plus_anime_6B.pth' : 'RealESRGAN_x4plus.pth'}`, ...(creative && options.creativity > -10 ? [options.model === 'klein4b' ? 'diffusion_models/flux-2-klein-4b-Q4_K_M.gguf' : 'diffusion_models/flux-2-klein-9b-Q4_K_M.gguf', options.model === 'klein4b' ? 'text_encoders/Qwen3-4B-Q4_K_M.gguf' : 'text_encoders/qwen_3_8b_fp8mixed.safetensors', 'vae/flux2-vae.safetensors'] : [])];
    const cached = vulkan ? status?.imageUpscaleVulkanReady : !status?.imageUpscaleMissingFiles?.length && modelFiles.every(f => status?.imageUpscaleModels?.includes(f));
    useEffect(() => {
        if (compatibilityOnly) setOptions(v => v.engine === 'creative' ? { ...v, engine: 'faithful', optimization: ['repair', 'smart'].includes(v.optimization) ? 'balanced' : v.optimization } : v);
    }, [compatibilityOnly]);
    const size = useMemo(() => {
        if (!input) return { target: null, error: '' };
        try { return { target: upscaleTarget(input.width, input.height, options.scale), error: '' }; }
        catch (e) { return { target: null, error: errorText(e) }; }
    }, [input, options.scale]);
    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; cancel(); urls.current.forEach(URL.revokeObjectURL); urls.current.clear(); };
    }, []);
    useEffect(() => { try { localStorage.setItem(UPSCALE_SETTINGS_KEY, JSON.stringify(options)); } catch { /* Current settings remain usable. */ } }, [options]);
    useEffect(() => {
        if (!host) { setPreview(null); setShowHistory(false); setActiveDropdown(null); return; }
        let current = true;
        setStatus(null); setStatusError('');
        void localModelCommand<LocalModelStatus>('local_models_status', { providerId: UPSCALE_CONFIG.id })
            .then(value => { if (current) setStatus(value); }).catch(e => { if (current) setStatusError(errorText(e)); });
        return () => { current = false; };
    }, [Boolean(host), revision]);
    useEffect(() => { if (busy) setActiveDropdown(null); }, [busy]);
    useEffect(() => {
        const change = () => { setOlder([]); setRevision(v => v + 1); };
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, change);
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, change);
        return () => { window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, change); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, change); };
    }, []);
    useEffect(() => {
        if (!host) return;
        const paste = (e: ClipboardEvent) => {
            if (preview || locked.current || /INPUT|TEXTAREA/.test((e.target as HTMLElement)?.tagName)) return;
            const file = Array.from(e.clipboardData?.files || []).find(f => f.type.startsWith('image/'));
            if (file) { e.preventDefault(); void importFile(file); }
        };
        const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !preview && showHistory) { setShowHistory(false); historyButton.current?.focus(); } };
        window.addEventListener('paste', paste); window.addEventListener('keydown', key);
        return () => { window.removeEventListener('paste', paste); window.removeEventListener('keydown', key); };
    }, [host, preview, showHistory, input, output]);
    useEffect(() => {
        if (!showHistory) return;
        let current = true; setHistoryError('');
        void loadAllHistoryPages({ mediaType: 'image' }).then(result => { if (current) setOlder(result.items); })
            .catch(() => { if (current) setHistoryError('较早的历史读取失败，当前图片仍可使用。'); });
        return () => { current = false; };
    }, [showHistory, revision]);
    const records = useMemo(() => {
        const merged = new Map(older.map(i => [i.id, i])); history.forEach(i => merged.set(i.id, i));
        return filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...merged.values()])).filter(i => i.type === 'image' && i.status !== 'failed' && i.status !== 'generating')
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    }, [older, history, revision]);
    const filtered = records.filter(i => (!onlyResults || i.studioTool === 'image-upscale') && (i.prompt || '').toLowerCase().includes(query.toLowerCase()));
    const importFile = async (source: File | HistoryItem) => {
        if (locked.current) return;
        locked.current = true; setBusy('import'); setError(''); setNotice('');
        try {
            const file = source instanceof File ? source : await readMotionAssetFile(motionHistoryAsset(source));
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 36 * 1024 ** 2) throw new Error('请选择 36 MiB 以内的 PNG、JPEG 或 WebP 图片');
            const dimensions = await imageSize(file);
            if (dimensions.width * dimensions.height > 16 * 1024 ** 2) throw new Error('原图不能超过 16MP');
            if (!alive.current) return;
            release(input?.url); release(output?.url); publish.current = null;
            setInput({ file, url: own(file), ...dimensions }); setOutput(null); setView('compare'); setShowHistory(false);
        } catch (e) { if (alive.current) setError(errorText(e)); } finally { end(); }
    };
    const drop = (e: DragEvent) => {
        e.preventDefault(); e.stopPropagation(); setDragging(false);
        if (locked.current) return;
        const item = parseWashHistoryDrop(e.dataTransfer.getData('application/json'));
        if (item) void importFile(item);
        else if (e.dataTransfer.files.length === 1) void importFile(e.dataTransfer.files[0]);
        else setError('请一次拖入一张图片。');
    };
    const clear = () => {
        if (locked.current) return;
        release(input?.url); release(output?.url); publish.current = null;
        setInput(null); setOutput(null); setPreview(null); setError(''); setNotice(''); setView('compare'); setProgress({ value: null, message: '' });
        if (fileInput.current) fileInput.current.value = '';
    };
    const save = async (result: Output) => {
        if (!input) return;
        if (isStorageTransactionActive()) throw new Error('存储位置正在变更，结果已保留，请稍后重试保存。');
        setBusy('save');
        setProgress({ value: 98, message: '正在保存到当前历史…' });
        const item = publish.current?.id === result.id ? publish.current : await storeUpscaleResult(result.blob, result.id, input.file.name, result, result.options, result.durationMs);
        publish.current = item;
        await ensureHistorySqliteMigrated(); await persistHistoryToStorage([item], { force: true });
        setHistory(items => [item, ...items.filter(i => i.id !== item.id)]);
        scheduleHistoryThumbnailSave(item.id, item.url, setHistory);
        if (alive.current) { setOutput({ ...result, saved: item }); setProgress({ value: 100, message: '已完成并保存' }); setNotice('放大完成，已保存到历史。'); }
        createTaskCompletionNotifier('generation', { id: result.id, label: '图像放大', modelName: item.modelName })();
    };
    const run = async () => {
        if (locked.current || !input || !size.target || unavailable) return;
        if (isStorageTransactionActive()) { setError('存储位置正在变更，请稍后再放大。'); return; }
        locked.current = true; setBusy('run'); setError(''); setNotice('');
        const snapshot = { ...options, seed: options.seedLocked ? options.seed : crypto.getRandomValues(new Uint32Array(1))[0] }, started = Date.now();
        setOptions(snapshot); setProgress({ value: null, message: '正在检查本地模型…' });
        control.current = { taskId: crypto.randomUUID(), cancelled: false, preparing: true };
        taskRuntimeStore.beginNodeGenerating('toolbox-image-upscale');
        try {
            setBusy('prepare');
            setInstallProgress({ phase: 'checking', message: '正在检查本地模型…', receivedBytes: 0, totalBytes: 0 });
            let polling = false;
            const timer = setInterval(() => {
                if (control.current.cancelled) { void localModelCommand('image_upscale_install_cancel').catch(() => {}); return; }
                if (polling) return;
                polling = true;
                void localModelCommand<LocalModelDownloadProgress>('image_upscale_install_status').then(p => {
                    if (alive.current && control.current.preparing && !control.current.cancelled) setInstallProgress(p);
                }).catch(() => {}).finally(() => { polling = false; });
            }, 400);
            try { await localModelCommand('image_upscale_install', { options: snapshot }); }
            finally { clearInterval(timer); control.current.preparing = false; if (alive.current) setInstallProgress(null); }
            if (!alive.current || control.current.cancelled) return;
            setRevision(v => v + 1); setBusy('run'); setProgress({ value: 0, message: '准备 GPU 放大…' });
            const blob = await runUpscale(input.file, snapshot, { taskId: control.current.taskId, nodeId: 'toolbox-image-upscale', isCurrent: () => alive.current && !control.current.cancelled, onProgress: (value, message) => { if (alive.current && !control.current.cancelled) setProgress({ value, message: message || 'GPU 正在处理…' }); } });
            if (!alive.current || control.current.cancelled) return;
            const dimensions = await imageSize(blob);
            if (!alive.current || control.current.cancelled) return;
            if (dimensions.width !== size.target.width || dimensions.height !== size.target.height) throw new Error('放大结果尺寸与预期不一致，请检查本地工作流。');
            release(output?.url); publish.current = null;
            const result = { id: crypto.randomUUID(), blob, url: own(blob), ...dimensions, options: snapshot, durationMs: Date.now() - started };
            setOutput(result); setView('compare');
            await save(result);
        } catch (e) { if (alive.current && !control.current.cancelled) setError(errorText(e)); }
        finally { taskRuntimeStore.endNodeGenerating('toolbox-image-upscale'); if (alive.current && control.current.cancelled) setNotice('已停止放大，已下载的模型保留在缓存中。'); control.current.taskId = ''; control.current.preparing = false; end(); }
    };
    const configure = async () => {
        if (locked.current) return;
        locked.current = true; setBusy('configure'); setError('');
        try {
            const root = await open({ directory: true, multiple: false, title: '选择本地模型包根目录' });
            if (typeof root === 'string') { await localModelCommand('local_models_configure', { providerId: UPSCALE_CONFIG.id, root, model: 'image-upscale' }); setRevision(v => v + 1); }
        } catch (e) { setError(errorText(e)); } finally { end(); }
    };
    const download = async () => {
        if (!output || downloading) return;
        setDownloading(true);
        try {
            const name = await generateNodeDownloadFileName({ nodeName: `图像放大-${input?.file.name.replace(/\.[^.]+$/, '')}`, content: output.saved?.url || output.url, previewType: 'image', settings: {} } as CanvasNode, 0, undefined, 'png');
            const result = await downloadBlobToUserFolder(output.blob, name, 'image');
            if (!result.ok) throw new Error(result.error || '下载未完成'); setNotice(result.hint);
        } catch (e) { setError(errorText(e)); } finally { setDownloading(false); }
    };
    const openPreview = () => {
        if (!input) return;
        const show = view === 'original' || !output ? input : output;
        setPreview({ id: 'upscale-preview', type: 'image', url: show.url, originalUrl: show.url, title: input.file.name, width: show.width, height: show.height });
    };
    const dropdown = (id: string, label: string, value: string, items: NodeParamOption[], onSelect: (value: string) => void, disabled = !!busy) => (
        <NodeParamDropdown id={id} scopeId="image-upscale" dropdownType={id} ariaLabel={label} value={value} options={items} translateLabels={false}
            isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={onSelect} disabled={disabled}
            menuPlacement="auto" maxMenuHeight={320} className="iu-select" buttonClassName="iu-select-button" menuClassName="iu-select-menu" />
    );
    if (!host) return null;
    return createPortal(<section className="iu-workspace">
        <header className="iu-header"><button className="iu-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('图像放大')}<span>{tUi('本地')}</span></h1><p>{tUi('放大画面，也让细节更进一步。')}</p></div><button ref={historyButton} className="iu-button" aria-pressed={showHistory} onClick={() => setShowHistory(v => !v)}><History size={15} />{tUi('图片历史')}</button></header>
        <div className="iu-body">
            <aside className="iu-panel">
                <div className={`iu-source${dragging ? ' is-dragging' : ''}`} onDragOver={e => { e.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}>
                    <button disabled={!!busy} onClick={() => fileInput.current?.click()}>{input ? <><img src={input.url} alt={tUi('待放大图片')} /><span>{input.file.name}<small>{input.width} × {input.height}</small></span><RefreshCw size={14} /></> : <><ImagePlus size={24} /><span>{tUi('添加原图')}<small>{tUi('点击、拖入或粘贴图片')}</small></span><Upload size={15} /></>}</button>
                    {input && <button className="iu-clear" disabled={!!busy} aria-label={tUi('清除当前图片')} title={tUi('清除当前原图和预览，保留历史记录')} onClick={clear}><X size={14} /></button>}
                </div>
                <input ref={fileInput} className="iu-file" type="file" accept="image/png,image/jpeg,image/webp" aria-label={tUi('上传待放大图片')} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} />
                <div className="iu-section"><div className="iu-label">{tUi('放大方式')}<span>{tUi(acceleration)}</span></div><div className="iu-segment" role="group" aria-label={tUi('放大方式')}>{(['creative', 'faithful'] as const).map(engine => <button key={engine} disabled={!!busy || (compatibilityOnly && engine === 'creative')} aria-pressed={options.engine === engine} onClick={() => setOptions(v => ({ ...v, engine, optimization: engine === 'faithful' && ['repair', 'smart'].includes(v.optimization) ? 'balanced' : v.optimization }))}>{tUi(engine === 'creative' ? '创意放大' : '保真放大')}</button>)}</div><p className="iu-hint">{tUi(compatibilityOnly ? '当前显卡使用 Vulkan 保真放大；创意重绘需要兼容的 ROCm 显卡与驱动。' : options.engine === 'creative' ? '分块重绘，补充纹理与细节，可能改变原图。' : '保留画面结构，改善清晰度与像素尺寸。')}</p></div>
                <div className="iu-section"><label className="iu-label" htmlFor="iu-size">{tUi('放大系数')}<span>{tUi('最大 32MP')}</span></label>{dropdown('iu-size', '输出尺寸', options.scale, UPSCALE_SIZES.map(s => ({ value: s, label: `${s.replace('x', '×')}${s.endsWith('MP') ? ` · ${tUi('目标像素')}` : ''}` })), scale => setOptions(v => ({ ...v, scale: scale as UpscaleOptions['scale'] })))}<div className="iu-dimensions"><span>{input ? `${input.width} × ${input.height}` : '—'}</span><ArrowUpRight size={14} /><strong>{size.target ? `${size.target.width} × ${size.target.height}` : '—'}</strong></div>{size.error && <p className="iu-error">{tUi(size.error)}</p>}</div>
                <div className="iu-controls">
                    <label htmlFor="iu-optimization">{tUi('优化模式')}</label>{dropdown('iu-optimization', '优化模式', options.optimization, Object.entries(UPSCALE_MODES).map(([value, label]) => ({ value, label: tUi(label), disabled: options.engine === 'faithful' && ['repair', 'smart'].includes(value) })), optimization => setOptions(v => ({ ...v, optimization: optimization as UpscaleOptions['optimization'] })))}
                    <label htmlFor="iu-style">{tUi('风格倾向')}</label>{dropdown('iu-style', '风格倾向', options.style, Object.entries(UPSCALE_STYLES).map(([value, label]) => ({ value, label: tUi(label) })), style => setOptions(v => ({ ...v, style: style as UpscaleOptions['style'] })), !!busy || !redraw)}
                    <label htmlFor="iu-model">{tUi('创意引擎')}</label>{dropdown('iu-model', '创意引擎', options.model, [{ value: 'klein4b', label: `Klein 4B · ${tUi('8GB 推荐')}` }, { value: 'klein9b', label: `Klein 9B · ${tUi('更大模型')}` }], model => setOptions(v => ({ ...v, model: model as UpscaleOptions['model'] })), !!busy || !redraw)}
                    <label htmlFor="iu-upscaler">{tUi('超分模型')}</label>{dropdown('iu-upscaler', '超分模型', options.upscaler, [{ value: 'general', label: `Real-ESRGAN · ${tUi('通用')}` }, { value: 'anime', label: `Real-ESRGAN · ${tUi('动漫插画')}` }], upscaler => setOptions(v => ({ ...v, upscaler: upscaler as UpscaleOptions['upscaler'] })))}
                </div>
                <p className="iu-hint iu-mode-hint">{tUi(options.optimization === 'poster' ? '保真超分，保留原字形；不使用生成模型重写文字。' : options.optimization === 'repair' || options.optimization === 'smart' ? '修复幅度较大，建议提高结构修复以保留轮廓。' : creative ? '风格通过描述引导重绘。引擎显示实际本地模型。' : '保真超分仅改善像素与清晰度，不进行风格重绘。')}</p>
                {creative ? <><div className="iu-section"><div className="iu-label">{tUi('效果预设')}</div><div className="iu-presets">{UPSCALE_PRESETS.map(p => <button key={p.label} disabled={!!busy} aria-pressed={options.creativity === p.creativity && options.similarity === p.similarity && options.structure === p.structure} onClick={() => setOptions(v => ({ ...v, creativity: p.creativity, similarity: p.similarity, structure: p.structure }))}>{tUi(p.label)}</button>)}</div></div>
                    {([
                        ['创意性', 'creativity', -10, 10, options.creativity === -10 ? '已关闭分块重绘，仅执行预放大。' : '越高补充越多细节，也更容易改变原图。'],
                        ['相似性', 'similarity', -10, 10, '越高重绘幅度越小，保留更多原图特征。'],
                        ['结构修复', 'structure', 0, 3, '保护原图轮廓、文字与五官，减少错位重影；0 为自由重绘。'],
                        ['分形', 'fractal', -5, 5, '越高使用越细的分块，实际分块 ' + Math.min(1024, Math.max(320, options.tile - options.fractal * 64)) + ' px。'],
                        ['细节修复', 'detailRepair', 0, 3, '结构修复开启时，控制在原轮廓内补充的微细纹理。'],
                    ] as const).map(([label, key, min, max, hint]) => <label className="iu-range" key={key}><span>{tUi(label)}<output>{options[key]}</output></span><input aria-label={tUi(label)} type="range" min={min} max={max} step={1} value={options[key]} disabled={!!busy || (key === 'detailRepair' && options.structure === 0)} onChange={e => setOptions(v => ({ ...v, [key]: Number(e.target.value) }))} /><small>{tUi(hint)}</small></label>)}
                    <label className="iu-prompt"><span className="iu-label">{tUi('辅助描述')}<span>{tUi('可选')}</span></span><textarea rows={3} maxLength={2000} disabled={!!busy} value={options.prompt} onChange={e => setOptions(v => ({ ...v, prompt: e.target.value }))} placeholder={tUi('描述画面主体、材质或希望增强的细节…')} /></label></>
                    : <label className="iu-range"><span>{tUi('增强强度')}<output>{Math.round(options.strength * 100)}%</output></span><input type="range" min={0} max={1} step={.05} value={options.strength} disabled={!!busy} onChange={e => setOptions(v => ({ ...v, strength: Number(e.target.value) }))} /></label>}
                <details className="iu-advanced"><summary>{tUi('高级设置')}<ChevronDown size={14} /></summary><div>
                    {creative && <><label className="iu-label" htmlFor="iu-tile">{tUi('分块大小')}</label>{dropdown('iu-tile', '分块大小', String(options.tile), [{ value: '512', label: tUi('512 · 8GB 推荐') }, { value: '768', label: tUi('768 · 更大上下文') }, { value: '1024', label: tUi('1024 · 更高显存占用') }], tile => setOptions(v => ({ ...v, tile: Number(tile) })))}<p className="iu-hint">{tUi('小分块更省显存，大分块有利于连贯的纹理。')}</p><label className="iu-label" htmlFor="iu-seed">{tUi('随机种子')}</label><div className="iu-seed"><input id="iu-seed" type="number" min={0} max={4294967295} disabled={!!busy} value={options.seed} onChange={e => setOptions(v => ({ ...v, seed: Math.min(4294967295, Math.max(0, Math.floor(Number(e.target.value) || 0))) }))} /><button className="iu-icon" disabled={!!busy} aria-label={tUi('锁定随机种子')} aria-pressed={options.seedLocked} onClick={() => setOptions(v => ({ ...v, seedLocked: !v.seedLocked }))}>{options.seedLocked ? <Lock size={15} /> : <Unlock size={15} />}</button><button className="iu-icon" disabled={!!busy} aria-label={tUi('更换随机种子')} onClick={() => setOptions(v => ({ ...v, seed: crypto.getRandomValues(new Uint32Array(1))[0] }))}><Shuffle size={15} /></button></div></>}
                    <label className="iu-range"><span>{tUi('细节锐化')}<output>{Math.round(options.detail * 100)}%</output></span><input type="range" min={0} max={1} step={.05} value={options.detail} disabled={!!busy} onChange={e => setOptions(v => ({ ...v, detail: Number(e.target.value) }))} /></label><button className="iu-text-button" disabled={!!busy} onClick={() => setOptions({ ...UPSCALE_DEFAULTS })}><RotateCcw size={13} />{tUi('恢复默认')}</button>
                </div></details>
                <div className="iu-device"><div><Cpu size={15} /><strong>{status?.hardware.gpuName || tUi('本地运行环境')}</strong><button className="iu-icon" disabled={!!busy} aria-label={tUi('重新检测')} onClick={() => setRevision(v => v + 1)}><RefreshCw size={13} /></button></div><p>{status?.hardware.vramMib ? `${(status.hardware.vramMib / 1024).toFixed(1)} GB · ` : ''}{redraw ? `Klein ${options.model === 'klein4b' ? '4B' : '9B'} + Real-ESRGAN` : 'Real-ESRGAN'}</p>{unavailable ? <p className="iu-error">{tUi(unavailable)}</p> : <small><span className="iu-dot" />{tUi(cached ? '所选模型已缓存' : '首次使用自动准备并下载模型')}</small>}<details><summary>{tUi('模型缓存与运行环境')}</summary><p>{status?.imageUpscaleCacheRoot || tUi('使用设置中的当前缓存目录')}</p><p>{tUi(vulkan ? 'Vulkan 运行组件与两款超分模型合计约 44MB，无需 Python 环境。' : redraw ? options.model === 'klein4b' ? '4B 模型约 5.2GB；缺少运行环境时另下载约 2GB。' : '9B 模型约 14GB，采用非商业许可。' : '超分模型约 18–64MB；缺少运行环境时另下载约 2GB。')}</p>{options.model === 'klein9b' && redraw && <a href="https://huggingface.co/black-forest-labs/FLUX.2-klein-9B" target="_blank" rel="noreferrer">{tUi('Klein 9B 模型与许可')}</a>}{!vulkan && <button className="iu-text-button" disabled={!!busy} onClick={() => void configure()}><FolderOpen size={13} />{tUi('复用已有运行环境')}</button>}</details></div>
                <div className="iu-submit">{busy === 'run' || busy === 'prepare' ? <button className="iu-button iu-primary" onClick={cancel}><Square size={15} />{tUi(busy === 'prepare' ? '停止准备' : '停止放大')}</button> : <button className="iu-button iu-primary" disabled={!!busy || !input || !size.target || !!unavailable} onClick={() => void run()}>{busy ? <Loader2 size={15} className="iu-spin" /> : <Sparkles size={15} />}{tUi(busy === 'save' ? '正在保存…' : busy === 'import' ? '正在导入…' : output ? '再次放大' : '开始放大')}</button>}<small>{tUi('本机处理')} · {tUi(isGlobalOssUploadEnabled() ? '结果按当前设置保存至图床' : '结果保存在本地')}</small></div>
                {installProgress && <LocalModelDownloadPanel progress={installProgress} onCancel={cancel} />}
            </aside>
            <main className={`iu-main${dragging ? ' is-dragging' : ''}`} onDragOver={e => { e.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}>
                <div className="iu-stage-bar"><span>{input ? input.file.name : tUi('预览工作区')}</span><div>{output && <div className="iu-segment" role="group" aria-label={tUi('预览方式')}>{(['compare', 'original', 'result'] as const).map(v => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{tUi(v === 'compare' ? '滑动对比' : v === 'original' ? '原图' : '放大结果')}</button>)}</div>}<button ref={previewButton} className="iu-icon" disabled={!input} aria-label={tUi('查看大图')} onFocus={preloadLightbox} onPointerEnter={preloadLightbox} onClick={openPreview}><Maximize2 size={16} /></button></div></div>
                <div className="iu-stage">{input ? output && view === 'compare' ? <ImageComparisonSlider originalImage={input.url} adjustedImage={output.url} blurBackground={false} className="iu-compare" /> : <img className="iu-image" src={view !== 'original' && output ? output.url : input.url} alt={tUi(view === 'original' || !output ? '原图预览' : '放大结果预览')} /> : <div className="iu-empty"><div className="iu-empty-visual"><div /><div /><Maximize2 size={32} strokeWidth={1.1} /></div><span>LOCAL UPSCALE</span><h2>{tUi('让细节，重新清晰。')}</h2><p>{tUi('用本地模型放大图片，找回材质与纹理。')}</p><div><button className="iu-button iu-primary" disabled={!!busy} onClick={() => fileInput.current?.click()}><Upload size={15} />{tUi('选择图片')}</button><button className="iu-button" onClick={() => setShowHistory(true)}><History size={15} />{tUi('从历史选择')}</button></div><small>PNG / JPEG / WebP · {tUi('保留透明通道')}</small></div>}
                    {(busy === 'run' || busy === 'save') && <div className="iu-progress" role="status"><div><Loader2 size={15} className="iu-spin" /><span>{tUi(progress.message)}</span><output>{progress.value === null ? '…' : `${progress.value}%`}</output></div><div className={`iu-progress-track${progress.value === null ? ' is-indeterminate' : ''}`} role="progressbar" aria-label={tUi('图像放大进度')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.value ?? undefined}><i style={{ width: progress.value === null ? '30%' : `${progress.value}%` }} /></div><small>{tUi('可离开工具页继续工作')}</small></div>}
                </div>
                <footer className="iu-result-bar"><span>{output ? <><Check size={14} />{output.width} × {output.height}<small>{output.options.engine === 'creative' && output.options.optimization !== 'poster' && output.options.creativity > -10 ? tUi('创意放大') : tUi('保真放大')} · {(output.durationMs / 1000).toFixed(1)}s</small></> : input ? `${input.width} × ${input.height} · ${tUi('原图')}` : tUi('原图与结果将在这里对比')}</span><div>{output && <><button className="iu-button" disabled={downloading} onClick={() => void download()}><Download size={14} />{tUi('下载 PNG')}</button>{!output.saved && <button className="iu-button" disabled={!!busy} onClick={() => { if (locked.current) return; locked.current = true; setError(''); void save(output).catch(e => setError(errorText(e))).finally(end); }}>{tUi('重试保存')}</button>}{output.saved && onSendToCanvas && <button className="iu-button" disabled={!!busy} onClick={() => { void onSendToCanvas([output.saved!]).then(ok => { if (ok !== false) goStudioCanvas(); }).catch(e => setError(errorText(e))); }}><Send size={14} />{tUi('发送到画布')}</button>}</>}</div></footer>
                {(error || notice) && <div className={error ? 'iu-message iu-error' : 'iu-message'} role={error ? 'alert' : 'status'}>{tUi(error || notice)}</div>}
                {dragging && <div className="iu-drop"><ImagePlus size={28} />{tUi('松开，导入原图')}</div>}
            </main>
            {showHistory && <aside className="iu-history"><div className="iu-history-heading"><strong>{tUi('图片历史')}</strong><button className="iu-icon" aria-label={tUi('关闭历史')} onClick={() => { setShowHistory(false); historyButton.current?.focus(); }}><X size={16} /></button></div><input aria-label={tUi('搜索图片历史')} placeholder={tUi('搜索图片…')} value={query} onChange={e => { setQuery(e.target.value); setLimit(40); }} /><div className="iu-segment"><button aria-pressed={!onlyResults} onClick={() => setOnlyResults(false)}>{tUi('全部图片')}</button><button aria-pressed={onlyResults} onClick={() => setOnlyResults(true)}>{tUi('放大记录')}</button></div><div className="iu-history-list">{filtered.slice(0, limit).map(item => <button key={item.id} className="iu-history-item" disabled={!!busy} draggable={!busy} aria-label={tUi('选择历史图片：{0}', item.prompt || item.id)} onClick={() => void importFile(item)} onDragStart={e => { e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('application/json', JSON.stringify({ type: 'history-item', item })); }}><StudioGenerationMedia entry={studioHistoryImageEntry(item)} /><span>{item.prompt || tUi('未命名图片')}<small>{item.width} × {item.height}</small></span></button>)}{!filtered.length && <p className="iu-hint">{tUi('暂无图片')}</p>}{filtered.length > limit && <button className="iu-text-button" onClick={() => setLimit(v => v + 40)}>{tUi('加载更多')}</button>}{historyError && <p className="iu-error">{tUi(historyError)}</p>}</div></aside>}
        </div>
        {preview && createPortal(<LightboxHost key={preview.id} item={preview} quickOpen showPromptCopy={false} onClose={() => { setPreview(null); requestAnimationFrame(() => previewButton.current?.focus()); }} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
