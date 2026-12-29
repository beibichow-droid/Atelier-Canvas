import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { ArrowLeft, ArrowUpRight, Download, History, ImagePlus, Maximize2, RotateCcw, Square, Upload, X, Layers, Play, Pause, ChevronLeft, ChevronRight, FolderOpen, FileJson, Undo2 } from 'lucide-react';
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
import { COMPOSER_SLOTS, COMPOSER_LAYERS, COMPOSER_LABELS, MAX_COMPOSER_PIXELS, applyComposerFrame, composerFrame, composerGrid, composerLayout, composerProblem, parseComposerDraft, type ComposerDraft, type ComposerFrame, type ComposerSlot, type ComposerLayer, type ComposerTransform, type ComposerRecipe } from './layerComposer';
import { runComposer, composerArchive, importComposerArchive, type ComposerOutput } from './layerComposerRuntime';
import LayerComposerStage from './LayerComposerStage';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './layerComposer.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_layer_composer_v1');
const loadDraft = () => { try { return parseComposerDraft(localStorage.getItem(draftKey())); } catch { return parseComposerDraft(null); } };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const mediaEntry = (media: MatteMedia) => ({ id: media.assetId || '', createdAt: 0, content: media.url, originalUrl: media.url, assetId: media.assetId, thumbnailUrl: media.thumbnailUrl || '', generatedImages: [], mediaType: 'image' as const });
const recordLabel = (item: HistoryItem) => item.prompt?.split('\n')[0] || '图层合成';
type PendingResult = { item: HistoryItem; output?: ComposerOutput };

