import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Check, Download, History, ImagePlus, Maximize2, Shuffle, Square, Upload, X } from 'lucide-react';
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
import { parseStarterDraft, parseStarterRecipe, randomStarterDescription, starterProblem, starterPrompt, starterVariantItem, type StarterDraft, type StarterMatte, type StarterStats, type StarterVariant } from './starterCharacter';
import { generateStarter, starterWorker, type StarterGeneration } from './starterCharacterRuntime';
import type { StarterOutput } from './starterCharacter.worker';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './starterCharacter.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_starter_character_v1');
const loadDraft = () => { try { return parseStarterDraft(localStorage.getItem(draftKey())); } catch { return parseStarterDraft(null); } };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const label = (item: HistoryItem) => item.prompt?.split('\n')[0] || '基础像素角色';
const mediaEntry = (media: MatteMedia) => ({ id: media.assetId || '', createdAt: 0, content: media.url, originalUrl: media.url, assetId: media.assetId, thumbnailUrl: media.thumbnailUrl || '', generatedImages: [], mediaType: 'image' as const });
type Pending = { id: string; batchId: string; draw: number; draft: StarterDraft; prompt: string; modelName: string; generation?: StarterGeneration; original?: MatteMedia; output?: StarterOutput; rawSaved?: boolean };

