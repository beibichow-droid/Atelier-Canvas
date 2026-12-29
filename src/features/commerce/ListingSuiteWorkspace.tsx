import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Download, FolderOpen, History, ImagePlus, Images, Loader2, Plus, Shirt, ShoppingBag, Sparkles, Upload, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import type { InteriorMedia } from '../interiorDesign/interiorDesign';
import { apiConfigManager } from '../../config';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { StudioGenerationMedia, studioHistoryImageEntry, studioMediaPreview } from '../../app/studioShell/StudioGenerationMedia';
import { studioGenerationOptions } from '../../app/studioShell/studioGeneration';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { openStudioToolboxImage } from '../../app/studioShell/studioToolboxSession';
import { LightboxHost, preloadLightbox } from '../../app/LightboxHost';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { withToolVisionChatModels } from '../../utils/toolVisionModels';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { hasLiveGenerationPoll } from '../../hooks/useGeneration/generationTaskLifecycle';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { teachingDraftKey } from '../../utils/teachingMode';
import { addDeletedHistoryIds, filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode, isGlobalOssUploadEnabled } from '../../utils/globalOssMaterial';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { createHistoryTimeFields } from '../../utils/historySort';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { importInteriorImage, interiorMediaUrl } from '../interiorDesign/interiorDesignRuntime';
import { APLUS_RATIOS, LANGUAGES, MARKETS, isCommerceModel } from './commerce';
import { LISTING_GROUP_LIMIT, LISTING_LIMIT, LISTING_PLATFORMS, LISTING_SIZES, LISTING_STYLES, listingBatchItems, listingFolderFiles, listingGroup, listingPlatformDefaults, listingProblem, listingPrompt, listingSceneCount, listingScenes, listingSlots, listingToolLabel, parseListingDraft, type ListingDraft, type ListingGroup, type ListingSettings, type ListingToolId } from './listingSuite';
import { createListingRows, downloadListingRows, listingCanContinue, runListingRows, writeListingSelling } from './listingSuiteRuntime';
import '../interiorDesign/interiorDesign.css';
import './commerce.css';
import './listingSuite.css';

type Props = {
    tool: ListingToolId; host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner;
    history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>; getCanvasNodes: () => CanvasNode[];
    onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
};
const configWithUrl = (config: ApiConfig) => ({ ...config, url: apiConfigManager.getResolvedModelBaseUrl(config.id) || config.url });
const fullRows = (items: HistoryItem[]) => Promise.all(items.map(async item => ({ ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) })));
const slotKey = (item: HistoryItem) => {
    const { batchId, group, slot } = item.listingSuite!;
    return `${batchId}/${group.id}/${slot.key}`;
};

function ProductThumb({ media }: { media: InteriorMedia }) {
    const [url, setUrl] = useState('');
    useEffect(() => {
        let active = true;
        setUrl('');
        void interiorMediaUrl(media).then(value => { if (active) setUrl(value); }).catch(() => {});
        return () => { active = false; };
    }, [media]);
    return url ? <img src={url} alt={media.name} loading="lazy" /> : <span>{tUi('图片')}</span>;
}

