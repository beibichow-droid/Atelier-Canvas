import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Download, History, ImagePlus, Maximize2, Pause, Play, Square, Upload, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import type { CanvasNode, HistoryItem } from '../../types';
import { apiConfigManager } from '../../config';
import { getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { StudioGenerationParameters } from '../../app/studioShell/StudioGenerationParameters';
import { StudioGenerationMedia, studioHistoryImageEntry, studioMediaPreview } from '../../app/studioShell/StudioGenerationMedia';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { LightboxHost, preloadLightbox } from '../../app/LightboxHost';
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
import { actionsFor, actionsWithPoses, frameRect, hd2dPrompt, hd2dRatio, hd2dProblem, parseHd2dDraft, parseHd2dRecipe, sheetSpec, type Hd2dDraft, type Hd2dMatte, type Hd2dSizeId } from './hd2dCharacter';
import { exportHd2dAction, generateHd2dCharacter, renderHd2dCharacter, type Hd2dGeneration } from './hd2dCharacterRuntime';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import '../starterCharacter/starterCharacter.css';
import './hd2dCharacter.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_hd2d_character_v1');
const loadDraft = () => { try { return parseHd2dDraft(localStorage.getItem(draftKey())); } catch { return parseHd2dDraft(null); } };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const label = (item: HistoryItem) => item.prompt?.split('\n')[0] || '标准 HD2D 角色';
const mediaEntry = (media: MatteMedia) => ({ id: media.assetId || '', createdAt: 0, content: media.url, originalUrl: media.url, assetId: media.assetId, thumbnailUrl: media.thumbnailUrl || '', generatedImages: [], mediaType: 'image' as const });
type Pending = { id: string; draft: Hd2dDraft; prompt: string; modelName: string; generation: Hd2dGeneration };