export default function StarterCharacterWorkspace({ host, apiConfigs, runEditImage, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); useOpenRouterSendPlatform(); const { isDark } = useStudioContentTheme(), savedKeys = useSavedApiKeys().filter(key => !isPlatformSyncedSavedApiKey(key));
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [result, setResult] = useState<HistoryItem | null>(null), [pending, setPending] = useState<Pending | null>(null), [selected, setSelected] = useState<number[]>([64]), [epoch, setEpoch] = useState(0);
    const [busy, setBusy] = useState(''), [processing, setProcessing] = useState(false), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [revision, setRevision] = useState(0), [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [picker, setPicker] = useState<'input' | 'results' | null>(null), [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history'), [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [loading, setLoading] = useState(false), [limit, setLimit] = useState(48);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const input = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null), abort = useRef<AbortController | null>(null), alive = useRef(true), lock = useRef(false), unsaved = useRef(false), owner = useRef(`starter-character-${crypto.randomUUID()}`);
    const recipe = result?.starterCharacter, variants = recipe?.variants || [], selection = variants.filter(variant => selected.includes(variant.size)), disabled = !!busy || !!pending;
    const changed = !!recipe && JSON.stringify(recipe.draft.matte) !== JSON.stringify(draft.matte);
    const update = (patch: Partial<StarterDraft>) => { if (!lock.current && !unsaved.current) setDraft(previous => ({ ...previous, ...patch })); };
    const matte = (patch: Partial<StarterMatte>) => update({ matte: { ...draft.matte, ...patch } });
    useEffect(() => { try { localStorage.setItem(draftKey(), JSON.stringify(draft)); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current || unsaved.current) throw new Error('像素角色正在生成或尚未保存，请完成后再切换存储位置。'); localStorage.setItem(draftKey(), JSON.stringify(draftRef.current)); }), []);
    useEffect(() => {
        alive.current = true;
        const reset = () => { setDraft(loadDraft()); setResult(null); setPending(null); setSelected([64]); setOlder([]); setPicker(null); setLightbox(null); unsaved.current = false; setEpoch(value => value + 1); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
        const refresh = () => setRevision(value => value + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        return () => { alive.current = false; abort.current?.abort(); setStudioBusy('canvas', owner.current, false); unsubscribe(); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, reset); };
    }, []);
    useEffect(() => {
        const id = draft.resultId; if (!id || result?.id === id) return; let current = true;
        void lookupHistoryItemByIdFromAuthority(id).then(item => { const parsed = parseStarterRecipe(item?.starterCharacter); if (current && item && parsed) { setResult({ ...item, starterCharacter: parsed }); setSelected([64]); } }).catch(() => { if (current) setNotice('暂时无法读取上次成果，可从生成记录重试。'); });
        return () => { current = false; };
    }, [draft.resultId, epoch]);
    useEffect(() => { if (!host) { setPicker(null); setLightbox(null); setActiveDropdown(null); } }, [host]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => {
        if (!picker) return; let current = true; setLoading(true); setQuery(''); setLimit(48);
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (current) setOlder(page.items); }).catch(error => { if (current) setNotice(errorText(error)); }).finally(() => { if (current) setLoading(false); }); return () => { current = false; };
    }, [picker]);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()])).filter(item => item.type === 'image' && item.status === 'completed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history]);
    const sessions = records.filter(item => item.studioTool === 'starter-character' && item.starterCharacter && label(item).toLowerCase().includes(query.toLowerCase()));
    const batch = recipe ? records.filter(item => item.starterCharacter?.batchId === recipe.batchId).filter((item, i, all) => all.findIndex(other => other.starterCharacter!.draw === item.starterCharacter!.draw) === i).sort((a, b) => a.starterCharacter!.draw - b.starterCharacter!.draw) : [];
    const assets = (sourceTab === 'canvas' ? motionCanvasAssets(picker === 'input' ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset)).filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const models = useMemo(() => buildEditImageConfigList(apiConfigs.filter(config => config.enabled !== false)), [apiConfigs, revision]), config = models.find(model => model.id === draft.modelId) || models[0];
    const resolutions = config?.resolutions?.length ? config.resolutions : getResolutionsForModel(config?.id || ''), ratios = config?.ratios?.length ? config.ratios : getRatiosForModel(config?.id || '');
    const resolution = resolutions.includes(draft.resolution) ? draft.resolution : resolutions[0] || '1K', selectedKeyId = draft.savedApiKeyId || savedApiKeyIdFromPlatformGroup(draft.group), keyValue = selectedKeyId ? platformGroupForSavedApiKey(selectedKeyId) : draft.group || PLATFORM_GROUP_AUTO;
    const problem = starterProblem(draft) || (config && ratios.length && !ratios.includes('1:1') ? '当前模型不支持 1:1，请切换图像模型。' : '');
    const action = async (message: string, task: (signal: AbortSignal) => Promise<void>, progressBar = false) => {
        if (lock.current) return; if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return; }
        const controller = new AbortController(); abort.current = controller; lock.current = true; setBusy(message); setProcessing(progressBar); setProgress(0); setActiveDropdown(null); setNotice(''); setStudioBusy('canvas', owner.current, true);
        try { await task(controller.signal); } catch (error) { if (alive.current) setNotice(controller.signal.aborted ? '已停止本批次，已完成的角色和原图仍保留在历史中。' : errorText(error)); }
        finally { lock.current = false; abort.current = null; setStudioBusy('canvas', owner.current, false); if (alive.current) { setBusy(''); setProcessing(false); } }
    };
    const importFile = async (file: File, signal: AbortSignal) => {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('请选择 PNG、JPG 或 WebP 角色图。');
        if (!file.size || file.size > 36 * 1024 * 1024) throw new Error('角色图需大于 0 且不超过 36 MB。');
        const bitmap = await createImageBitmap(file), { width, height } = bitmap; bitmap.close(); if (width * height > 16777216) throw new Error('角色图超过 1677 万像素，请缩小后重试。'); signal.throwIfAborted();
        const reference = await storeMatteMedia(file, file.name, crypto.randomUUID(), width, height); signal.throwIfAborted(); if (alive.current) { setDraft(previous => ({ ...previous, reference })); setPicker(null); }
    };
    const upload = (file: File) => void action('正在保存角色参考…', signal => importFile(file, signal));
    const pickSource = (asset: MotionAsset) => void action('正在读取素材原图…', async signal => { const file = await readMotionAssetFile(asset); signal.throwIfAborted(); await importFile(file, signal); });
    const commit = async (value: Pending, variants: StarterVariant[], stats?: StarterStats) => {
        const media = variants.find(variant => variant.size === 64)?.media || variants[0]?.media || value.original!, snapshot = { ...value.draft, resultId: value.id };
        const item: HistoryItem = { id: value.id, type: 'image', status: 'completed', progress: 100, url: media.url, originalUrl: media.url || undefined, thumbnailUrl: media.thumbnailUrl, _assetId: media.assetId,
            _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId, width: media.width, height: media.height,
            modelName: value.modelName, prompt: `${snapshot.description.trim() || snapshot.reference?.name || '参考角色'} · 第 ${value.draw} 次`, studioTool: 'starter-character', starterCharacter: { draft: snapshot, original: value.original!, variants, stats, prompt: value.prompt, batchId: value.batchId, draw: value.draw }, ...teachingTag(), ...createHistoryTimeFields() };
        await persistHistoryToStorage([item], { force: true }); if (!alive.current) return;
        setHistory(items => [item, ...items.filter(old => old.id !== item.id)]); setResult(item); setDraft(previous => ({ ...previous, resultId: value.id })); setSelected([64]);
    };
    const complete = async (value: Pending, signal: AbortSignal, report: (value: number) => void = setProgress) => {
        if (!value.original) { const generated = value.generation!, extension = generated.blob.type.includes('jpeg') ? 'jpg' : generated.blob.type.includes('webp') ? 'webp' : 'png'; value.original = await storeMatteMedia(generated.blob, `角色生成原图.${extension}`, `${value.id}-original`, generated.width, generated.height); } signal.throwIfAborted();
        if (!value.rawSaved) { await commit(value, []); value.rawSaved = true; } signal.throwIfAborted();
        if (!value.output) { const source = value.generation?.blob || await matteOriginalBlob(value.original); signal.throwIfAborted(); value.output = await starterWorker({ source, options: value.draft.matte }, signal, n => { if (alive.current) report(60 + n * .3); }); }
        const output = value.output!, next: StarterVariant[] = []; if (alive.current) setBusy('正在保存六档角色…');
        for (const [i, variant] of output.variants.entries()) { signal.throwIfAborted(); const media = await storeMatteMedia(variant.blob, `角色-${variant.width}x${variant.height}.png`, `${value.id}-${variant.size}`, variant.width, variant.height, variant.blob); next.push({ size: variant.size, media }); if (alive.current) report(90 + (i + 1) / 6 * 9); }
        signal.throwIfAborted(); await commit(value, next, output.stats);
        if (alive.current) { setPending(null); unsaved.current = false; setNotice('六档像素角色与生成原图已保存到画布历史。'); }
    };
    const generate = () => void action('正在生成像素角色…', async signal => {
        if (!config) throw new Error('请先配置并启用图像模型。'); if (problem) throw new Error(problem);
        if (selectedKeyId && !savedKeys.some(key => key.id === selectedKeyId)) throw new Error('所选 Key 已不可用，请重新选择。');
        const snapshot = structuredClone({ ...draftRef.current, modelId: config.id, group: draftRef.current.group || PLATFORM_GROUP_AUTO, savedApiKeyId: selectedKeyId || '', resolution }), batchId = crypto.randomUUID();
        for (let draw = 1; draw <= snapshot.draws; draw++) {
            signal.throwIfAborted(); const settings = { ...snapshot, description: snapshot.randomEach ? randomStarterDescription() : snapshot.description }, report = (value: number) => { if (alive.current) setProgress(((draw - 1) + value / 100) / snapshot.draws * 100); };
            setBusy(`正在生成角色 ${draw} / ${snapshot.draws}…`); report(0);
            try {
                const generation = await generateStarter(settings, config, runEditImage, signal, n => report(Math.min(100, Math.max(0, n)) * .6)); signal.throwIfAborted();
                const value = { id: crypto.randomUUID(), batchId, draw, draft: settings, generation, prompt: generation.prompt, modelName: config.modelName }; if (!alive.current) return;
                setPending(value); unsaved.current = true; await complete(value, signal, report);
            } catch (error) { if (signal.aborted) throw error; throw new Error(`第 ${draw} 次未完成：${errorText(error)}。本批次已停止，已完成的成果已保留，不会自动重发。`); }
        }
    }, true);
    const repair = () => void action('正在从原图修复去背…', async signal => {
        if (!recipe || !result) return; const value: Pending = { id: crypto.randomUUID(), batchId: recipe.batchId, draw: recipe.draw, draft: structuredClone({ ...recipe.draft, matte: draftRef.current.matte }), original: recipe.original, prompt: recipe.prompt, modelName: result.modelName || recipe.draft.modelId };
        setPending(value); unsaved.current = true; await complete(value, signal);
    }, true);
    const restore = (item: HistoryItem, settings = true) => void action('正在恢复像素角色记录…', async signal => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }, parsed = parseStarterRecipe(full.starterCharacter); if (!parsed) throw new Error('这条记录缺少完整角色信息，请选择其他记录。'); signal.throwIfAborted();
        if (alive.current) { setResult({ ...full, starterCharacter: parsed }); setDraft(previous => settings ? { ...parsed.draft, resultId: item.id } : { ...previous, resultId: item.id }); setSelected([64]); setPicker(null); }
    });
    const download = (kind: 'selected' | 'all' | 'batch' | 'original') => void action('正在读取并导出角色…', async signal => {
        if (!result || !recipe) return; let blob: Blob, name: string;
        const chosen = kind === 'all' ? variants : selection;
        if (kind === 'original') { blob = await matteOriginalBlob(recipe.original); name = `角色生成原图.${blob.type.includes('jpeg') ? 'jpg' : blob.type.includes('webp') ? 'webp' : 'png'}`; }
        else if (kind === 'selected' && chosen.length === 1) { blob = await matteOriginalBlob(chosen[0].media); name = `角色-${chosen[0].media.width}x${chosen[0].media.height}.png`; }
        else {
            if (kind !== 'batch' && !chosen.length) throw new Error('请先选择要下载的尺寸。'); const files = [], draws = [];
            for (const item of kind === 'batch' ? batch : [result]) {
                const current = item.starterCharacter!, prefix = kind === 'batch' ? `draw-${String(current.draw).padStart(2, '0')}/` : '', sizes = kind === 'selected' ? chosen : current.variants;
                for (const variant of sizes) { signal.throwIfAborted(); files.push({ name: `${prefix}characters/long-${variant.size}_${variant.media.width}x${variant.media.height}.png`, blob: await matteOriginalBlob(variant.media) }); }
                if (kind !== 'selected') { const original = await matteOriginalBlob(current.original); files.push({ name: `${prefix}original.${original.type.includes('jpeg') ? 'jpg' : original.type.includes('webp') ? 'webp' : 'png'}`, blob: original }); }
                draws.push({ description: current.draft.description, matte: current.draft.matte, prompt: current.prompt, draw: current.draw, stats: current.stats, characters: sizes.map(variant => ({ size: variant.size, width: variant.media.width, height: variant.media.height, file: `${prefix}characters/long-${variant.size}_${variant.media.width}x${variant.media.height}.png` })) });
            }
            const manifest = { format: 'atelier-starter-character', version: 1, draws };
            blob = (await starterWorker<{ blob: Blob }>({ files, manifest }, signal)).blob; name = 'Atelier-像素角色.zip';
        }
        signal.throwIfAborted(); const saved = await downloadBlobToUserFolder(blob, name, 'image'); if (!saved.ok) throw new Error(saved.error || '导出未完成。'); if (alive.current) setNotice(saved.hint);
    }, true);
    if (!host) return null;
    return createPortal(<section className={`ed-workspace im-workspace sc-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('基础像素角色')} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !disabled && !problem && config && !picker && !lightbox) { event.preventDefault(); generate(); } }}>
        <input hidden ref={input} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) upload(file); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('基础像素角色')}</h1><p>{tUi('游戏 / 从一个想法，到六档像素角色')}</p></div><button disabled={disabled} onClick={() => setPicker('results')}><History size={15} />{tUi('生成记录')}</button></header>
        <div className="ed-body"><main className="ed-main"><div className="ed-stage-head"><strong>{tUi('六档角色尺寸')}</strong>{batch.length > 1 && <NodeParamDropdown scopeId="starter-character" dropdownType="batch" ariaLabel={tUi('切换本批角色')} value={result?.id || ''} options={batch.map(item => ({ value: item.id, label: tUi('第 {0} 次', item.starterCharacter!.draw) }))} onSelect={value => { const item = batch.find(item => item.id === value); if (item) restore(item, false); }} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={disabled} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} />}<small>{tUi('按长边缩放 · 保留实际宽高')}</small></div>
            <div className="sc-stage">{processing ? <ToolGenerationProgress label={tUi(busy)} progress={progress} /> : variants.length ? <div className="sc-sizes">{variants.map(variant => <button key={variant.size} className="sc-size" aria-label={tUi('选择长边 {0} 像素角色', variant.size)} aria-pressed={selected.includes(variant.size)} onClick={() => setSelected(values => values.includes(variant.size) ? values.filter(size => size !== variant.size) : [...values, variant.size])}><div className="sc-size-image im-bg-checker"><StudioGenerationMedia thumbnailOnly entry={mediaEntry(variant.media)} /></div><span><strong>{variant.size}<small>px</small></strong><small>{variant.media.width} × {variant.media.height}</small>{selected.includes(variant.size) && <Check size={13} />}</span></button>)}</div> : recipe ? <div className="sc-original"><StudioGenerationMedia thumbnailOnly entry={mediaEntry(recipe.original)} /><p className="ed-hint">{tUi('原图已保存，可以从原图修复并生成六档角色。')}</p></div> : <div className="im-empty"><ImagePlus size={42} strokeWidth={1} /><strong>{tUi('不必先会画像素画')}</strong><p>{tUi('描述角色，或提供一张参考图。')}</p><small>16 / 24 / 32 / 48 / 64 / 96 px</small></div>}</div>
            {recipe && <><div className="sc-actions"><div className="sc-selection"><span>{tUi('已选 {0} 档', selection.length)}</span><button disabled={!!busy || !variants.length} onClick={() => setSelected(variants.map(variant => variant.size))}>{tUi('全选')}</button><button disabled={!!busy} onClick={() => setSelected([])}>{tUi('清空选择')}</button><button disabled={!!busy} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => setLightbox(studioMediaPreview(mediaEntry(selection[0]?.media || recipe.original), event.currentTarget, { title: selection.length ? '像素角色原图' : '角色生成原图' }))}><Maximize2 size={13} />{tUi('查看原图')}</button></div>
                <div className="sc-export"><button disabled={disabled || !selection.length || changed} onClick={() => download('selected')}><Download size={13} />{tUi('下载所选')}</button><button disabled={disabled || !variants.length || changed} onClick={() => download('all')}>{tUi('完整 ZIP')}</button>{batch.length > 1 && <button disabled={disabled || changed} onClick={() => download('batch')}>{tUi('本批次 ZIP')}</button>}<button disabled={!!busy} onClick={() => download('original')}>{tUi('下载生成原图')}</button><button disabled={disabled || !selection.length || changed || !onSendToCanvas} onClick={() => void action('正在发送像素角色到画布…', async () => { if (await onSendToCanvas?.(selection.map(variant => starterVariantItem(result!, variant))) === false) throw new Error('发送未完成，请重试。'); if (alive.current) setNotice('所选像素角色已发送到画布，可在动作工具中选作参考。'); })}><ArrowUpRight size={13} />{tUi('发送到画布')}</button></div>
                </div><p className="ed-stage-note">{tUi(changed ? '去背设置有改动，修复后再导出。' : '预览使用缩略图；放大、修复和下载读取原图。')}{recipe.stats && ` ${tUi('裁切范围')} ${recipe.stats.bounds.width} × ${recipe.stats.bounds.height}`}</p></>}
        </main><aside className="ed-sidebar"><div className="ed-settings">
            <section><div className="ed-row"><strong>{tUi('角色参考')}</strong>{draft.reference && <button className="ed-icon" disabled={disabled} aria-label={tUi('移除角色参考')} onClick={() => update({ reference: undefined })}><X size={13} /></button>}</div><button className="ed-upload" disabled={disabled} onClick={() => input.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!disabled && e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]); }}>{draft.reference ? <StudioGenerationMedia thumbnailOnly entry={mediaEntry(draft.reference)} /> : <><Upload size={23} />{tUi('可选：上传或拖入角色图')}</>}</button><div className="ed-input-actions"><button disabled={disabled} onClick={() => { setSourceTab('history'); setPicker('input'); }}>{tUi('从素材选')}</button></div><p className="ed-hint">{tUi('立绘或普通插画也可以，无需先准备像素图。')}</p></section>
            <section><div className="ed-row"><strong>{tUi('角色描述')}</strong><button disabled={disabled} className="sc-random" onClick={() => update({ description: randomStarterDescription() })}><Shuffle size={12} />{tUi('随机灵感')}</button></div><textarea className="ed-textarea" rows={5} maxLength={2000} aria-label={tUi('角色描述')} disabled={disabled} value={draft.description} placeholder={tUi('例如：背着邮包的森林信使，松绿斗篷、橙色围巾、小皮靴。')} onChange={e => update({ description: e.target.value })} /><label className="ed-check"><input type="checkbox" disabled={disabled} checked={draft.randomEach} onChange={e => update({ randomEach: e.target.checked })} />{tUi('每次抽卡使用随机设定')}</label><p className="ed-hint">{tUi(draft.randomEach ? '随机设定替代当前描述，每次的实际设定会保存到历史；有参考图时仍优先保留身份。' : '描述和参考图至少提供一项，也可以搭配使用。')}</p></section>
            <section><strong>{tUi('底色与去背')}</strong><label className="ed-field">{tUi('生成底色')}<input type="color" aria-label={tUi('生成底色')} disabled={disabled} value={draft.matte.color} onChange={e => matte({ color: e.target.value })} /></label><div className="ed-targets">{[{ color: '#00ff00', label: '绿色' }, { color: '#ffffff', label: '白色' }, { color: '#0000ff', label: '蓝色' }, { color: '#800080', label: '紫色' }].map(value => <button key={value.color} disabled={disabled} aria-pressed={draft.matte.color === value.color} onClick={() => matte({ color: value.color })}>{tUi(value.label)}</button>)}</div><label className="im-slider"><span>{tUi('去背容差')}<output>{draft.matte.tolerance}</output></span><input aria-label={tUi('去背容差')} type="range" min={0} max={120} disabled={disabled} value={draft.matte.tolerance} onChange={e => matte({ tolerance: Number(e.target.value) })} /></label><label className="ed-check"><input type="checkbox" disabled={disabled} checked={draft.matte.holes} onChange={e => matte({ holes: e.target.checked })} />{tUi('清理封闭的纯底色区域')}</label><p className="ed-hint">{tUi('优先清除外部连通背景，保留接近底色的内部细节。若同色饰品被挖空，可关闭封闭区域清理。')}</p>{recipe && <button className="ed-preview-button" disabled={disabled} onClick={repair}>{tUi('从原图修复去背 · 本地')}</button>}</section>
            <details className="ed-prompt"><summary>{tUi('查看生成提示词')}</summary><pre>{starterPrompt(draft)}</pre></details>
        </div><footer className="ed-generate-panel"><div className="ed-model-row">{config ? <ChatModelDropdown scopeId="starter-character" value={config.id} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={modelId => update({ modelId })} dropdownType="starter-character-model" className="ed-model-picker" logoKind="image" showChannelBar channelKind="gen" menuPlacement="above" disabled={disabled} /> : <p className="ed-hint">{tUi('请先配置图像模型。')}</p>}{config && <PlatformGroupPicker modelId={config.id} modelConfigId={config.id} modelName={config.modelName} uiResolution={resolution} platformGroup={keyValue} onGroupChange={value => { const savedApiKeyId = savedApiKeyIdFromPlatformGroup(value); update(savedApiKeyId ? { savedApiKeyId } : { savedApiKeyId: '', group: value }); }} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" persistModelSettings={false} className="ed-key-picker" disabled={disabled} />}</div>
            <StudioGenerationParameters scopeId="starter-character" draft={{ kind: 'image', ratio: '1:1', resolution, count: draft.draws, duration: '' }} model={disabled ? undefined : config} options={{ ratios: ['1:1'], resolutions: resolutions.length ? resolutions : ['1K'], durations: [] }} counts={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onChange={value => update({ resolution: value.resolution || draft.resolution, draws: value.count ?? draft.draws })} isDark={isDark} />
            <button className="ed-primary" disabled={disabled || !config || !!problem} onClick={generate}><ImagePlus size={15} />{tUi(draft.draws > 1 ? '生成 {0} 次角色' : '生成像素角色', draft.draws)}</button>{processing && <button className="im-stop" onClick={() => abort.current?.abort()}><Square size={12} />{tUi('停止')}</button>}{pending && <button className="im-stop" disabled={!!busy} onClick={() => void action('正在重试本地处理与保存…', signal => complete(pending, signal), true)}>{tUi('重试处理与保存 · 不重新生图')}</button>}<p className="ed-hint">{tUi(problem || '每次调用模型生成一个角色，自动整理六档尺寸。Ctrl / ⌘ + Enter 生成。')}</p>{busy && !processing && <p role="status" className="ed-notice">{tUi(busy)}</p>}{notice && <p role="status" className="ed-notice">{tUi(notice)}</p>}
        </footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={e => { if (e.target === e.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '基础像素角色记录' : '选择角色参考')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'input' && <div className="ed-segment">{(['history', 'canvas'] as const).map(tab => <button key={tab} aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>{tUi(tab === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索角色记录或素材')} placeholder={tUi('搜索角色描述或素材名称')} value={query} onChange={e => { setQuery(e.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker === 'results' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={disabled} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{label(item)}</span></button>) : assets.slice(0, limit).map(asset => <button key={asset.id} disabled={disabled} onClick={() => pickSource(asset)}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <StudioGenerationMedia thumbnailOnly entry={{ id: asset.id, createdAt: 0, content: asset.node?.content || '', originalUrl: asset.node?.content || '', assetId: asset.assetId, thumbnailUrl: asset.node?.thumbnailUrl || '', generatedImages: [], mediaType: 'image' }} />}<span>{asset.name}</span></button>)}</div>{loading ? <p className="ed-hint">{tUi('正在读取历史…')}</p> : !(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}{(picker === 'results' ? sessions.length : assets.length) > limit && <button onClick={() => setLimit(n => n + 48)}>{tUi('显示更多')}</button>}</dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