export default function LayerComposerWorkspace({ host, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); const { isDark } = useStudioContentTheme();
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [result, setResult] = useState<HistoryItem | null>(null), [unsaved, setUnsaved] = useState<PendingResult | null>(null), [view, setView] = useState<'edit' | 'result'>('edit');
    const [busy, setBusy] = useState(''), [processing, setProcessing] = useState(false), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<'input' | 'results' | null>(null), [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [loading, setLoading] = useState(false), [limit, setLimit] = useState(48);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const fileInput = useRef<HTMLInputElement>(null), projectInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null);
    const [slot, setSlot] = useState<ComposerSlot>('character'), slotRef = useRef(slot); slotRef.current = slot;
    const [index, setIndex] = useState(0), [scope, setScope] = useState<'current' | 'rest' | 'all'>('current'), [playing, setPlaying] = useState(false), [resultLayer, setResultLayer] = useState<ComposerLayer>('composite');
    const lock = useRef(false), alive = useRef(true), abort = useRef<AbortController | null>(null), owner = useRef(`layer-composer-${crypto.randomUUID()}`), urls = useRef<string[]>([]);
    const ownUrl = (blob: Blob) => { const url = URL.createObjectURL(blob); urls.current.push(url); return url; };
    const releaseUrls = () => { urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current = []; };
    const patch = (value: Partial<ComposerDraft>) => { if (!lock.current) setDraft(previous => ({ ...previous, ...value })); };
    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current || urls.current.length) throw new Error('图层合成或未保存的结果仍在使用中，请完成保存后再切换存储位置。'); saveDraft(); }), []);
    useEffect(() => {
        alive.current = true;
        const changed = () => { setDraft(loadDraft()); setResult(null); setUnsaved(null); setOlder([]); setPicker(null); setLightbox(null); setView('edit'); setIndex(0); setPlaying(false); releaseUrls(); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => { alive.current = false; abort.current?.abort(); releaseUrls(); setStudioBusy('canvas', owner.current, false); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed); };
    }, []);
    useEffect(() => { if (!host) { setActiveDropdown(null); setPicker(null); setLightbox(null); setPlaying(false); } }, [host]);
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
    const sessions = records.filter(item => item.studioTool === 'layer-composer' && item.layerComposer && recordLabel(item).toLowerCase().includes(query.toLowerCase()));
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
    const importFile = async (file: File, target = slotRef.current) => {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('请选择 PNG、JPG 或 WebP 图片。');
        if (!file.size || file.size > 36 * 1024 * 1024) throw new Error('图片需大于 0 且不超过 36 MB。');
        let bitmap: ImageBitmap;
        try { bitmap = await createImageBitmap(file); } catch { throw new Error('无法读取这张图片，请确认文件完整且为 PNG、JPG 或 WebP。'); }
        const { width, height } = bitmap; bitmap.close();
        if (width * height > MAX_COMPOSER_PIXELS) throw new Error('图片超过 1677 万像素，请缩小后重试。');
        if (!alive.current) return;
        const media = await storeMatteMedia(file, file.name, crypto.randomUUID(), width, height);
        if (!alive.current) return;
        setDraft(previous => ({ ...previous, inputs: { ...previous.inputs, [target]: { ...previous.inputs[target], media } } })); setView('edit'); setPlaying(false); setPicker(null);
    };
    const upload = (file: File) => void action('正在保存输入原图…', () => importFile(file, slotRef.current));
    const pickSource = (asset: MotionAsset) => void action('正在读取素材原图…', async () => { const file = await readMotionAssetFile(asset); if (alive.current) await importFile(file); });
    const saveResult = async (pending: PendingResult) => {
        let item = pending.item;
        if (pending.output) {
            const { layout, layers } = pending.output, saved = {} as ComposerRecipe['layers'];
            for (const layer of COMPOSER_LAYERS) saved[layer] = await storeMatteMedia(layers[layer].blob, `${COMPOSER_LABELS[layer]}序列图.png`, layer === 'composite' ? item.id : `${item.id}-${layer}`, layout.width, layout.height, layers[layer].thumbnail);
            const media = saved.composite;
            item = { ...item, url: media.url, originalUrl: media.url || undefined, _assetId: media.assetId, thumbnailUrl: media.thumbnailUrl,
                _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId,
                layerComposer: { ...item.layerComposer!, layers: saved } };
            if (!alive.current) return;
            setResult(item); setUnsaved({ item });
        }
        if (!alive.current) return;
        setHistory(items => [item, ...items.filter(old => old.id !== item.id)]);
        await persistHistoryToStorage([item], { force: true });
        if (alive.current) { setUnsaved(null); releaseUrls(); setNotice('合成结果、分层原图与逐帧参数已保存到画布历史。'); }
    };
    const process = () => void action('正在合成图层…', async () => {
        const snapshot = structuredClone(draftRef.current), problem = composerProblem(snapshot);
        if (problem) throw new Error(problem);
        const started = Date.now(), controller = new AbortController(); abort.current = controller;
        setPlaying(false); setProcessing(true); setProgress(0); let completed = false;
        try {
            const output = await runComposer(snapshot, controller.signal, value => { if (alive.current) setProgress(value); });
            if (!alive.current || controller.signal.aborted) return;
            setProcessing(false); setBusy('正在保存合成图层…');
            const { layout } = output, layers = {} as ComposerRecipe['layers'];
            for (const layer of COMPOSER_LAYERS) layers[layer] = { url: ownUrl(output.layers[layer].blob), thumbnailUrl: ownUrl(output.layers[layer].thumbnail), width: layout.width, height: layout.height, name: `${COMPOSER_LABELS[layer]}序列图.png` };
            const item: HistoryItem = { id: crypto.randomUUID(), type: 'image', status: 'completed', progress: 100, url: layers.composite.url, thumbnailUrl: layers.composite.thumbnailUrl, width: layout.width, height: layout.height,
                prompt: `图层合成 · ${snapshot.inputs.character.media?.name || '角色'} · ${layout.count} 帧`, modelName: '图层合成 · 本地', studioTool: 'layer-composer',
                layerComposer: { draft: snapshot, box: layout.box, columns: layout.columns, count: layout.count, layers }, durationMs: Date.now() - started, ...teachingTag(), ...createHistoryTimeFields() };
            const pending = { item, output }; completed = true;
            setResult(item); setView('result'); setResultLayer('composite'); setUnsaved(pending); await saveResult(pending);
        } catch (error) {
            if (controller.signal.aborted) { if (alive.current) setNotice('已停止合成，素材、逐帧设置和上一结果已保留。'); }
            else throw new Error(completed ? `结果已保留，但保存未完成：${errorText(error)}。请重试保存。` : errorText(error));
        } finally { abort.current = null; }
    });
    const restore = (item: HistoryItem) => void action('正在恢复处理记录…', async () => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }; full.prompt = await resolveHistoryItemPrompt(full);
        if (!alive.current || !full.layerComposer) return;
        setDraft(parseComposerDraft(JSON.stringify(full.layerComposer.draft))); setResult(full); setUnsaved(null); setView('result'); setPicker(null); setIndex(0); setPlaying(false); setResultLayer('composite'); setNotice('已恢复三组素材、逐帧设置、遮挡与合成结果。');
    });
    const selectedMedia = result?.layerComposer?.layers[resultLayer];
    const download = () => void action('正在读取原图并下载…', async () => {
        if (!selectedMedia) return;
        const saved = await downloadBlobToUserFolder(await matteOriginalBlob(selectedMedia), `图层合成-${resultLayer}-${selectedMedia.width}x${selectedMedia.height}.png`, 'image');
        if (!saved.ok) throw new Error(saved.error || '下载未完成，请重试。'); if (alive.current) setNotice(saved.hint);
    });
    const archive = (json = false) => void action(json ? '正在导出参数…' : '正在打包图层与工程…', async () => {
        if (!result?.layerComposer) return;
        const saved = await downloadBlobToUserFolder(await composerArchive(result.layerComposer, json), `Atelier-图层合成.${json ? 'json' : 'zip'}`, 'image');
        if (!saved.ok) throw new Error(saved.error || '导出未完成。'); if (alive.current) setNotice(saved.hint);
    });
    const importProject = (file: File) => void action('正在恢复工程素材…', async () => {
        const next = await importComposerArchive(file, () => alive.current);
        if (!alive.current) return;
        setDraft(next); setIndex(0); setPlaying(false); setView('edit'); setNotice('已恢复工程素材与逐帧参数；合成后可重新导出。');
    });
    const entry = selectedMedia ? mediaEntry(selectedMedia) : null;
    const layout = composerLayout(draft), current = composerFrame(draft, index), input = draft.inputs[slot], size = composerGrid(input), problem = composerProblem(draft);
    const changed = result?.layerComposer && JSON.stringify(result.layerComposer.draft) !== JSON.stringify(draft);
    const editFrame = (value: ComposerFrame, tracks = (['weapon', 'effect', 'marks'] as const).filter(key => JSON.stringify(current[key]) !== JSON.stringify(value[key])) as (keyof ComposerFrame)[]) => {
        if (lock.current) return; setPlaying(false);
        setDraft(previous => parseComposerDraft(JSON.stringify(applyComposerFrame(previous, index, value, scope, tracks))));
    };
    const transform = (key: keyof ComposerTransform, value: number | boolean | null) => { if (slot !== 'character') editFrame({ ...current, [slot]: { ...current[slot], [key]: value } }); };
    const grid = (key: 'columns' | 'rows' | 'count' | 'match', value: number | string) => {
        const next = { ...input, [key]: value };
        if (key === 'columns' || key === 'rows') next.count = Math.min(256, next.columns * next.rows);
        patch({ inputs: { ...draft.inputs, [slot]: next } }); setPlaying(false);
    };
    useEffect(() => { if (index >= draft.inputs.character.count) setIndex(0); }, [draft.inputs.character.count, index]);
    useEffect(() => {
        if (!playing || !host || processing || busy) return;
        const timer = window.setInterval(() => setIndex(value => (value + 1) % draft.inputs.character.count), 1000 / draft.fps);
        const stop = () => { if (document.hidden) setPlaying(false); }; document.addEventListener('visibilitychange', stop);
        return () => { clearInterval(timer); document.removeEventListener('visibilitychange', stop); };
    }, [playing, host, draft.fps, draft.inputs.character.count, processing, busy]);
    const numberField = (label: string, value: number, min: number, max: number, onChange: (value: number) => void, step = 1) => <label>{tUi(label)}<input type="number" aria-label={tUi(label)} disabled={!!busy} min={min} max={max} step={step} value={value} onChange={event => onChange(Math.max(min, Math.min(max, Number(event.target.value) || 0)))} /></label>;
    if (!host) return null;
    return createPortal(<section className={`ed-workspace im-workspace lc-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('智能图层合成')}>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={fileInput} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload(file); }} />
        <input hidden type="file" accept=".zip,application/zip" ref={projectInput} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) importProject(file); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('智能图层合成')}</h1><p>{tUi('游戏素材')} / {tUi('让角色、武器与特效落在同一帧')}</p></div><button disabled={!!busy || !!unsaved} onClick={() => projectInput.current?.click()}><FolderOpen size={14} />{tUi('打开工程')}</button><button disabled={!!busy || !!unsaved} onClick={() => { setPlaying(false); setPicker('results'); }}><History size={15} />{tUi('合成记录')}</button></header>
        <div className="ed-body"><main className="ed-main"><div className="ed-stage-head"><div className="ed-segment"><button disabled={!!busy} aria-pressed={view === 'edit'} onClick={() => setView('edit')}>{tUi('逐帧编辑')}</button><button disabled={!!busy || !result} aria-pressed={view === 'result'} onClick={() => { setPlaying(false); setView('result'); }}>{tUi('合成序列')}</button></div><small>{view === 'result' && result ? `${result.width} × ${result.height}` : `${layout.count} ${tUi('帧')} · ${layout.box.width} × ${layout.box.height}`}</small></div>
            {processing ? <div className="lc-stage im-bg-checker"><ToolGenerationProgress label={tUi(busy)} progress={progress} /></div> : view === 'edit' ? <LayerComposerStage draft={draft} index={index} disabled={!!busy} onChange={editFrame} onPause={() => setPlaying(false)} onUpload={() => { setSlot('character'); slotRef.current = 'character'; fileInput.current?.click(); }} /> : <div className="im-stage im-bg-checker">{entry && <button className="im-preview lc-result-preview" disabled={!!busy} aria-label={tUi('放大查看合成原图')} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => setLightbox(studioMediaPreview(entry, event.currentTarget, { title: COMPOSER_LABELS[resultLayer] }))}>{unsaved?.output ? <img src={selectedMedia!.thumbnailUrl} alt={tUi('尚未保存的合成缩略图')} /> : <StudioGenerationMedia thumbnailOnly entry={entry} />}<span><Maximize2 size={13} />{tUi('查看原图')}</span></button>}</div>}
            {view === 'edit' ? <div className="lc-playback"><button aria-label={tUi('上一帧')} disabled={!!busy || !draft.inputs.character.media} onClick={() => { setPlaying(false); setIndex((index + layout.count - 1) % layout.count); }}><ChevronLeft size={15} /></button><button aria-label={tUi(playing ? '暂停预览' : '播放预览')} disabled={!!busy || !draft.inputs.character.media} onClick={() => setPlaying(value => !value)}>{playing ? <Pause size={15} /> : <Play size={15} />}</button><button aria-label={tUi('下一帧')} disabled={!!busy || !draft.inputs.character.media} onClick={() => { setPlaying(false); setIndex((index + 1) % layout.count); }}><ChevronRight size={15} /></button><input type="range" aria-label={tUi('当前帧')} min={1} max={layout.count} disabled={!!busy} value={index + 1} onChange={event => { setPlaying(false); setIndex(Number(event.target.value) - 1); }} /><output>{index + 1} / {layout.count}</output><small>{draft.fps} FPS</small></div> : <div className="lc-layer-tabs">{COMPOSER_LAYERS.map(layer => <button key={layer} aria-pressed={resultLayer === layer} disabled={!!busy} onClick={() => setResultLayer(layer)}>{tUi(COMPOSER_LABELS[layer])}</button>)}</div>}
            <div className="im-toolbar"><p className="lc-dimensions">{result ? `${result.width} × ${result.height} · ${result.layerComposer?.count} ${tUi('帧')}` : tUi('角色 → 武器 → 特效 → 角色像素遮挡')}</p>{result && <><button disabled={!!busy} onClick={download}><Download size={14} />PNG</button><button disabled={!!busy || !!unsaved} onClick={() => archive()}><Download size={14} />{tUi('分层与工程 ZIP')}</button><button disabled={!!busy || !!unsaved} onClick={() => archive(true)}><FileJson size={14} />JSON</button><button disabled={!!busy || !!unsaved || !onSendToCanvas} onClick={() => void action('正在发送到画布…', async () => {
                if (!selectedMedia || !onSendToCanvas) return;
                const sent = await onSendToCanvas([{ ...result, id: resultLayer === 'composite' ? result.id : `${result.id}-${resultLayer}`, url: selectedMedia.url, originalUrl: selectedMedia.url || undefined, thumbnailUrl: selectedMedia.thumbnailUrl, _assetId: selectedMedia.assetId,
                    _ossRemoteUrl: selectedMedia.assetId ? undefined : selectedMedia.url, _ossThumbnailUrl: selectedMedia.assetId ? undefined : selectedMedia.thumbnailUrl, _globalOssUrlOnly: !selectedMedia.assetId, prompt: `${COMPOSER_LABELS[resultLayer]} · ${result.prompt}` }]);
                if (sent === false) throw new Error('发送未完成，请重试。'); if (alive.current) setNotice('当前图层已发送到画布。');
            })}><ArrowUpRight size={14} />{tUi('发送当前图层')}</button></>}</div>
            <p className="ed-stage-note">{tUi(changed ? '素材或参数已调整，上一结果仍保留；重新合成后更新导出。' : '编辑和序列预览使用缩略图；放大、合成与导出读取原图。工程包包含原始素材和逐帧设置。')}</p>
        </main><aside className="ed-sidebar"><div className="ed-settings">
            <section><strong>{tUi('输入图层')}</strong><div className="im-modes">{COMPOSER_SLOTS.map(key => <button key={key} disabled={!!busy} aria-pressed={slot === key} onClick={() => setSlot(key)}>{tUi(COMPOSER_LABELS[key])}{draft.inputs[key].media && <i className="lc-dot" />}</button>)}</div><div className="im-input"><div className="ed-section-heading"><small>{tUi(slot === 'character' ? '角色序列图' : `${COMPOSER_LABELS[slot]}序列图或单帧`)}</small>{input.media && <button className="ed-icon" disabled={!!busy} aria-label={tUi(`移除${COMPOSER_LABELS[slot]}素材`)} onClick={() => patch({ inputs: { ...draft.inputs, [slot]: { ...input, media: undefined } } })}><X size={13} /></button>}</div><button className="ed-upload" aria-label={tUi('添加当前图层素材')} disabled={!!busy} onClick={() => fileInput.current?.click()} onDragOver={event => { event.preventDefault(); event.stopPropagation(); }} onDrop={event => { event.preventDefault(); event.stopPropagation(); const file = event.dataTransfer.files[0]; if (file) upload(file); }}>{input.media ? <StudioGenerationMedia thumbnailOnly entry={mediaEntry(input.media)} /> : <ImagePlus size={22} strokeWidth={1.3} />}</button><div className="ed-input-actions"><button disabled={!!busy} aria-label={tUi('上传当前图层素材')} onClick={() => fileInput.current?.click()}><Upload size={12} />{tUi('上传')}</button><button disabled={!!busy} onClick={() => { setPlaying(false); setSourceTab('history'); setPicker('input'); }}>{tUi('从素材选')}</button></div><small className="im-input-name" title={input.media?.name}>{input.media?.name || 'PNG / JPG / WebP'}</small></div>
                <div className="lc-fields">{numberField('素材列数', input.columns, 1, 32, value => grid('columns', Math.round(value)))}{numberField('素材行数', input.rows, 1, 32, value => grid('rows', Math.round(value)))}{numberField('有效帧数', input.count, 1, Math.min(256, input.columns * input.rows), value => grid('count', Math.round(value)))}</div>
                {slot !== 'character' && <div className="ed-field"><span>{tUi('帧匹配')}</span><NodeParamDropdown scopeId="layer-composer" dropdownType="match" ariaLabel={tUi('帧匹配')} value={input.match} options={[{ value: 'loop', label: '循环匹配' }, { value: 'hold', label: '不足时停在末帧' }]} onSelect={value => grid('match', value)} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>}
                <p className="ed-hint">{input.media ? `${tUi('每帧')} ${size.width} × ${size.height} px · ${input.count} ${tUi('帧')}` : tUi('推荐透明 PNG；武器与特效可留空。')}{input.media && (input.media.width % input.columns !== 0 || input.media.height % input.rows !== 0) ? tUi('。行列不能整除，边缘余数像素不会进入帧。') : ''}</p>
            </section>
            <section><div className="ed-section-heading"><strong>{tUi('逐帧设置')} · {index + 1}</strong><button className="ed-icon" disabled={!!busy} aria-label={tUi('重置当前帧设置')} onClick={() => editFrame(parseComposerDraft(null).base, ['weapon', 'effect', 'marks'])}><RotateCcw size={13} /></button></div><div className="ed-field"><span>{tUi('应用范围')}</span><NodeParamDropdown scopeId="layer-composer" dropdownType="scope" ariaLabel={tUi('应用范围')} value={scope} options={[{ value: 'current', label: '仅当前帧' }, { value: 'rest', label: '当前及后续帧' }, { value: 'all', label: '全部帧' }]} onSelect={value => setScope(value as typeof scope)} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>
                {slot === 'character' ? <p className="ed-hint">{tUi('角色保持原位置；选中武器或特效，调整位移、旋转和枢轴。遮挡可直接在预览上绘制。')}</p> : <><div className="lc-fields">{numberField('X 位移', current[slot].x, -8192, 8192, value => transform('x', value))}{numberField('Y 位移', current[slot].y, -8192, 8192, value => transform('y', value))}{numberField('缩放 %', Math.round(current[slot].scale * 100), 5, 800, value => transform('scale', value / 100))}{numberField('旋转 °', current[slot].rotation, -360, 360, value => transform('rotation', value))}</div><label className="im-slider"><span>{tUi('透明度')}<output>{Math.round(current[slot].opacity * 100)}%</output></span><input type="range" aria-label={tUi('图层透明度')} disabled={!!busy} min={0} max={100} value={Math.round(current[slot].opacity * 100)} onChange={e => transform('opacity', Number(e.target.value) / 100)} /></label><label className="ed-check"><input type="checkbox" disabled={!!busy} checked={current[slot].visible} onChange={e => transform('visible', e.target.checked)} />{tUi('显示当前图层')}</label><details className="lc-pivot"><summary>{tUi('旋转枢轴')}</summary><div className="lc-fields">{numberField('枢轴 X', current[slot].pivotX ?? size.width / 2, -8192, 8192, value => transform('pivotX', value), .5)}{numberField('枢轴 Y', current[slot].pivotY ?? size.height / 2, -8192, 8192, value => transform('pivotY', value), .5)}</div><button disabled={!!busy} onClick={() => editFrame({ ...current, [slot]: { ...current[slot], pivotX: null, pivotY: null } })}>{tUi('枢轴居中')}</button></details></>}
                <div className="lc-mask-actions"><span>{tUi('遮挡')} · {current.marks.length}/64</span><button disabled={!!busy || !current.marks.length} onClick={() => editFrame({ ...current, marks: current.marks.slice(0, -1) })}><Undo2 size={13} />{tUi('撤销一笔')}</button><button disabled={!!busy || !current.marks.length} onClick={() => editFrame({ ...current, marks: [] })}>{tUi('清空')}</button></div><p className="ed-hint">{tUi('遮挡框与画笔只覆盖角色自身像素，透明区域保持透明。设置按所选范围应用。')}</p>
            </section>
            <section><strong>{tUi('序列输出')}</strong><div className="lc-fields">{numberField('输出列数', draft.outputColumns, 1, 32, value => patch({ outputColumns: Math.round(value) }))}{numberField('播放 FPS', draft.fps, 1, 30, value => patch({ fps: Math.round(value) }))}</div><p className="ed-hint">{tUi('按所有帧的范围自动外扩，五张图层序列共用尺寸和原点。')}</p></section>
        </div><footer className="ed-generate-panel"><div className="lc-output">{tUi('合成序列')}<span>{layout.width} × {layout.height} · {layout.count} {tUi('帧')}</span></div><button className="ed-primary" disabled={!!busy || !!problem || !!unsaved} onClick={process}><Layers size={16} />{tUi('合成图层')}</button>{processing && <button className="im-stop" onClick={() => abort.current?.abort()}><Square size={12} />{tUi('停止合成')}</button>}{unsaved && <button className="im-stop" disabled={!!busy} onClick={() => void action('正在重试保存…', () => saveResult(unsaved))}>{tUi('重试保存结果')}</button>}<p className="ed-hint">{tUi(problem || '本地合成，无需模型与 Key；输入素材始终保留。')}</p>{busy && !processing && <p className="ed-notice" role="status">{tUi(busy)}</p>}{notice && <p className="ed-notice" role="status">{tUi(notice)}</p>}</footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={event => { if (event.target === event.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '图层合成记录' : '选择图层素材')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'input' && <div className="ed-segment">{(['history', 'canvas'] as const).map(tab => <button key={tab} aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>{tUi(tab === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索合成记录或素材')} placeholder={tUi('搜索图片名称')} value={query} onChange={event => { setQuery(event.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker && (picker === 'results' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={!!busy} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{recordLabel(item)}</span></button>) : assets.slice(0, limit).map(asset => <button key={asset.id} disabled={!!busy} onClick={() => pickSource(asset)}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <StudioGenerationMedia thumbnailOnly entry={{ id: asset.id, createdAt: 0, content: asset.node?.content || '', originalUrl: asset.node?.content || '', assetId: asset.assetId, thumbnailUrl: asset.node?.thumbnailUrl || '', generatedImages: [], mediaType: 'image' }} />}<span>{asset.name}</span></button>))}</div>{loading ? <p className="ed-hint">{tUi('正在读取历史…')}</p> : !(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}{(picker === 'results' ? sessions.length : assets.length) > limit && <button onClick={() => setLimit(value => value + 48)}>{tUi('显示更多')}</button>}</dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