export default function Hd2dCharacterWorkspace({ host, apiConfigs, runEditImage, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); useOpenRouterSendPlatform(); const { isDark } = useStudioContentTheme(), savedKeys = useSavedApiKeys().filter(key => !isPlatformSyncedSavedApiKey(key));
    const [revision, setRevision] = useState(0), [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [result, setResult] = useState<HistoryItem | null>(null), [pending, setPending] = useState<Pending | null>(null), [epoch, setEpoch] = useState(0);
    const [preview, setPreview] = useState(''), [actionIndex, setActionIndex] = useState(0), [frame, setFrame] = useState(0), [playing, setPlaying] = useState(false);
    const [busy, setBusy] = useState(''), [processing, setProcessing] = useState(false), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<'input' | 'results' | null>(null), [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [loading, setLoading] = useState(false), [limit, setLimit] = useState(48);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const input = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null), alive = useRef(true), lock = useRef(false), abort = useRef<AbortController | null>(null), owner = useRef(`hd2d-character-${crypto.randomUUID()}`);
    const recipe = result?.hd2dCharacter, spec = sheetSpec(draft.size), shown = recipe?.sheet;
    const viewWidth = shown?.width || spec.width, viewHeight = shown?.height || spec.height;
    const actions = actionsFor(viewWidth, viewHeight), action = actions[Math.min(actionIndex, Math.max(0, actions.length - 1))], rect = action ? frameRect(action, frame) : null;
    const update = (patch: Partial<Hd2dDraft>) => { if (!lock.current) setDraft(previous => ({ ...previous, ...patch })); };
    const matte = (patch: Partial<Hd2dMatte>) => update({ matte: { ...draftRef.current.matte, ...patch } });
    useEffect(() => { try { localStorage.setItem(draftKey(), JSON.stringify(draft)); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current) throw new Error('动作图集仍在处理，请完成后再切换存储位置。'); localStorage.setItem(draftKey(), JSON.stringify(draftRef.current)); }), []);
    useEffect(() => {
        alive.current = true;
        const reset = () => { setDraft(loadDraft()); setResult(null); setPending(null); setOlder([]); setPicker(null); setLightbox(null); setPlaying(false); setEpoch(value => value + 1); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
        const refresh = () => setRevision(value => value + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        return () => { alive.current = false; abort.current?.abort(); setStudioBusy('canvas', owner.current, false); unsubscribe(); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, reset); };
    }, []);
    useEffect(() => {
        const id = draft.resultId; if (!id || result?.id === id) return; let current = true;
        void lookupHistoryItemByIdFromAuthority(id).then(item => { const parsed = parseHd2dRecipe(item?.hd2dCharacter); if (current && item && parsed) setResult({ ...item, hd2dCharacter: parsed }); }).catch(() => { if (current) setNotice('暂时无法读取上次图集，可从生成记录重试。'); });
        return () => { current = false; };
    }, [draft.resultId, epoch, result?.id]);
    useEffect(() => { if (!host) { setPicker(null); setLightbox(null); setActiveDropdown(null); setPlaying(false); } }, [host]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => {
        if (!picker) return; let current = true; setLoading(true); setQuery(''); setLimit(48);
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (current) setOlder(page.items); }).catch(error => { if (current) setNotice(errorText(error)); }).finally(() => { if (current) setLoading(false); });
        return () => { current = false; };
    }, [picker]);
    useEffect(() => {
        const media = recipe?.sheet; if (!host || !media) { setPreview(''); return; }
        let current = true, url = '';
        void matteOriginalBlob(media).then(blob => { if (!current) return; url = URL.createObjectURL(blob); setPreview(url); }).catch(error => { if (current) setNotice(errorText(error)); });
        return () => { current = false; if (url) URL.revokeObjectURL(url); };
    }, [host, recipe?.sheet]);
    useEffect(() => { setFrame(0); }, [actionIndex, recipe?.sheet?.assetId, recipe?.sheet?.url]);
    useEffect(() => {
        if (!playing || !action) return;
        const frames = action.frames;
        const timer = window.setTimeout(() => setFrame(value => (value + 1) % frames), 125);
        return () => clearTimeout(timer);
    }, [playing, frame, actionIndex, action?.frames]);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()])).filter(item => item.type === 'image' && item.status === 'completed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history]);
    const sessions = records.filter(item => item.studioTool === 'hd2d-character' && item.hd2dCharacter && label(item).toLowerCase().includes(query.toLowerCase()));
    const assets = (sourceTab === 'canvas' ? motionCanvasAssets(picker === 'input' ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset)).filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const models = useMemo(() => buildEditImageConfigList(apiConfigs.filter(config => config.enabled !== false)), [apiConfigs, revision]), config = models.find(model => model.id === draft.modelId) || models[0];
    const resolutions = config?.resolutions?.length ? config.resolutions : getResolutionsForModel(config?.id || ''), ratios = config?.ratios?.length ? config.ratios : getRatiosForModel(config?.id || '');
    const resolution = resolutions.includes(draft.resolution) ? draft.resolution : resolutions[0] || '1K', ratio = hd2dRatio(draft.size, ratios), selectedKeyId = draft.savedApiKeyId || savedApiKeyIdFromPlatformGroup(draft.group), keyValue = selectedKeyId ? platformGroupForSavedApiKey(selectedKeyId) : draft.group || PLATFORM_GROUP_AUTO;
    const problem = hd2dProblem(draft), disabled = !!busy, sizeChanged = !!recipe && recipe.draft.size !== draft.size;
    const actionTask = async (message: string, task: (signal: AbortSignal) => Promise<void>, progressBar = false) => {
        if (lock.current) return; if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return; }
        const controller = new AbortController(); abort.current = controller; lock.current = true; setBusy(message); setProcessing(progressBar); setProgress(0); setActiveDropdown(null); setPlaying(false); setNotice(''); setStudioBusy('canvas', owner.current, true);
        try { await task(controller.signal); } catch (error) { if (alive.current) setNotice(controller.signal.aborted ? '已停止。已保存的图集仍在历史中。' : errorText(error)); }
        finally { lock.current = false; abort.current = null; setStudioBusy('canvas', owner.current, false); if (alive.current) { setBusy(''); setProcessing(false); } }
    };
    const importFile = async (file: File, signal: AbortSignal) => {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('请选择 PNG、JPG 或 WebP 图片。');
        if (!file.size || file.size > 36 * 1024 * 1024) throw new Error('图片需大于 0 且不超过 36 MB。');
        const bitmap = await createImageBitmap(file), { width, height } = bitmap; bitmap.close(); if (width * height > 16777216) throw new Error('图片超过 1677 万像素，请缩小后重试。'); signal.throwIfAborted();
        const reference = await storeMatteMedia(file, file.name, crypto.randomUUID(), width, height); signal.throwIfAborted();
        if (alive.current) { setDraft(previous => ({ ...previous, reference })); setPicker(null); }
    };
    const upload = (file: File) => void actionTask('正在保存角色参考…', signal => importFile(file, signal));
    const pickSource = (asset: MotionAsset) => void actionTask('正在读取素材原图…', async signal => { const file = await readMotionAssetFile(asset); signal.throwIfAborted(); await importFile(file, signal); });
    const commit = async (value: Pending, original: MatteMedia, sheet: MatteMedia) => {
        const snapshot = { ...value.draft, resultId: value.id };
        const item: HistoryItem = { id: value.id, type: 'image', status: 'completed', progress: 100, url: sheet.url, originalUrl: sheet.url || undefined, thumbnailUrl: sheet.thumbnailUrl, _assetId: sheet.assetId,
            _ossRemoteUrl: sheet.assetId ? undefined : sheet.url, _ossThumbnailUrl: sheet.assetId ? undefined : sheet.thumbnailUrl, _globalOssUrlOnly: !sheet.assetId, ossUploaded: !sheet.assetId, width: sheet.width, height: sheet.height,
            modelName: value.modelName, prompt: `${snapshot.description.trim() || snapshot.reference?.name || '标准 HD2D 角色'} · ${sheet.width}×${sheet.height}`, studioTool: 'hd2d-character', hd2dCharacter: { draft: snapshot, original, sheet, prompt: value.prompt }, ...teachingTag(), ...createHistoryTimeFields() };
        await persistHistoryToStorage([item], { force: true }); if (!alive.current) return;
        setHistory(items => [item, ...items.filter(old => old.id !== item.id)]); setResult(item); setDraft(previous => ({ ...previous, resultId: value.id })); setActionIndex(0); setPending(null);
    };
    const complete = async (value: Pending, signal: AbortSignal) => {
        const original = await storeMatteMedia(value.generation.blob, 'hd2d-original.png', `${value.id}-original`, value.generation.width, value.generation.height); signal.throwIfAborted();
        if (alive.current) setBusy('正在对齐动作格…');
        const rendered = await renderHd2dCharacter(value.generation.blob, value.draft); signal.throwIfAborted();
        const sheet = await storeMatteMedia(rendered.sheet, '标准HD2D角色.png', value.id, rendered.width, rendered.height); signal.throwIfAborted();
        await commit(value, original, sheet);
        if (alive.current) setNotice(`已保存 ${rendered.width}×${rendered.height} 动作图集。界面列出 ${actionsFor(rendered.width, rendered.height).length} 个动作，Godot 导出 ${actionsWithPoses(rendered.width, rendered.height).length} 个动画。`);
    };
    const generate = () => void actionTask('正在生成动作图集…', async signal => {
        if (!config) throw new Error('请先配置并启用图像模型。'); if (problem) throw new Error(problem);
        if (selectedKeyId && !savedKeys.some(key => key.id === selectedKeyId)) throw new Error('所选 Key 已不可用，请重新选择。');
        const snapshot = structuredClone({ ...draftRef.current, modelId: config.id, group: draftRef.current.group || PLATFORM_GROUP_AUTO, savedApiKeyId: selectedKeyId || '', resolution });
        const generation = await generateHd2dCharacter(snapshot, config, runEditImage, signal, value => { if (alive.current) setProgress(value * .7); }, ratio); signal.throwIfAborted();
        const value = { id: crypto.randomUUID(), draft: snapshot, generation, prompt: generation.prompt, modelName: config.modelName };
        if (!alive.current) return; setPending(value); await complete(value, signal);
    }, true);
    const arrange = () => void actionTask('正在把已有图片整理成动作图集…', async signal => {
        if (!draftRef.current.reference) throw new Error('请先选择要整理的图集或角色图。');
        const blob = await matteOriginalBlob(draftRef.current.reference); signal.throwIfAborted();
        const bitmap = await createImageBitmap(blob), { width, height } = bitmap; bitmap.close();
        const snapshot = structuredClone(draftRef.current);
        const value: Pending = { id: crypto.randomUUID(), draft: snapshot, generation: { blob, width, height, prompt: hd2dPrompt(snapshot) }, prompt: '由已有图片按固定动作格整理，未重新生图。', modelName: '标准 HD2D 角色 · 本地' };
        setPending(value); await complete(value, signal);
    }, true);
    const reprocess = () => void actionTask('正在按当前设置重新整理…', async signal => {
        if (!recipe) return;
        const blob = await matteOriginalBlob(recipe.original); signal.throwIfAborted();
        const bitmap = await createImageBitmap(blob), { width, height } = bitmap; bitmap.close();
        const snapshot = structuredClone({ ...draftRef.current, description: recipe.draft.description, reference: recipe.draft.reference });
        const value: Pending = { id: crypto.randomUUID(), draft: snapshot, generation: { blob, width, height, prompt: recipe.prompt }, prompt: recipe.prompt, modelName: result?.modelName || '标准 HD2D 角色 · 本地' };
        setPending(value); await complete(value, signal);
    }, true);
    const restore = (item: HistoryItem) => void actionTask('正在恢复动作图集…', async signal => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }, parsed = parseHd2dRecipe(full.hd2dCharacter); if (!parsed) throw new Error('这条记录缺少完整图集，请选择其他记录。'); signal.throwIfAborted();
        if (alive.current) { setResult({ ...full, hd2dCharacter: parsed }); setDraft({ ...parsed.draft, resultId: item.id }); setActionIndex(0); setPicker(null); }
    });
    const download = (kind: 'sheet' | 'gif' | 'godot') => void actionTask('正在导出…', async signal => {
        if (!recipe) return;
        const blob = await matteOriginalBlob(recipe.sheet); signal.throwIfAborted();
        let file = blob, name = `标准HD2D角色-${recipe.sheet.width}x${recipe.sheet.height}.png`;
        if (kind !== 'sheet') { const packed = await exportHd2dAction(blob, action?.label || ''); file = kind === 'gif' ? packed.gif : packed.zip; name = kind === 'gif' ? `${packed.label}.gif` : '标准HD2D角色-Godot4.zip'; }
        signal.throwIfAborted(); const saved = await downloadBlobToUserFolder(file, name, 'image'); if (!saved.ok) throw new Error(saved.error || '导出未完成。'); if (alive.current) setNotice(saved.hint);
    });
    if (!host) return null;
    return createPortal(<section className={`ed-workspace im-workspace hd-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('标准 HD2D 角色')}>
        <input hidden ref={input} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) upload(file); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('标准 HD2D 角色')}</h1><p>{tUi('游戏 / 固定动作格，导出 Godot 4')}</p></div><button disabled={disabled} onClick={() => setPicker('results')}><History size={15} />{tUi('生成记录')}</button></header>
        <div className="ed-body"><main className="ed-main"><div className="ed-stage-head"><strong>{tUi(viewWidth === 640 ? '武器动作' : '标准动作')}</strong><small>{viewWidth}×{viewHeight} · {viewWidth === 640 ? '10×14' : '6×13'} · {CELLLabel(actions.length, actionsWithPoses(viewWidth, viewHeight).length)}</small></div>
            <div className="hd-stage">{processing ? <ToolGenerationProgress label={tUi(busy)} progress={progress} /> : preview && rect && action ? <><div className="hd-sheet im-bg-checker"><img src={preview} alt={tUi('动作图集')} /></div><div className="hd-preview"><div className="hd-frame im-bg-checker" style={{ backgroundImage: `url(${preview})`, backgroundPosition: `-${rect.x * 2}px -${rect.y * 2}px`, backgroundSize: `${viewWidth * 2}px ${viewHeight * 2}px` }} /><div className="hd-transport"><button className="ed-icon" aria-label={tUi('上一帧')} onClick={() => { setPlaying(false); setFrame(value => (value - 1 + action.frames) % action.frames); }}>◀</button><button className="ed-icon" aria-label={playing ? tUi('暂停') : tUi('播放')} onClick={() => setPlaying(value => !value)}>{playing ? <Pause size={14} /> : <Play size={14} />}</button><button className="ed-icon" aria-label={tUi('下一帧')} onClick={() => { setPlaying(false); setFrame(value => (value + 1) % action.frames); }}>▶</button><span>{action.label} · {frame + 1}/{action.frames}</span></div><div className="hd-actions" aria-label={tUi('动作')}>{actions.map((item, index) => <button key={item.label} aria-pressed={index === actionIndex} onClick={() => { setPlaying(false); setActionIndex(index); }}><span>{item.label}</span><small>{item.frames} {tUi('帧')}</small></button>)}</div></div></> : <div className="im-empty"><ImagePlus size={42} strokeWidth={1} /><strong>{tUi('一张图里放完整套动作')}</strong><p>{tUi('描述角色，或放入已有图。工具按固定格子切帧，并导出 Godot 4 工程。')}</p></div>}</div>
            {recipe && <div className="sc-export"><button disabled={disabled || sizeChanged} onClick={() => download('sheet')}><Download size={13} />{tUi('图集 PNG')}</button><button disabled={disabled || sizeChanged} onClick={() => download('gif')}>{tUi('当前动作 GIF')}</button><button disabled={disabled || sizeChanged} onClick={() => download('godot')}>{tUi('Godot 4 工程')}</button><button disabled={disabled || sizeChanged} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => setLightbox(studioMediaPreview(mediaEntry(recipe.sheet), event.currentTarget, { title: '标准 HD2D 角色' }))}><Maximize2 size={13} />{tUi('查看大图')}</button><button disabled={disabled || sizeChanged || !onSendToCanvas} onClick={() => void actionTask('正在发送到画布…', async () => { if (!result || await onSendToCanvas?.([result]) === false) throw new Error('发送未完成，请重试。'); if (alive.current) setNotice('动作图集已发送到画布。'); })}><ArrowUpRight size={13} />{tUi('发送到画布')}</button></div>}
            {recipe && <p className="ed-stage-note">{tUi(sizeChanged ? '图集尺寸已改，重新整理后切帧和导出才会对齐。' : '预览按 64 像素一格切帧。384 版的单帧姿态会在 Godot 工程里补齐。')}</p>}
        </main><aside className="ed-sidebar"><div className="ed-settings">
            <section><strong>{tUi('图集尺寸')}</strong><NodeParamDropdown scopeId="hd2d-character" dropdownType="size" ariaLabel={tUi('图集尺寸')} value={draft.size} options={[{ value: 'standard', label: '标准动作 · 384×832' }, { value: 'weapon', label: '武器动作 · 640×896' }]} onSelect={value => { setPlaying(false); setActionIndex(0); update({ size: value as Hd2dSizeId }); }} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={disabled} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /><p className="ed-hint">{tUi(draft.size === 'weapon' ? '10×14：十四种武器攻击、准备和移动。' : '6×13：待机、攻击、道具、休息、三向奔跑和行走。')}</p></section>
            <section><div className="ed-row"><strong>{tUi('角色参考')}</strong>{draft.reference && <button className="ed-icon" disabled={disabled} aria-label={tUi('移除角色参考')} onClick={() => update({ reference: undefined })}><X size={13} /></button>}</div><button className="ed-upload" disabled={disabled} onClick={() => input.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!disabled && e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]); }}>{draft.reference ? <StudioGenerationMedia thumbnailOnly entry={mediaEntry(draft.reference)} /> : <><Upload size={23} />{tUi('上传角色，或已有动作图')}</>}</button><div className="ed-input-actions"><button disabled={disabled} onClick={() => { setSourceTab('history'); setPicker('input'); }}>{tUi('从素材选')}</button><button disabled={disabled || !draft.reference} onClick={arrange}>{tUi('整理已有图')}</button></div><p className="ed-hint">{tUi('生成时参考图只保留身份。已画好的图集会按当前尺寸最近邻对齐，不必再生图。')}</p></section>
            <section><strong>{tUi('角色描述')}</strong><textarea className="ed-textarea" rows={4} maxLength={2000} aria-label={tUi('角色描述')} disabled={disabled} value={draft.description} placeholder={tUi('例如：穿松绿斗篷的森林信使，橙色围巾，小皮靴。')} onChange={e => update({ description: e.target.value })} /><p className="ed-hint">{tUi('描述和参考图至少提供一项。动作种类和帧数由尺寸表决定，不用在这里逐个列举。')}</p></section>
            <section><strong>{tUi('底色与像素')}</strong><label className="ed-field">{tUi('工作底色')}<input type="color" aria-label={tUi('工作底色')} disabled={disabled || draft.matte.mode === 'white' || draft.matte.mode === 'black'} value={draft.matte.color} onChange={e => matte({ color: e.target.value })} /></label><div className="ed-targets">{[{ mode: 'chroma', label: '色键' }, { mode: 'white', label: '白底' }, { mode: 'black', label: '黑底' }, { mode: 'off', label: '不去背' }].map(item => <button key={item.mode} disabled={disabled} aria-pressed={draft.matte.mode === item.mode} onClick={() => matte({ mode: item.mode as Hd2dMatte['mode'] })}>{tUi(item.label)}</button>)}</div><label className="im-slider"><span>{tUi('去背容差')}<output>{draft.matte.tolerance}</output></span><input aria-label={tUi('去背容差')} type="range" min={0} max={120} disabled={disabled || draft.matte.mode === 'off'} value={draft.matte.tolerance} onChange={e => matte({ tolerance: Number(e.target.value) })} /></label><label className="ed-check"><input type="checkbox" disabled={disabled} checked={draft.matte.quantize} onChange={e => matte({ quantize: e.target.checked })} />{tUi('量化到有限色')}</label>{draft.matte.quantize && <label className="im-slider"><span>{tUi('颜色数量')}<output>{draft.matte.colors}</output></span><input aria-label={tUi('颜色数量')} type="range" min={2} max={64} disabled={disabled} value={Math.min(64, draft.matte.colors)} onChange={e => matte({ colors: Number(e.target.value) })} /></label>}{recipe && <button className="ed-preview-button" disabled={disabled} onClick={reprocess}>{tUi('按当前设置重新整理 · 本地')}</button>}</section>
            <details className="ed-prompt"><summary>{tUi('查看生成提示词')}</summary><pre>{hd2dPrompt(draft)}</pre></details>
        </div><footer className="ed-generate-panel"><div className="ed-model-row">{config ? <ChatModelDropdown scopeId="hd2d-character" value={config.id} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={modelId => update({ modelId })} dropdownType="hd2d-character-model" className="ed-model-picker" logoKind="image" showChannelBar channelKind="gen" menuPlacement="above" disabled={disabled} /> : <p className="ed-hint">{tUi('请先配置图像模型。')}</p>}{config && <PlatformGroupPicker modelId={config.id} modelConfigId={config.id} modelName={config.modelName} uiResolution={resolution} platformGroup={keyValue} onGroupChange={value => { const savedApiKeyId = savedApiKeyIdFromPlatformGroup(value); update(savedApiKeyId ? { savedApiKeyId } : { savedApiKeyId: '', group: value }); }} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" persistModelSettings={false} className="ed-key-picker" disabled={disabled} />}</div>
            <StudioGenerationParameters scopeId="hd2d-character" draft={{ kind: 'image', ratio, resolution, count: 1, duration: '' }} model={disabled ? undefined : config} options={{ ratios: [ratio], resolutions: resolutions.length ? resolutions : ['1K'], durations: [] }} counts={[1]} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onChange={value => update({ resolution: value.resolution || draft.resolution })} isDark={isDark} />
            <button className="ed-primary" disabled={disabled || !config || !!problem} onClick={generate}><ImagePlus size={15} />{tUi('生成动作图集')}</button>{processing && <button className="im-stop" onClick={() => abort.current?.abort()}><Square size={12} />{tUi('停止')}</button>}{pending && <button className="im-stop" disabled={!!busy} onClick={() => void actionTask('正在重试整理与保存…', signal => complete(pending, signal), true)}>{tUi('重试整理与保存 · 不重新生图')}</button>}<p className="ed-hint">{tUi(problem || `生图比例 ${ratio}。返回的图会最近邻对齐到 ${spec.width}×${spec.height}，再按 64 像素切帧。`)}</p>{busy && !processing && <p role="status" className="ed-notice">{tUi(busy)}</p>}{notice && <p role="status" className="ed-notice">{tUi(notice)}</p>}
        </footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={e => { if (e.target === e.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '标准 HD2D 角色记录' : '选择角色或图集')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'input' && <div className="ed-segment">{(['history', 'canvas'] as const).map(tab => <button key={tab} aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>{tUi(tab === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索图集或素材')} placeholder={tUi('搜索角色描述或素材名称')} value={query} onChange={e => { setQuery(e.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker === 'results' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={disabled} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{label(item)}</span></button>) : assets.slice(0, limit).map(asset => <button key={asset.id} disabled={disabled} onClick={() => pickSource(asset)}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <StudioGenerationMedia thumbnailOnly entry={{ id: asset.id, createdAt: 0, content: asset.node?.content || '', originalUrl: asset.node?.content || '', assetId: asset.assetId, thumbnailUrl: asset.node?.thumbnailUrl || '', generatedImages: [], mediaType: 'image' }} />}<span>{asset.name}</span></button>)}</div>{loading ? <p className="ed-hint">{tUi('正在读取历史…')}</p> : !(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}{(picker === 'results' ? sessions.length : assets.length) > limit && <button onClick={() => setLimit(n => n + 48)}>{tUi('显示更多')}</button>}</dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}

function CELLLabel(actions: number, exported: number) { return exported === actions ? `${actions} 个动作` : `${actions} 个动作 · 导出 ${exported} 个动画`; }
