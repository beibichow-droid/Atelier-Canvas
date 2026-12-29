import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { apiConfigManager } from '../../config';
import { getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { StudioGenerationParameters } from '../../app/studioShell/StudioGenerationParameters';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { useSavedApiKeys } from '../../hooks/useSavedApiKeys';
import { isPlatformSyncedSavedApiKey, platformGroupForSavedApiKey, savedApiKeyIdFromPlatformGroup } from '../../utils/savedApiKeys';
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Download, History, ImagePlus, Maximize2, RotateCcw, Square, Upload, X, Map as MapIcon, FolderOpen, Undo2, Copy } from 'lucide-react';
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
import { MAX_MAP_PIXELS, MAP_VIEWS, MAP_DIRECTIONS, mapExpansion, mapPatches, mapRequestFrame, mapProblem, mapPrompt, parseMapDraft, type MapDraft, type MapDocument } from './mapStitch';
import { SCENE_STYLES } from '../sceneGeneration/sceneGeneration';
import { generateMap, exportMap, importMapArchive, type MapOutput } from './mapStitchRuntime';
import MapStitchStage from './MapStitchStage';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './mapStitch.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_map_stitch_v1');
const loadDraft = () => { try { return parseMapDraft(localStorage.getItem(draftKey())); } catch { return parseMapDraft(null); } };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const mediaEntry = (media: MatteMedia) => ({ id: media.assetId || '', createdAt: 0, content: media.url, originalUrl: media.url, assetId: media.assetId, thumbnailUrl: media.thumbnailUrl || '', generatedImages: [], mediaType: 'image' as const });
const recordLabel = (item: HistoryItem) => item.prompt?.split('\n')[0] || '地图拼接';
type PendingResult = { item: HistoryItem; output?: MapOutput };