export default function ListingSuiteWorkspace({ tool, host, apiConfigs, runEditImage, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: Props) {
    useUiLanguage(); useOpenRouterSendPlatform();
    const { isDark } = useStudioContentTheme(), batch = tool === 'batch-suite';
    const title = listingToolLabel(tool), Icon = batch ? Images : tool === 'fashion-suite' ? Shirt : ShoppingBag;
    const draftKey = () => teachingDraftKey(`qiaodoumayi_commerce_${tool}_v1`);
    const loadDraft = () => {
        try { return parseListingDraft(tool, JSON.parse(localStorage.getItem(draftKey()) || 'null')); }
        catch { return parseListingDraft(tool, null); }
    };
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [selectedGroup, setSelectedGroup] = useState(''), [selectedBatch, setSelectedBatch] = useState('');
    const [view, setView] = useState<'results' | 'records' | 'plan' | 'products'>(batch ? 'products' : 'results');
    const [older, setOlder] = useState<HistoryItem[]>([]), [loading, setLoading] = useState(false), [revision, setRevision] = useState(0);
    const [busy, setBusy] = useState(''), [generating, setGenerating] = useState(false), [notice, setNotice] = useState('');
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [sourceUrl, setSourceUrl] = useState(''), [picker, setPicker] = useState(false), [pickerTab, setPickerTab] = useState<'canvas' | 'history'>('canvas');
    const [query, setQuery] = useState(''), [assetLimit, setAssetLimit] = useState(60), [recordLimit, setRecordLimit] = useState(40);
    const [preview, setPreview] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const fileInput = useRef<HTMLInputElement>(null), folderInput = useRef<HTMLInputElement | null>(null), dialog = useRef<HTMLDialogElement>(null);
    const owner = useRef(`listing-${crypto.randomUUID()}`), locked = useRef(false), stop = useRef(false), alive = useRef(true);

    const models = useMemo(() => buildEditImageConfigList(apiConfigs.filter(item => item.enabled !== false)).filter(isCommerceModel), [apiConfigs, revision]);
    const chats = useMemo(() => withToolVisionChatModels(
        apiConfigManager.getConfigsByType('Chat').filter(item => item.enabled !== false && item.chatCapabilities?.images !== false),
        [draft.chatModel],
        { requireImages: true },
    ), [revision, draft.chatModel]);
    const model = models.find(item => item.id === draft.model) || (!draft.model ? models.find(item => item.id === 'nano-banana-2') || models[0] : undefined);
    const chat = chats.find(item => item.id === draft.chatModel) || (!draft.chatModel ? chats.find(item => item.chatCapabilities?.images === true) || chats[0] : undefined);
    const resolutions = model ? studioGenerationOptions(model).resolutions : [];
    const resolution = resolutions.includes(draft.resolution) ? draft.resolution : resolutions.find(value => value.toUpperCase() === '2K') || resolutions[0] || '2K';
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()]))
        .filter(item => item.type === 'image').sort((a, b) => (b.timestamp || b.startTime || 0) - (a.timestamp || a.startTime || 0)), [older, history]);
    const results = records.filter(item => item.studioTool === tool && item.listingSuite);
    const batches = [...new Map(results.map(item => [item.listingSuite!.batchId, item])).values()];
    const current = listingBatchItems(results, selectedBatch || batches[0]?.listingSuite?.batchId);
    const completed = current.filter(item => item.status === 'completed');
    const resumable = current.filter(item => listingCanContinue(item) && !hasLiveGenerationPoll(item.id));
    const group = draft.groups.find(value => value.id === selectedGroup) || draft.groups[0];
    const slots = listingSlots(tool, draft), problem = listingProblem(tool, draft);
    const needsChat = draft.autoSelling && draft.groups.some(value => !value.selling.trim());

    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => {
        if (locked.current) throw new Error(`${title}正在处理，请完成后再切换存储位置。`);
        saveDraft();
    }), [tool]);
    useEffect(() => {
        const refresh = () => setRevision(value => value + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        const changed = () => { setDraft(loadDraft()); setOlder([]); setSelectedBatch(''); setSelectedGroup(''); setPicker(false); refresh(); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        alive.current = true;
        return () => {
            alive.current = false; stop.current = true; setStudioBusy('canvas', owner.current, false);
            unsubscribe();
            window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        };
    }, [tool]);
    useEffect(() => {
        if (!host) { setPicker(false); setActiveDropdown(null); setPreview(null); return; }
        let active = true;
        setLoading(true);
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (active) setOlder(page.items); })
            .catch(error => { if (active) setNotice(sanitizeGenerationApiErrorMessage(String(error))); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [host, revision]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);

    const patch = (value: Partial<ListingDraft>) => { if (!locked.current) setDraft(previous => ({ ...previous, ...value })); };
    const patchGroup = (id: string, value: Partial<ListingGroup>) => setDraft(previous => ({
        ...previous, groups: previous.groups.map(product => product.id === id ? { ...product, ...value } : product),
    }));
    const action = async (label: string, run: () => Promise<void>) => {
        if (locked.current) return;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return; }
        locked.current = true; setBusy(label); setNotice(''); setActiveDropdown(null); setStudioBusy('canvas', owner.current, true);
        try { await run(); }
        catch (error) { if (alive.current) setNotice(sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error))); }
        finally { locked.current = false; setStudioBusy('canvas', owner.current, false); if (alive.current) setBusy(''); }
    };
    const addFiles = (files: File[]) => action('正在导入商品图…', async () => {
        if (!group || group.images.length + files.length > 5) throw new Error('请先选择商品组，同一商品最多 5 张原图。');
        const images = [...group.images];
        for (const file of files) images.push(await importInteriorImage(file));
        patchGroup(group.id, { images });
    });
    const importFolders = (files: File[]) => action('正在导入商品文件夹…', async () => {
        const folders = listingFolderFiles(files);
        if (!folders.length) throw new Error('文件夹中没有 PNG、JPG 或 WebP 图片。');
        if (draftRef.current.groups.length + folders.length > LISTING_GROUP_LIMIT) throw new Error('每批最多 50 个商品组，请减少文件夹数量。');
        const groups: ListingGroup[] = [], failed: string[] = [];
        for (const [index, folder] of folders.entries()) {
            setBusy(`正在导入商品文件夹 ${index + 1} / ${folders.length}…`);
            const images: InteriorMedia[] = [];
            for (const file of folder.files) {
                try { images.push(await importInteriorImage(file)); }
                catch { failed.push(`${folder.name}/${file.name}`); }
            }
            if (images.length) groups.push({ ...listingGroup(folder.name.slice(0, 120)), images });
        }
        setDraft(previous => ({ ...previous, groups: [...previous.groups, ...groups] }));
        setNotice(`已导入 ${groups.length} 个商品组。${failed.length ? `未能导入 ${failed.length} 张图片：${failed.slice(0, 3).join('、')}` : ''}`);
    });
    const importUrl = (value: string) => action('正在导入图片链接…', async () => {
        if (!group || group.images.length >= 5) throw new Error('请先选择商品组，且每组最多 5 张原图。');
        let url: URL;
        try { url = new URL(value.trim()); } catch { throw new Error('请输入有效的图片链接。'); }
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('请输入 HTTP 或 HTTPS 图片链接。');
        const blob = await getBlobFromUrl(url.href, { compressForApi: false });
        const file = new File([blob], url.pathname.split('/').at(-1)?.slice(0, 100) || '商品图片', { type: blob.type });
        patchGroup(group.id, { images: [...group.images, await importInteriorImage(file)] }); setSourceUrl('');
    });
    const addAsset = (asset: MotionAsset) => action('正在读取原始图片…', async () => {
        if (!group || group.images.length >= 5) throw new Error('每个商品最多 5 张原图。');
        const media = await importInteriorImage(await readMotionAssetFile(asset));
        patchGroup(group.id, { images: [...group.images, media] }); setPicker(false);
    });
    const writeSelling = () => action('正在识别商品卖点…', async () => {
        if (!group?.images.length || !chat) return;
        const plan = await writeListingSelling(await Promise.all(group.images.map(interiorMediaUrl)), configWithUrl(chat), draft.chatGroup);
        patchGroup(group.id, plan);
    });
    const execute = async (rows: HistoryItem[], config?: ApiConfig, vision?: ApiConfig) => {
        if (!rows.length) return;
        stop.current = false; setGenerating(true); setView('results'); setSelectedBatch(rows[0].listingSuite!.batchId);

        try {
            const output = await runListingRows(rows, {
                config: config && configWithUrl(config), chat: vision && configWithUrl(vision),
                owner: owner.current, run: runEditImage, stopped: () => stop.current,
                publish: items => {
                    const ids = new Set(items.map(item => item.id));
                    setHistory(previous => [...items, ...previous.filter(item => !ids.has(item.id))]);

                },
            });
            if (alive.current) setNotice(`本轮完成 ${output.filter(item => item.status === 'completed').length} / ${output.length} 张，生成记录已保存。`);
        } finally { if (alive.current) setGenerating(false); }
    };
    const generate = () => action('正在生成套图…', async () => {
        if (!model || problem || (needsChat && !chat)) return;
        const snapshot = parseListingDraft(tool, { ...draft, model: model.id, resolution, chatModel: chat?.id || '' });
        setDraft(snapshot);
        await execute(createListingRows(tool, snapshot, configWithUrl(model), owner.current, isGlobalOssUploadEnabled()), model, chat);
    });
    const resume = (items: HistoryItem[]) => action('正在继续套图…', async () => {
        const rows = (await fullRows(items)).filter(listingCanContinue);
        const recipe = rows[0]?.listingSuite;
        if (!recipe) return;
        await execute(rows, models.find(value => value.id === recipe.settings.model), chats.find(value => value.id === recipe.settings.chatModel) || (!recipe.settings.chatModel ? chat : undefined));
    });
    const retry = (item: HistoryItem) => action('正在重做单张…', async () => {
        const [full] = await fullRows([item]);
        const recipe = full.listingSuite;
        if (!recipe || recipe.retryBlocked || listingCanContinue(full) || !['done', 'submitted', 'saving'].includes(recipe.phase)) return;
        const config = models.find(value => value.id === recipe.settings.model);
        if (!config) throw new Error('请启用原出图模型，再重做此张。');
        await execute([{
            id: crypto.randomUUID(), type: 'image', url: '', status: 'generating', studioTool: tool, ratio: recipe.slot.ratio,
            modelName: config.modelName, apiConfig: { modelId: config.id, baseUrl: configWithUrl(config).url, apiKey: '' },
            prompt: full.prompt || recipe.promptOverride || listingPrompt(tool, recipe.settings, recipe.group, recipe.slot), progress: 0,
            teaching: full.teaching, _globalOssUrlOnly: isGlobalOssUploadEnabled(), ...createHistoryTimeFields(Date.now()),
            listingSuite: { ...recipe, phase: 'ready', retryBlocked: false },
        }], config);
    });
    const restore = (id: string) => action('正在恢复生成参数…', async () => {
        const rows = listingBatchItems(results, id), settings = rows[0]?.listingSuite?.settings;
        if (!settings) throw new Error('此批次的生成参数不可用。');
        const groups = new Map<string, ListingGroup>(), overrides: ListingDraft['overrides'] = {};
        for (const item of rows) {
            const { group, slot, promptOverride } = item.listingSuite!;
            if (!groups.get(group.id)?.selling) groups.set(group.id, group);
            if (promptOverride) overrides[`${group.id}/${slot.key}`] = promptOverride;
        }
        setDraft(parseListingDraft(tool, { ...settings, groups: [...groups.values()], overrides }));
        setSelectedBatch(id); setSelectedGroup(''); setView('results');
    });
    const remove = (items: HistoryItem[]) => {
        if (locked.current) return;
        const keys = new Set(items.map(slotKey));
        const ids = new Set(results.filter(item => keys.has(slotKey(item))).map(item => item.id));
        addDeletedHistoryIds(ids);
        setOlder(previous => previous.filter(item => !ids.has(item.id))); setHistory(previous => previous.filter(item => !ids.has(item.id)));
        if (items.length === current.length) setSelectedBatch('');
    };
    const download = (items: HistoryItem[]) => action('正在导出原图…', async () => {
        const result = await downloadListingRows(items, tool);
        if (!result.ok) throw new Error(result.error || '导出失败。');
        setNotice(result.hint);
    });
    const send = (items: HistoryItem[]) => action('正在发送到画布…', async () => {
        if (onSendToCanvas) { await onSendToCanvas(items); setNotice(`已发送 ${items.length} 张至画布。`); }
    });

    const choose = (id: string, label: string, value: string, options: { value: string; label: string }[], onSelect: (value: string) => void) => <div>
        <label>{tUi(label)}</label><NodeParamDropdown scopeId={tool} dropdownType={id} ariaLabel={tUi(label)} value={value} options={options} isDark={isDark}
            activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={onSelect} disabled={!!busy}
            className="id-option" buttonClassName="id-option-trigger" menuPlacement="auto" />
    </div>;
    const modelPicker = (vision: boolean) => {
        const active = vision ? chat : model, channel = vision ? draft.chatGroup : draft.platformGroup;
        return <div className="id-model-row"><ChatModelDropdown scopeId={`${tool}-${vision ? 'chat' : 'image'}`} value={active?.id || (vision ? draft.chatModel : draft.model)}
            models={vision ? chats : models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown}
            onSelect={id => patch(vision ? { chatModel: id, chatGroup: PLATFORM_GROUP_AUTO } : { model: id, platformGroup: PLATFORM_GROUP_AUTO, resolution: '' })}
            logoKind={vision ? 'chat' : 'image'} className="id-model-picker" showChannelBar channelKind={vision ? 'chat' : 'gen'} menuPlacement="above" disabled={!!busy} />
            {active && (!vision || shouldShowGatewayKeyPicker(active, apiConfigManager.getGlobalBaseUrl())) && <PlatformGroupPicker
                modelId={active.id} modelConfigId={active.id} modelName={active.modelName} platformGroup={channel}
                onGroupChange={value => patch(vision ? { chatGroup: value } : { platformGroup: value })} isDark={isDark} compact plainTextButtonLabel
                buttonVariant="bare" persistModelSettings={false} showModelKeyOption={vision} disabled={!!busy} />}
        </div>;
    };
    const setSection = (kind: 'main' | 'detail') => {
        const selection = draft[kind], label = kind === 'detail' ? '详情页/A+' : tool === 'fashion-suite' ? '主副图' : '电商套图';
        const count = listingSceneCount(selection), value = selection.sizes.length === 2 ? 'advanced' : selection.sizes[0] || 'advanced';
        const update = (next: Partial<ListingSettings[typeof kind]>) => patch({ [kind]: { ...selection, ...next } });
        return <div className="ls-set">
            {!batch && <div className="id-toggle-row"><span>{tUi(label)}<small>{count} {tUi('张')} · {selection.sizes.join(' / ') || '—'}</small></span>
                <button type="button" role="switch" aria-label={tUi(label)} aria-checked={selection.enabled} disabled={!!busy}
                    onClick={() => update({ enabled: !selection.enabled })}><i /></button></div>}
            {(batch || selection.enabled) && <>
                <div className="id-select-grid ls-sizes">{choose(`${kind}-ratio`, `${label}比例`, value,
                    [{ value: 'advanced', label: '高级 A+（PC 和 APP）' }, ...LISTING_SIZES],
                    next => update({ sizes: next === 'advanced' ? APLUS_RATIOS.slice(0, 2) : [next] }))}</div>
                <details key={kind} open={batch || tool === 'fashion-suite' ? true : undefined} className="ls-scenes">
                    <summary>{tUi('图片场景')} <span>{count} / {LISTING_LIMIT} {tUi('张')}</span></summary>
                    {listingScenes(tool, kind).map(scene => {
                        const state = selection.scenes[scene.id], max = Math.min(4, LISTING_LIMIT - count + state.count);
                        const updateScene = (change: Partial<typeof state>) => update({ scenes: { ...selection.scenes, [scene.id]: { ...state, ...change } } });
                        return <div className={`ls-scene ${state.count ? 'is-selected' : ''}`} key={scene.id}>
                            <label><input type="checkbox" checked={state.count > 0} disabled={!!busy || (!state.count && count >= LISTING_LIMIT)}
                                onChange={event => updateScene({ count: event.target.checked ? 1 : 0 })} />{tUi(scene.label)}</label>
                            {state.count > 0 && <div>
                                {!scene.noText && draft.language && <label className="ls-text-option"><input type="checkbox"
                                    aria-label={tUi(`${scene.label}添加文字`)} checked={state.text} disabled={!!busy}
                                    onChange={event => updateScene({ text: event.target.checked })} />{tUi('文字')}</label>}
                                <input type="number" aria-label={tUi(`${scene.label}张数`)} min={1} max={max} value={state.count}
                                    disabled={!!busy} onChange={event => updateScene({ count: Math.max(1, Math.min(max, Math.floor(Number(event.target.value)) || 1)) })} />
                            </div>}
                        </div>;
                    })}
                </details>
            </>}
        </div>;
    };

    if (!host) return null;
    const assets = picker ? (pickerTab === 'canvas' ? motionCanvasAssets(getCanvasNodes(), 'image') : records.filter(item => item.status === 'completed').map(motionHistoryAsset))
        .filter(asset => asset.name.toLowerCase().includes(query.toLowerCase())) : [];
    const resultGroups = [...new Set(current.map(item => item.listingSuite!.group.id))];
    const renderResult = (item: HistoryItem) => {
        const recipe = item.listingSuite!, slot = recipe.slot;
        const done = item.status === 'completed', running = item.status === 'generating' && hasLiveGenerationPoll(item.id);
        const canRetry = !recipe.retryBlocked && (done || (item.status === 'failed' && !listingCanContinue(item) && ['submitted', 'saving'].includes(recipe.phase)));
        const entry = done ? studioHistoryImageEntry(item) : null;
        const status = recipe.phase === 'preparing' ? '正在识别卖点' : recipe.phase === 'submitted' ? '正在出图' : recipe.phase === 'saving' ? '正在保存原图' : '等待出图';
        return <article className="ec-result ls-result" key={item.id}>
            <div className="ec-result-image" style={{ aspectRatio: slot.ratio.replace(':', '/') }}>
                {entry ? <button type="button" className="ec-image-button" aria-label={tUi(`查看${slot.label}`)} onPointerEnter={preloadLightbox} onFocus={preloadLightbox}
                    onClick={event => setPreview(studioMediaPreview(entry, event.currentTarget, { title: slot.label, prompt: item.prompt }))}>
                    <StudioGenerationMedia entry={entry} thumbnailOnly={isTauriEnvironment()} />
                </button> : <div className="ls-result-placeholder"><ImagePlus size={22} strokeWidth={1.2} /></div>}
            </div>
            <div className="ls-result-caption"><strong>{tUi(slot.label)} {slot.occurrence > 1 ? slot.occurrence : ''}</strong><small>{slot.kind === 'detail' ? 'A+ · ' : ''}{slot.ratio}</small></div>
            {!done && <div className="ec-result-status">{running ? <ToolGenerationProgress progress={item.progress || 0} label={tUi(status)} />
                : <span role="status">{item.errorMsg || tUi(listingCanContinue(item) ? '待继续' : '上次提交状态未确认，请核对渠道记录。')}</span>}</div>}
            {!running && <div className="ec-result-actions">
                {done && <button type="button" disabled={!!busy} onClick={() => void download([item])}><Download size={12} />{tUi('下载')}</button>}
                {done && <button type="button" disabled={!!busy} onClick={() => void action('正在打开改图…', async () => {
                    const source = await interiorMediaUrl({ name: slot.label, url: item.originalUrl || item.url, assetId: item._assetId, width: item.width || 1, height: item.height || 1 });
                    openStudioToolboxImage(source, source);
                })}>{tUi('改图')}</button>}
                {listingCanContinue(item) && <button type="button" disabled={!!busy} onClick={() => void resume([item])}>{tUi(recipe.phase === 'saving' ? '重新保存' : '继续此张')}</button>}
                {canRetry && <button type="button" disabled={!!busy} onClick={() => void retry(item)}>{tUi('重做')}</button>}
                <button type="button" aria-label={tUi(`删除${slot.label}`)} disabled={!!busy} onClick={() => remove([item])}><X size={12} /></button>
            </div>}
            <details className="ec-task"><summary>{tUi('提示词与任务信息')}</summary>
                {item.remoteTaskId && <p>{tUi('渠道任务编号')}：{item.remoteTaskId}</p>}
                <pre>{item.prompt || recipe.promptOverride || listingPrompt(tool, recipe.settings, recipe.group, slot)}</pre>
            </details>
        </article>;
    };
    return createPortal(<section className={`id-workspace ec-workspace ls-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi(title)}
        onPaste={event => {
            if (busy || !group || (event.target instanceof HTMLElement && event.target.closest('dialog'))) return;
            const files = Array.from(event.clipboardData.files);
            if (files.length) { event.preventDefault(); void addFiles(files); return; }
            const value = event.clipboardData.getData('text/plain');
            if (!(event.target instanceof HTMLElement && event.target.closest('input,textarea,[contenteditable]')) && /^https?:\/\/\S+$/i.test(value.trim())) {
                event.preventDefault(); void importUrl(value);
            }
        }}>
        <header className="id-header"><button type="button" className="id-icon-button" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button>
            <div><h1>{tUi(title)}</h1><p>{tUi(batch ? '按商品分组 · 共用平台、场景和出图设置' : tool === 'fashion-suite' ? '从服装原图制作模特、种草和详情图' : '从商品原图和卖点生成主副图与详情页')}</p></div>
            <button type="button" aria-pressed={view === 'records'} onClick={() => setView(view === 'records' ? (batch && !current.length ? 'products' : 'results') : 'records')}><History size={15} />{tUi(view === 'records' ? '返回工作区' : '生成记录')}</button>
        </header>
        <div className="id-body">
            <main className="id-main">
                <div className="id-preview-heading"><div><Icon size={16} /><strong>{tUi(view === 'records' ? '生成记录' : view === 'plan' ? '图片内容' : view === 'products' ? '商品组' : '套图结果')}</strong></div>
                    {view !== 'records' && <div className="id-compare">{batch && <button type="button" aria-pressed={view === 'products'} onClick={() => setView('products')}>{tUi('商品')}</button>}<button type="button" aria-pressed={view === 'results'} onClick={() => setView('results')}>{tUi('结果')}</button>
                        <button type="button" aria-pressed={view === 'plan'} disabled={!group || !slots.length} onClick={() => setView('plan')}>{tUi('设计图片内容')}</button></div>}
                </div>
                {view === 'records' ? <div className="ec-records">
                    {batches.slice(0, recordLimit).map(item => {
                        const id = item.listingSuite!.batchId, rows = listingBatchItems(results, id);
                        return <button key={id} type="button" disabled={!!busy} onClick={() => void restore(id)}><Icon size={18} /><div>
                            <strong>{new Date(item.timestamp || item.startTime || 0).toLocaleString()}</strong>
                            <small>{new Set(rows.map(row => row.listingSuite!.group.id)).size} {tUi('组')} · {rows.filter(row => row.status === 'completed').length} / {rows.length} {tUi('张')}</small>
                        </div></button>;
                    })}
                    {!batches.length && <p>{tUi(loading ? '正在读取记录…' : '暂无生成记录')}</p>}
                    {batches.length > recordLimit && <button type="button" onClick={() => setRecordLimit(value => value + 40)}>{tUi('显示更多')}</button>}
                </div> : view === 'plan' && group ? <div className="ls-plan">
                    <p>{tUi('可编辑每张图片的提示词。未修改的提示词会随卖点和设置更新。')}</p>
                    {batch && <div className="id-select-grid">{choose('plan-group', '商品组', group.id, draft.groups.map(value => ({ value: value.id, label: value.name || '未命名商品' })), setSelectedGroup)}</div>}
                    {slots.map(slot => {
                        const key = `${group.id}/${slot.key}`, base = listingPrompt(tool, draft, group, slot);
                        return <details key={key}><summary>{tUi(slot.kind === 'detail' ? '详情页/A+' : '主副图')} · {tUi(slot.label)} {slot.occurrence} · {slot.ratio}{draft.overrides[key] ? ` · ${tUi('已编辑')}` : ''}</summary>
                            <textarea aria-label={tUi(`${slot.label} ${slot.occurrence} ${slot.ratio} 提示词`)} value={draft.overrides[key] ?? base} disabled={!!busy}
                                onChange={event => patch({ overrides: { ...draft.overrides, [key]: event.target.value } })} maxLength={6000} />
                            <button type="button" disabled={!!busy || !(key in draft.overrides)} onClick={() => {
                                const overrides = { ...draft.overrides }; delete overrides[key]; patch({ overrides });
                            }}>{tUi('恢复默认提示词')}</button>
                        </details>;
                    })}
                </div> : view === 'products' && draft.groups.length ? <div className="ls-product-overview">
                    {draft.groups.map(product => <button type="button" key={product.id} disabled={!!busy} aria-pressed={group?.id === product.id}
                        onClick={() => setSelectedGroup(product.id)}><span>{product.images[0] ? <ProductThumb media={product.images[0]} /> : <ImagePlus size={24} />}</span>
                        <strong>{product.name || tUi('未命名商品')}</strong><small>{product.images.length} / 5 {tUi('张')}</small></button>)}
                </div> : view !== 'products' && current.length ? <>
                    <div className="ls-batch-bar"><span>{completed.length} / {current.length} {tUi('张已完成')}</span><div>
                        {resumable.length > 0 && <button type="button" disabled={!!busy} onClick={() => void resume(resumable)}>{tUi(`继续 ${resumable.length} 张`)}</button>}
                        <button type="button" disabled={!!busy || !completed.length} onClick={() => void download(completed)}><Download size={13} />{tUi('导出整组')}</button>
                        {onSendToCanvas && <button type="button" disabled={!!busy || !completed.length} onClick={() => void send(completed)}>{tUi('发送到画布')}</button>}
                        <button type="button" disabled={!!busy} onClick={() => remove(current)}>{tUi('删除记录')}</button>
                    </div></div>
                    {resultGroups.map(groupId => {
                        const items = current.filter(item => item.listingSuite!.group.id === groupId), resultGroup = items[0].listingSuite!.group;
                        return <section className="ls-result-group" key={groupId}>
                            {batch && <div className="ls-group-heading"><h2>{resultGroup.name || tUi('未命名商品')} <small>{items.filter(item => item.status === 'completed').length} / {items.length}</small></h2>
                                <button type="button" disabled={!!busy || !items.some(item => item.status === 'completed')} onClick={() => void download(items.filter(item => item.status === 'completed'))}><Download size={12} />{tUi('导出此商品')}</button></div>}
                            <div className="ec-results">{items.map(renderResult)}</div>
                        </section>;
                    })}
                </> : !batch && group?.images[0] ? <div className="id-stage ls-source-preview"><ProductThumb media={group.images[0]} /></div>
                : <div className="id-stage"><div className="id-empty"><Icon strokeWidth={.8} /><strong>{tUi(title)}</strong>
                    <p>{tUi(batch ? '一个文件夹对应一个商品。导入商品文件夹，选好共用场景后开始生成。' : '添加同一商品的不同角度，选择要生成的场景。生成完成后可以下载、改图或发送到画布。')}</p>
                    <button type="button" disabled={!!busy} onClick={() => (batch ? folderInput : fileInput).current?.click()}>{batch ? <FolderOpen /> : <Upload />}{tUi(batch ? '导入商品文件夹' : '上传商品图')}</button>
                </div></div>}
            </main>
            <aside className="id-sidebar">
                <div className="id-settings">
                    <section>
                        <div className="id-section-title"><strong>{tUi(batch ? '商品分组' : '商品原图')}</strong><small>{batch ? `${draft.groups.length} / ${LISTING_GROUP_LIMIT} 组` : `${group?.images.length || 0} / 5 张`}</small></div>
                        {batch && <>
                            <div className="ls-folder-actions"><button type="button" disabled={!!busy || draft.groups.length >= LISTING_GROUP_LIMIT} onClick={() => folderInput.current?.click()}><FolderOpen size={14} />{tUi('导入文件夹')}</button>
                                <button type="button" disabled={!!busy || draft.groups.length >= LISTING_GROUP_LIMIT} onClick={() => {
                                    const product = listingGroup(`商品 ${draft.groups.length + 1}`); patch({ groups: [...draft.groups, product] }); setSelectedGroup(product.id);
                                }}><Plus size={14} />{tUi('添加商品组')}</button></div>
                            {draft.groups.length > 0 && <div className="id-select-grid ls-group-select">{choose('product-group', '当前商品组', group?.id || '',
                                draft.groups.map(value => ({ value: value.id, label: `${value.name || '未命名商品'} · ${value.images.length} 张` })), setSelectedGroup)}</div>}
                            <p className="id-hint">{tUi('每个文件夹为一组，按文件名取前 5 张图。')}</p>
                        </>}
                        {group && <div className="ls-source" onDragOver={event => { event.preventDefault(); event.stopPropagation(); }}
                            onDrop={event => { event.preventDefault(); event.stopPropagation(); if (event.dataTransfer.files.length) void addFiles(Array.from(event.dataTransfer.files));
                                else if (event.dataTransfer.getData('text/uri-list')) void importUrl(event.dataTransfer.getData('text/uri-list').split('\n')[0]); }}>
                            {batch && <div className="ls-inline"><input aria-label={tUi('商品组名称')} maxLength={120} value={group.name} disabled={!!busy}
                                onChange={event => patchGroup(group.id, { name: event.target.value })} />
                                <button type="button" disabled={!!busy} aria-label={tUi('移除此商品组')} onClick={() => patch({ groups: draft.groups.filter(value => value.id !== group.id) })}><X size={14} /></button></div>}
                            {group.images.length ? <div className="ec-input-grid">{group.images.map((image, index) => <div key={`${image.assetId || image.url}-${index}`}>
                                <ProductThumb media={image} /><button type="button" aria-label={tUi(`移除商品原图 ${index + 1}`)} disabled={!!busy}
                                    onClick={() => patchGroup(group.id, { images: group.images.filter((_, i) => i !== index) })}><X size={12} /></button>
                            </div>)}{group.images.length < 5 && <button className="ec-add-image" type="button" disabled={!!busy} aria-label={tUi('添加商品图')} onClick={() => fileInput.current?.click()}><Plus size={20} /></button>}</div>
                                : <button className="id-upload ec-upload" type="button" disabled={!!busy} onClick={() => fileInput.current?.click()}><Upload size={16} />{tUi('上传商品图')}
                                    <small>{tUi('同一商品最多 5 张 · 支持拖拽和粘贴')}</small></button>}
                            <div className="id-input-caption"><small>{tUi('保留商品的不同角度与细节')}</small><button type="button" disabled={!!busy || group.images.length >= 5} onClick={() => {
                                setQuery(''); setAssetLimit(60); setPicker(true);
                            }}>{tUi('从画布 / 历史选择')}</button></div>
                            <div className="ls-inline"><input type="url" aria-label={tUi('图片链接')} placeholder={tUi('粘贴图片链接')} value={sourceUrl} disabled={!!busy || group.images.length >= 5}
                                onChange={event => setSourceUrl(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && sourceUrl) void importUrl(sourceUrl); }} />
                                <button type="button" disabled={!!busy || group.images.length >= 5 || !sourceUrl.trim()} onClick={() => void importUrl(sourceUrl)}>{tUi('导入')}</button></div>
                        </div>}
                    </section>
                    <section>
                        <div className="id-section-title"><label htmlFor={`${tool}-selling`}>{tUi('商品卖点')}</label>
                            <button type="button" disabled={!!busy || !group?.images.length || !chat} onClick={() => void writeSelling()}><Sparkles size={14} />{tUi('AI 帮写')}</button></div>
                        <textarea id={`${tool}-selling`} maxLength={2400} value={group?.selling || ''} disabled={!!busy || !group}
                            placeholder={tUi('商品名称、核心卖点、适用人群、使用场景、已确认的规格参数')}
                            onChange={event => { if (group) patchGroup(group.id, { selling: event.target.value }); }} />
                        <div className="id-toggle-row"><span>{tUi('卖点为空时自动帮写')}</span><button type="button" role="switch" aria-checked={draft.autoSelling}
                            aria-label={tUi('卖点为空时自动帮写')} disabled={!!busy} onClick={() => patch({ autoSelling: !draft.autoSelling })}><i /></button></div>
                    </section>
                    <section>
                        <div className="id-section-title"><strong>{tUi(batch ? '全局设置' : '生成设置')}</strong></div>
                        <div className="id-select-grid">
                            {choose('platform', '平台', draft.platform, LISTING_PLATFORMS, value => patch(listingPlatformDefaults(tool, value)))}
                            {choose('market', '目标市场', draft.country, MARKETS, country => patch({ country }))}
                            {choose('language', '图片语言', draft.language, LANGUAGES, language => patch({ language }))}
                            {choose('resolution', '出图清晰度', resolution, resolutions.length ? resolutions.map(value => ({ value, label: value })) : [{ value: '2K', label: '2K' }],
                                value => patch({ resolution: value }))}
                        </div>
                        <div className="ls-models"><div className="ec-model-label">{tUi('出图模型')}</div>{modelPicker(false)}
                            <div className="ec-model-label">{tUi('卖点分析模型')}</div>{modelPicker(true)}</div>
                        <div className="id-select-grid ls-sizes">{choose('style', '视觉方案', draft.style, LISTING_STYLES, style => patch({ style }))}</div>
                        {draft.style === '智能推荐' && group?.visualGuide && <p className="id-hint">{group.visualGuide}</p>}
                        <details className="ls-extra"><summary>{tUi('更多设置')}</summary>
                            <label>{tUi('补充视觉要求')}<textarea value={draft.notes} maxLength={600} disabled={!!busy} onChange={event => patch({ notes: event.target.value })} /></label>
                            <label>{tUi('过滤词')}<input value={draft.exclude} maxLength={150} disabled={!!busy} onChange={event => patch({ exclude: event.target.value })} /></label>
                        </details>
                    </section>
                    <section>
                        <div className="id-section-title"><strong>{tUi('套图选择')}</strong><small>{slots.length} {tUi('张 / 商品')}</small></div>
                        {batch ? <><div className="id-compare ls-tabs">{(['main', 'detail'] as const).map(kind =>
                            <button key={kind} type="button" aria-pressed={draft.activeSet === kind} disabled={!!busy}
                                onClick={() => patch({ activeSet: kind })}>{tUi(kind === 'main' ? '电商套图' : '详情页/A+')}</button>)}</div>{setSection(draft.activeSet)}</>
                            : <>{setSection('main')}{setSection('detail')}</>}
                    </section>
                </div>
                <footer className="id-generate">
                    <button type="button" className="id-primary" disabled={!!busy || !!problem || !model || (needsChat && !chat)} onClick={() => void generate()}>
                        {busy ? <Loader2 size={16} className="id-spin" /> : <Icon size={16} />}
                        {tUi(busy || `${batch ? '批量生成' : '生成套图'} · ${slots.length * draft.groups.length} 张`)}
                    </button>
                    {generating && <button className="ec-stop" type="button" onClick={() => { stop.current = true; setNotice('将等待已提交任务，暂停后续图片。'); }}>{tUi('暂停后续生成')}</button>}
                    <p className="id-hint">{tUi(!model ? '请先在 API 接入中启用支持多图的出图模型。' : needsChat && !chat ? '请选择图片分析模型，或手填商品卖点。' : problem || '使用所选渠道的额度，费用以渠道为准。')}</p>
                    {notice && <p className="id-notice" role="status">{notice}</p>}
                </footer>
            </aside>
        </div>
        <input ref={fileInput} hidden type="file" multiple accept="image/png,image/jpeg,image/webp" aria-label={tUi('商品图片上传')}
            onChange={event => { const files = Array.from(event.currentTarget.files || []); event.currentTarget.value = ''; if (files.length) void addFiles(files); }} />
        {batch && <input ref={node => { folderInput.current = node; node?.setAttribute('webkitdirectory', ''); }} hidden type="file" multiple aria-label={tUi('商品文件夹上传')}
            onChange={event => { const files = Array.from(event.currentTarget.files || []); event.currentTarget.value = ''; if (files.length) void importFolders(files); }} />}
        <dialog ref={dialog} className="id-picker" onCancel={() => setPicker(false)} onClick={event => { if (event.target === event.currentTarget) setPicker(false); }}>
            <header><strong>{tUi('选择商品原图')}</strong><button type="button" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(false)}><X size={16} /></button></header>
            <div className="id-picker-tabs">{(['canvas', 'history'] as const).map(tab => <button type="button" key={tab} aria-pressed={pickerTab === tab} onClick={() => {
                setPickerTab(tab); setAssetLimit(60);
            }}>{tUi(tab === 'canvas' ? '当前画布' : '历史图片')}</button>)}</div>
            <input aria-label={tUi('搜索图片')} value={query} placeholder={tUi('搜索图片')} onChange={event => { setQuery(event.target.value); setAssetLimit(60); }} />
            <div className="id-picker-grid">{assets.slice(0, assetLimit).map(asset => <button type="button" key={asset.id} disabled={!!busy} onClick={() => void addAsset(asset)}>
                {asset.history ? <StudioGenerationMedia entry={studioHistoryImageEntry(asset.history)} thumbnailOnly={isTauriEnvironment()} /> : <img src={asset.thumbnail} alt="" loading="lazy" />}<span>{asset.name}</span>
            </button>)}</div>
            {assets.length > assetLimit && <button type="button" onClick={() => setAssetLimit(value => value + 60)}>{tUi('显示更多')}</button>}
            {!assets.length && <p>{tUi('暂无图片，可先上传素材。')}</p>}{picker && notice && <p role="status">{notice}</p>}
        </dialog>
        {preview && createPortal(<LightboxHost item={preview.item} openingMotion={preview.motion} quickOpen showPromptCopy={false}
            onClose={() => setPreview(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
