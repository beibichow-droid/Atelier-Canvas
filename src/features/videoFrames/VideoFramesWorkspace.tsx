import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { ArrowLeft, ArrowUpRight, Download, Film, History, Maximize2, Pause, Play, Square, Upload, X } from 'lucide-react';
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
import { filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority, persistHistoryToStorage } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { localMediaUrl } from '../localEdit/localEditRuntime';
import { matteOriginalBlob, storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { frameProblem, frameSheetLayout, frameTimes, parseFrameDraft, parseFrameRecipe, uniqueVideoFrames, type FrameDraft, type FrameOptions, type VideoFrame } from './videoFrames';
import { captureVideoFrames, importFrameVideo, readVideoFrameSources, restoreVideoFramePreviews, runFramesWorker, storeVideoFramePreview, type FramesOutput } from './videoFramesRuntime';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './videoFrames.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_video_frames_v1');
const loadDraft = () => { try { return parseFrameDraft(localStorage.getItem(draftKey())); } catch { return parseFrameDraft(null); } };
const label = (item: HistoryItem) => item.prompt?.split('\n')[0] || '视频序列帧';
type Pending = { id: string; draft: FrameDraft; selected: number[]; sources: Blob[]; times: number[]; output: FramesOutput; existing?: VideoFrame[] };
type Similar = { index: number; other: number | null; distance: number | null }[];