export default function MapStitchWorkspace({ host, apiConfigs, runEditImage, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); useOpenRouterSendPlatform(); const { isDark } = useStudioContentTheme(), savedKeys = useSavedApiKeys().filter(key => !isPlatformSyncedSavedApiKey(key));
    const [revision, setRevision] = useState(0), [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [result, setResult] = useState<HistoryItem | null>(null), [unsaved, setUnsaved] = useState<PendingResult | null>(null);
    const [busy, setBusy] = useState(''), [processing, setProcessing] = useState(false), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<'input' | 'results' | null>(null), [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [loading, setLoading] = useState(false), [limit, setLimit] = useState(48);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const fileInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null), projectInput = useRef<HTMLInputElement>(null);
    const lock = useRef(false), alive = useRef(true), abort = useRef<AbortController | null>(null), owner = useRef(`map-stitch-${crypto.randomUUID()}`), urls = useRef<string[]>([]);
    const ownUrl = (blob: Blob) => { const url = URL.createObjectURL(blob); urls.current.push(url); return url; };
    const releaseUrls = () => { urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current = []; };
    const patch = (value: Partial<MapDraft>) => { if (!lock.current) setDraft(previous => ({ ...previous, ...value })); };
    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current || urls.current.length) throw new Error('地图拼接或未保存的结果仍在使用中，请完成保存后再切换存储位置。'); saveDraft(); }), []);
    useEffect(() => {
        alive.current = true;
        const changed = () => { setDraft(loadDraft()); setResult(null); setUnsaved(null); setOlder([]); setPicker(null); setLightbox(null); releaseUrls(); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => { alive.current = false; abort.current?.abort(); releaseUrls(); setStudioBusy('canvas', owner.current, false); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed); };
    }, []);
    useEffect(() => { if (!host) { setPicker(null); setLightbox(null); } }, [host]);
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
    const sessions = records.filter(item => item.studioTool === 'map-stitch' && item.mapStitch && recordLabel(item).toLowerCase().includes(query.toLowerCase()));
    const assets = (sourceTab === 'canvas' ? motionCanvasAssets(picker === 'input' ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset)).filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const models = useMemo(() => buildEditImageConfigList(apiConfigs.filter(config => config.enabled !== false)), [apiConfigs, revision]);
    const config = models.find(model => model.id === draft.modelId) || models[0];
    const resolutions = config?.resolutions?.length ? config.resolutions : getResolutionsForModel(config?.id || '');
    const ratios = config?.ratios?.length ? config.ratios : getRatiosForModel(config?.id || '');
    const ratio = ratios.includes(draft.ratio) ? draft.ratio : ratios[0] || '1:1';
    const resolution = resolutions.includes(draft.resolution) ? draft.resolution : resolutions[0] || '1K';
    const selectedKeyId = draft.savedApiKeyId || savedApiKeyIdFromPlatformGroup(draft.group);
    const keyValue = selectedKeyId ? platformGroupForSavedApiKey(selectedKeyId) : draft.group === 'auto' ? PLATFORM_GROUP_AUTO : draft.group;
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
        if (width * height > MAX_MAP_PIXELS) throw new Error('图片超过 1677 万像素，请缩小后重试。');
        if (!alive.current) return;
        const media = await storeMatteMedia(file, file.name, crypto.randomUUID(), width, height);
        if (!alive.current) return;
        setDraft(previous => ({ ...previous, previous: previous.document, document: { media, offsetX: 0, offsetY: 0, marks: [] } })); setPicker(null);
    };
    const upload = (file: File) => void action('正在保存输入原图…', () => importFile(file));
    const pickSource = (asset: MotionAsset) => void action('正在读取素材原图…', async () => { const file = await readMotionAssetFile(asset); if (alive.current) await importFile(file); });
    useEffect(() => {
        const refresh = () => setRevision(value => value + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        return () => { unsubscribe(); };
    }, []);
    const record = (snapshot: MapDraft, operation: string, prompt = '', seam?: number): HistoryItem => {
        const media = snapshot.document!.media;
        return { id: crypto.randomUUID(), type: 'image', status: 'completed', progress: 100, url: media.url, originalUrl: media.url || undefined, thumbnailUrl: media.thumbnailUrl, _assetId: media.assetId,
            _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId,
            width: media.width, height: media.height, prompt: `${operation} · ${snapshot.description || media.name || '游戏地图'}${prompt ? `\n\n${prompt}` : ''}`, modelName: prompt ? config?.modelName || snapshot.modelId : '地图拼接 · 本地',
            studioTool: 'map-stitch', mapStitch: { draft: snapshot, operation, seam }, ...teachingTag(), ...createHistoryTimeFields() };
    };
    const saveResult = async (pending: PendingResult) => {
        let item = pending.item;
        if (pending.output) {
            const { blob, thumbnail, width, height } = pending.output, media = await storeMatteMedia(blob, '拼接地图.png', item.id, width, height, thumbnail);
            const snapshot = { ...item.mapStitch!.draft, document: { ...item.mapStitch!.draft.document!, media } };
            item = { ...item, url: media.url, originalUrl: media.url || undefined, _assetId: media.assetId, thumbnailUrl: media.thumbnailUrl, _ossRemoteUrl: media.assetId ? undefined : media.url,
                _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId, mapStitch: { ...item.mapStitch!, draft: snapshot } };
            if (!alive.current) return;
            setDraft(snapshot); setResult(item); setUnsaved({ item });
        }
        if (!alive.current) return;
        setHistory(items => [item, ...items.filter(old => old.id !== item.id)]); await persistHistoryToStorage([item], { force: true });
        if (alive.current) { setUnsaved(null); setResult(item); releaseUrls(); setNotice('地图、碰撞与设置已保存到画布历史。'); }
    };
    const process = (initial = false) => void action(initial ? '正在生成地图…' : '正在扩展地图…', async () => {
        if (!config) throw new Error('请先配置并启用图像模型。');
        if (initial && !draftRef.current.description.trim()) throw new Error('请先描述想生成的地图。');
        if (selectedKeyId && !savedKeys.some(key => key.id === selectedKeyId)) throw new Error('所选 Key 已不可用，请重新选择。');
        const snapshot = structuredClone({ ...draftRef.current, modelId: config.id, resolution, ratio, savedApiKeyId: selectedKeyId || '' }), controller = new AbortController(); abort.current = controller;
        setProcessing(true); setProgress(0); setDraft(snapshot); let completed = false;
        try {
            const output = await generateMap(snapshot, { ...config, ratios }, runEditImage, controller.signal, value => { if (alive.current && !controller.signal.aborted) setProgress(value); }, initial);
            if (!alive.current || controller.signal.aborted) return;
            const media = { url: ownUrl(output.blob), thumbnailUrl: ownUrl(output.thumbnail), width: output.width, height: output.height, name: '拼接地图.png' };
            const next = { ...output.draft, document: { ...output.draft.document!, media } }, item = record(next, initial ? '生成地图' : `${MAP_DIRECTIONS.find(direction => direction.id === snapshot.direction)!.label}扩展 ${snapshot.band}px`, output.prompt, output.seam);
            setProcessing(false); setBusy('正在保存地图…'); const pending = { item, output }; completed = true; setResult(item); setUnsaved(pending); await saveResult(pending);
        } catch (error) {
            if (controller.signal.aborted) { if (alive.current) setNotice('已停止等待扩展，当前地图和碰撞设置已保留。'); }
            else throw new Error(completed ? `结果已保留，但保存未完成：${errorText(error)}。请重试保存。` : errorText(error));
        } finally { abort.current = null; }
    });
    const restore = (item: HistoryItem) => void action('正在恢复地图记录…', async () => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }; full.prompt = await resolveHistoryItemPrompt(full);
        if (!alive.current || !full.mapStitch) return;
        setDraft(parseMapDraft(JSON.stringify(full.mapStitch.draft))); setResult(full); setUnsaved(null); setPicker(null); setNotice('已恢复地图、碰撞、世界原点和生成设置。');
    });
    const document = unsaved?.output ? unsaved.item.mapStitch?.draft.document : draft.document;
    const entry = document ? mediaEntry(document.media) : null, problem = mapProblem(draft);
    const outputSize = document ? mapExpansion(document.media.width, document.media.height, draft.direction, draft.band) : null;
    const previewPatches = document ? mapPatches(document.media.width, document.media.height, draft.direction, draft.band, draft.split) : [];
    const promptPreview = previewPatches.length ? mapPrompt(draft, mapRequestFrame(previewPatches[0].width, previewPatches[0].height, ratios), { index: 0, count: previewPatches.length }) : mapPrompt(draft);
    const download = () => void action('正在读取地图原图…', async () => {
        if (!document) return; const blob = await matteOriginalBlob(document.media), extension = blob.type.includes('jpeg') ? 'jpg' : blob.type.includes('webp') ? 'webp' : 'png';
        const saved = await downloadBlobToUserFolder(blob, `地图-${document.media.width}x${document.media.height}.${extension}`, 'image'); if (!saved.ok) throw new Error(saved.error || '下载未完成。'); if (alive.current) setNotice(saved.hint);
    });
    const archive = (mode: 'zip' | 'psd') => void action(mode === 'zip' ? '正在导出地图工程…' : '正在导出地图 PSD…', async () => {
        const controller = new AbortController(); abort.current = controller; setProcessing(true); setProgress(0);
        try { const output = await exportMap(structuredClone(draftRef.current), mode, controller.signal); if (!alive.current || controller.signal.aborted) return;
            const saved = await downloadBlobToUserFolder(output.blob, `Atelier-地图.${mode}`, 'image'); if (!saved.ok) throw new Error(saved.error || '导出未完成。'); if (alive.current) setNotice(saved.hint);
        } catch (error) { if (!controller.signal.aborted) throw error; if (alive.current) setNotice('已停止本地导出，地图未改变。'); } finally { abort.current = null; }
    });
    const importProject = (file: File) => void action('正在恢复地图工程…', async () => { const next = await importMapArchive(file, () => alive.current); if (alive.current) { setDraft(next); setNotice('地图与碰撞已恢复，可继续扩展。'); } });
    const setMarks = (marks: MapDocument['marks']) => { if (draft.document) patch({ document: { ...draft.document, marks } }); };
    if (!host) return null;
    return createPortal(<section className={`ed-workspace im-workspace ms-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('地图拼接')}>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={fileInput} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload(file); }} />
        <input hidden type="file" accept=".zip,application/zip" ref={projectInput} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) importProject(file); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('地图拼接')}</h1><p>{tUi('游戏素材')} / {tUi('沿着边缘，拓展你的地图')}</p></div><button disabled={!!busy || !!unsaved} onClick={() => projectInput.current?.click()}><FolderOpen size={14} />{tUi('打开工程')}</button><button disabled={!!busy || !!unsaved} onClick={() => setPicker('results')}><History size={15} />{tUi('地图记录')}</button></header>
        <div className="ed-body"><main className="ed-main"><div className="ed-stage-head"><strong>{tUi('地图与碰撞')}</strong><small>{document ? `${document.media.width} × ${document.media.height} · ${tUi('世界原点')} (${document.offsetX}, ${document.offsetY})` : tUi('等待创建地图')}</small></div>
            {processing ? <div className="ms-stage im-bg-checker ms-progress"><ToolGenerationProgress label={tUi(busy)} progress={progress} /></div> : <MapStitchStage document={document} disabled={!!busy || !!unsaved} onMark={mark => setMarks([...(draft.document?.marks || []), mark])} onUndo={() => setMarks((draft.document?.marks || []).slice(0, -1))} onUpload={() => fileInput.current?.click()} />}
            <div className="im-toolbar"><p className="ms-dimensions">{document ? `${tUi('碰撞笔画')} ${document.marks.length}/128${result?.mapStitch?.seam !== undefined && result.mapStitch.draft.document?.media.url === document.media.url ? ` · ${tUi('边界色差')} ${result.mapStitch.seam.toFixed(1)}` : ''}` : tUi('旧图保留，新区域逐块补全')}</p>{document && <><button disabled={!!busy || !!unsaved} onClick={() => void action('正在保存地图记录…', () => saveResult({ item: record(structuredClone(draftRef.current), '保存地图') }))}>{tUi('保存地图')}</button><button disabled={!!busy || !entry} aria-label={tUi('放大查看地图原图')} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => entry && setLightbox(studioMediaPreview(entry, event.currentTarget, { title: '地图拼接' }))}><Maximize2 size={14} />{tUi('原图')}</button><button disabled={!!busy} onClick={download}><Download size={14} />{tUi('下载地图')}</button><button disabled={!!busy || !!unsaved} onClick={() => archive('zip')}>ZIP</button><button disabled={!!busy || !!unsaved} onClick={() => archive('psd')}>PSD</button><button disabled={!!busy || !!unsaved || !onSendToCanvas} onClick={() => void action('正在发送地图到画布…', async () => { if (!onSendToCanvas) return; const sent = await onSendToCanvas([record(structuredClone(draftRef.current), '地图拼接')]); if (sent === false) throw new Error('发送未完成，请重试。'); if (alive.current) setNotice('地图已发送到画布。'); })}><ArrowUpRight size={14} />{tUi('发送到画布')}</button></>}</div>
            <p className="ed-stage-note">{tUi('预览使用缩略图；原图查看、扩展与导出再读取原图。边界色差仅是相邻像素差异，不代表地形连通或美术质量。')}</p>
        </main><aside className="ed-sidebar"><div className="ed-settings">
            <section><div className="ed-section-heading"><strong>{tUi('起始地图')}</strong><button className="ed-icon" disabled={!!busy || !!unsaved || !draft.previous} aria-label={tUi('回退上一步地图')} onClick={() => patch({ document: draft.previous, previous: undefined })}><RotateCcw size={14} /></button></div><div className="ms-source-actions"><button disabled={!!busy || !!unsaved} aria-label={tUi('导入地图')} onClick={() => fileInput.current?.click()}><Upload size={13} />{tUi('导入地图')}</button><button disabled={!!busy || !!unsaved} onClick={() => { setSourceTab('history'); setPicker('input'); }}>{tUi('从素材选')}</button></div><small className="im-input-name">{document?.media.name || 'PNG / JPG / WebP'}</small></section>
            <section><strong>{tUi('地图视角')}</strong><div className="im-modes">{MAP_VIEWS.map(view => <button key={view.id} disabled={!!busy} aria-pressed={draft.view === view.id} onClick={() => patch({ view: view.id })}>{tUi(view.label)}</button>)}</div><div className="im-modes">{SCENE_STYLES.map(style => <button key={style.id} disabled={!!busy} aria-pressed={draft.style === style.id} onClick={() => patch({ style: style.id })}>{tUi(style.label)}</button>)}</div></section>
            <section><strong>{tUi('地图描述')}</strong><textarea className="ed-textarea ms-description" aria-label={tUi('地图描述')} value={draft.description} disabled={!!busy} rows={4} maxLength={4000} placeholder={tUi('例如：林间村庄的小路向河岸延伸，沿岸有草地、木桥和零散树木。')} onChange={event => patch({ description: event.target.value })} />{document && <button className="ms-new-map" disabled={!!busy || !!unsaved || !config || !draft.description.trim()} onClick={() => process(true)}>{tUi('按描述生成新地图')}</button>}</section>
            <section><strong>{tUi('扩展方向')}</strong><div className="ms-directions">{MAP_DIRECTIONS.map(direction => <button key={direction.id} disabled={!!busy} aria-pressed={draft.direction === direction.id} onClick={() => patch({ direction: direction.id })}>{tUi(direction.label)}</button>)}</div><label className="ed-field">{tUi('边带宽度 · px')}<input aria-label={tUi('边带宽度')} type="number" min={16} max={2048} disabled={!!busy} value={draft.band} onChange={event => patch({ band: Math.max(16, Math.min(2048, Math.round(Number(event.target.value) || 16))) })} /></label><div className="ed-field"><span>{tUi('扩展分块')}</span><NodeParamDropdown scopeId="map-stitch" dropdownType="split" ariaLabel={tUi('扩展分块')} value={String(draft.split)} options={[1, 4, 8, 12].map(value => ({ value: String(value), label: `${value} ${tUi('块')}` }))} onSelect={value => patch({ split: Number(value) })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} className="ms-split-picker" menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div><p className="ed-hint">{draft.split} {tUi('块对应逐块图像调用；全部成功后更新地图。扩展比例按参考边带适配模型。')}</p></section>
            <section><div className="ed-section-heading"><strong>{tUi('碰撞编辑')}</strong><button className="ed-icon" disabled={!!busy || !!unsaved || !document?.marks.length} aria-label={tUi('撤销碰撞笔画')} onClick={() => setMarks((draft.document?.marks || []).slice(0, -1))}><Undo2 size={14} /></button></div><p className="ed-hint">{tUi('用矩形或画笔标记不可通行区域；擦除模式恢复通行。生成自动存入记录，手工碰撞修改可点击保存地图。')}</p><button disabled={!!busy || !!unsaved || !document?.marks.length} onClick={() => setMarks([])}>{tUi('清空碰撞')}</button></section>
            <details className="ed-prompt"><summary>{tUi('查看生成提示词')}</summary><pre>{promptPreview}</pre><button disabled={!!busy} onClick={() => void action('正在复制提示词…', async () => { await navigator.clipboard.writeText(promptPreview); if (alive.current) setNotice('提示词已复制。'); })}><Copy size={13} />{tUi('复制')}</button></details>
        </div><footer className="ed-generate-panel">
            <div className="ed-model-row">{config ? <ChatModelDropdown scopeId="map-stitch" value={config.id} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={modelId => patch({ modelId })} dropdownType="map-stitch-model" className="ed-model-picker" logoKind="image" showChannelBar channelKind="gen" menuPlacement="above" disabled={!!busy} /> : <p className="ed-hint">{tUi('请先配置图像模型。')}</p>}{config && <PlatformGroupPicker modelId={config.id} modelConfigId={config.id} modelName={config.modelName} uiResolution={resolution} platformGroup={keyValue} onGroupChange={value => { const savedApiKeyId = savedApiKeyIdFromPlatformGroup(value); patch(savedApiKeyId ? { savedApiKeyId } : { savedApiKeyId: '', group: value }); }} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" persistModelSettings={false} className="ed-key-picker" disabled={!!busy} />}</div>
            <StudioGenerationParameters scopeId="map-stitch" draft={{ kind: 'image', ratio, resolution, count: 1, duration: '' }} model={busy ? undefined : config} options={{ ratios, resolutions: resolutions.length ? resolutions : ['1K'], durations: [] }} counts={[1]} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onChange={value => { patch({ ratio: value.ratio || draft.ratio, resolution: value.resolution || draft.resolution }); }} isDark={isDark} />

            <button className="ed-primary" disabled={!!busy || !!unsaved || !config || (document ? !!problem : !draft.description.trim())} onClick={() => process(!draft.document)}><MapIcon size={16} />{document ? `${tUi(MAP_DIRECTIONS.find(direction => direction.id === draft.direction)!.label)}${tUi('扩展')} · ${draft.split} ${tUi('块')}` : tUi('生成地图')}</button>{processing && <button className="im-stop" onClick={() => abort.current?.abort()}><Square size={12} />{tUi('停止')}</button>}{unsaved && <button className="im-stop" disabled={!!busy} onClick={() => void action('正在重试保存…', () => saveResult(unsaved))}>{tUi('重试保存地图')}</button>}<p className="ed-hint">{document ? problem || `${tUi('扩展后')} ${outputSize!.width} × ${outputSize!.height}` : tUi('生成首张地图，或导入已有图片。')}</p>{busy && !processing && <p className="ed-notice" role="status">{tUi(busy)}</p>}{notice && <p className="ed-notice" role="status">{tUi(notice)}</p>}
        </footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={event => { if (event.target === event.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '地图拼接记录' : '选择地图素材')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'input' && <div className="ed-segment">{(['history', 'canvas'] as const).map(tab => <button key={tab} aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>{tUi(tab === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索地图记录或素材')} placeholder={tUi('搜索地图描述')} value={query} onChange={event => { setQuery(event.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker && (picker === 'results' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={!!busy} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{recordLabel(item)}</span></button>) : assets.slice(0, limit).map(asset => <button key={asset.id} disabled={!!busy} onClick={() => pickSource(asset)}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <StudioGenerationMedia thumbnailOnly entry={{ id: asset.id, createdAt: 0, content: asset.node?.content || '', originalUrl: asset.node?.content || '', assetId: asset.assetId, thumbnailUrl: asset.node?.thumbnailUrl || '', generatedImages: [], mediaType: 'image' }} />}<span>{asset.name}</span></button>))}</div>{loading ? <p className="ed-hint">{tUi('正在读取历史…')}</p> : !(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}{(picker === 'results' ? sessions.length : assets.length) > limit && <button onClick={() => setLimit(value => value + 48)}>{tUi('显示更多')}</button>}</dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, window.document.body)}
    </section>, host);
}
