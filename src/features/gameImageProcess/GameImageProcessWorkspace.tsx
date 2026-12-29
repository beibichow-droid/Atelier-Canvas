import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { ArrowLeft, ArrowUpRight, Download, History, ImagePlus, Maximize2, RotateCcw, Square, Upload, X, WandSparkles } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { StudioGenerationMedia, studioHistoryImageEntry, studioMediaPreview } from '../../app/studioShell/StudioGenerationMedia';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { LightboxHost, preloadLightbox } from '../../app/LightboxHost';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { teachingDraftKey, teachingTag } from '../../utils/teachingMode';
import { createHistoryTimeFields } from '../../utils/historySort';
import { filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority, persistHistoryToStorage, resolveHistoryItemPrompt } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { MatteMedia } from '../imageMatte/imageMatte';
import { matteOriginalBlob, storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { MAX_PROCESS_PIXELS, PROCESS_DEFAULTS, parseProcessDraft, processInputProblem, processOutputSize, type ProcessDraft, type ProcessOptions } from './gameImageProcess';
import { runImageProcess, type ProcessOutput } from './gameImageProcessRuntime';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './gameImageProcess.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_image_process_v1');
const loadDraft = () => { try { return parseProcessDraft(localStorage.getItem(draftKey())); } catch { return parseProcessDraft(null); } };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const mediaEntry = (media: MatteMedia) => ({ id: media.assetId || '', createdAt: 0, content: media.url, originalUrl: media.url, assetId: media.assetId, thumbnailUrl: media.thumbnailUrl || '', generatedImages: [], mediaType: 'image' as const });
const resultMedia = (item: HistoryItem): MatteMedia => ({ url: item.originalUrl || item._ossRemoteUrl || item.url, assetId: item._globalOssUrlOnly ? undefined : item._assetId, thumbnailUrl: item.thumbnailUrl, name: '图片处理结果.png', width: item.width!, height: item.height! });
const recordLabel = (item: HistoryItem) => item.prompt?.split('\n')[0] || '图片处理';
type PendingResult = { item: HistoryItem; output?: ProcessOutput };