export default function VideoFramesWorkspace({ host, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>; getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); const { isDark } = useStudioContentTheme();
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [result, setResult] = useState<HistoryItem | null>(null), [pending, setPending] = useState<Pending | null>(null), [selected, setSelected] = useState<number[]>([]);
    const [view, setView] = useState<'video' | 'sheet' | 'animation'>('video'), [videoUrl, setVideoUrl] = useState(''), [active, setActive] = useState(0), [playing, setPlaying] = useState(false), [similar, setSimilar] = useState<Similar>([]);
    const [busy, setBusy] = useState(''), [processing, setProcessing] = useState(false), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<'input' | 'results' | null>(null), [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history'), [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [loading, setLoading] = useState(false), [limit, setLimit] = useState(48);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const input = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null), abort = useRef<AbortController | null>(null), alive = useRef(true), lock = useRef(false), unsaved = useRef(false), owner = useRef(`video-frames-${crypto.randomUUID()}`);
    const recipe = result?.videoFrames, frames = recipe?.frames || [], o = draft.options, expected = frameTimes(draft.source?.duration || 0, o).length, layout = frameSheetLayout(frames.length ? selected.length : expected, o);
    const problem = frameProblem(draft), changed = !!recipe && (JSON.stringify(recipe.draft.options) !== JSON.stringify(o) || JSON.stringify(recipe.selected) !== JSON.stringify(selected));
    const needsCapture = !!recipe && (['start', 'end', 'fps', 'limit', 'maxSide', 'left', 'right', 'top', 'bottom'] as const).some(key => o[key] !== recipe.draft.options[key]);
    const update = (value: Partial<FrameDraft>) => { if (!lock.current) setDraft(previous => ({ ...previous, ...value })); };
    const options = (value: Partial<FrameOptions>) => update({ options: { ...o, ...value } });
    useEffect(() => { try { localStorage.setItem(draftKey(), JSON.stringify(draft)); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current || unsaved.current) throw new Error('序列帧正在处理或尚未保存，请完成后再切换存储位置。'); localStorage.setItem(draftKey(), JSON.stringify(draftRef.current)); }), []);
    useEffect(() => {
        alive.current = true;
        const reset = () => { setDraft(loadDraft()); setResult(null); setPending(null); setSelected([]); setOlder([]); setPicker(null); setLightbox(null); setPlaying(false); setSimilar([]); unsaved.current = false; };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
        return () => { alive.current = false; abort.current?.abort(); setStudioBusy('canvas', owner.current, false); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, reset); };
    }, []);
    useEffect(() => {
        const id = draft.resultId; if (!id || result?.id === id) return;
        let current = true;
        void lookupHistoryItemByIdFromAuthority(id).then(async item => { const parsed = parseFrameRecipe(item?.videoFrames), restored = parsed && await restoreVideoFramePreviews(parsed); if (current && restored && item) { setResult({ ...item, videoFrames: restored }); setSelected(restored.selected); setView('animation'); } }).catch(() => { if (current) setNotice('暂时无法读取上次结果，可从序列帧记录重试。'); });
        return () => { current = false; };
    }, [draft.resultId]);
    useEffect(() => { if (!host) { setActiveDropdown(null); setPicker(null); setLightbox(null); setPlaying(false); } }, [host]);
    useEffect(() => {
        let current = true; setVideoUrl('');
        if (host && view === 'video' && draft.source) void localMediaUrl(draft.source).then(url => { if (current) setVideoUrl(url); }).catch(error => { if (current) setNotice(String(error.message)); });
        return () => { current = false; };
    }, [view, host, draft.source]);
    useEffect(() => {
        if (!playing || !selected.length || busy || !host || view !== 'animation') return;
        const timer = window.setInterval(() => setActive(value => selected[(Math.max(0, selected.indexOf(value)) + 1) % selected.length]), 1000 / o.fps); return () => clearInterval(timer);
    }, [playing, selected, o.fps, busy, host, view]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => {
        if (!picker) return; let current = true; setLoading(true); setQuery(''); setLimit(48);
        void loadAllHistoryPages({}).then(page => { if (current) setOlder(page.items); }).catch(error => { if (current) setNotice(String(error.message)); }).finally(() => { if (current) setLoading(false); });
        return () => { current = false; };
    }, [picker]);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()])).filter(item => item.status === 'completed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history]);
    const sessions = records.filter(item => item.studioTool === 'video-frames' && item.videoFrames && label(item).toLowerCase().includes(query.toLowerCase()));
    const assets = (sourceTab === 'canvas' ? motionCanvasAssets(picker === 'input' ? getCanvasNodes() : [], 'video') : records.filter(item => item.type === 'video').map(motionHistoryAsset)).filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const action = async (message: string, task: (signal: AbortSignal) => Promise<void>, progressBar = false) => {
        if (lock.current) return;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return; }
        const controller = new AbortController(); abort.current = controller; lock.current = true; setActiveDropdown(null); setBusy(message); setProcessing(progressBar); setProgress(0); setPlaying(false); setNotice(''); setStudioBusy('canvas', owner.current, true);
        try { await task(controller.signal); }
        catch (error) { if (alive.current) setNotice(controller.signal.aborted ? '已停止，当前视频和已保存的序列帧已保留。' : error instanceof Error ? error.message : String(error)); }
        finally { lock.current = false; abort.current = null; setStudioBusy('canvas', owner.current, false); if (alive.current) { setBusy(''); setProcessing(false); } }
    };
    const upload = (file: File) => void action('正在读取并保存视频…', async signal => {
        const source = await importFrameVideo(file, signal); if (!alive.current) return;
        setDraft(previous => ({ ...previous, source, resultId: '', options: { ...previous.options, start: 0, end: 0, left: 0, top: 0, right: 0, bottom: 0 } })); setResult(null); setSelected([]); setSimilar([]); setView('video'); setPicker(null);
    });
    const pickSource = (asset: MotionAsset) => void action('正在读取素材视频…', async signal => {
        const file = await readMotionAssetFile(asset); signal.throwIfAborted(); const source = await importFrameVideo(file, signal); if (!alive.current) return;
        setDraft(previous => ({ ...previous, source, resultId: '', options: { ...previous.options, start: 0, end: 0, left: 0, top: 0, right: 0, bottom: 0 } })); setResult(null); setSelected([]); setSimilar([]); setView('video'); setPicker(null);
    });
    const save = async (value: Pending, signal: AbortSignal) => {
        const nextFrames: VideoFrame[] = [];
        for (const stats of value.output.stats) {
            signal.throwIfAborted();
            const media = value.existing?.[stats.index]?.media || await storeMatteMedia(value.sources[stats.index], `采样帧-${stats.index + 1}.png`, `${value.id}-${stats.index}`, stats.width, stats.height, stats.rawThumbnail);
            const preview = await storeVideoFramePreview(value.output.previews[stats.index].blob, `${value.id}-pose-${stats.index}`);
            nextFrames.push({ index: stats.index, time: value.times[stats.index], media, hash: stats.hash, signature: stats.signature, bounds: stats.bounds, ...preview });
            if (alive.current) setProgress(90 + (stats.index + 1) / value.output.stats.length * 7);
        }
        signal.throwIfAborted(); const media = await storeMatteMedia(value.output.blob, '视频序列图.png', value.id, value.output.width, value.output.height, value.output.thumbnail); signal.throwIfAborted();
        const nextDraft = { ...value.draft, resultId: value.id }, item: HistoryItem = { id: value.id, type: 'image', status: 'completed', progress: 100, url: media.url, originalUrl: media.url || undefined, _assetId: media.assetId, thumbnailUrl: media.thumbnailUrl,
            _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId,
            width: media.width, height: media.height, modelName: '视频转序列帧 · 本地', prompt: `${value.draft.source?.name || '视频'} · ${value.selected.length} 帧 · ${value.draft.options.fps} FPS`, studioTool: 'video-frames', videoFrames: { draft: nextDraft, frames: nextFrames, selected: value.selected }, ...teachingTag(), ...createHistoryTimeFields() };
        if (!alive.current) return;
        setHistory(items => [item, ...items.filter(old => old.id !== item.id)]); await persistHistoryToStorage([item], { force: true }); signal.throwIfAborted();
        if (alive.current) { setResult(item); setDraft(nextDraft); setSelected(value.selected); setActive(value.selected[0] || 0); setView('animation'); setSimilar([]); setPending(null); unsaved.current = false; setNotice('序列图、采样帧、选帧和设置已保存到画布历史。'); }
    };
    const process = (rebuild = false) => void action(rebuild ? '正在更新选帧与序列图…' : '正在抽取视频帧…', async signal => {
        if (rebuild && needsCapture) throw new Error('采样范围或裁剪有改动，请重新抽取视频帧。');
        const snapshot = structuredClone(draftRef.current), existing = rebuild ? frames : undefined;
        const source = rebuild ? { sources: await readVideoFrameSources(frames, signal), times: frames.map(f => f.time) } : await captureVideoFrames(snapshot, signal, setProgress);
        const selection = rebuild ? selected : source.times.map((_, i) => i);
        const output = await runFramesWorker({ mode: 'build', ...source, options: snapshot.options, selected: selection }, signal, n => { if (alive.current) setProgress(45 + n * .45); }); signal.throwIfAborted();
        const value = { id: crypto.randomUUID(), draft: snapshot, selected: [...selection], ...source, output, existing }; if (!alive.current) return;
        setPending(value); unsaved.current = true; setBusy('正在保存序列帧…'); await save(value, signal);
    }, true);
    const restore = (item: HistoryItem) => void action('正在恢复序列帧记录…', async signal => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }, parsed = parseFrameRecipe(full.videoFrames); signal.throwIfAborted();
        if (!parsed) throw new Error('此记录的帧信息不完整，请选择其他记录。');
        const restored = await restoreVideoFramePreviews(parsed); signal.throwIfAborted();
        if (alive.current) { setResult({ ...full, videoFrames: restored }); setDraft({ ...parsed.draft, resultId: item.id }); setSelected(parsed.selected); setActive(parsed.selected[0] || 0); setSimilar([]); setView('animation'); setPicker(null); setNotice('已恢复视频、采样帧、选帧和处理参数。'); }
    });
    const exportZip = (kind: 'raw' | 'frames' | 'all') => void action('正在导出序列帧…', async signal => {
        if (!recipe) return; const sources = await readVideoFrameSources(recipe.frames, signal), output = await runFramesWorker<{ blob: Blob }>({ mode: 'archive', sources, times: recipe.frames.map(f => f.time), options: recipe.draft.options, selected: recipe.selected, archive: kind }, signal, setProgress); signal.throwIfAborted();
        const saved = await downloadBlobToUserFolder(output.blob, `Atelier-${kind === 'raw' ? '采样原帧' : kind === 'frames' ? '处理序列帧' : '视频序列工程'}.zip`, 'image'); if (!saved.ok) throw new Error(saved.error || '导出未完成。'); if (alive.current) setNotice(saved.hint);
    }, true);
    const analyze = () => void action('正在分析相似帧…', async signal => { const output = await runFramesWorker<{ similar: Similar }>({ mode: 'similar', frames, options: o }, signal); if (alive.current) { setSimilar(output.similar); setNotice('相似结果仅辅助挑帧，不会自动删除。差异越低，画面结构越接近。'); } }, true);
    const frame = frames[active] || frames[0], selectedSet = new Set(selected), duplicateCount = frames.length - uniqueVideoFrames(frames).length;
    const preview = result ? studioHistoryImageEntry(result) : null;
    const numberField = (key: keyof FrameOptions, name: string, min: number, max: number, step = 1) => <label className="ed-field">{tUi(name)}<input type="number" aria-label={tUi(name)} disabled={!!busy || !!pending} min={min} max={max} step={step} value={o[key] as number} onChange={e => options({ [key]: Math.max(min, Math.min(max, step === 1 ? Math.round(Number(e.target.value) || 0) : Number(e.target.value) || 0)) })} /></label>;
    if (!host) return null;
    return createPortal(<section className={`ed-workspace im-workspace vf-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('视频转序列帧')}>
        <input ref={input} hidden type="file" accept="video/*,.mp4,.webm,.mov,.m4v,.ogv" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) upload(file); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('视频转序列帧')}</h1><p>{tUi('游戏素材 / 从一段动作，整理一套帧图')}</p></div><button disabled={!!busy || !!pending} onClick={() => setPicker('results')}><History size={15} />{tUi('序列帧记录')}</button></header>
        <div className="ed-body"><main className="ed-main"><div className="ed-stage-head"><div className="ed-segment">{(['video', 'animation', 'sheet'] as const).map(v => <button key={v} disabled={v !== 'video' && !result} aria-pressed={view === v} onClick={() => { setView(v); setPlaying(false); }}>{tUi(v === 'video' ? '输入视频' : v === 'animation' ? '动作预览' : '序列图')}</button>)}</div><small>{result ? `${result.width} × ${result.height} · ${recipe!.selected.length} ${tUi('帧')}` : draft.source ? `${draft.source.width} × ${draft.source.height} · ${draft.source.duration.toFixed(2)}s` : tUi('等待导入视频')}</small></div>
            <div className="vf-stage im-bg-checker">{processing ? <ToolGenerationProgress label={tUi(busy)} progress={progress} /> : view === 'video' && draft.source ? videoUrl ? <video key={videoUrl} src={videoUrl} controls preload="metadata" poster={draft.source.thumbnailUrl} /> : <p>{tUi('正在读取视频…')}</p> : view === 'sheet' && result ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(result)} /> : frame ? <img className={recipe?.draft.options.nearest ? 'is-pixel' : ''} src={frame.preview} alt={tUi('处理后动作缩略图')} /> : <button className="vf-empty" disabled={!!busy} onClick={() => input.current?.click()}><Film size={42} strokeWidth={1} /><strong>{tUi('把视频里的动作，带进你的游戏')}</strong><small>{tUi('导入视频，设置范围，再抽取序列帧')}</small></button>}</div>
            {result && <><div className="vf-frame-tools"><button disabled={!!busy || !selected.length || view !== 'animation'} onClick={() => { if (!selected.includes(active)) setActive(selected[0]); setPlaying(!playing); }}>{playing ? <Pause size={13} /> : <Play size={13} />}{tUi(playing ? '暂停' : '播放')}</button><span>{tUi('已选')} {selected.length}/{frames.length} · {duplicateCount} {tUi('帧重复')}</span><button disabled={!!busy || !!pending} onClick={() => setSelected(frames.map(f => f.index))}>{tUi('全选')}</button><button disabled={!!busy || !!pending} onClick={() => setSelected([])}>{tUi('清空选择')}</button><button disabled={!!busy || !!pending || !duplicateCount} onClick={() => { setSelected(uniqueVideoFrames(frames)); setPlaying(false); }}>{tUi('去除重复')}</button><button disabled={!!busy || !!pending || frames.length < 2} onClick={analyze}>{tUi('分析相似帧')}</button></div>
                <div className="vf-filmstrip" aria-label={tUi('序列帧选择')}>{frames.map(f => { const near = similar.find(s => s.index === f.index); return <div key={f.index} className={`vf-frame ${active === f.index ? 'is-active' : ''}`}><label><input type="checkbox" aria-label={tUi('选择第 {0} 帧', f.index + 1)} disabled={!!busy || !!pending} checked={selectedSet.has(f.index)} onChange={e => { setPlaying(false); setSelected(values => e.target.checked ? [...values, f.index].sort((a, b) => a - b) : values.filter(i => i !== f.index)); }} />#{f.index + 1}</label><button aria-label={tUi('预览第 {0} 帧', f.index + 1)} onClick={() => { setActive(f.index); setView('animation'); setPlaying(false); }}><img loading="lazy" src={f.preview} alt="" /></button><small>{f.time.toFixed(3)}s</small>{near?.other != null && <small title={tUi('仅用于辅助挑帧')}>≈ #{near.other + 1} · {near.distance?.toFixed(1)}%</small>}</div>; })}</div>
                <div className="im-toolbar"><p className="vf-note">{needsCapture ? tUi('采样范围或裁剪有改动，请重新抽帧。') : changed ? tUi('选帧或设置有改动，更新后再导出。') : tUi('预览使用缩略图，查看与导出读取原图。')}</p><button disabled={!!busy || !!pending || !selected.length || needsCapture} onClick={() => process(true)}>{tUi('更新选帧与拼图')}</button><button disabled={!!busy || !preview} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => preview && setLightbox(studioMediaPreview(preview, event.currentTarget, { title: '视频序列图' }))}><Maximize2 size={13} />{tUi('序列图原图')}</button></div>
                <div className="vf-export"><button disabled={!!busy || changed || !!pending} onClick={() => void action('正在读取序列图原图…', async signal => { const blob = await matteOriginalBlob({ url: result.originalUrl || result.url, assetId: result._assetId, width: result.width!, height: result.height! }); signal.throwIfAborted(); const saved = await downloadBlobToUserFolder(blob, 'Atelier-视频序列图.png', 'image'); if (!saved.ok) throw new Error(saved.error || '下载未完成。'); })}><Download size={13} />PNG</button><button disabled={!!busy || changed || !!pending} onClick={() => exportZip('raw')}>{tUi('原帧 ZIP')}</button><button disabled={!!busy || changed || !!pending} onClick={() => exportZip('frames')}>{tUi('处理帧 ZIP')}</button><button disabled={!!busy || changed || !!pending} onClick={() => exportZip('all')}>{tUi('完整 ZIP')}</button><button disabled={!!busy || changed || !!pending || !onSendToCanvas} onClick={() => void action('正在发送序列图到画布…', async () => { if (await onSendToCanvas?.([result]) === false) throw new Error('发送未完成，请重试。'); if (alive.current) setNotice('序列图已发送到画布。'); })}><ArrowUpRight size={13} />{tUi('发送到画布')}</button></div></>}
        </main><aside className="ed-sidebar"><div className="ed-settings">
            <section><strong>{tUi('输入视频')}</strong><div className="vf-input"><button disabled={!!busy || !!pending} onClick={() => input.current?.click()}><Upload size={13} />{tUi('导入视频')}</button><button disabled={!!busy || !!pending} onClick={() => { setSourceTab('history'); setPicker('input'); }}>{tUi('从素材选')}</button></div><small className="im-input-name">{draft.source?.name || 'MP4 / WebM / MOV'}</small></section>
            <section><strong>{tUi('采样设置')}</strong>{numberField('start', '开始时间 · 秒', 0, draft.source?.duration || 86400, .01)}{numberField('end', '结束时间 · 秒', 0, draft.source?.duration || 86400, .01)}<p className="ed-hint">{tUi('结束时间 0 表示直到视频结尾。达到帧数上限后停止采样。')}</p>{numberField('fps', '采样 FPS', 1, 60, .1)}{numberField('limit', '最多抽取帧数', 1, 300)}{numberField('maxSide', '采样长边 · px', 0, 4096)}<p className="ed-hint">{tUi('长边 0 保留裁剪后的原始尺寸。视频原文件始终保留。')}</p></section>
            <section><strong>{tUi('裁剪与去背')}</strong><div className="vf-crop">{numberField('left', '左裁剪', 0, 16384)}{numberField('right', '右裁剪', 0, 16384)}{numberField('top', '上裁剪', 0, 16384)}{numberField('bottom', '下裁剪', 0, 16384)}</div><div className="ed-field"><span>{tUi('去背方式')}</span><NodeParamDropdown scopeId="video-frames" dropdownType="matte" ariaLabel={tUi('去背方式')} value={o.matte} options={[{ value: 'off', label: '保留背景' }, { value: 'connected', label: '边缘连通去背' }, { value: 'color', label: '全图色度键' }]} onSelect={value => options({ matte: value as FrameOptions['matte'] })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy || !!pending} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>{o.matte !== 'off' && <><label className="ed-check"><input type="checkbox" disabled={!!busy || !!pending} checked={o.automatic} onChange={e => options({ automatic: e.target.checked })} />{tUi('自动取裁剪后左上角底色')}</label>{!o.automatic && <label className="ed-field">{tUi('底色')}<input type="color" aria-label={tUi('去背底色')} disabled={!!busy || !!pending} value={o.color} onChange={e => options({ color: e.target.value })} /></label>}{numberField('tolerance', '去背容差', 0, 160)}{numberField('erosion', '向内收边 · px', 0, 4)}<p className="ed-hint">{tUi('连通去背保留封闭的同色区域；全图色度键会同时去掉主体内的相似颜色。')}</p></>}</section>
            <section><strong>{tUi('序列图设置')}</strong><div className="ed-field"><span>{tUi('动作对齐')}</span><NodeParamDropdown scopeId="video-frames" dropdownType="alignment" ariaLabel={tUi('动作对齐')} value={o.alignment} options={[{ value: 'full', label: '保留画面位移' }, { value: 'union', label: '统一包围盒' }, { value: 'individual', label: '逐帧居中' }]} onSelect={value => options({ alignment: value as FrameOptions['alignment'] })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy || !!pending} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div><p className="ed-hint">{tUi('位移动画建议保留画面或统一包围盒；逐帧居中会移除角色的位置变化。')}</p>{numberField('width', '单帧宽度', 1, 1024)}{numberField('height', '单帧高度', 1, 1024)}{numberField('columns', '拼图列数', 1, 32)}{numberField('padding', '外边距', 0, 64)}{numberField('gap', '帧间距', 0, 64)}<label className="ed-check"><input type="checkbox" disabled={!!busy || !!pending} checked={o.nearest} onChange={e => options({ nearest: e.target.checked })} />{tUi('最近邻缩放，保留像素硬边')}</label>{numberField('ignoreNeighbors', '相似分析忽略相邻帧数', 0, 30)}</section>
        </div><footer className="ed-generate-panel"><div className="vf-summary">{draft.source ? `${o.fps} FPS · ${frames.length && !needsCapture ? `${selected.length}/${frames.length} ${tUi('已选')}` : `${expected} ${tUi('帧')}`} · ${layout.width} × ${layout.height}` : tUi('本地抽帧 · PNG 序列')}</div><button className="ed-primary" disabled={!!busy || !!pending || !!problem} onClick={() => process()}><Film size={15} />{tUi(result ? '重新抽取视频帧' : '抽取视频帧')}</button>{busy && <button className="im-stop" onClick={() => abort.current?.abort()}><Square size={12} />{tUi('停止')}</button>}{pending && <button className="im-stop" disabled={!!busy} onClick={() => void action('正在重试保存…', signal => save(pending, signal), true)}>{tUi('重试保存结果')}</button>}<p className="ed-hint">{tUi(problem || '本地抽帧与处理，无需模型或 Key。')}</p>{busy && !processing && <p role="status" className="ed-notice">{tUi(busy)}</p>}{notice && <p role="status" className="ed-notice">{tUi(notice)}</p>}</footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={e => { if (e.target === e.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '视频序列帧记录' : '选择视频素材')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'input' && <div className="ed-segment">{(['history', 'canvas'] as const).map(tab => <button key={tab} aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>{tUi(tab === 'history' ? '视频历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索序列帧记录或素材')} placeholder={tUi('搜索视频名称')} value={query} onChange={e => { setQuery(e.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker === 'results' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={!!busy} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{label(item)}</span></button>) : assets.slice(0, limit).map(asset => <button key={asset.id} disabled={!!busy} onClick={() => pickSource(asset)}>{asset.thumbnail ? <img loading="lazy" src={asset.thumbnail} alt="" /> : <Film size={32} />}<span>{asset.name}</span></button>)}</div>{loading ? <p className="ed-hint">{tUi('正在读取历史…')}</p> : !(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}{(picker === 'results' ? sessions.length : assets.length) > limit && <button onClick={() => setLimit(n => n + 48)}>{tUi('显示更多')}</button>}</dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
