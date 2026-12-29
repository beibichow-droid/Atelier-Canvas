import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { ArrowLeft, ArrowUpRight, Download, History, ImagePlus, Maximize2, RotateCcw, Square, Upload, X, Grid3X3 } from 'lucide-react';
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
import { MAX_PIXEL_PIXELS, PIXEL_DEFAULTS, PIXEL_MODES, parsePixelDraft, pixelInputProblem, type PixelDraft, type PixelOptions } from './pixelOptimize';
import { runPixelOptimize, type PixelOutput } from './pixelOptimizeRuntime';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './pixelOptimize.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_pixel_optimize_v1');
const loadDraft = () => { try { return parsePixelDraft(localStorage.getItem(draftKey())); } catch { return parsePixelDraft(null); } };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const mediaEntry = (media: MatteMedia) => ({ id: media.assetId || '', createdAt: 0, content: media.url, originalUrl: media.url, assetId: media.assetId, thumbnailUrl: media.thumbnailUrl || '', generatedImages: [], mediaType: 'image' as const });
const resultMedia = (item: HistoryItem): MatteMedia => ({ url: item.originalUrl || item._ossRemoteUrl || item.url, assetId: item._globalOssUrlOnly ? undefined : item._assetId, thumbnailUrl: item.thumbnailUrl, name: '像素优化结果.png', width: item.width!, height: item.height! });
const recordLabel = (item: HistoryItem) => item.prompt?.split('\n')[0] || '像素优化';
type PendingResult = { item: HistoryItem; output?: PixelOutput };