export default function GameImageProcessWorkspace({ host, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); const { isDark } = useStudioContentTheme();
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [result, setResult] = useState<HistoryItem | null>(null), [unsaved, setUnsaved] = useState<PendingResult | null>(null), [view, setView] = useState<'source' | 'result'>('source');
    const [busy, setBusy] = useState(''), [processing, setProcessing] = useState(false), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<'input' | 'results' | null>(null), [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [loading, setLoading] = useState(false), [limit, setLimit] = useState(48);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const fileInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null);
    const lock = useRef(false), alive = useRef(true), abort = useRef<AbortController | null>(null), owner = useRef(`image-process-${crypto.randomUUID()}`), urls = useRef<string[]>([]);
    const ownUrl = (blob: Blob) => { const url = URL.createObjectURL(blob); urls.current.push(url); return url; };
    const releaseUrls = () => { urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current = []; };
    const patch = (value: Partial<ProcessDraft>) => { if (!lock.current) setDraft(previous => ({ ...previous, ...value })); };
    const options = (value: Partial<ProcessOptions>) => patch({ options: { ...draft.options, ...value } });
    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current || urls.current.length) throw new Error('图片处理或未保存的结果仍在使用中，请完成保存后再切换存储位置。'); saveDraft(); }), []);
    useEffect(() => {
        alive.current = true;
        const changed = () => { setDraft(loadDraft()); setResult(null); setUnsaved(null); setOlder([]); setPicker(null); setLightbox(null); setView('source'); releaseUrls(); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => { alive.current = false; abort.current?.abort(); releaseUrls(); setStudioBusy('canvas', owner.current, false); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed); };
    }, []);
    useEffect(() => { if (!host) { setActiveDropdown(null); setPicker(null); setLightbox(null); } }, [host]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => {
        if (!picker) return;
        let current = true; setLoading(true); setQuery(''); setLimit(48);
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (current) setOlder(page.items); })
            .catch(error => { if (current) setNotice(errorText(error)); }).finally(() => { if (current) setLoading(false); });
        return () => { current = false; };
    }, [picker]);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()]))
        .filter(item => item.type === 'image' && item.status === 'completed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history]);
    const sessions = records.filter(item => item.studioTool === 'image-process' && item.imageProcess && recordLabel(item).toLowerCase().includes(query.toLowerCase()));
    const assets = (sourceTab === 'canvas' ? motionCanvasAssets(picker === 'input' ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset)).filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const begin = (message: string) => {
        if (lock.current) return false;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return false; }
        lock.current = true; setActiveDropdown(null); setBusy(message); setNotice(''); setStudioBusy('canvas', owner.current, true); return true;
    };
    const end = () => { lock.current = false; setStudioBusy('canvas', owner.current, false); if (alive.current) { setBusy(''); setProcessing(false); } };
    const action = async (message: string, task: () => Promise<void>) => {
        if (!begin(message)) return;
        try { await task(); } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const importFile = async (file: File) => {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('请选择 PNG、JPG 或 WebP 图片。');
        if (!file.size || file.size > 36 * 1024 * 1024) throw new Error('图片需大于 0 且不超过 36 MB。');
        let bitmap: ImageBitmap;
        try { bitmap = await createImageBitmap(file); } catch { throw new Error('无法读取这张图片，请确认文件完整且为 PNG、JPG 或 WebP。'); }
        const { width, height } = bitmap; bitmap.close();
        if (width * height > MAX_PROCESS_PIXELS) throw new Error('图片超过 1677 万像素，请缩小后重试。');
        if (!alive.current) return;
        const media = await storeMatteMedia(file, file.name, crypto.randomUUID(), width, height);
        if (!alive.current) return;
        setDraft(previous => ({ ...previous, source: media })); setView('source'); setPicker(null);
    };
    const upload = (file: File) => void action('正在保存输入原图…', () => importFile(file));
    const pickSource = (asset: MotionAsset) => void action('正在读取素材原图…', async () => { const file = await readMotionAssetFile(asset); if (alive.current) await importFile(file); });
    const saveResult = async (pending: PendingResult) => {
        let item = pending.item;
        if (pending.output) {
            const { blob, thumbnail, width, height } = pending.output;
            const media = await storeMatteMedia(blob, '图片处理结果', item.id, width, height, thumbnail);
            item = { ...item, url: media.url, originalUrl: media.url || undefined, _assetId: media.assetId, thumbnailUrl: media.thumbnailUrl,
                _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId };
            if (!alive.current) return;
            setResult(item); setUnsaved({ item });
        }
        if (!alive.current) return;
        setHistory(items => [item, ...items.filter(old => old.id !== item.id)]);
        await persistHistoryToStorage([item], { force: true });
        if (alive.current) { setUnsaved(null); releaseUrls(); setNotice('处理结果、输入图片与参数已保存到画布历史。'); }
    };
    const process = () => void action('正在处理图片…', async () => {
        const snapshot = structuredClone(draftRef.current), problem = processInputProblem(snapshot);
        if (problem) throw new Error(problem);
        const started = Date.now(), controller = new AbortController(); abort.current = controller;
        setProcessing(true); setProgress(0); let completed = false;
        try {
            const output = await runImageProcess(snapshot, controller.signal, value => { if (alive.current) setProgress(value); });
            if (!alive.current || controller.signal.aborted) return;
            setProcessing(false); setBusy('正在保存处理结果…');
            const item: HistoryItem = { id: crypto.randomUUID(), type: 'image', status: 'completed', progress: 100, url: ownUrl(output.blob), thumbnailUrl: ownUrl(output.thumbnail), width: output.width, height: output.height,
                prompt: `${snapshot.mode === 'quick' ? '一键处理' : '精细处理'} · ${snapshot.source?.name || '图片'}`, modelName: '图片处理 · 本地', studioTool: 'image-process',
                imageProcess: { draft: snapshot, steps: output.steps }, durationMs: Date.now() - started, ...teachingTag(), ...createHistoryTimeFields() };
            const pending = { item, output }; completed = true;
            setResult(item); setView('result'); setUnsaved(pending); await saveResult(pending);
        } catch (error) {
            if (controller.signal.aborted) { if (alive.current) setNotice('已停止处理，输入设置和上一结果已保留。'); }
            else throw new Error(completed ? `结果已保留，但保存未完成：${errorText(error)}。请重试保存。` : errorText(error));
        } finally { abort.current = null; }
    });
    const restore = (item: HistoryItem) => void action('正在恢复处理记录…', async () => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }; full.prompt = await resolveHistoryItemPrompt(full);
        if (!alive.current || !full.imageProcess) return;
        setDraft(parseProcessDraft(JSON.stringify(full.imageProcess.draft))); setResult(full); setUnsaved(null); setView('result'); setPicker(null); setNotice('已恢复输入图、处理参数和结果。');
    });
    const download = () => void action('正在读取原始像素尺寸并下载…', async () => {
        if (!result) return;
        const saved = await downloadBlobToUserFolder(await matteOriginalBlob(resultMedia(result)), `图片处理-${result.width}x${result.height}.png`, 'image');
        if (!saved.ok) throw new Error(saved.error || '下载未完成，请重试。'); if (alive.current) setNotice(saved.hint);
    });
    const entry = view === 'result' && result ? studioHistoryImageEntry(result) : draft.source ? mediaEntry(draft.source) : null;
    const ready = !processInputProblem(draft), changed = result?.imageProcess && JSON.stringify(result.imageProcess.draft) !== JSON.stringify(draft);
    const expected = processOutputSize(draft), settings = draft.options;
    const numeric = (key: 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height', label: string, min: number) => <label key={key}>{tUi(label)}<input type="number" aria-label={tUi(label)} disabled={!!busy} min={min} max={min ? 4096 : 4095} value={settings[key]} onChange={event => options({ [key]: Math.max(min, Math.min(min ? 4096 : 4095, Math.round(Number(event.target.value) || min))) })} /></label>;
    const slider = (key: 'quickSize' | 'quickExtend' | 'tolerance' | 'softness' | 'stroke', label: string, min: number, max: number) => <label className="im-slider" key={key}><span>{tUi(label)}<output>{settings[key]}{['quickSize', 'quickExtend', 'stroke'].includes(key) ? ' px' : ''}</output></span><input type="range" aria-label={tUi(label)} disabled={!!busy} min={min} max={max} value={settings[key]} onChange={event => options({ [key]: Number(event.target.value) })} /></label>;
    if (!host) return null;
    return createPortal(<section className={`ed-workspace im-workspace gip-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('一键与精细处理')}>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={fileInput} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload(file); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('一键与精细处理')}</h1><p>{tUi('游戏素材')} / {tUi('快速整理，也能逐项细调')}</p></div><button disabled={!!busy || !!unsaved} onClick={() => setPicker('results')}><History size={15} />{tUi('处理记录')}</button></header>
        <div className="ed-body"><main className="ed-main"><div className="ed-stage-head"><div className="ed-segment"><button disabled={!!busy || !draft.source} aria-pressed={view === 'source'} onClick={() => setView('source')}>{tUi('输入原图')}</button><button disabled={!!busy || !result} aria-pressed={view === 'result'} onClick={() => setView('result')}>{tUi('处理结果')}</button></div><small>{view === 'result' && result ? `${result.width} × ${result.height}` : draft.source ? `${draft.source.width} × ${draft.source.height}` : tUi('等待添加图片')}</small></div>
            <div className="im-stage im-bg-checker">{processing ? <ToolGenerationProgress label={tUi(busy)} progress={progress} /> : entry ? <button className={`im-preview ${view === 'result' && (result?.imageProcess?.draft.mode === 'quick' || result?.imageProcess?.draft.options.nearest) ? 'gip-pixelated' : ''}`} disabled={!!busy} aria-label={tUi('放大查看原图')} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => setLightbox(studioMediaPreview(entry, event.currentTarget, { title: view === 'result' ? '图片处理结果' : '输入原图' }))}>{view === 'result' && unsaved?.output ? <img src={result!.thumbnailUrl} alt={tUi('尚未保存的处理缩略图')} /> : <StudioGenerationMedia thumbnailOnly entry={entry} />}<span><Maximize2 size={13} />{tUi('查看原图')}</span></button> : <div className="im-empty"><WandSparkles size={42} strokeWidth={1} /><strong>{tUi('把图片整理成可用的游戏素材')}</strong><p>{tUi('一键去底与镜像扩展，或精细控制尺寸和边缘')}</p><small>{tUi('上传、拖入，或从画布与图片历史选择')}</small></div>}</div>
            <div className="im-toolbar"><p className="gip-dimensions">{result ? `${result.width} × ${result.height} · PNG` : tUi('输入原图始终保留')}</p>{result && <><button disabled={!!busy || !!unsaved} onClick={() => { patch({ source: resultMedia(result) }); setView('source'); }}>{tUi('用结果继续处理')}</button><button disabled={!!busy} onClick={download}><Download size={14} />PNG</button><button disabled={!!busy || !!unsaved || !onSendToCanvas} onClick={() => void action('正在发送到画布…', async () => { if (onSendToCanvas) { await onSendToCanvas([result]); if (alive.current) setNotice('已发送到画布。'); } })}><ArrowUpRight size={14} />{tUi('发送到画布')}</button></>}</div>
            {!!result?.imageProcess?.steps.length && <p className="gip-steps">{result.imageProcess.steps.map(step => `${tUi(step.label)} ${step.width} × ${step.height}`).join(' → ')}</p>}
            <p className="ed-stage-note">{tUi(changed ? '输入或参数已调整，上一结果仍保留；重新处理后更新。' : '预览使用缩略图；放大和下载读取原图。PNG 按处理后的实际像素尺寸导出。')}</p>
        </main><aside className="ed-sidebar"><div className="ed-settings"><section><strong>{tUi('处理方式')}</strong><div className="im-modes">{(['quick', 'fine'] as const).map(mode => <button key={mode} disabled={!!busy} aria-pressed={draft.mode === mode} onClick={() => patch({ mode })}>{tUi(mode === 'quick' ? '一键处理' : '精细处理')}</button>)}</div><p className="ed-hint">{tUi(draft.mode === 'quick' ? '自动去底 → 正方形缩放 → 镜像条带扩展。' : '裁剪 → 去底 → 缩放 → 内描边，按需开启。')}</p></section>
            <section><div className="ed-section-heading"><strong>{tUi('输入素材')}</strong>{draft.source && <button className="ed-icon" disabled={!!busy} aria-label={tUi('移除输入图')} onClick={() => patch({ source: undefined })}><X size={13} /></button>}</div><div className="im-inputs"><div className="im-input"><button className="ed-upload" disabled={!!busy} aria-label={tUi('添加输入图')} onClick={() => fileInput.current?.click()} onDragOver={event => { event.preventDefault(); event.stopPropagation(); }} onDrop={event => { event.preventDefault(); event.stopPropagation(); const file = event.dataTransfer.files[0]; if (file) upload(file); }}>{draft.source ? <StudioGenerationMedia thumbnailOnly entry={mediaEntry(draft.source)} /> : <ImagePlus size={22} strokeWidth={1.3} />}</button><div className="ed-input-actions"><button disabled={!!busy} aria-label={tUi('上传输入图')} onClick={() => fileInput.current?.click()}><Upload size={12} />{tUi('上传')}</button><button disabled={!!busy} onClick={() => { setSourceTab('history'); setPicker('input'); }}>{tUi('从素材选')}</button></div><small className="im-input-name" title={draft.source?.name}>{draft.source?.name || 'PNG / JPG / WebP'}</small></div></div></section>
            <section><div className="ed-section-heading"><strong>{tUi('处理设置')}</strong><button className="ed-icon" disabled={!!busy} aria-label={tUi('重置处理参数')} onClick={() => patch({ options: { ...PROCESS_DEFAULTS } })}><RotateCcw size={13} /></button></div>
                {draft.mode === 'quick' ? <>{slider('quickSize', '缩放边长', 32, 512)}{slider('quickExtend', '镜像扩展高度', 0, 256)}<label className="ed-check"><input type="checkbox" disabled={!!busy} checked={settings.quickMatte} onChange={event => options({ quickMatte: event.target.checked })} />{tUi('自动识别左上角底色并去底')}</label><p className="ed-hint">{tUi('先拉伸为正方形，再插入水平镜像的中部条带。需要保持身形比例时，请使用精细处理。扩展设为 0 即关闭。')}</p></> : <>
                    <p className="gip-label">{tUi('裁剪边距 · px')}</p><div className="gip-fields gip-crop">{numeric('left', '左侧裁剪', 0)}{numeric('top', '顶部裁剪', 0)}{numeric('right', '右侧裁剪', 0)}{numeric('bottom', '底部裁剪', 0)}</div>
                    <div className="ed-field"><span>{tUi('去底方式')}</span><NodeParamDropdown scopeId="image-process" dropdownType="matte" ariaLabel={tUi('去底方式')} value={settings.matte} options={[{ value: 'off', label: '保留背景' }, { value: 'connected', label: '连通去底' }, { value: 'soft', label: '柔和去底' }]} onSelect={value => options({ matte: value as ProcessOptions['matte'] })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>
                    {settings.matte !== 'off' && <><label className="ed-check"><input type="checkbox" disabled={!!busy} checked={settings.keyMode === 'auto'} onChange={event => options({ keyMode: event.target.checked ? 'auto' : 'color' })} />{tUi('使用裁剪后左上角底色')}</label>{settings.keyMode === 'color' && <label className="im-color"><span>{tUi('指定底色')}</span><input type="color" aria-label={tUi('指定底色')} disabled={!!busy} value={settings.color} onChange={event => options({ color: event.target.value })} /></label>}{slider('tolerance', '去底容差', 0, 160)}{settings.matte === 'soft' && slider('softness', '柔化范围', 0, 80)}<p className="ed-hint">{tUi(settings.matte === 'connected' ? '只移除与画面边缘连通的底色，保留封闭区域。' : '按颜色距离柔化透明度，也会影响主体中的相似颜色。')}</p></>}
                    <p className="gip-label">{tUi('输出尺寸 · px')}</p><div className="gip-fields">{numeric('width', '输出宽度', 1)}{numeric('height', '输出高度', 1)}</div><label className="ed-check"><input type="checkbox" disabled={!!busy} checked={settings.keepRatio} onChange={event => options({ keepRatio: event.target.checked })} />{tUi('保持比例，居中透明留边')}</label><label className="ed-check"><input type="checkbox" disabled={!!busy} checked={settings.nearest} onChange={event => options({ nearest: event.target.checked })} />{tUi('最近邻缩放，保留像素硬边')}</label>
                    {slider('stroke', '内描边厚度', 0, 16)}{settings.stroke > 0 && <><label className="im-color"><span>{tUi('描边颜色')}</span><input type="color" aria-label={tUi('描边颜色')} disabled={!!busy} value={settings.strokeColor} onChange={event => options({ strokeColor: event.target.value })} /></label><label className="ed-check"><input type="checkbox" disabled={!!busy} checked={settings.repairFringe} onChange={event => options({ repairFringe: event.target.checked })} />{tUi('补齐紧邻描边的低透明碎边')}</label><p className="ed-hint">{tUi('描边向主体内部收，不增加原本完全透明的像素。')}</p></>}
                </>}
            </section>
        </div><footer className="ed-generate-panel"><div className="gip-output">{tUi('输出')}<span>{expected.width} × {expected.height} · PNG</span></div><button className="ed-primary" disabled={!!busy || !ready || !!unsaved} onClick={process}><WandSparkles size={16} />{tUi('开始处理')}</button>{processing && <button className="im-stop" onClick={() => abort.current?.abort()}><Square size={12} />{tUi('停止处理')}</button>}{unsaved && <button className="im-stop" disabled={!!busy} onClick={() => void action('正在重试保存…', () => saveResult(unsaved))}>{tUi('重试保存结果')}</button>}<p className="ed-hint">{tUi(!ready ? processInputProblem(draft) : '本地计算，无需模型与 Key。输入原图保留，结果可从处理记录恢复。')}</p>{busy && !processing && <p className="ed-notice" role="status">{tUi(busy)}</p>}{notice && <p className="ed-notice" role="status">{tUi(notice)}</p>}</footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={event => { if (event.target === event.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '图片处理记录' : '选择输入素材')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'input' && <div className="ed-segment">{(['history', 'canvas'] as const).map(tab => <button key={tab} aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>{tUi(tab === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索处理记录或素材')} placeholder={tUi('搜索图片名称或处理方式')} value={query} onChange={event => { setQuery(event.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker && (picker === 'results' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={!!busy} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{recordLabel(item)}</span></button>) : assets.slice(0, limit).map(asset => <button key={asset.id} disabled={!!busy} onClick={() => pickSource(asset)}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <StudioGenerationMedia thumbnailOnly entry={{ id: asset.id, createdAt: 0, content: asset.node?.content || '', originalUrl: asset.node?.content || '', assetId: asset.assetId, thumbnailUrl: asset.node?.thumbnailUrl || '', generatedImages: [], mediaType: 'image' }} />}<span>{asset.name}</span></button>))}</div>{loading ? <p className="ed-hint">{tUi('正在读取历史…')}</p> : !(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}{(picker === 'results' ? sessions.length : assets.length) > limit && <button onClick={() => setLimit(value => value + 48)}>{tUi('显示更多')}</button>}</dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
