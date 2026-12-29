import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Download, Film, History, Maximize2, Pause, Play, Square, Upload, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import type { CanvasNode, HistoryItem } from '../../types';
import { apiConfigManager } from '../../config';
import { getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { StudioGenerationParameters } from '../../app/studioShell/StudioGenerationParameters';
import { StudioGenerationMedia, studioHistoryImageEntry, studioMediaPreview } from '../../app/studioShell/StudioGenerationMedia';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { LightboxHost, preloadLightbox } from '../../app/LightboxHost';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { useSavedApiKeys } from '../../hooks/useSavedApiKeys';
import { isPlatformSyncedSavedApiKey, platformGroupForSavedApiKey, savedApiKeyIdFromPlatformGroup } from '../../utils/savedApiKeys';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { teachingDraftKey, teachingTag } from '../../utils/teachingMode';
import { createHistoryTimeFields } from '../../utils/historySort';
import { filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority, persistHistoryToStorage } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { MatteMedia } from '../imageMatte/imageMatte';
import { matteOriginalBlob, storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { storeVideoFramePreview } from '../videoFrames/videoFramesRuntime';
import { parseSequenceDraft, parseSequenceRecipe, sequenceProblem, sequencePrompt, sequenceSize, type SequenceDraft, type SequencePost, type SequenceRecipe } from './freeSequence';
import { generateFreeSequence, processFreeSequence, restoreSequencePreviews, type SequenceGeneration } from './freeSequenceRuntime';
import type { SequenceOutput } from './freeSequence.worker';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './freeSequence.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_free_sequence_v1');
const loadDraft = () => { try { return parseSequenceDraft(localStorage.getItem(draftKey())); } catch { return parseSequenceDraft(null); } };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const label = (item: HistoryItem) => item.prompt?.split('\n')[0] || '自由序列';
const mediaEntry = (media: MatteMedia) => ({ id: media.assetId || '', createdAt: 0, content: media.url, originalUrl: media.url, assetId: media.assetId, thumbnailUrl: media.thumbnailUrl || '', generatedImages: [], mediaType: 'image' as const });
type Pending = { id: string; draft: SequenceDraft; output: SequenceOutput; generation?: SequenceGeneration; existing?: SequenceRecipe; modelName: string };

export default function FreeSequenceWorkspace({ host, apiConfigs, runEditImage, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); useOpenRouterSendPlatform(); const { isDark } = useStudioContentTheme(), savedKeys = useSavedApiKeys().filter(key => !isPlatformSyncedSavedApiKey(key));
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [result, setResult] = useState<HistoryItem | null>(null), [pending, setPending] = useState<Pending | null>(null), [epoch, setEpoch] = useState(0);
    const [view, setView] = useState<'animation' | 'sheet' | 'raw'>('animation'), [active, setActive] = useState(0), [playing, setPlaying] = useState(false), [background, setBackground] = useState('checker');
    const [busy, setBusy] = useState(''), [processing, setProcessing] = useState(false), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [revision, setRevision] = useState(0), [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [picker, setPicker] = useState<'input' | 'results' | null>(null), [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history'), [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [loading, setLoading] = useState(false), [limit, setLimit] = useState(48);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const input = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null), abort = useRef<AbortController | null>(null), alive = useRef(true), lock = useRef(false), unsaved = useRef(false), owner = useRef(`free-sequence-${crypto.randomUUID()}`);
    const recipe = result?.freeSequence, cells = recipe?.cells || [], post = draft.post, changed = !!recipe && JSON.stringify(recipe.draft.post) !== JSON.stringify(post), size = sequenceSize(draft);
    const update = (patch: Partial<SequenceDraft>) => { if (!lock.current && !unsaved.current) setDraft(previous => ({ ...previous, ...patch })); };
    const updatePost = (patch: Partial<SequencePost>) => update({ post: { ...post, ...patch } });
    useEffect(() => { try { localStorage.setItem(draftKey(), JSON.stringify(draft)); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current || unsaved.current) throw new Error('自由序列正在处理或尚未保存，请完成后再切换存储位置。'); localStorage.setItem(draftKey(), JSON.stringify(draftRef.current)); }), []);
    useEffect(() => {
        alive.current = true;
        const reset = () => { setDraft(loadDraft()); setResult(null); setPending(null); setOlder([]); setPicker(null); setLightbox(null); setPlaying(false); unsaved.current = false; setEpoch(value => value + 1); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
        const refresh = () => setRevision(value => value + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        return () => { alive.current = false; abort.current?.abort(); setStudioBusy('canvas', owner.current, false); unsubscribe(); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, reset); };
    }, []);
    useEffect(() => {
        const id = draft.resultId; if (!id || result?.id === id) return; let current = true;
        void lookupHistoryItemByIdFromAuthority(id).then(async item => { const parsed = parseSequenceRecipe(item?.freeSequence), restored = parsed && await restoreSequencePreviews(parsed); if (current && item && restored) { setResult({ ...item, freeSequence: restored }); setActive(0); } }).catch(() => { if (current) setNotice('暂时无法读取上次结果，可从生成记录重试。'); });
        return () => { current = false; };
    }, [draft.resultId, epoch]);
    useEffect(() => { if (!host) { setPicker(null); setLightbox(null); setPlaying(false); setActiveDropdown(null); } }, [host]);
    useEffect(() => {
        if (!playing || !cells.length || busy || !host || view !== 'animation') return;
        const timer = window.setTimeout(() => { if (active + 1 < cells.length) setActive(active + 1); else if (recipe?.draft.loop) setActive(0); else setPlaying(false); }, cells[active]?.delayMs || 170);
        return () => clearTimeout(timer);
    }, [playing, active, cells, busy, host, view]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => {
        if (!picker) return; let current = true; setLoading(true); setQuery(''); setLimit(48);
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (current) setOlder(page.items); }).catch(error => { if (current) setNotice(errorText(error)); }).finally(() => { if (current) setLoading(false); }); return () => { current = false; };
    }, [picker]);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()])).filter(item => item.type === 'image' && item.status === 'completed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history]);
    const sessions = records.filter(item => item.studioTool === 'free-sequence' && item.freeSequence && label(item).toLowerCase().includes(query.toLowerCase()));
    const assets = (sourceTab === 'canvas' ? motionCanvasAssets(picker === 'input' ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset)).filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const models = useMemo(() => buildEditImageConfigList(apiConfigs.filter(config => config.enabled !== false)), [apiConfigs, revision]), config = models.find(model => model.id === draft.modelId) || models[0];
    const resolutions = config?.resolutions?.length ? config.resolutions : getResolutionsForModel(config?.id || ''), ratios = config?.ratios?.length ? config.ratios : getRatiosForModel(config?.id || '');
    const resolution = resolutions.includes(draft.resolution) ? draft.resolution : resolutions[0] || '1K', selectedKeyId = draft.savedApiKeyId || savedApiKeyIdFromPlatformGroup(draft.group), keyValue = selectedKeyId ? platformGroupForSavedApiKey(selectedKeyId) : draft.group || PLATFORM_GROUP_AUTO;
    const problem = sequenceProblem(draft) || (config && ratios.length && !ratios.includes('1:1') ? '当前模型不支持 1:1 序列图，请切换模型。' : '');
    const action = async (message: string, task: (signal: AbortSignal) => Promise<void>, progressBar = false) => {
        if (lock.current) return; if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return; }
        const controller = new AbortController(); abort.current = controller; lock.current = true; setBusy(message); setProcessing(progressBar); setProgress(0); setPlaying(false); setActiveDropdown(null); setNotice(''); setStudioBusy('canvas', owner.current, true);
        try { await task(controller.signal); } catch (error) { if (alive.current) setNotice(controller.signal.aborted ? '已停止等待或本地处理，草稿与已有成果已保留。' : errorText(error)); }
        finally { lock.current = false; abort.current = null; setStudioBusy('canvas', owner.current, false); if (alive.current) { setBusy(''); setProcessing(false); } }
    };
    const importFile = async (file: File, signal: AbortSignal) => {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('请选择 PNG、JPG 或 WebP 角色图。');
        if (!file.size || file.size > 36 * 1024 * 1024) throw new Error('角色图需大于 0 且不超过 36 MB。');
        const image = await createImageBitmap(file), { width, height } = image; image.close(); if (width * height > 16777216) throw new Error('角色图超过 1677 万像素，请缩小后重试。'); signal.throwIfAborted();
        const reference = await storeMatteMedia(file, file.name, crypto.randomUUID(), width, height); signal.throwIfAborted(); if (alive.current) { setDraft(previous => ({ ...previous, reference })); setPicker(null); }
    };
    const upload = (file: File) => void action('正在保存角色原图…', signal => importFile(file, signal));
    const pickSource = (asset: MotionAsset) => void action('正在读取角色原图…', async signal => { const file = await readMotionAssetFile(asset); signal.throwIfAborted(); await importFile(file, signal); });
    const save = async (value: Pending, signal: AbortSignal) => {
        const raw = value.existing?.raw || await storeMatteMedia(value.generation!.raw, '原始动作帧图.png', `${value.id}-raw`, 6 * value.draft.cellSize, value.draft.duration * value.draft.cellSize); signal.throwIfAborted();
        const original = value.existing?.original || await storeMatteMedia(value.generation!.original.blob, value.generation!.original.name, `${value.id}-original`, value.generation!.original.width, value.generation!.original.height); signal.throwIfAborted();
        const media = await storeMatteMedia(value.output.blob, '自由序列图.png', value.id, value.output.width, value.output.height, value.output.thumbnail), nextCells = [];
        for (const [i, cell] of value.output.cells.entries()) { signal.throwIfAborted(); nextCells.push({ ...cell, ...await storeVideoFramePreview(value.output.previews[i], `${value.id}-frame-${i}`) }); }
        signal.throwIfAborted(); const nextDraft = { ...value.draft, resultId: value.id }, item: HistoryItem = { id: value.id, type: 'image', status: 'completed', progress: 100, url: media.url, originalUrl: media.url || undefined, thumbnailUrl: media.thumbnailUrl, _assetId: media.assetId,
            _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId, width: media.width, height: media.height,
            modelName: value.modelName, prompt: `${value.draft.description} · ${value.draft.duration}s · ${nextCells.length} 帧`, studioTool: 'free-sequence', freeSequence: { draft: nextDraft, raw, original, cells: nextCells, digest: value.output.digest, prompt: value.generation?.prompt || value.existing!.prompt }, ...teachingTag(), ...createHistoryTimeFields() };
        if (!alive.current) return; setHistory(items => [item, ...items.filter(old => old.id !== item.id)]); await persistHistoryToStorage([item], { force: true });
        if (alive.current) { setResult(item); setDraft(previous => value.existing ? { ...previous, post: nextDraft.post, resultId: value.id } : nextDraft); setActive(0); setView('animation'); setPending(null); unsaved.current = false; setNotice('序列图、原始帧图与处理设置已保存到画布历史。'); }
    };
    const generate = () => void action('正在生成自由序列…', async signal => {
        if (!config) throw new Error('请先配置并启用图像模型。'); if (problem) throw new Error(problem);
        if (selectedKeyId && !savedKeys.some(key => key.id === selectedKeyId)) throw new Error('所选 Key 已不可用，请重新选择。');
        const snapshot = structuredClone({ ...draftRef.current, modelId: config.id, resolution, group: draftRef.current.group || PLATFORM_GROUP_AUTO, savedApiKeyId: selectedKeyId || '' });
        const generation = await generateFreeSequence(snapshot, config, runEditImage, signal, n => { if (alive.current) setProgress(n); }); signal.throwIfAborted(); if (alive.current) setBusy('正在整理动作帧…');
        const output = await processFreeSequence({ source: generation.raw, draft: snapshot, mode: 'process' }, signal, n => { if (alive.current) setProgress(65 + n * .3); }); signal.throwIfAborted();
        const value = { id: crypto.randomUUID(), draft: snapshot, generation, output, modelName: config.modelName }; if (!alive.current) return;
        setPending(value); unsaved.current = true; setBusy('正在保存序列图…'); await save(value, signal);
    }, true);
    const process = () => void action('正在本地处理序列…', async signal => {
        if (!recipe) return; const snapshot = structuredClone({ ...recipe.draft, post: draftRef.current.post }), source = await matteOriginalBlob(recipe.raw); signal.throwIfAborted();
        const output = await processFreeSequence({ source, draft: snapshot, mode: 'process' }, signal, n => { if (alive.current) setProgress(n * .95); }); signal.throwIfAborted();
        const value = { id: crypto.randomUUID(), draft: snapshot, existing: recipe, output, modelName: result!.modelName || snapshot.modelId }; if (!alive.current) return;
        setPending(value); unsaved.current = true; setBusy('正在保存处理结果…'); await save(value, signal);
    }, true);
    const restore = (item: HistoryItem) => void action('正在恢复自由序列…', async signal => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }, parsed = parseSequenceRecipe(full.freeSequence); if (!parsed) throw new Error('此记录的帧信息不完整，请选择其他记录。');
        const restored = await restoreSequencePreviews(parsed); signal.throwIfAborted(); if (alive.current) { setResult({ ...full, freeSequence: restored }); setDraft({ ...parsed.draft, resultId: item.id }); setActive(0); setView('animation'); setPicker(null); setNotice('已恢复角色、动作描述、原始帧图和处理设置。'); }
    });
    const download = (kind: 'png' | 'raw' | 'gif' | 'zip') => void action('正在导出自由序列…', async signal => {
        if (!recipe || !result) return; let blob: Blob;
        if (kind === 'png' || kind === 'raw') blob = await matteOriginalBlob(kind === 'raw' ? recipe.raw : { url: result.originalUrl || result.url, assetId: result._assetId, width: result.width!, height: result.height! });
        else { const source = await matteOriginalBlob(recipe.raw), original = kind === 'zip' ? { blob: await matteOriginalBlob(recipe.original), name: recipe.original.name || 'original.png' } : undefined; signal.throwIfAborted();
            blob = (await processFreeSequence<{ blob: Blob }>({ source, draft: recipe.draft, mode: kind, prompt: recipe.prompt, original }, signal, n => { if (alive.current) setProgress(n); })).blob; }
        signal.throwIfAborted(); const saved = await downloadBlobToUserFolder(blob, `Atelier-${kind === 'raw' ? '原始动作帧图' : '自由序列'}.${kind === 'raw' ? 'png' : kind}`, 'image'); if (!saved.ok) throw new Error(saved.error || '导出未完成。'); if (alive.current) setNotice(saved.hint);
    }, true);
    const selected = cells[active] || cells[0], preview = result ? view === 'raw' && recipe ? mediaEntry(recipe.raw) : studioHistoryImageEntry(result) : null, disabled = !!busy || !!pending;
    const numberField = (key: keyof SequencePost, title: string, min: number, max: number) => <label className="ed-field">{tUi(title)}<input aria-label={tUi(title)} type="number" min={min} max={max} disabled={disabled} value={post[key] as number} onChange={e => updatePost({ [key]: Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0))) })} /></label>;
    if (!host) return null;
    return createPortal(<section className={`ed-workspace im-workspace fs-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('自由序列')} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !disabled && !problem && config && !picker && !lightbox) { event.preventDefault(); generate(); } }}>
        <input hidden ref={input} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) upload(file); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('自由序列')}</h1><p>{tUi('游戏 / 用一张角色图，描述一段自己的动作')}</p></div><button disabled={disabled} onClick={() => setPicker('results')}><History size={15} />{tUi('生成记录')}</button></header>
        <div className="ed-body"><main className="ed-main"><div className="ed-stage-head"><div className="ed-segment">{(['animation', 'sheet', 'raw'] as const).map(v => <button key={v} disabled={!result} aria-pressed={view === v} onClick={() => { setView(v); setPlaying(false); }}>{tUi(v === 'animation' ? '动作预览' : v === 'sheet' ? '序列图' : '原始帧图')}</button>)}</div><small>{recipe ? `${recipe.cells.length} ${tUi('帧')} · ${recipe.draft.duration}s · ${result!.width} × ${result!.height}` : `${draft.duration * 6} ${tUi('帧')} · 6 FPS`}</small></div>
            <div className={`fs-stage ${background === 'checker' ? 'im-bg-checker' : ''}`} style={background !== 'checker' ? { background } : undefined}>{processing ? <ToolGenerationProgress label={tUi(busy)} progress={progress} /> : preview && view !== 'animation' ? <StudioGenerationMedia thumbnailOnly entry={preview} /> : selected ? <img className="fs-pose" src={selected.preview} alt={tUi('第 {0} 帧动作缩略图', selected.sourceIndex + 1)} /> : <div className="im-empty"><Film size={42} strokeWidth={1} /><strong>{tUi('让角色动起来')}</strong><p>{tUi('添加角色参考，写下准备、动作和收势。')}</p><small>{tUi('生成后可抽帧、去背，并导出序列图。')}</small></div>}</div>
            {result && <><div className="fs-playback"><button disabled={!!busy || view !== 'animation'} onClick={() => { if (!playing && active === cells.length - 1) setActive(0); setPlaying(!playing); }}>{playing ? <Pause size={13} /> : <Play size={13} />}{tUi(playing ? '暂停' : '播放')}</button><span>{selected ? `#${selected.sourceIndex + 1} · ${selected.delayMs}ms` : ''}</span><div className="im-backgrounds">{['checker', '#eeeeec', '#18191c'].map(value => <button key={value} aria-label={tUi(value === 'checker' ? '透明底预览' : value === '#eeeeec' ? '浅色底预览' : '深色底预览')} aria-pressed={background === value} className={`im-swatch ${value === 'checker' ? 'im-bg-checker' : ''}`} style={value !== 'checker' ? { background: value } : undefined} onClick={() => setBackground(value)} />)}<input aria-label={tUi('自定义预览底色')} type="color" value={background === 'checker' ? '#808080' : background} onChange={e => setBackground(e.target.value)} /></div><button disabled={!!busy || !preview} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => preview && setLightbox(studioMediaPreview(preview, event.currentTarget, { title: view === 'raw' ? '原始动作帧图' : '自由序列图' }))}><Maximize2 size={13} />{tUi('查看原图')}</button></div>
                <div className="fs-filmstrip" aria-label={tUi('动作帧')} >{cells.map((cell, i) => <button key={cell.sourceIndex} aria-label={tUi('预览第 {0} 帧', cell.sourceIndex + 1)} aria-pressed={active === i} onClick={() => { setActive(i); setView('animation'); setPlaying(false); }}><img loading="lazy" src={cell.preview} alt="" /><small>#{cell.sourceIndex + 1}</small></button>)}</div>
                <div className="fs-export"><p className="ed-hint">{tUi(changed ? '后处理设置有改动，应用后再导出。' : '预览用缩略图，放大和导出读取原图。')}</p><button disabled={disabled || !changed} onClick={process}>{tUi('应用后处理')}</button>{(['png', 'gif', 'zip', 'raw'] as const).map(kind => <button key={kind} disabled={disabled || (kind !== 'raw' && changed)} onClick={() => download(kind)}><Download size={12} />{tUi(kind === 'raw' ? '原始帧图' : kind === 'zip' ? '完整 ZIP' : kind.toUpperCase())}</button>)}<button disabled={disabled || changed || !onSendToCanvas} onClick={() => void action('正在发送序列图到画布…', async () => { if (await onSendToCanvas?.([result]) === false) throw new Error('发送未完成，请重试。'); if (alive.current) setNotice('序列图已发送到画布。'); })}><ArrowUpRight size={13} />{tUi('发送到画布')}</button></div></>}
        </main><aside className="ed-sidebar"><div className="ed-settings">
            <section><div className="ed-row"><strong>{tUi('角色参考')}</strong>{draft.reference && <button className="ed-icon" disabled={disabled} aria-label={tUi('移除角色参考')} onClick={() => update({ reference: undefined })}><X size={13} /></button>}</div><button className="ed-upload" disabled={disabled} onClick={() => input.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!disabled && e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]); }}>{draft.reference ? <StudioGenerationMedia thumbnailOnly entry={mediaEntry(draft.reference)} /> : <><Upload size={23} />{tUi('上传或拖入角色图')}</>}</button><div className="ed-input-actions"><button disabled={disabled} onClick={() => { setSourceTab('history'); setPicker('input'); }}>{tUi('从素材选')}</button></div><p className="ed-hint">PNG / JPG / WebP · {tUi('保留参考原图')}</p></section>
            <section><strong>{tUi('动作描述')}</strong><textarea className="ed-textarea" rows={4} maxLength={2000} aria-label={tUi('动作描述')} disabled={disabled} value={draft.description} placeholder={tUi('例如：角色先蓄力，再向前挥剑，最后收剑回到站姿。')} onChange={e => update({ description: e.target.value })} /><div className="ed-targets">{([2, 3, 4] as const).map(duration => <button key={duration} disabled={disabled} aria-pressed={draft.duration === duration} onClick={() => update({ duration })}>{duration}s · {duration * 6}{tUi('帧')}</button>)}</div><label className="ed-check"><input type="checkbox" disabled={disabled} checked={draft.loop} onChange={e => update({ loop: e.target.checked })} />{tUi('首尾自然循环')}</label><div className="ed-targets">{(['pixel', 'reference'] as const).map(style => <button key={style} disabled={disabled} aria-pressed={draft.style === style} onClick={() => update({ style })}>{tUi(style === 'pixel' ? '像素动作' : '沿用参考画风')}</button>)}</div></section>
            <section><strong>{tUi('帧图设置')}</strong><label className="ed-field">{tUi('生成底色')}<input type="color" aria-label={tUi('生成底色')} disabled={disabled} value={draft.color} onChange={e => update({ color: e.target.value })} /></label><p className="ed-hint">{tUi('选角色身上较少出现的颜色，便于去背。')}</p><div className="ed-field"><span>{tUi('原始单帧')}</span><NodeParamDropdown scopeId="free-sequence" dropdownType="cell-size" ariaLabel={tUi('原始单帧')} value={String(draft.cellSize)} options={[128, 256].map(value => ({ value: String(value), label: `${value} × ${value}` }))} onSelect={value => update({ cellSize: Number(value) as 128 | 256 })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={disabled} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div><label className="ed-field">{tUi('参考图尺寸 · %')}<input type="number" min={25} max={100} disabled={disabled} value={draft.sourceScale} onChange={e => update({ sourceScale: Math.max(25, Math.min(100, Math.round(Number(e.target.value) || 25))) })} /></label></section>
            <section><strong>{tUi('本地后处理')}</strong>{numberField('every', '每 N 帧保留一帧', 1, 6)}<label className="ed-check"><input type="checkbox" disabled={disabled} checked={post.skipCutout} onChange={e => updatePost({ skipCutout: e.target.checked })} />{tUi('跳过去背，保留底色')}</label>{numberField('radius', '边缘处理范围 · px', 0, 6)}{numberField('alpha', '边缘透明阈值', 0, 128)}{numberField('strength', '去溢色强度 · %', 0, 100)}<label className="ed-check"><input type="checkbox" disabled={disabled} checked={post.clean} onChange={e => updatePost({ clean: e.target.checked })} />{tUi('清除不超过 2 像素的孤立点')}</label>{numberField('scale', '输出缩放 · %', 1, 100)}<div className="ed-field"><span>{tUi('整组统一色数')}</span><NodeParamDropdown scopeId="free-sequence" dropdownType="colors" ariaLabel={tUi('整组统一色数')} value={String(post.colors)} options={[0, 16, 32, 64, 128, 256].map(value => ({ value: String(value), label: value ? String(value) : '保留原色' }))} onSelect={value => updatePost({ colors: Number(value) })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={disabled} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>{numberField('columns', '序列图列数', 1, 12)}<p className="ed-hint">{tUi('先去背，再清理边缘。抽帧保留整段时长；后处理在本地完成。GIF 仅支持全透明或不透明。')}</p></section>
            <details className="ed-prompt"><summary>{tUi('查看生成提示词')}</summary><pre>{sequencePrompt(draft)}</pre></details>
        </div><footer className="ed-generate-panel"><div className="ed-model-row">{config ? <ChatModelDropdown scopeId="free-sequence" value={config.id} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={modelId => update({ modelId })} dropdownType="free-sequence-model" className="ed-model-picker" logoKind="image" showChannelBar channelKind="gen" menuPlacement="above" disabled={disabled} /> : <p className="ed-hint">{tUi('请先配置图像模型。')}</p>}{config && <PlatformGroupPicker modelId={config.id} modelConfigId={config.id} modelName={config.modelName} uiResolution={resolution} platformGroup={keyValue} onGroupChange={value => { const savedApiKeyId = savedApiKeyIdFromPlatformGroup(value); update(savedApiKeyId ? { savedApiKeyId } : { savedApiKeyId: '', group: value }); }} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" persistModelSettings={false} className="ed-key-picker" disabled={disabled} />}</div>
            <StudioGenerationParameters scopeId="free-sequence" draft={{ kind: 'image', ratio: '1:1', resolution, count: 1, duration: '' }} model={disabled ? undefined : config} options={{ ratios: ['1:1'], resolutions: resolutions.length ? resolutions : ['1K'], durations: [] }} counts={[1]} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onChange={value => update({ resolution: value.resolution || draft.resolution })} isDark={isDark} />
            <button className="ed-primary" disabled={disabled || !config || !!problem} onClick={generate}><Film size={15} />{tUi(result ? '重新生成序列' : '生成自由序列')}</button>{processing && <button className="im-stop" onClick={() => abort.current?.abort()}><Square size={12} />{tUi('停止')}</button>}{pending && <button className="im-stop" disabled={!!busy} onClick={() => void action('正在重试保存…', signal => save(pending, signal), true)}>{tUi('重试保存结果')}</button>}<p className="ed-hint">{tUi(problem || `单次图像调用 · ${size.count} 帧 · 输出 ${size.width} × ${size.height}`)}</p>{busy && !processing && <p role="status" className="ed-notice">{tUi(busy)}</p>}{notice && <p role="status" className="ed-notice">{tUi(notice)}</p>}
        </footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={e => { if (e.target === e.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '自由序列生成记录' : '选择角色参考')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'input' && <div className="ed-segment">{(['history', 'canvas'] as const).map(tab => <button key={tab} aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>{tUi(tab === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索自由序列或素材')} placeholder={tUi('搜索动作描述或素材名称')} value={query} onChange={e => { setQuery(e.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker === 'results' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={disabled} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{label(item)}</span></button>) : assets.slice(0, limit).map(asset => <button key={asset.id} disabled={disabled} onClick={() => pickSource(asset)}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <StudioGenerationMedia thumbnailOnly entry={{ id: asset.id, createdAt: 0, content: asset.node?.content || '', originalUrl: asset.node?.content || '', assetId: asset.assetId, thumbnailUrl: asset.node?.thumbnailUrl || '', generatedImages: [], mediaType: 'image' }} />}<span>{asset.name}</span></button>)}</div>{loading ? <p className="ed-hint">{tUi('正在读取历史…')}</p> : !(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}{(picker === 'results' ? sessions.length : assets.length) > limit && <button onClick={() => setLimit(n => n + 48)}>{tUi('显示更多')}</button>}</dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
