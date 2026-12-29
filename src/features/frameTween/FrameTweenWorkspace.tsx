import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Download, FastForward, History, ImagePlus, Loader2, Square, Upload, X } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { StudioGenerationMedia, studioHistoryImageEntry, studioMediaPreview } from '../../app/studioShell/StudioGenerationMedia';
import { LightboxHost, preloadLightbox } from '../../app/LightboxHost';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile } from '../../app/studioShell/studioMotionAssets';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { teachingDraftKey, teachingTag } from '../../utils/teachingMode';
import { createHistoryTimeFields } from '../../utils/historySort';
import { filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority, persistHistoryToStorage, resolveHistoryItemPrompt } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { MatteMedia } from '../imageMatte/imageMatte';
import { matteOriginalBlob, storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { MAX_TWEEN_EDGE, parseTweenDraft, tweenProblem, type TweenDraft, type TweenOptions } from './frameTween';
import { runFrameTween } from './frameTweenRuntime';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './frameTween.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_frame_tween_v1');
const loadDraft = () => { try { return parseTweenDraft(localStorage.getItem(draftKey())); } catch { return parseTweenDraft(null); } };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const mediaEntry = (media: MatteMedia) => ({ id: media.assetId || '', createdAt: 0, content: media.url, originalUrl: media.url, assetId: media.assetId, thumbnailUrl: media.thumbnailUrl || '', generatedImages: [], mediaType: 'image' as const });
type Slot = 'start' | 'end';

