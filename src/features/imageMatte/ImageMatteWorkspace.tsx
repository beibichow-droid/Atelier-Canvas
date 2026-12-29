import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowLeftRight, ArrowUpRight, Download, Eraser, History, ImagePlus, Maximize2, Pipette, RotateCcw, Square, Upload, X } from 'lucide-react';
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
import { MAX_DUAL_ALPHA_PIXELS } from '../dualAlpha/dualAlphaCore';
import { MATTE_DEFAULTS, MATTE_MODES, matteInputProblem, parseMatteDraft, type MatteDraft, type MatteMedia, type MatteOptions, type MatteSlot } from './imageMatte';
import { matteOriginalBlob, runMatte, storeMatteMedia, type MatteOutput } from './imageMatteRuntime';
import '../eightDirections/eightDirections.css';
import './imageMatte.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_image_matte_v1');
const loadDraft = () => { try { return parseMatteDraft(localStorage.getItem(draftKey())); } catch { return parseMatteDraft(null); } };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const mediaEntry = (media: MatteMedia) => ({ id: media.assetId || '', createdAt: 0, content: media.url, originalUrl: media.url, assetId: media.assetId, thumbnailUrl: media.thumbnailUrl || '', generatedImages: [], mediaType: 'image' as const });
const label = (item: HistoryItem) => item.prompt?.split('\n')[0] || '抠图去背';
type PendingResult = { item: HistoryItem; output?: MatteOutput };

