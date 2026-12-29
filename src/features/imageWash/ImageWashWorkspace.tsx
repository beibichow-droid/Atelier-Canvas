import { LocalModelDownloadPanel } from '../../components/UI/LocalModelDownloadPanel';
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { ArrowLeft, Check, Download, FolderOpen, History, ImagePlus, Loader2, Maximize2, Plus, RefreshCw, Search, Send, Settings2, Sparkles, Square, Upload, X } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import { localModelCommand, type LocalModelStatus } from '../../services/localModels';
import { motionHistoryAsset, readMotionAssetFile } from '../../app/studioShell/studioMotionAssets';
import { StudioGenerationMedia } from '../../app/studioShell/StudioGenerationMedia';
import { ImageComparisonSlider } from '../../components/UI/ImageComparisonSlider';
import type { LightboxItem } from '../../components/UI/Lightbox';
import { LightboxHost, preloadLightbox } from '../../app/LightboxHost';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { goStudioCanvas } from '../../app/studioShell/studioShellStore';
import { loadAllHistoryPages, ensureHistorySqliteMigrated, persistHistoryToStorage, filterDeletedHistoryItems } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from '../../utils/mediaHostingOss';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { scheduleHistoryThumbnailSave } from '../../utils/scheduleHistoryThumbnailSave';
import { downloadLightboxToUserFolder, downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { generateNodeDownloadFileName } from '../../utils/downloadFileName';
import { getTopNavbarActions } from '../../utils/topNavbarActionsStore';
import { createTaskCompletionNotifier } from '../../utils/taskCompletionNotification';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { DEFAULT_WASH_CONFIG, WASH_STYLES, WASH_SETTINGS_KEY, readWashOptions, washUnavailable, prepareWash, parseWashHistoryDrop, washImageSize, runWashImage, storeWashResult, type WashOptions, type WashInstallProgress } from './imageWash';
import './imageWash.css';

type Input = { id: string; file: File; url: string; width: number; height: number;
    state: 'idle' | 'running' | 'completed' | 'failed'; error?: string; result?: HistoryItem;
    output?: Blob; outputUrl?: string; options?: WashOptions; durationMs?: number };
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export default function ImageWashWorkspace({ host, apiConfigs, history, setHistory, onBack, onSendToCanvas }: {
    host: HTMLElement | null; apiConfigs: ApiConfig[]; history: HistoryItem[];
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>; onBack: () => void;
    onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); const { isDark } = useStudioContentTheme();
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [inputs, setInputs] = useState<Input[]>([]);
    const [selected, setSelected] = useState('');
    const [options, setOptions] = useState(readWashOptions);
    const [providerId, setProviderId] = useState('');
    const [installedConfig, setInstalledConfig] = useState<ApiConfig | null>(null);
    const [installProgress, setInstallProgress] = useState<WashInstallProgress | null>(null);
    const [environment, setEnvironment] = useState<LocalModelStatus | null>(null);
    const [environmentError, setEnvironmentError] = useState('');
    const [checking, setChecking] = useState(false);
    const [configuring, setConfiguring] = useState(false);
    const [busy, setBusy] = useState(false);
    const [importing, setImporting] = useState(false);
    const [progress, setProgress] = useState({ index: 0, total: 0, percent: 0 });
    const [notice, setNotice] = useState('');
    const [showHistory, setShowHistory] = useState(false);
    const [older, setOlder] = useState<HistoryItem[]>([]);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [historyError, setHistoryError] = useState('');
    const [query, setQuery] = useState('');
    const [limit, setLimit] = useState(40);
    const [onlyResults, setOnlyResults] = useState(false);
    const [revision, setRevision] = useState(0);
    const [previewMode, setPreviewMode] = useState<'compare' | 'original' | 'result'>('compare');
    const [preview, setPreview] = useState<LightboxItem | null>(null);
    const [dragging, setDragging] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);
    const previewButton = useRef<HTMLButtonElement>(null);
    const alive = useRef(true);
    const running = useRef(false);
    const reading = useRef(false);
    const urls = useRef(new Set<string>());
    const control = useRef({ cancelled: false, taskId: '' });
    const providers = useMemo(() => [...new Map(apiConfigs.filter(c => c.enabled !== false && c.localComfy)
        .map(c => [c.localComfy!.providerId, c])).values()], [apiConfigs]);
    const config = installedConfig || providers.find(c => c.localComfy!.providerId === providerId) || DEFAULT_WASH_CONFIG;
    const currentProvider = config?.localComfy?.providerId || '';
    const active = inputs.find(i => i.id === selected) || inputs[0];
    const locked = busy || importing || configuring;
    useEffect(() => { if (locked) setActiveDropdown(null); }, [locked]);
    const modelRoot = (environment?.root || '').replace(/^\\\\\?\\UNC\\/, '\\\\').replace(/^\\\\\?\\/, '');
    const unavailable = environmentError || washUnavailable(environment);
    const needsInstall = Boolean(environment && environment.imageWashMissingFiles !== undefined && (!environment.root || environment.imageWashMissingFiles.length));
    const blocked = Boolean(environmentError || environment?.imageWashError || (unavailable && !needsInstall));
    const pending = inputs.filter(i => i.state !== 'completed');

    const cancel = () => {
        control.current.cancelled = true;
        if (control.current.taskId) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: control.current.taskId } }));
    };
    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; cancel(); urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current.clear(); };
    }, []);
    useEffect(() => { try { localStorage.setItem(WASH_SETTINGS_KEY, JSON.stringify(options)); } catch { /* Current settings remain usable. */ } }, [options]);
    useEffect(() => {
        if (!host) { setActiveDropdown(null); setShowHistory(false); setPreview(null); return; }
        const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !preview) setShowHistory(false); };
        window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
    }, [host, Boolean(preview)]);
    useEffect(() => {
        let current = true;
        setEnvironment(null); setEnvironmentError('');
        if (!currentProvider || !host) return;
        setChecking(true);
        void localModelCommand<LocalModelStatus>('local_models_status', { providerId: currentProvider })
            .then(value => { if (current) setEnvironment(value); })
            .catch(error => { if (current) setEnvironmentError(message(error)); })
            .finally(() => { if (current) setChecking(false); });
        return () => { current = false; };
    }, [currentProvider, Boolean(host), revision]);
    useEffect(() => {
        const changed = () => { setOlder([]); setRevision(v => v + 1); };
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, changed);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, changed);
    }, []);
    useEffect(() => {
        if (!showHistory) return;
        let current = true; setHistoryLoading(true); setHistoryError('');
        void loadAllHistoryPages({ mediaType: 'image' }).then(result => { if (current) setOlder(result.items); })
            .catch(() => { if (current) setHistoryError('较早的历史读取失败，当前历史仍可使用。'); })
            .finally(() => { if (current) setHistoryLoading(false); });
        return () => { current = false; };
    }, [showHistory, revision]);
    const records = useMemo(() => {
        const merged = new Map(older.map(item => [item.id, item]));
        history.forEach(item => merged.set(item.id, item));
        return filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...merged.values()])).filter(item => item.type === 'image' && item.status !== 'failed' && item.status !== 'generating')
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    }, [older, history, revision]);
    const visibleRecords = records.filter(i => (!onlyResults || i.studioTool === 'image-wash') && (i.prompt || '').toLowerCase().includes(query.toLowerCase()));
    const ownUrl = (blob: Blob) => { const url = URL.createObjectURL(blob); urls.current.add(url); return url; };
    const patch = (id: string, value: Partial<Input>) => { if (alive.current) setInputs(items => items.map(i => i.id === id ? { ...i, ...value } : i)); };

    const addFiles = async (files: File[]) => {
        if (running.current || reading.current || !files.length) return;
        reading.current = true; setImporting(true); setNotice('');
        const added: Input[] = [], failures: string[] = [];
        try {
            for (const file of files) {
                try {
                    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('仅支持 PNG、JPEG、WebP');
                    if (!file.size || file.size > 36 * 1024 * 1024) throw new Error('单张图片不能超过 36 MiB');
                    const size = await washImageSize(file);
                    if (alive.current) added.push({ id: crypto.randomUUID(), file, url: ownUrl(file), ...size, state: 'idle' });
                } catch (error) { failures.push(`${file.name}：${message(error)}`); }
            }
            if (alive.current) {
                setInputs(items => [...items, ...added]);
                if (added.length) { setSelected(added[0].id); setPreviewMode('compare'); }
                setNotice(failures.join('\n'));
            }
        } finally { reading.current = false; if (alive.current) setImporting(false); }
    };
    const addHistory = async (item: HistoryItem) => {
        if (running.current || reading.current) return;
        reading.current = true; setImporting(true); setNotice('');
        try {
            const file = await readMotionAssetFile(motionHistoryAsset(item));
            reading.current = false;
            if (alive.current) await addFiles([file]);
        } catch (error) { if (alive.current) setNotice(message(error)); }
        finally { reading.current = false; if (alive.current) setImporting(false); }
    };
    const drop = (event: DragEvent) => {
        event.preventDefault(); event.stopPropagation(); setDragging(false);
        if (locked) return;
        const item = parseWashHistoryDrop(event.dataTransfer.getData('application/json'));
        if (item) { void addHistory(item); return; }
        if (event.dataTransfer.files.length) void addFiles(Array.from(event.dataTransfer.files));
        else setNotice('请拖入电脑图片，或从右侧历史拖入一张图片。');
    };
    const remove = (item: Input) => {
        if (locked) return;
        for (const url of [item.url, item.outputUrl]) if (url && urls.current.delete(url)) URL.revokeObjectURL(url);
        setInputs(items => items.filter(i => i.id !== item.id));
    };

    const run = async (batch: Input[]) => {
        if (running.current || reading.current || (!batch.length && !needsInstall)) return;
        if (isStorageTransactionActive()) { setNotice('存储位置正在变更，请稍后再处理。'); return; }
        running.current = true; control.current = { cancelled: false, taskId: '' }; setBusy(true); setNotice('');
        const snapshot = { ...options };
        const notify = createTaskCompletionNotifier('generation', { id: crypto.randomUUID(), label: '质感增强', modelName: '本地增强' });
        let completed = 0, failed = 0;
        let executionConfig = config;
        try {
            if (!batch.length || batch.some(i => !i.output)) {
                let status = await localModelCommand<LocalModelStatus>('local_models_status', { providerId: currentProvider });
                if (status.imageWashMissingFiles !== undefined && (!status.root || status.imageWashMissingFiles.length)) {
                    setInstallProgress({ phase: 'checking', message: '正在准备本地增强组件', receivedBytes: 0, totalBytes: 0, root: environment?.imageWashCacheRoot || '' });
                    executionConfig = await prepareWash(config, p => { if (alive.current) setInstallProgress(p); }, () => !alive.current || control.current.cancelled);
                    if (alive.current) { setInstalledConfig(executionConfig); setInstallProgress(null); }
                    status = await localModelCommand<LocalModelStatus>('local_models_status', { providerId: executionConfig.localComfy!.providerId });
                }
                if (alive.current) setEnvironment(status);
                const problem = washUnavailable(status); if (problem) throw new Error(problem);
            }
            if (!batch.length) { if (alive.current) setNotice('本地增强组件已就绪，可以开始处理图片。'); return; }
            for (let index = 0; index < batch.length; index++) {
                if (control.current.cancelled || !alive.current) break;
                const input = batch[index], started = Date.now();
                let output = input.output, outputOptions = input.options || snapshot, durationMs = input.durationMs || 0, saved = false;
                control.current.taskId = crypto.randomUUID();
                setSelected(input.id); setPreviewMode('compare'); setProgress({ index: index + 1, total: batch.length, percent: 0 });
                patch(input.id, { state: 'running', error: '' });
                try {
                    if (!output) {
                        outputOptions = snapshot;
                        if (input.outputUrl && urls.current.delete(input.outputUrl)) URL.revokeObjectURL(input.outputUrl);
                        patch(input.id, { output: undefined, outputUrl: undefined, result: undefined });
                        output = await runWashImage(executionConfig, input.file, snapshot, {
                            taskId: control.current.taskId, nodeId: `image-wash-${input.id}`,
                            isCurrent: () => alive.current && !control.current.cancelled,
                            onProgress: percent => { if (alive.current) setProgress({ index: index + 1, total: batch.length, percent }); },
                        });
                        if (control.current.cancelled || !alive.current) break;
                        const size = await washImageSize(output);
                        if (size.width !== input.width || size.height !== input.height) throw new Error('增强结果尺寸与原图不一致，请检查本地插件');
                        durationMs = Date.now() - started;
                        patch(input.id, { output, outputUrl: ownUrl(output), options: snapshot, durationMs });
                    }
                    const result = await storeWashResult(output, input.file.name, input, outputOptions, durationMs);
                    await ensureHistorySqliteMigrated();
                    await persistHistoryToStorage([result], { force: true });
                    setHistory(items => [result, ...items]);
                    scheduleHistoryThumbnailSave(result.id, result.url, setHistory);
                    patch(input.id, { state: 'completed', result, error: '' }); saved = true; completed++;
                } catch (error) {
                    if (!control.current.cancelled) { patch(input.id, { state: 'failed', error: message(error) }); failed++; }
                } finally {
                    if (control.current.cancelled && !saved) patch(input.id, { state: 'idle', error: '' });
                    control.current.taskId = '';
                }
            }
            if (completed) notify();
            if (alive.current) setNotice(control.current.cancelled ? `已停止，已完成的 ${completed} 张结果保留在历史中。`
                : `已完成 ${completed} 张${failed ? `，${failed} 张未完成，可单独重试。` : '，结果已保存到历史。'}`);
        } catch (error) { if (alive.current) setNotice(message(error)); }
        finally { running.current = false; if (alive.current) { setBusy(false); setInstallProgress(null); } }
    };
    const download = async (input: Input) => {
        if (!input.output) return;
        try {
            const name = await generateNodeDownloadFileName({ nodeName: `质感增强-${input.file.name.replace(/\.[^.]+$/, '')}`, content: input.result?.originalUrl || input.result?.url || input.outputUrl || '', previewType: 'image', settings: {} } as CanvasNode, 0, undefined, 'png');
            const saved = input.result ? await downloadLightboxToUserFolder(input.result.originalUrl || input.result.url, name, 'image', { assetId: input.result._assetId })
                : await downloadBlobToUserFolder(input.output, name, 'image');
            setNotice(saved.ok ? saved.hint : saved.error || '下载未完成');
        } catch (error) { setNotice(message(error)); }
    };
    const send = async (item: HistoryItem) => {
        try { if (onSendToCanvas && await onSendToCanvas([item]) !== false) goStudioCanvas(); }
        catch (error) { setNotice(message(error)); }
    };
    const openPreview = () => {
        if (!active) return;
        const original = previewMode === 'original' || !active.outputUrl;
        const url = original ? active.url : active.outputUrl!;
        setPreview({ id: `${active.id}-${original ? 'original' : 'result'}`, type: 'image', url, originalUrl: url, thumbnailUrl: url,
            title: `${active.file.name} · ${tUi(original ? '原图' : '处理后')}`, width: active.width, height: active.height,
            _assetId: original ? undefined : active.result?._assetId });
    };
    const closePreview = () => { setPreview(null); previewButton.current?.focus({ preventScroll: true }); };
    const configureModel = async () => {
        if (running.current || reading.current || configuring) return;
        if (isStorageTransactionActive()) { setNotice('存储位置正在变更，请稍后再选择模型目录。'); return; }
        setConfiguring(true);
        try {
            const root = await open({ directory: true, multiple: false, title: '选择质感增强模型目录', defaultPath: modelRoot || undefined });
            if (typeof root !== 'string' || !alive.current) return;
            await localModelCommand('local_models_configure', { providerId: DEFAULT_WASH_CONFIG.id, root, model: 'image-wash', backend: 'cuda' });
            if (alive.current) {
                setInstalledConfig(DEFAULT_WASH_CONFIG); setProviderId(''); setRevision(value => value + 1);
                setNotice('本地模型路径已保存，将直接读取此文件夹中的增强组件。');
            }
        } catch (error) { if (alive.current) setNotice(message(error)); }
        finally { if (alive.current) setConfiguring(false); }
    };

    return host && createPortal(<section className={`iw-workspace${showHistory ? ' has-history' : ''}`} aria-label={tUi('质感增强工作区')}
        onDragOver={event => { event.preventDefault(); event.stopPropagation(); if (!locked) setDragging(true); }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }} onDrop={drop}>
        <header className="iw-header"><button className="iw-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('质感增强')}</h1><p>{tUi('调整画面色调与细节质感，保留原图尺寸。')}</p></div><button className="iw-pill" aria-expanded={showHistory} onClick={() => setShowHistory(v => !v)}><History size={16} />{tUi('图片历史')}</button></header>
        <div className="iw-body"><main className="iw-main">
            <div className={`iw-stage${dragging ? ' is-dragging' : ''}`} aria-label={tUi('图片预览与拖入区域')}>
                {active ? <><div className="iw-stage-top"><span title={active.file.name}>{active.file.name}<small>{active.width} × {active.height}</small></span><div className="iw-stage-actions">{active.outputUrl && <div className="iw-segment" role="group" aria-label={tUi('效果对比')}><button aria-pressed={previewMode === 'compare'} onClick={() => setPreviewMode('compare')}>{tUi('滑动对比')}</button><button aria-pressed={previewMode === 'original'} onClick={() => setPreviewMode('original')}>{tUi('原图')}</button><button aria-pressed={previewMode === 'result'} onClick={() => setPreviewMode('result')}>{tUi('处理后')}</button></div>}<button ref={previewButton} className="iw-icon" title={tUi('查看大图')} aria-label={tUi('查看大图')} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={openPreview}><Maximize2 size={16} /></button></div></div>
                    {active.outputUrl && previewMode === 'compare' ? <div className="iw-image"><ImageComparisonSlider key={active.outputUrl} originalImage={active.url} adjustedImage={active.outputUrl} blurBackground={false} className="iw-comparison" /></div>
                        : <img className="iw-image" src={previewMode !== 'original' && active.outputUrl ? active.outputUrl : active.url} alt={previewMode === 'original' || !active.outputUrl ? tUi('原图预览') : tUi('处理后预览')} />}
                    {active.state === 'running' && <div className="iw-busy" role="status"><Loader2 size={16} className="iw-spin" />{tUi('正在处理')} {progress.index} / {progress.total} · {progress.percent}%</div>}
                    {active.output && <div className="iw-result-actions"><button className="iw-pill" onClick={() => void download(active)}><Download size={15} />{tUi('下载图片')}</button>{active.result && onSendToCanvas && <button className="iw-pill" onClick={() => void send(active.result!)}><Send size={15} />{tUi('发送到画布')}</button>}</div>}
                </> : <div className="iw-empty"><span className="iw-empty-mark"><Sparkles size={32} strokeWidth={1.2} /></span><h2>{tUi('让画面，多一点自然')}</h2><p>{tUi('拖入电脑里的图片，或从历史里挑一张。')}</p><div><button className="iw-pill iw-primary" disabled={importing} onClick={() => fileInput.current?.click()}><Upload size={16} />{tUi('上传图片')}</button><button className="iw-pill" onClick={() => setShowHistory(true)}><History size={16} />{tUi('从历史选择')}</button></div><small>PNG · JPEG · WebP</small></div>}
                {dragging && <div className="iw-drop-hint"><ImagePlus size={26} />{tUi('松开，添加图片')}</div>}
            </div>
            <div className="iw-inputs" aria-label={tUi('待处理图片')}>
                <button className="iw-add" aria-label={tUi('添加图片')} disabled={locked} onClick={() => fileInput.current?.click()}>{importing ? <Loader2 size={18} className="iw-spin" /> : <Plus size={18} />}</button>
                {inputs.map(item => <div className={`iw-input${active?.id === item.id ? ' is-active' : ''}`} key={item.id}><button onClick={() => { setSelected(item.id); setPreviewMode('compare'); }} aria-pressed={active?.id === item.id} aria-label={tUi('预览：{0}', item.file.name)}><img src={item.outputUrl || item.url} alt="" /><span>{item.file.name}<small>{item.state === 'completed' ? tUi('已保存') : item.state === 'failed' ? tUi('未完成') : item.state === 'running' ? tUi('处理中') : tUi('待处理')}</small></span>{item.state === 'completed' && <Check size={13} />}</button><button disabled={locked} className="iw-input-remove" aria-label={tUi('移除：{0}', item.file.name)} onClick={() => remove(item)}><X size={12} /></button></div>)}
            </div>
            <div className="iw-controls"><div className="iw-option"><span>{tUi('质感风格')}</span><div className="iw-segment" role="group" aria-label={tUi('质感风格')}>{WASH_STYLES.map(style => <button key={style.value} disabled={locked} aria-pressed={options.style === style.value} onClick={() => setOptions(value => ({ ...value, style: style.value }))}>{tUi(style.label)}</button>)}</div></div>
                <label className="iw-strength"><span>{tUi('增强强度')}<output>{Math.round(options.intensity * 100)}%</output></span><input aria-label={tUi('增强强度')} type="range" min={0} max={1} step={.05} value={options.intensity} disabled={locked} onChange={event => setOptions(value => ({ ...value, intensity: Number(event.target.value) }))} /></label>
                {busy ? <button className="iw-pill iw-run" onClick={cancel}><Square size={14} />{installProgress ? tUi('停止安装') : tUi('停止处理')}</button> : <button className="iw-pill iw-primary iw-run" disabled={locked || checking || !inputs.length || blocked} onClick={() => void run(pending.length ? pending : inputs.map(i => ({ ...i, output: undefined, options: undefined })))}><Sparkles size={16} />{!pending.length && inputs.length ? tUi('再次处理') : pending.some(i => i.state === 'failed') ? tUi('重试未完成') : tUi('开始处理')}{(pending.length || inputs.length) > 1 && <span>{pending.length || inputs.length}</span>}</button>}
            </div>
            <div className="iw-environment"><span className={unavailable ? '' : 'is-ready'}>{checking ? <Loader2 size={12} className="iw-spin" /> : <span className="iw-dot" />}{installProgress ? tUi('正在准备本地组件') : needsInstall && !blocked ? tUi('首次使用自动下载组件') : unavailable ? tUi('本地组件待就绪') : tUi('本地增强已就绪')}</span>{needsInstall && !blocked && <button disabled={locked || checking} onClick={() => void run([])}><Download size={13} />{tUi('下载组件')}</button>}{providers.length > 0 && <NodeParamDropdown scopeId="image-wash" dropdownType="provider" ariaLabel={tUi('本地模型目录')} value={installedConfig || currentProvider === DEFAULT_WASH_CONFIG.id ? '' : currentProvider} options={[{ value: '', label: tUi('自动检测本地组件') }, ...providers.map(config => ({ value: config.localComfy!.providerId, label: config.provider }))]} onSelect={value => { setInstalledConfig(null); setProviderId(value); }} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={locked} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} className="iw-provider-picker" translateLabels={false} />}<button disabled={locked || checking} onClick={() => setRevision(v => v + 1)} aria-label={tUi('重新检测组件')} title={tUi('重新检测组件')}><RefreshCw size={13} /></button>{blocked && <button onClick={() => getTopNavbarActions()?.onOpenSettings()}><Settings2 size={13} />{tUi('设置')}</button>}<div className="iw-model-location"><button type="button" disabled={locked || checking} onClick={() => void configureModel()} aria-label={tUi('设置本地模型路径')} title={modelRoot || tUi('选择解压后包含 ComfyUI 和 python_embeded 的模型文件夹')}>{configuring ? <Loader2 size={13} className="iw-spin" /> : <FolderOpen size={13} />}<span>{tUi('本地模型路径')}</span><span className="iw-model-location-value">{modelRoot || tUi('选择模型文件夹')}</span></button></div><small>{tUi('逐张处理 · 原尺寸输出')}</small></div>
            {installProgress && <LocalModelDownloadPanel progress={installProgress} onCancel={cancel} />}
            {unavailable && !installProgress && <p className="iw-notice">{tUi(needsInstall && !blocked ? '可先下载组件，也可在首次处理时自动下载并安装；完成后继续处理，已有完整组件会直接复用。' : unavailable)}</p>}
            {active?.error && <p className="iw-error" role="alert">{active.error}{active.output && <button className="iw-pill" disabled={locked} onClick={() => void run([active])}>{tUi('重试保存')}</button>}</p>}
            {notice && <p className="iw-notice" role="status">{tUi(notice)}</p>}
        </main>
        {showHistory && <aside className="iw-history" aria-label={tUi('可拖入的图片历史')}><header><strong>{tUi('图片历史')}</strong><button className="iw-icon" aria-label={tUi('关闭图片历史')} onClick={() => setShowHistory(false)}><X size={17} /></button></header><div className="iw-segment" role="group" aria-label={tUi('历史类型')}><button aria-pressed={!onlyResults} onClick={() => setOnlyResults(false)}>{tUi('全部图片')}</button><button aria-pressed={onlyResults} onClick={() => setOnlyResults(true)}>{tUi('处理结果')}</button></div><label className="iw-search"><Search size={14} /><input autoFocus value={query} aria-label={tUi('搜索图片历史')} placeholder={tUi('搜索名称或提示词')} onChange={e => { setQuery(e.target.value); setLimit(40); }} /></label><p>{tUi('拖到左侧，或点击加入待处理。')}</p><div className="iw-history-list">
            {visibleRecords.slice(0, limit).map(item => <button className="iw-history-item" key={item.id} disabled={locked} draggable={!locked} title={item.prompt} aria-label={tUi('添加历史图片：{0}', item.prompt || item.id)} onClick={() => void addHistory(item)} onDragStart={event => { event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData('application/json', JSON.stringify({ type: 'history-item', item })); }}><span className="iw-history-thumb"><StudioGenerationMedia entry={{ id: item.id, createdAt: item.timestamp || 0, mediaType: 'image', content: item.url, originalUrl: item.originalUrl || item.url, thumbnailUrl: item.thumbnailUrl || '', assetId: item._assetId, generatedImages: [] }} /></span><span>{item.prompt || tUi('未命名图片')}<small>{item.studioTool === 'image-wash' ? tUi('处理结果') : item.modelName}</small></span><Plus size={14} /></button>)}
            {!visibleRecords.length && <p>{historyLoading ? tUi('正在读取历史…') : tUi('暂无匹配的图片')}</p>}{historyError && <p role="alert">{tUi(historyError)}</p>}{visibleRecords.length > limit && <button className="iw-pill" onClick={() => setLimit(v => v + 40)}>{tUi('显示更多')}</button>}
        </div></aside>}
        </div><input ref={fileInput} hidden multiple type="file" accept="image/png,image/jpeg,image/webp" aria-label={tUi('上传待处理图片')} onChange={event => { void addFiles(Array.from(event.target.files || [])); event.target.value = ''; }} />
        {preview && createPortal(<LightboxHost key={preview.id} item={preview} quickOpen showPromptCopy={false} onClose={closePreview} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