export default function FrameTweenWorkspace({ host, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [results, setResults] = useState<HistoryItem[]>([]), [unsaved, setUnsaved] = useState<HistoryItem[] | null>(null);
    const [busy, setBusy] = useState(''), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<Slot | 'results' | null>(null), [tab, setTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [limit, setLimit] = useState(48);
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const fileInput = useRef<HTMLInputElement>(null), fileSlot = useRef<Slot>('start'), dialog = useRef<HTMLDialogElement>(null);
    const lock = useRef(false), alive = useRef(true), abort = useRef<AbortController | null>(null), owner = useRef(`frame-tween-${crypto.randomUUID()}`), urls = useRef<string[]>([]);
    const patch = (value: Partial<TweenDraft>) => { if (!lock.current) setDraft(previous => ({ ...previous, ...value })); };
    const options = (value: Partial<TweenOptions>) => patch({ options: { ...draft.options, ...value } });
    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current) throw new Error('光流补帧正在处理，请完成后再切换存储位置。'); saveDraft(); }), []);
    useEffect(() => {
        const changed = () => { setDraft(loadDraft()); setResults([]); setUnsaved(null); setOlder([]); setPicker(null); setLightbox(null); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
    }, []);
    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; abort.current?.abort(); urls.current.forEach(url => URL.revokeObjectURL(url)); setStudioBusy('canvas', owner.current, false); };
    }, []);
    useEffect(() => { if (!host) { setPicker(null); setActiveDropdown(null); setLightbox(null); } }, [host]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => {
        if (!picker) return;
        let current = true; setQuery(''); setLimit(48);
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (current) setOlder(page.items); }).catch(error => { if (current) setNotice(errorText(error)); });
        return () => { current = false; };
    }, [picker]);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()]))
        .filter(item => item.type === 'image' && item.status === 'completed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history]);
    const sessions = records.filter(item => item.studioTool === 'frame-tween' && item.frameTween && (item.prompt || '').toLowerCase().includes(query.toLowerCase()));
    const assets = (tab === 'canvas' ? motionCanvasAssets(picker && picker !== 'results' ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset)).filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const begin = (message: string) => {
        if (lock.current) return false;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return false; }
        lock.current = true; setBusy(message); setNotice(''); setActiveDropdown(null); setStudioBusy('canvas', owner.current, true); return true;
    };
    const end = () => { lock.current = false; setStudioBusy('canvas', owner.current, false); if (alive.current) setBusy(''); };
    const action = async (message: string, task: () => Promise<void>) => {
        if (!begin(message)) return;
        try { await task(); } catch (error) { if (alive.current && (error as { name?: string }).name !== 'AbortError') setNotice(errorText(error)); } finally { end(); }
    };
    const importFile = async (file: File, slot: Slot) => {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('请选择 PNG、JPG 或 WebP 图片。');
        if (!file.size || file.size > 24 * 1024 * 1024) throw new Error('单帧需大于 0 且不超过 24 MB。');
        const bitmap = await createImageBitmap(file).catch(() => { throw new Error('无法读取这张图片。'); });
        const { width, height } = bitmap; bitmap.close();
        if (width > MAX_TWEEN_EDGE || height > MAX_TWEEN_EDGE) throw new Error(`请把帧缩到 ${MAX_TWEEN_EDGE} 边长以内。`);
        const media = await storeMatteMedia(file, file.name, crypto.randomUUID(), width, height);
        if (alive.current) { patch({ [slot]: media }); setPicker(null); }
    };
    const saveResults = async (pending: HistoryItem[], files: { blob: Blob; thumbnail: Blob }[]) => {
        const saved: HistoryItem[] = [];
        for (let index = 0; index < pending.length; index++) {
            const media = await storeMatteMedia(files[index].blob, `光流补帧-${index + 1}`, pending[index].id, pending[index].width!, pending[index].height!, files[index].thumbnail);
            saved.push({ ...pending[index], url: media.url, originalUrl: media.url || undefined, _assetId: media.assetId, thumbnailUrl: media.thumbnailUrl, _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId });
        }
        if (!alive.current) return;
        setResults(saved);
        setHistory(items => [...saved, ...items.filter(item => !saved.some(next => next.id === item.id))]);
        await persistHistoryToStorage(saved, { force: true });
        urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current = [];
        if (alive.current) { setUnsaved(null); setNotice('中间帧和两张原帧设置已保存到图片历史。'); }
    };
    const run = () => void action('正在估计两帧之间的运动…', async () => {
        const snapshot = parseTweenDraft(JSON.stringify(draftRef.current));
        const problem = tweenProblem(snapshot);
        if (problem) throw new Error(problem);
        const controller = new AbortController(); abort.current = controller; setProgress(0); setResults([]);
        const files = await runFrameTween(await matteOriginalBlob(snapshot.start!), await matteOriginalBlob(snapshot.end!), snapshot.options, controller.signal, value => { if (alive.current) setProgress(value); });
        if (!alive.current) return;
        const batchId = crypto.randomUUID();
        const pending = files.map((file, index) => {
            const url = URL.createObjectURL(file.blob), thumb = URL.createObjectURL(file.thumbnail); urls.current.push(url, thumb);
            const item: HistoryItem = { id: crypto.randomUUID(), type: 'image', status: 'completed', progress: 100, url, thumbnailUrl: thumb, width: file.width, height: file.height,
                prompt: `光流补帧 · ${index + 1}/${files.length} · ${snapshot.start?.name || '起始'} → ${snapshot.end?.name || '结束'}`, modelName: '光流补帧 · 本地', studioTool: 'frame-tween',
                frameTween: { draft: snapshot, batchId, index, count: files.length }, ...teachingTag(), ...createHistoryTimeFields() };
            return item;
        });
        setResults(pending); setUnsaved(pending);
        await saveResults(pending, files);
    });
    const restore = (item: HistoryItem) => void action('正在恢复补帧记录…', async () => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }; full.prompt = await resolveHistoryItemPrompt(full);
        const recipe = full.frameTween; if (!recipe) return;
        const siblings = records.filter(entry => entry.frameTween?.batchId === recipe.batchId).sort((a, b) => (a.frameTween?.index || 0) - (b.frameTween?.index || 0));
        if (alive.current) { setDraft(parseTweenDraft(JSON.stringify(recipe.draft))); setResults(siblings.length ? siblings : [full]); setUnsaved(null); setPicker(null); setNotice('已恢复两帧、补帧设置和中间帧。'); }
    });
    const download = () => void action('正在下载中间帧…', async () => {
        if (!results.length) return;
        if (results.length === 1) {
            const item = results[0];
            const saved = await downloadBlobToUserFolder(await matteOriginalBlob({ url: item.originalUrl || item.url, assetId: item._assetId, thumbnailUrl: item.thumbnailUrl, name: '中间帧.png', width: item.width || 1, height: item.height || 1 }), `光流补帧-${item.width}x${item.height}.png`, 'image');
            if (!saved.ok) throw new Error(saved.error || '下载未完成。');
            if (alive.current) setNotice(saved.hint); return;
        }
        const { default: JSZip } = await import('jszip'), zip = new JSZip();
        for (let index = 0; index < results.length; index++) zip.file(`${String(index + 1).padStart(2, '0')}.png`, await matteOriginalBlob({ url: results[index].originalUrl || results[index].url, assetId: results[index]._assetId, thumbnailUrl: results[index].thumbnailUrl, name: `${index}.png`, width: results[index].width || 1, height: results[index].height || 1 }));
        const saved = await downloadBlobToUserFolder(await zip.generateAsync({ type: 'blob' }), '光流补帧.zip', 'image');
        if (!saved.ok) throw new Error(saved.error || '下载未完成。');
        if (alive.current) setNotice(saved.hint);
    });
    const slotCard = (slot: Slot, title: string) => {
        const media = draft[slot];
        return <div key={slot}><div className="ed-row"><strong>{tUi(title)}</strong>{media && <button className="ed-icon" disabled={!!busy} aria-label={tUi('移除')} onClick={() => patch({ [slot]: undefined })}><X size={13} /></button>}</div>
            <button className="ed-upload" disabled={!!busy} onClick={() => { fileSlot.current = slot; fileInput.current?.click(); }} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) void action('正在保存帧…', () => importFile(file, slot)); }}>{media ? <StudioGenerationMedia thumbnailOnly entry={mediaEntry(media)} /> : <ImagePlus size={20} strokeWidth={1.3} />}</button>
            <div className="ed-input-actions"><button disabled={!!busy} onClick={() => { fileSlot.current = slot; fileInput.current?.click(); }}><Upload size={12} />{tUi('上传')}</button><button disabled={!!busy} onClick={() => { fileSlot.current = slot; setTab('history'); setPicker(slot); }}>{tUi('从素材选')}</button></div>
            <small className="im-input-name">{media ? `${media.name} · ${media.width}×${media.height}` : 'PNG / JPG / WebP'}</small></div>;
    };
    if (!host) return null;
    const problem = tweenProblem(draft), settings = draft.options;
    return createPortal(<section className={`ed-workspace im-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('光流补帧')}>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={fileInput} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void action('正在保存帧…', () => importFile(file, fileSlot.current)); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('光流补帧')}</h1><p>{tUi('游戏')} <span>/</span> {tUi('在两帧之间补出运动')}</p></div><button disabled={!!busy} onClick={() => setPicker('results')}><History size={15} />{tUi('处理记录')}</button></header>
        <div className="ed-body"><main className="ed-main">
            <div className="ed-stage-head"><strong>{results.length ? `${results.length} ${tUi('张中间帧')}` : tUi('等待补帧')}</strong><small>{draft.start && draft.end ? `${draft.start.width} × ${draft.start.height}` : ''}</small></div>
            <div className="im-stage im-bg-checker">{busy ? <ToolGenerationProgress label={tUi(busy)} progress={progress} /> : results.length ? <div className={`ft-strip${settings.hardEdge ? ' is-hard' : ''}`} aria-label={tUi('补帧结果')}>{draft.start && <div className="ft-anchor"><StudioGenerationMedia thumbnailOnly entry={mediaEntry(draft.start)} /><small>{tUi('起始')}</small></div>}{results.map((item, index) => <button key={item.id} disabled={!!busy} onPointerEnter={preloadLightbox} onClick={event => setLightbox(studioMediaPreview(studioHistoryImageEntry(item), event.currentTarget, { title: `中间帧 ${index + 1}`, prompt: item.prompt }))}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{index + 1}</span></button>)}{draft.end && <div className="ft-anchor"><StudioGenerationMedia thumbnailOnly entry={mediaEntry(draft.end)} /><small>{tUi('结束')}</small></div>}</div> : <div className="im-empty"><FastForward size={42} strokeWidth={1} /><strong>{tUi('用前后两帧补出中间动作')}</strong><p>{tUi('先估计每个像素怎么移动，再把两帧各自挪到中间位置后叠在一起。')}</p><small>{tUi('适合小位移的游戏序列。纯色块和重复纹理可能出现重影。')}</small></div>}</div>
            <div className="im-toolbar">{!!results.length && <><button disabled={!!busy || !!unsaved} onClick={download}><Download size={14} />{results.length > 1 ? 'ZIP' : 'PNG'}</button><button disabled={!!busy || !!unsaved || !onSendToCanvas} onClick={() => void action('正在发送到画布…', async () => { await onSendToCanvas?.(results); if (alive.current) setNotice('已发送到画布。'); })}><ArrowUpRight size={14} />{tUi('发送到画布')}</button></>}</div>
            <p className="ed-stage-note">{tUi('本地计算，不调用模型。两帧必须一样大，边长不超过 512。')}</p>
        </main><aside className="ed-sidebar"><div className="ed-settings">
            <section><strong>{tUi('两帧')}</strong><div className="ft-slots">{slotCard('start', '起始帧')}{slotCard('end', '结束帧')}</div></section>
            <section><strong>{tUi('补帧设置')}</strong>
                <label className="im-slider"><span>{tUi('中间帧数')}<output>{settings.count}</output></span><input type="range" aria-label={tUi('中间帧数')} disabled={!!busy} min={1} max={5} value={settings.count} onChange={event => options({ count: Number(event.target.value) })} /></label>
                <div className="ed-field"><span>{tUi('搜索精度')}</span><NodeParamDropdown scopeId="frame-tween" dropdownType="quality" ariaLabel={tUi('搜索精度')} value={settings.quality} options={[{ value: 'fast', label: '快速' }, { value: 'balanced', label: '均衡' }, { value: 'fine', label: '精细' }]} onSelect={value => options({ quality: value as TweenOptions['quality'] })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>
                <label className="im-slider"><span>{tUi('最大位移')}<output>{settings.motionLimit}%</output></span><input type="range" aria-label={tUi('最大位移')} disabled={!!busy} min={10} max={80} value={settings.motionLimit} onChange={event => options({ motionLimit: Number(event.target.value) })} /></label>
                <label className="ed-check"><input type="checkbox" disabled={!!busy} checked={settings.bothWays} onChange={event => options({ bothWays: event.target.checked })} />{tUi('从两头一起挪到中间')}</label>
                <label className="ed-check"><input type="checkbox" disabled={!!busy} checked={settings.smooth} onChange={event => options({ smooth: event.target.checked })} />{tUi('平滑运动，减少孤立跳点')}</label>
                <label className="ed-check"><input type="checkbox" disabled={!!busy} checked={settings.hardEdge} onChange={event => options({ hardEdge: event.target.checked })} />{tUi('像素硬边，不做颜色混合')}</label>
                <p className="ed-hint">{tUi('位移按短边的百分比封顶。精细档能跟上更大的动作，也更慢。')}</p>
            </section>
        </div><footer className="ed-generate-panel"><button className="ed-primary" disabled={!!busy || !!problem || !!unsaved} onClick={run}>{busy ? <Loader2 size={16} className="ed-spin" /> : <FastForward size={16} />}{tUi(busy || '补出中间帧')}</button>{busy && <button onClick={() => abort.current?.abort()}><Square size={12} />{tUi('停止')}</button>}{unsaved && <button disabled={!!busy} onClick={() => void action('正在重试保存…', async () => { const files = []; for (const item of unsaved) files.push({ blob: await matteOriginalBlob({ url: item.url, assetId: item._assetId, name: '中间帧.png', width: item.width || 1, height: item.height || 1 }), thumbnail: await (await fetch(item.thumbnailUrl || item.url)).blob() }); await saveResults(unsaved, files); })}>{tUi('重试保存结果')}</button>}<p className="ed-hint" role={busy ? 'status' : undefined}>{tUi(problem || '纯色和重复花纹没有唯一的运动，中间帧可能裂成两层。')}</p>{notice && <p className="ed-notice" role="status">{tUi(notice)}</p>}</footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={event => { if (event.target === event.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '光流补帧记录' : '选择帧')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>
            {picker && picker !== 'results' && <div className="ed-segment">{(['history', 'canvas'] as const).map(value => <button key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>{tUi(value === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}
            <input className="ed-search" aria-label={tUi('搜索素材')} placeholder={tUi('搜索名称')} value={query} onChange={event => { setQuery(event.target.value); setLimit(48); }} />
            <div className="ed-picker-grid">{picker === 'results' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={!!busy} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{item.prompt}</span></button>) : assets.slice(0, limit).map(asset => <button key={asset.id} disabled={!!busy} onClick={() => void action('正在读取帧…', async () => importFile(await readMotionAssetFile(asset), fileSlot.current))}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <img src={asset.thumbnail} alt="" />}<span>{asset.name}</span></button>)}</div>
            {!(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}
        </dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