export default function PixelOptimizeWorkspace({ host, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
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
    const fileInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null), slot = useRef<'source' | 'template'>('source');
    const lock = useRef(false), alive = useRef(true), abort = useRef<AbortController | null>(null), owner = useRef(`pixel-optimize-${crypto.randomUUID()}`), urls = useRef<string[]>([]);
    const ownUrl = (blob: Blob) => { const url = URL.createObjectURL(blob); urls.current.push(url); return url; };
    const releaseUrls = () => { urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current = []; };
    const patch = (value: Partial<PixelDraft>) => { if (!lock.current) setDraft(previous => ({ ...previous, ...value })); };
    const options = (value: Partial<PixelOptions>) => patch({ options: { ...draft.options, ...value } });
    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current || urls.current.length) throw new Error('像素优化或未保存的结果仍在使用中，请完成保存后再切换存储位置。'); saveDraft(); }), []);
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
    const sessions = records.filter(item => item.studioTool === 'pixel-optimize' && item.pixelOptimize && recordLabel(item).toLowerCase().includes(query.toLowerCase()));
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
    const importFile = async (file: File, target: 'source' | 'template') => {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('请选择 PNG、JPG 或 WebP 图片。');
        if (!file.size || file.size > 36 * 1024 * 1024) throw new Error('图片需大于 0 且不超过 36 MB。');
        let bitmap: ImageBitmap;
        try { bitmap = await createImageBitmap(file); } catch { throw new Error('无法读取这张图片，请确认文件完整且为 PNG、JPG 或 WebP。'); }
        const { width, height } = bitmap; bitmap.close();
        if (width * height > MAX_PIXEL_PIXELS) throw new Error('图片超过 1677 万像素，请缩小后重试。');
        if (!alive.current) return;
        const media = await storeMatteMedia(file, file.name, crypto.randomUUID(), width, height);
        if (!alive.current) return;
        setDraft(previous => ({ ...previous, [target]: media })); if (target === 'source') setView('source'); setPicker(null);
    };
    const upload = (file: File, target: 'source' | 'template') => void action('正在保存输入原图…', () => importFile(file, target));
    const pickSource = (asset: MotionAsset) => void action('正在读取素材原图…', async () => { const target = slot.current, file = await readMotionAssetFile(asset); if (alive.current) await importFile(file, target); });
    const saveResult = async (pending: PendingResult) => {
        let item = pending.item;
        if (pending.output) {
            const { blob, thumbnail, width, height } = pending.output;
            const media = await storeMatteMedia(blob, '像素优化结果', item.id, width, height, thumbnail);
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
    const process = () => void action('正在优化像素…', async () => {
        const snapshot = structuredClone(draftRef.current), problem = pixelInputProblem(snapshot);
        if (problem) throw new Error(problem);
        const started = Date.now(), controller = new AbortController(); abort.current = controller;
        setProcessing(true); setProgress(0); let completed = false;
        try {
            const output = await runPixelOptimize(snapshot, controller.signal, value => { if (alive.current) setProgress(value); });
            if (!alive.current || controller.signal.aborted) return;
            setProcessing(false); setBusy('正在保存像素结果…');
            const item: HistoryItem = { id: crypto.randomUUID(), type: 'image', status: 'completed', progress: 100, url: ownUrl(output.blob), thumbnailUrl: ownUrl(output.thumbnail), width: output.width, height: output.height,
                prompt: `${PIXEL_MODES.find(mode => mode.id === snapshot.mode)!.label} · ${snapshot.source?.name || '图片'}`, modelName: '像素优化 · 本地', studioTool: 'pixel-optimize',
                pixelOptimize: { draft: snapshot, palette: output.palette, grid: output.grid }, durationMs: Date.now() - started, ...teachingTag(), ...createHistoryTimeFields() };
            const pending = { item, output }; completed = true;
            setResult(item); setView('result'); setUnsaved(pending); await saveResult(pending);
        } catch (error) {
            if (controller.signal.aborted) { if (alive.current) setNotice('已停止处理，输入设置和上一结果已保留。'); }
            else throw new Error(completed ? `结果已保留，但保存未完成：${errorText(error)}。请重试保存。` : errorText(error));
        } finally { abort.current = null; }
    });
    const restore = (item: HistoryItem) => void action('正在恢复处理记录…', async () => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }; full.prompt = await resolveHistoryItemPrompt(full);
        if (!alive.current || !full.pixelOptimize) return;
        setDraft(parsePixelDraft(JSON.stringify(full.pixelOptimize.draft))); setResult(full); setUnsaved(null); setView('result'); setPicker(null); setNotice('已恢复输入图、色表参考、处理参数和结果。');
    });
    const download = () => void action('正在读取原始像素尺寸并下载…', async () => {
        if (!result) return;
        const saved = await downloadBlobToUserFolder(await matteOriginalBlob(resultMedia(result)), `像素优化-${result.width}x${result.height}.png`, 'image');
        if (!saved.ok) throw new Error(saved.error || '下载未完成，请重试。'); if (alive.current) setNotice(saved.hint);
    });
    const entry = view === 'result' && result ? studioHistoryImageEntry(result) : draft.source ? mediaEntry(draft.source) : null;
    const ready = !pixelInputProblem(draft), changed = result?.pixelOptimize && JSON.stringify(result.pixelOptimize.draft) !== JSON.stringify(draft);
    const sliders: [keyof Pick<PixelOptions, 'minCell' | 'snap' | 'colors' | 'paletteColors' | 'blockSize' | 'blockColors'>, string, number, number][] = draft.mode === 'grid' ? [['minCell', '最小格边长', 2, 16], ['snap', '网格吸附范围', 0, 50]]
        : draft.mode === 'colors' ? [['colors', '目标颜色数', 2, 64]] : draft.mode === 'palette' ? [['paletteColors', '参考色表上限', 2, 128]] : [['blockSize', '像素块边长', 1, 64], ['blockColors', '限制颜色 · 0 为关闭', 0, 64]];
    if (!host) return null;
    return createPortal(<section className={`ed-workspace im-workspace po-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('像素转化与优化')}>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={fileInput} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload(file, slot.current); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('像素转化与优化')}</h1><p>{tUi('游戏素材')} / {tUi('网格、颗粒与配色，在这里整理')}</p></div><button disabled={!!busy || !!unsaved} onClick={() => setPicker('results')}><History size={15} />{tUi('处理记录')}</button></header>
        <div className="ed-body"><main className="ed-main"><div className="ed-stage-head"><div className="ed-segment"><button disabled={!!busy || !draft.source} aria-pressed={view === 'source'} onClick={() => setView('source')}>{tUi('输入原图')}</button><button disabled={!!busy || !result} aria-pressed={view === 'result'} onClick={() => setView('result')}>{tUi('处理结果')}</button></div><small>{view === 'result' && result ? `${result.width} × ${result.height}` : draft.source ? `${draft.source.width} × ${draft.source.height}` : tUi('等待添加图片')}</small></div>
            <div className="im-stage im-bg-checker">{processing ? <ToolGenerationProgress label={tUi(busy)} progress={progress} /> : entry ? <button className={`im-preview ${view === 'source' ? 'po-original' : ''}`} disabled={!!busy} aria-label={tUi('放大查看原图')} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => setLightbox(studioMediaPreview(entry, event.currentTarget, { title: view === 'result' ? '像素优化结果' : '输入原图' }))}>{view === 'result' && unsaved?.output ? <img src={result!.thumbnailUrl} alt={tUi('尚未保存的像素缩略图')} /> : <StudioGenerationMedia thumbnailOnly entry={entry} />}<span><Maximize2 size={13} />{tUi('查看原图')}</span></button> : <div className="im-empty"><Grid3X3 size={42} strokeWidth={1} /><strong>{tUi('让每一格像素，回到合适的位置')}</strong><p>{tUi(PIXEL_MODES.find(mode => mode.id === draft.mode)!.hint)}</p><small>{tUi('上传、拖入，或从画布与图片历史选择')}</small></div>}</div>
            <div className="im-toolbar"><p className="po-dimensions">{result?.pixelOptimize?.grid ? `${result.pixelOptimize.grid.automatic ? tUi('自动识别') : tUi('手动网格')} · ${result.width} × ${result.height}` : result ? `${result.width} × ${result.height} · PNG` : tUi('输入原图始终保留')}</p>{result && <><button disabled={!!busy || !!unsaved} onClick={() => { patch({ source: resultMedia(result) }); setView('source'); }}>{tUi('用结果继续处理')}</button><button disabled={!!busy} onClick={download}><Download size={14} />PNG</button><button disabled={!!busy || !!unsaved || !onSendToCanvas} onClick={() => void action('正在发送到画布…', async () => { if (onSendToCanvas) { await onSendToCanvas([result]); if (alive.current) setNotice('已发送到画布。'); } })}><ArrowUpRight size={14} />{tUi('发送到画布')}</button></>}</div>
            {!!result?.pixelOptimize?.palette.length && <div className="po-palette"><small>{tUi('使用色表')} · {result.pixelOptimize.palette.length} {tUi('色')}</small><div>{result.pixelOptimize.palette.map((rgb, i) => <i key={i} style={{ background: `rgb(${rgb.join(',')})` }} title={`#${rgb.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`} />)}</div></div>}
            <p className="ed-stage-note">{tUi(changed ? '输入或参数已调整，上一结果仍保留；重新处理后更新。' : '预览使用缩略图；放大和下载读取原图。PNG 按处理后的实际像素尺寸导出。')}</p>
        </main><aside className="ed-sidebar"><div className="ed-settings"><section><strong>{tUi('处理方式')}</strong><div className="im-modes po-modes">{PIXEL_MODES.map(mode => <button key={mode.id} disabled={!!busy} aria-pressed={draft.mode === mode.id} onClick={() => patch({ mode: mode.id })}>{tUi(mode.label)}</button>)}</div><p className="ed-hint">{tUi(PIXEL_MODES.find(mode => mode.id === draft.mode)!.hint)}</p></section>
            <section><strong>{tUi('输入素材')}</strong><div className={`im-inputs ${draft.mode === 'palette' ? 'is-dual' : ''}`}>{(draft.mode === 'palette' ? ['source', 'template'] as const : ['source'] as const).map(target => <div className="im-input" key={target}><div className="ed-section-heading"><small>{tUi(target === 'source' ? '待处理图片' : '色表参考图')}</small>{draft[target] && <button className="ed-icon" disabled={!!busy} aria-label={tUi(target === 'source' ? '移除输入图' : '移除色表参考图')} onClick={() => patch({ [target]: undefined })}><X size={13} /></button>}</div><button className="ed-upload" disabled={!!busy} onClick={() => { slot.current = target; fileInput.current?.click(); }} onDragOver={event => { event.preventDefault(); event.stopPropagation(); }} onDrop={event => { event.preventDefault(); event.stopPropagation(); const file = event.dataTransfer.files[0]; if (file) upload(file, target); }}>{draft[target] ? <StudioGenerationMedia thumbnailOnly entry={mediaEntry(draft[target]!)} /> : <ImagePlus size={22} strokeWidth={1.3} />}</button><div className="ed-input-actions"><button disabled={!!busy} aria-label={tUi(target === 'source' ? '上传输入图' : '上传色表参考图')} onClick={() => { slot.current = target; fileInput.current?.click(); }}><Upload size={12} />{tUi('上传')}</button><button disabled={!!busy} onClick={() => { slot.current = target; setSourceTab('history'); setPicker('input'); }}>{tUi('从素材选')}</button></div><small className="im-input-name" title={draft[target]?.name}>{draft[target]?.name || 'PNG / JPG / WebP'}</small></div>)}</div></section>
            <section><div className="ed-section-heading"><strong>{tUi('处理设置')}</strong><button className="ed-icon" disabled={!!busy} aria-label={tUi('重置像素参数')} onClick={() => patch({ options: { ...PIXEL_DEFAULTS } })}><RotateCcw size={13} /></button></div>
                {(draft.mode === 'grid' || draft.mode === 'blocks') && <div className="ed-field"><span>{tUi('格内取样')}</span><NodeParamDropdown scopeId="pixel-optimize" dropdownType="sample" ariaLabel={tUi('格内取样')} value={draft.mode === 'grid' ? draft.options.sample : draft.options.blockSample} options={[{ value: 'center', label: '中心像素' }, { value: 'median', label: '中位数' }, ...(draft.mode === 'grid' ? [{ value: 'majority', label: '多数色' }] : [])]} onSelect={value => options(draft.mode === 'grid' ? { sample: value as PixelOptions['sample'] } : { blockSample: value as PixelOptions['blockSample'] })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>}
                {draft.mode === 'grid' && <><label className="ed-check"><input type="checkbox" disabled={!!busy} checked={draft.options.manual} onChange={event => options({ manual: event.target.checked })} />{tUi('手动指定网格')}</label>{draft.options.manual && <div className="po-grid-fields">{(['columns', 'rows'] as const).map(key => <label key={key}>{tUi(key === 'columns' ? '列数' : '行数')}<input type="number" aria-label={tUi(key === 'columns' ? '网格列数' : '网格行数')} disabled={!!busy} min={1} max={512} value={draft.options[key]} onChange={event => options({ [key]: Math.max(1, Math.min(512, Math.round(Number(event.target.value) || 1))) })} /></label>)}</div>}</>}
                {sliders.filter(([key]) => !(key === 'minCell' && draft.options.manual)).map(([key, title, min, max]) => <label className="im-slider" key={key}><span>{tUi(title)}<output>{draft.options[key]}{key === 'snap' ? '%' : key === 'minCell' || key === 'blockSize' ? ' px' : ''}</output></span><input type="range" aria-label={tUi(title)} disabled={!!busy} min={min} max={max} value={draft.options[key]} onChange={event => { let value = Number(event.target.value); if (key === 'blockColors' && value === 1) value = draft.options.blockColors > 1 ? 0 : 2; options({ [key]: value }); }} /></label>)}
                {draft.mode === 'grid' && <><label className="ed-check"><input type="checkbox" disabled={!!busy} checked={draft.options.square} onChange={event => options({ square: event.target.checked })} />{tUi('行列差 1 时裁去末行或末列')}</label><p className="ed-hint">{tUi('适合放大或边缘不齐的像素画；识别不准时请手动指定网格。')}</p></>}
                {(draft.mode === 'colors' || draft.mode === 'palette' || draft.mode === 'blocks' && draft.options.blockColors > 0) && <><div className="ed-field"><span>{tUi('颜色距离')}</span><NodeParamDropdown scopeId="pixel-optimize" dropdownType="metric" ariaLabel={tUi('颜色距离')} value={draft.options.metric} options={[{ value: 'lab', label: 'LAB 感知' }, { value: 'rgb', label: 'RGB' }]} onSelect={value => options({ metric: value as PixelOptions['metric'] })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div><label className="ed-check"><input type="checkbox" disabled={!!busy} checked={draft.options.dither} onChange={event => options({ dither: event.target.checked })} />{tUi('抖动过渡')}</label><p className="ed-hint">{tUi('渐变图片可开抖动；清晰的像素角色建议关闭。')}</p></>}
            </section>
        </div><footer className="ed-generate-panel"><button className="ed-primary" disabled={!!busy || !ready || !!unsaved} onClick={process}><Grid3X3 size={16} />{tUi('开始优化')}</button>{processing && <button className="im-stop" onClick={() => abort.current?.abort()}><Square size={12} />{tUi('停止处理')}</button>}{unsaved && <button className="im-stop" disabled={!!busy} onClick={() => void action('正在重试保存…', () => saveResult(unsaved))}>{tUi('重试保存结果')}</button>}<p className="ed-hint">{tUi(!ready ? pixelInputProblem(draft) : '本地计算，无需模型与 Key。重采样与限色会改变像素，输入原图保留。')}</p>{busy && !processing && <p className="ed-notice" role="status">{tUi(busy)}</p>}{notice && <p className="ed-notice" role="status">{tUi(notice)}</p>}</footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={event => { if (event.target === event.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '像素优化处理记录' : '选择输入素材')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'input' && <div className="ed-segment">{(['history', 'canvas'] as const).map(tab => <button key={tab} aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>{tUi(tab === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索处理记录或素材')} placeholder={tUi('搜索图片名称或处理方式')} value={query} onChange={event => { setQuery(event.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker && (picker === 'results' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={!!busy} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{recordLabel(item)}</span></button>) : assets.slice(0, limit).map(asset => <button key={asset.id} disabled={!!busy} onClick={() => pickSource(asset)}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <StudioGenerationMedia thumbnailOnly entry={{ id: asset.id, createdAt: 0, content: asset.node?.content || '', originalUrl: asset.node?.content || '', assetId: asset.assetId, thumbnailUrl: asset.node?.thumbnailUrl || '', generatedImages: [], mediaType: 'image' }} />}<span>{asset.name}</span></button>))}</div>{loading ? <p className="ed-hint">{tUi('正在读取历史…')}</p> : !(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}{(picker === 'results' ? sessions.length : assets.length) > limit && <button onClick={() => setLimit(value => value + 48)}>{tUi('显示更多')}</button>}</dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