export default function ImageMatteWorkspace({ host, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [result, setResult] = useState<HistoryItem | null>(null), [unsaved, setUnsaved] = useState<PendingResult | null>(null);
    const [view, setView] = useState<'source' | 'white' | 'black' | 'result'>(() => draft.mode === 'dual' ? 'white' : 'source'), [background, setBackground] = useState('checker'), [picking, setPicking] = useState(false);
    const [busy, setBusy] = useState(''), [processing, setProcessing] = useState(false), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<'input' | 'results' | null>(null), [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [loading, setLoading] = useState(false), [limit, setLimit] = useState(48);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const fileInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null), inputSlot = useRef<MatteSlot>('source');
    const lock = useRef(false), alive = useRef(true), abort = useRef<AbortController | null>(null), owner = useRef(`image-matte-${crypto.randomUUID()}`), urls = useRef<string[]>([]);
    const ownUrl = (blob: Blob) => { const url = URL.createObjectURL(blob); urls.current.push(url); return url; };
    const releaseUrls = () => { urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current = []; };
    const patch = (value: Partial<MatteDraft>) => { if (!lock.current) { setPicking(false); setDraft(previous => ({ ...previous, ...value })); } };
    const options = (value: Partial<MatteOptions>) => patch({ options: { ...draft.options, ...value } });
    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => {
        if (lock.current || urls.current.length) throw new Error('去背处理或未保存的结果仍在使用中，请完成保存后再切换存储位置。');
        saveDraft();
    }), []);
    useEffect(() => {
        alive.current = true;
        const changed = () => { const saved = loadDraft(); setDraft(saved); setResult(null); setUnsaved(null); setOlder([]); setPicker(null); setLightbox(null); setPicking(false); setView(saved.mode === 'dual' ? 'white' : 'source'); releaseUrls(); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => { alive.current = false; abort.current?.abort(); releaseUrls(); setStudioBusy('canvas', owner.current, false); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed); };
    }, []);
    useEffect(() => { if (!host) { setPicker(null); setLightbox(null); setPicking(false); } }, [host]);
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
    const sessions = records.filter(item => item.studioTool === 'image-matte' && item.imageMatte && label(item).toLowerCase().includes(query.toLowerCase()));
    const assets = (sourceTab === 'canvas' ? motionCanvasAssets(picker === 'input' ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset))
        .filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const begin = (message: string) => {
        if (lock.current) return false;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return false; }
        lock.current = true; setBusy(message); setPicking(false); setNotice(''); setStudioBusy('canvas', owner.current, true); return true;
    };
    const end = () => { lock.current = false; setStudioBusy('canvas', owner.current, false); if (alive.current) { setBusy(''); setProcessing(false); } };
    const action = async (message: string, task: () => Promise<void>) => {
        if (!begin(message)) return;
        try { await task(); } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const importFile = async (file: File, slot: MatteSlot) => {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('请选择 PNG、JPG 或 WebP 图片。');
        if (!file.size || file.size > 36 * 1024 * 1024) throw new Error('图片需大于 0 且不超过 36 MB。');
        let bitmap: ImageBitmap;
        try { bitmap = await createImageBitmap(file); } catch { throw new Error('无法读取这张图片，请确认文件完整且为 PNG、JPG 或 WebP。'); }
        const { width, height } = bitmap; bitmap.close();
        if (width * height > MAX_DUAL_ALPHA_PIXELS) throw new Error('图片超过 1677 万像素，请缩小后重试。');
        if (!alive.current) return;
        const media = await storeMatteMedia(file, file.name, crypto.randomUUID(), width, height);
        if (!alive.current) return;
        setDraft(previous => ({ ...previous, inputs: { ...previous.inputs, [slot]: media } })); setView(slot); setPicker(null);
    };
    const upload = (file: File, slot: MatteSlot) => void action('正在保存输入原图…', () => importFile(file, slot));
    const pickSource = (asset: MotionAsset) => void action('正在读取素材原图…', async () => {
        const slot = inputSlot.current, file = await readMotionAssetFile(asset);
        if (alive.current) await importFile(file, slot);
    });
    const saveResult = async (pending: PendingResult) => {
        let item = pending.item;
        if (pending.output) {
            const { blob, thumbnail, width, height } = pending.output;
            const media = await storeMatteMedia(blob, '去背透明图', item.id, width, height, thumbnail);
            item = { ...item, url: media.url, originalUrl: media.url || undefined, _assetId: media.assetId, thumbnailUrl: media.thumbnailUrl,
                _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId };
            if (!alive.current) return;
            setResult(item); setUnsaved({ item });
        }
        if (!alive.current) return;
        setHistory(items => [item, ...items.filter(old => old.id !== item.id)]);
        await persistHistoryToStorage([item], { force: true });
        if (alive.current) { setUnsaved(null); releaseUrls(); setNotice('透明原图与处理设置已保存到画布历史。'); }
    };
    const process = () => void action('正在去除背景…', async () => {
        const snapshot = structuredClone(draftRef.current), problem = matteInputProblem(snapshot);
        if (problem) throw new Error(problem);
        const started = Date.now(), controller = new AbortController(); abort.current = controller;
        setProcessing(true); setProgress(0);
        let completed = false;
        try {
            const output = await runMatte(snapshot, controller.signal, value => { if (alive.current) setProgress(value); });
            if (!alive.current || controller.signal.aborted) return;
            setProcessing(false); setBusy('正在保存透明原图…');
            const item: HistoryItem = { id: crypto.randomUUID(), type: 'image', status: 'completed', progress: 100,
                url: ownUrl(output.blob), thumbnailUrl: ownUrl(output.thumbnail), width: output.width, height: output.height,
                prompt: `${MATTE_MODES.find(mode => mode.id === snapshot.mode)!.label} · ${(snapshot.mode === 'dual' ? snapshot.inputs.white : snapshot.inputs.source)?.name || '图片'}`,
                modelName: '抠图去背 · 本地', studioTool: 'image-matte', imageMatte: { draft: snapshot }, durationMs: Date.now() - started,
                ...teachingTag(), ...createHistoryTimeFields() };
            const pending = { item, output }; completed = true;
            setResult(item); setView('result'); setUnsaved(pending);
            await saveResult(pending);
            if (alive.current && output.inconsistentRatio > .08) setNotice('已保存。两张底图存在较多颜色差异，请检查角色、光照与位置是否一致。');
        } catch (error) {
            if (controller.signal.aborted) { if (alive.current) setNotice('已停止处理，输入设置和上一结果已保留。'); }
            else throw new Error(completed ? `结果已保留，但保存未完成：${errorText(error)}。请重试保存。` : errorText(error));
        } finally { abort.current = null; }
    });
    const restore = (item: HistoryItem) => void action('正在恢复处理记录…', async () => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }; full.prompt = await resolveHistoryItemPrompt(full);
        if (!alive.current || !full.imageMatte) return;
        setDraft(parseMatteDraft(JSON.stringify(full.imageMatte.draft))); setResult(full); setUnsaved(null); setView('result'); setPicker(null); setNotice('已恢复输入图片、去背参数和透明结果。');
    });
    const input = draft.inputs[view === 'result' ? draft.mode === 'dual' ? 'white' : 'source' : view];
    const entry = view === 'result' && result ? studioHistoryImageEntry(result) : input ? mediaEntry(input) : null;
    const sampleColor = (event: MouseEvent<HTMLButtonElement>) => {
        if (!picking || !input) return;
        const rect = event.currentTarget.getBoundingClientRect(), fit = Math.min(rect.width / input.width, rect.height / input.height);
        const x = Math.floor((event.clientX - rect.left - (rect.width - input.width * fit) / 2) / fit), y = Math.floor((event.clientY - rect.top - (rect.height - input.height * fit) / 2) / fit);
        if (x < 0 || y < 0 || x >= input.width || y >= input.height) return;
        void action('正在读取原图颜色…', async () => {
            const bitmap = await createImageBitmap(await matteOriginalBlob(input));
            try {
                const canvas = new OffscreenCanvas(1, 1), context = canvas.getContext('2d', { willReadFrequently: true })!;
                context.drawImage(bitmap, x, y, 1, 1, 0, 0, 1, 1);
                const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
                if (!a) throw new Error('该位置已经透明，请选择不透明的背景颜色。');
                if (alive.current) setDraft(previous => ({ ...previous, options: { ...previous.options, color: `#${[r, g, b].map(c => c.toString(16).padStart(2, '0')).join('')}` } }));
            } finally { bitmap.close(); }
        });
    };
    const download = () => void action('正在读取透明原图并下载…', async () => {
        if (!result) return;
        const blob = await matteOriginalBlob({ url: result.originalUrl || result._ossRemoteUrl || result.url, assetId: result._assetId, width: result.width!, height: result.height! });
        const saved = await downloadBlobToUserFolder(blob, '去背透明图.png', 'image');
        if (!saved.ok) throw new Error(saved.error || '下载未完成，请重试。'); if (alive.current) setNotice(saved.hint);
    });
    const ready = !matteInputProblem(draft), changed = result?.imageMatte && JSON.stringify(result.imageMatte.draft) !== JSON.stringify(draft);
    const sliders: [keyof Pick<MatteOptions, 'tolerance' | 'softness' | 'spill' | 'opacity' | 'contrast' | 'erosion' | 'trim'>, string, number][] = draft.mode === 'dual'
        ? [['opacity', '不透明度', 100], ['contrast', '透明度曲线', 100]] : [['tolerance', '去背强度', 100], ['softness', '过渡柔和', 100]];
    if (draft.mode === 'chroma') sliders.push(['spill', '抑制溢色', 100]);
    sliders.push(['erosion', '边缘内缩', 5], ['trim', '柔边收紧', 100]);
    if (!host) return null;
    return createPortal(<section className={`ed-workspace im-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('抠图去背')} onKeyDown={event => { if (event.key === 'Escape') setPicking(false); }}>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={fileInput} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload(file, inputSlot.current); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('抠图去背')}</h1><p>{tUi('游戏素材')} / {tUi('本地处理 · 原尺寸透明 PNG')}</p></div><button disabled={!!busy || !!unsaved} onClick={() => setPicker('results')}><History size={15} />{tUi('处理记录')}</button></header>
        <div className="ed-body"><main className="ed-main"><div className="ed-stage-head"><div className="ed-segment">{(draft.mode === 'dual' ? ['white', 'black', 'result'] as const : ['source', 'result'] as const).map(tab => <button key={tab} disabled={!!busy || (tab === 'result' ? !result : !draft.inputs[tab])} aria-pressed={view === tab} onClick={() => { setView(tab); setPicking(false); }}>{tUi(tab === 'result' ? '透明结果' : tab === 'source' ? '输入原图' : tab === 'white' ? '白底图' : '黑底图')}</button>)}</div><small>{entry ? `${view === 'result' ? result?.width : input?.width} × ${view === 'result' ? result?.height : input?.height}` : tUi('等待添加图片')}</small></div>
            <div className={`im-stage im-bg-${background}`}>{processing ? <ToolGenerationProgress label={tUi(busy)} progress={progress} /> : entry ? <button className={`im-preview ${picking ? 'is-picking' : ''}`} disabled={!!busy} aria-label={tUi(picking ? '点击背景取色' : '放大查看原图')} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => { if (picking) sampleColor(event); else setLightbox(studioMediaPreview(entry, event.currentTarget, { title: view === 'result' ? '去背透明图' : '输入原图' })); }}>{view === 'result' && unsaved?.output ? <img src={result!.thumbnailUrl} alt={tUi('尚未保存的去背缩略图')} /> : <StudioGenerationMedia thumbnailOnly entry={entry} />}<span>{picking ? <Pipette size={13} /> : <Maximize2 size={13} />}{tUi(picking ? '点击背景取色 · Esc 退出' : '查看原图')}</span></button> : <div className="im-empty"><Eraser size={42} strokeWidth={1} /><strong>{tUi('留下角色，去掉背景')}</strong><p>{tUi(MATTE_MODES.find(mode => mode.id === draft.mode)!.hint)}</p><small>{tUi('支持上传、拖入或从画布与图片历史选择')}</small></div>}</div>
            <div className="im-toolbar"><div className="im-backgrounds" aria-label={tUi('预览底色')}>{[['checker', '透明棋盘'], ['light', '浅色底'], ['dark', '深色底']].map(([color, title]) => <button key={color} className={`im-swatch im-bg-${color}`} aria-label={tUi(title)} aria-pressed={background === color} onClick={() => setBackground(color)} />)}</div>{result && <><button disabled={!!busy} onClick={download}><Download size={14} />PNG</button><button disabled={!!busy || !!unsaved || !onSendToCanvas} onClick={() => void action('正在发送到画布…', async () => { if (onSendToCanvas) { await onSendToCanvas([result]); if (alive.current) setNotice('已发送到画布。'); } })}><ArrowUpRight size={14} />{tUi('发送到画布')}</button></>}</div>
            <p className="ed-stage-note">{tUi(changed ? '设置已调整，上一结果仍保留；重新处理后更新。' : '预览使用缩略图；放大与下载读取原图。预览底色不影响透明 PNG。')}</p>
        </main><aside className="ed-sidebar"><div className="ed-settings"><section><strong>{tUi('处理方式')}</strong><div className="im-modes">{MATTE_MODES.map(mode => <button key={mode.id} disabled={!!busy} aria-pressed={draft.mode === mode.id} onClick={() => { patch({ mode: mode.id }); setView(mode.id === 'dual' ? 'white' : 'source'); }}>{tUi(mode.label)}</button>)}</div><p className="ed-hint">{tUi(MATTE_MODES.find(mode => mode.id === draft.mode)!.hint)}</p></section>
            <section><div className="ed-section-heading"><strong>{tUi('输入素材')}</strong>{draft.mode === 'dual' && <button className="ed-icon" disabled={!!busy} aria-label={tUi('交换黑白底图')} onClick={() => patch({ inputs: { ...draft.inputs, white: draft.inputs.black, black: draft.inputs.white } })}><ArrowLeftRight size={14} /></button>}</div><div className={`im-inputs ${draft.mode === 'dual' ? 'is-dual' : ''}`}>{(draft.mode === 'dual' ? ['white', 'black'] as const : ['source'] as const).map(slot => <div key={slot} className="im-input"><div className="ed-section-heading"><small>{tUi(slot === 'source' ? '待处理图片' : slot === 'white' ? '白底原图' : '黑底原图')}</small>{draft.inputs[slot] && <button className="ed-icon" disabled={!!busy} aria-label={tUi(`移除${slot === 'source' ? '输入图' : slot === 'white' ? '白底图' : '黑底图'}`)} onClick={() => patch({ inputs: { ...draft.inputs, [slot]: undefined } })}><X size={13} /></button>}</div><button className="ed-upload" disabled={!!busy} onClick={() => { inputSlot.current = slot; fileInput.current?.click(); }} onDragOver={event => { event.preventDefault(); event.stopPropagation(); }} onDrop={event => { event.preventDefault(); event.stopPropagation(); const file = event.dataTransfer.files[0]; if (file) upload(file, slot); }}>{draft.inputs[slot] ? <StudioGenerationMedia thumbnailOnly entry={mediaEntry(draft.inputs[slot]!)} /> : <ImagePlus size={22} strokeWidth={1.3} />}</button><div className="ed-input-actions"><button disabled={!!busy} aria-label={tUi(`上传${slot === 'source' ? '输入图' : slot === 'white' ? '白底图' : '黑底图'}`)} onClick={() => { inputSlot.current = slot; fileInput.current?.click(); }}><Upload size={12} />{tUi('上传')}</button><button disabled={!!busy} onClick={() => { inputSlot.current = slot; setSourceTab('history'); setPicker('input'); }}>{tUi('从素材选')}</button></div><small className="im-input-name" title={draft.inputs[slot]?.name}>{draft.inputs[slot]?.name || 'PNG / JPG / WebP'}</small></div>)}</div>{draft.mode === 'dual' && <p className="ed-hint">{tUi('两张图需尺寸、位置与角色完全一致，仅底色不同。')}</p>}</section>
            <section><div className="ed-section-heading"><strong>{tUi('去背设置')}</strong><button className="ed-icon" aria-label={tUi('重置去背参数')} disabled={!!busy} onClick={() => patch({ options: { ...MATTE_DEFAULTS } })}><RotateCcw size={13} /></button></div>{draft.mode === 'chroma' && <><div className="im-color"><input type="color" aria-label={tUi('去除的背景颜色')} disabled={!!busy} value={draft.options.color} onChange={event => options({ color: event.target.value })} /><span>{draft.options.color.toUpperCase()}</span><button disabled={!!busy || !draft.inputs.source} aria-pressed={picking} onClick={() => { setView('source'); setPicking(!picking); }}><Pipette size={13} />{tUi('取色')}</button></div><p className="ed-hint">{tUi('选择背景独有的颜色；角色中的相同颜色也会受影响。')}</p></>}{sliders.map(([key, text, max]) => <label className="im-slider" key={key}><span>{tUi(text)}<output>{draft.options[key]}{key === 'erosion' ? ' px' : ''}</output></span><input type="range" aria-label={tUi(text)} min={0} max={max} value={draft.options[key]} disabled={!!busy} onChange={event => options({ [key]: Number(event.target.value) })} /></label>)}<label className="ed-check"><input type="checkbox" disabled={!!busy} checked={draft.options.clean} onChange={event => options({ clean: event.target.checked })} />{tUi('清理孤立小杂点')}</label><p className="ed-hint">{tUi('修边与杂点清理可能移除细节，像素素材建议从低强度开始。')}</p></section>
        </div><footer className="ed-generate-panel"><button className="ed-primary" disabled={!!busy || !ready || !!unsaved} onClick={process}><Eraser size={16} />{tUi('开始去背')}</button>{processing && <button className="im-stop" onClick={() => abort.current?.abort()}><Square size={12} />{tUi('停止处理')}</button>}{unsaved && <button className="im-stop" disabled={!!busy} onClick={() => void action('正在重试保存…', () => saveResult(unsaved))}>{tUi('重试保存结果')}</button>}<p className="ed-hint">{tUi(!ready ? matteInputProblem(draft) : '本地计算，无需模型与 Key，不消耗生图额度。')}</p>{busy && !processing && <p className="ed-notice" role="status">{tUi(busy)}</p>}{notice && <p className="ed-notice" role="status">{tUi(notice)}</p>}</footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={event => { if (event.target === event.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '抠图去背处理记录' : '选择输入素材')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'input' && <div className="ed-segment">{(['history', 'canvas'] as const).map(tab => <button key={tab} aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>{tUi(tab === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索处理记录或素材')} placeholder={tUi('搜索图片名称或处理方式')} value={query} onChange={event => { setQuery(event.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker && (picker === 'results' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={!!busy} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{label(item)}</span></button>) : assets.slice(0, limit).map(asset => <button key={asset.id} disabled={!!busy} onClick={() => pickSource(asset)}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <StudioGenerationMedia thumbnailOnly entry={{ id: asset.id, createdAt: 0, content: asset.node?.content || '', originalUrl: asset.node?.content || '', assetId: asset.assetId, thumbnailUrl: asset.node?.thumbnailUrl || '', generatedImages: [], mediaType: 'image' }} />}<span>{asset.name}</span></button>))}</div>{loading ? <p className="ed-hint">{tUi('正在读取历史…')}</p> : !(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}{(picker === 'results' ? sessions.length : assets.length) > limit && <button onClick={() => setLimit(value => value + 48)}>{tUi('显示更多')}</button>}</dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
