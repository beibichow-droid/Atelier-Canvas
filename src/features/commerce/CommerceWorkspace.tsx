import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Download, History, ImagePlus, Loader2, MoreHorizontal, Plus, RotateCcw, ShoppingBag, Trash2, Upload, X } from 'lucide-react';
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
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { openStudioToolboxImage } from '../../app/studioShell/studioToolboxSession';
import { LightboxHost, preloadLightbox } from '../../app/LightboxHost';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { withToolVisionChatModels } from '../../utils/toolVisionModels';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { teachingDraftKey } from '../../utils/teachingMode';
import { addDeletedHistoryIds, filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { scheduleHistoryThumbnailSave } from '../../utils/scheduleHistoryThumbnailSave';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { importInteriorImage, interiorMediaUrl } from '../interiorDesign/interiorDesignRuntime';
import { COMMERCE_DRAFT_KEY, LANGUAGES, MARKETS, commerceBatchItems, commercePhaseLabel, commerceProblem, commerceRatioOptions, isCommerceModel, parseCommerceDraft, type CommerceDraft, type CommerceAnalysis } from './commerce';
import { commerceIO, runCommerceBatch } from './commerceRuntime';
import '../interiorDesign/interiorDesign.css';
import './commerce.css';

type Slot = 'products' | 'references';
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
function loadDraft() { try { return parseCommerceDraft(JSON.parse(localStorage.getItem(teachingDraftKey(COMMERCE_DRAFT_KEY)) || '{}')); } catch { return parseCommerceDraft(null); } }
function MediaImage({ media }: { media: InteriorMedia }) {
    const [url, setUrl] = useState('');
    useEffect(() => { let active = true; setUrl(''); void interiorMediaUrl(media).then(value => { if (active) setUrl(value); }).catch(() => {}); return () => { active = false; }; }, [media]);
    return url ? <img src={url} alt={media.name} loading="lazy" /> : <span>{tUi('图片不可用')}</span>;
}
export default function CommerceWorkspace({ host, apiConfigs, runEditImage, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); useOpenRouterSendPlatform();
    const { isDark } = useStudioContentTheme();
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [revision, setRevision] = useState(0), [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [busy, setBusy] = useState(''), [generating, setGenerating] = useState(false), [notice, setNotice] = useState('');
    const [older, setOlder] = useState<HistoryItem[]>([]), [loading, setLoading] = useState(false), [selectedBatch, setSelectedBatch] = useState(''), [showRecords, setShowRecords] = useState(false);
    const [picker, setPicker] = useState<Slot | null>(null), [pickerTab, setPickerTab] = useState<'history' | 'canvas'>('history'), [query, setQuery] = useState(''), [limit, setLimit] = useState(60);
    const [preview, setPreview] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const alive = useRef(true), locked = useRef(false), stop = useRef(false), owner = useRef(`commerce-${crypto.randomUUID()}`);
    const analysisController = useRef<AbortController | null>(null);
    const fileInput = useRef<HTMLInputElement>(null), fileTarget = useRef<Slot>('products'), dialog = useRef<HTMLDialogElement>(null);
    const models = useMemo(() => buildEditImageConfigList(apiConfigs.filter(item => item.enabled !== false)).filter(isCommerceModel), [apiConfigs, revision]);
    const chats = useMemo(() => withToolVisionChatModels(
        apiConfigManager.getConfigsByType('Chat').filter(item => item.enabled !== false && item.chatCapabilities?.images !== false),
        [draft.chatModel],
        { requireImages: true },
    ), [revision, draft.chatModel]);
    const chat = chats.find(item => item.id === draft.chatModel) || (!draft.chatModel ? chats.find(item => item.chatCapabilities?.images === true) || chats[0] : undefined);
    const model = models.find(item => item.id === draft.model) || (!draft.model ? models.find(item => item.id === 'nano-banana-2') || models[0] : undefined);
    const problem = commerceProblem(draft);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()]))
        .filter(item => item.type === 'image').sort((a, b) => (b.timestamp || b.startTime || 0) - (a.timestamp || a.startTime || 0)), [older, history]);
    const results = records.filter(item => item.studioTool === 'product-clone' && item.commerce);
    const batches = [...new Map(results.map(item => [item.commerce!.batchId, item])).values()];
    const batchId = selectedBatch || batches[0]?.commerce?.batchId;
    const current = commerceBatchItems(results, batchId);
    const completed = current.filter(item => item.status === 'completed');
    const assets = pickerTab === 'canvas' ? motionCanvasAssets(picker ? getCanvasNodes() : [], 'image') : records.filter(item => item.status === 'completed').map(motionHistoryAsset);
    const shown = assets.filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const patch = (value: Partial<CommerceDraft>) => { if (!locked.current) setDraft(previous => ({ ...previous, ...value })); };
    const saveDraft = () => localStorage.setItem(teachingDraftKey(COMMERCE_DRAFT_KEY), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (locked.current) throw new Error('电商工具正在处理，请完成后再切换存储位置。'); saveDraft(); }), []);
    useEffect(() => {
        const refresh = () => setRevision(n => n + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        const changed = () => { setDraft(loadDraft()); setOlder([]); setSelectedBatch(''); setPicker(null); setRevision(n => n + 1); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => { unsubscribe(); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed); };
    }, []);
    useEffect(() => { alive.current = true; return () => { alive.current = false; stop.current = true; analysisController.current?.abort(); setStudioBusy('canvas', owner.current, false); }; }, []);
    useEffect(() => {
        if (!host) { setPicker(null); setActiveDropdown(null); setPreview(null); return; }
        let active = true; setLoading(true);
        void loadAllHistoryPages({ mediaType: 'image' }).then(async page => {
            if (!active) return;
            const interrupted = page.items.filter(item => item.studioTool === 'product-clone' && item.status === 'generating' && item.sourceNodeId !== owner.current)
                .map(item => ({ ...item, status: 'failed' as const, errorMsg: '上次等待已中断，远程任务可能仍在处理；请先查询远程任务，再决定是否重做。' }));
            if (interrupted.length) { await commerceIO.persist(interrupted); setHistory(previous => [...interrupted, ...previous.filter(item => !interrupted.some(value => value.id === item.id))]); }
            if (active) setOlder(page.items.map(item => interrupted.find(value => value.id === item.id) || item));
        }).catch(error => { if (active) setNotice(errorText(error)); }).finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [host, revision, setHistory]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    const begin = (label: string) => {
        if (locked.current) return false;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return false; }
        locked.current = true; setBusy(label); setNotice(''); setActiveDropdown(null); setStudioBusy('canvas', owner.current, true); return true;
    };
    const end = () => { locked.current = false; setStudioBusy('canvas', owner.current, false); if (alive.current) setBusy(''); };
    const action = async (label: string, run: () => Promise<void>) => { if (!begin(label)) return; try { await run(); } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); } };
    const addFiles = (files: File[], target: Slot) => action('正在保存图片…', async () => {
        const max = target === 'products' ? 5 : 10;
        if (draftRef.current[target].length + files.length > max) throw new Error(`${target === 'products' ? '商品原图' : '参考图'}最多 ${max} 张，请减少选择。`);
        for (const file of files) {
            const media = await importInteriorImage(file);
            if (alive.current) setDraft(previous => ({ ...previous, [target]: [...previous[target], media] }));
        }
        setPicker(null);
    });
    const upload = (target: Slot) => { fileTarget.current = target; fileInput.current?.click(); };
    const chooseAsset = (asset: MotionAsset) => action('正在读取原始图片…', async () => {
        if (!picker) return;
        if (draftRef.current[picker].length >= (picker === 'products' ? 5 : 10)) throw new Error('已达到图片数量上限。');
        const media = await importInteriorImage(await readMotionAssetFile(asset));
        if (alive.current) { setDraft(previous => ({ ...previous, [picker]: [...previous[picker], media] })); setPicker(null); }
    });
    const restore = async (item: HistoryItem) => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) };
        if (!full.commerce) throw new Error('生成参数不可用。');
        setDraft(parseCommerceDraft(full.commerce.draft)); setSelectedBatch(full.commerce.batchId); setShowRecords(false); return full;
    };
    const submit = async (previous?: HistoryItem, single = false) => {
        if (!begin('正在准备复刻…')) return;
        stop.current = false; analysisController.current = new AbortController(); setGenerating(true);
        try {
            const full = previous ? { ...previous, ...await lookupHistoryItemByIdFromAuthority(previous.id) } : undefined;
            const original = full?.commerce || previous?.commerce;
            if (single && !original) throw new Error('找不到这张图的生成参数。');
            const snapshot = parseCommerceDraft(original?.draft || draftRef.current);
            const selectedChat = !single && snapshot.chatModel ? chats.find(item => item.id === snapshot.chatModel) : chat;
            if (!selectedChat) throw new Error('请先选择支持图片输入的分析模型。恢复旧记录后可重新选择模型。');
            const chatConfig = { ...selectedChat, url: apiConfigManager.getResolvedModelBaseUrl(selectedChat.id) || selectedChat.url };
            if (single || !snapshot.chatModel) snapshot.chatGroup = draftRef.current.chatGroup;
            snapshot.chatModel = chatConfig.id;
            const selected = full && !single ? models.find(item => item.id === snapshot.model) : model;
            if (!selected) throw new Error('请先选择可用的多图编辑模型。恢复旧记录后可重新选择模型。');
            const config = { ...selected, url: apiConfigManager.getResolvedModelBaseUrl(selected.id) || selected.url };
            snapshot.model = config.id;
            if (single) snapshot.platformGroup = draftRef.current.platformGroup;
            else setDraft(snapshot);
            setShowRecords(false);
            const thumbnailScheduled = new Set<string>();
            const cachedAnalyses = results.filter(item => !full || item.commerce!.batchId === full.commerce?.batchId).map(item => item.commerce?.analysis).filter((value): value is CommerceAnalysis => !!value);
            if (full?.commerce?.analysis) cachedAnalyses.push(full.commerce.analysis);
            const output = await runCommerceBatch(snapshot, config, runEditImage, items => {
                setHistory(current => [...items.map(item => ({ ...current.find(value => value.id === item.id), ...item })), ...current.filter(item => !items.some(value => value.id === item.id))]);
                for (const item of items) if (item.status === 'completed' && !thumbnailScheduled.has(item.id)) {
                    thumbnailScheduled.add(item.id); scheduleHistoryThumbnailSave(item.id, item.url, setHistory);
                }
                if (alive.current) {
                    setSelectedBatch(items[0].commerce!.batchId);
                    const waitingForAnalysis = items.filter(item => item.status === 'generating' && (item.commerce?.phase === 'queued' || item.commerce?.phase === 'analyzing')).length;
                    setBusy(waitingForAnalysis
                        ? `批量分析 ${items.length - waitingForAnalysis} / ${items.length}`
                        : `批量出图 ${items.filter(item => item.status === 'completed').length} / ${items.length}`);
                }
            }, { owner: owner.current, chatConfig, cachedAnalyses, signal: analysisController.current.signal,
                referenceIndex: single ? original?.referenceIndex : undefined, batchId: single ? original?.batchId : undefined,
                originId: full?.id, stopped: () => stop.current });
            if (alive.current) setNotice(`已完成 ${output.filter(item => item.status === 'completed').length} / ${output.length} 张，记录已保存。`);
        } catch (error) { if (alive.current) setNotice(errorText(error)); }
        finally { analysisController.current = null; if (alive.current) setGenerating(false); end(); }
    };
    const download = (items: HistoryItem[]) => action('正在下载原图…', async () => {
        const { downloadLightboxToUserFolder, downloadBlobToUserFolder } = await import('../../utils/lightboxDownload');
        if (items.length === 1) {
            const item = items[0], result = await downloadLightboxToUserFolder(item.originalUrl || item.url, `爆款复刻-${item.id}`, 'image', { assetId: item._assetId });
            if (!result.ok) throw new Error(result.error || '下载未完成。'); setNotice(result.hint); return;
        }
        const { default: JSZip } = await import('jszip'), zip = new JSZip();
        for (const [index, item] of items.entries()) { const file = await readMotionAssetFile(motionHistoryAsset(item)); zip.file(`${index + 1}-${file.name.slice(-60)}`, file); }
        const result = await downloadBlobToUserFolder(await zip.generateAsync({ type: 'blob' }), `爆款复刻-${Date.now()}.zip`, 'image');
        if (!result.ok) throw new Error(result.error || '下载未完成。'); setNotice(result.hint);
    });
    const remove = (items: HistoryItem[]) => {
        if (locked.current) return;
        const ids = new Set(results.filter(attempt => items.some(item => item.commerce?.batchId === attempt.commerce?.batchId
            && item.commerce?.referenceIndex === attempt.commerce?.referenceIndex)).map(attempt => attempt.id));
        addDeletedHistoryIds(ids);
        setOlder(values => values.filter(item => !ids.has(item.id)));
        setHistory(values => values.filter(item => !ids.has(item.id)));
        setNotice('已删除生成记录。');
    };
    const imageSlot = (target: Slot, label: string, max: number) => <section onDragOver={e => { e.preventDefault(); e.stopPropagation(); }} onDrop={e => { e.preventDefault(); e.stopPropagation(); if (e.dataTransfer.files.length) void addFiles(Array.from(e.dataTransfer.files), target); }}>
        <div className="id-section-title"><strong>{tUi(label)}</strong><div className="ec-input-actions"><small>{draft[target].length} / {max}</small>{draft[target].length > 0 && <button type="button" disabled={!!busy} aria-label={tUi(`清空${label}`)} onClick={() => patch({ [target]: [] })}><Trash2 size={12} />{tUi('清空')}</button>}</div></div>
        {draft[target].length > 0 ? <div className="ec-input-grid">{draft[target].map((media, index) => <div key={`${media.assetId || media.url}-${index}`}><MediaImage media={media} /><span>{index + 1}</span><button type="button" aria-label={tUi(`移除${label} ${index + 1}`)} disabled={!!busy} onClick={() => patch({ [target]: draft[target].filter((_, i) => i !== index) })}><X size={12} /></button></div>)}{draft[target].length < max && <button type="button" className="ec-add-image" disabled={!!busy} aria-label={tUi(`添加${label}`)} title={tUi(`添加${label}，也可拖拽图片到这里`)} onClick={() => upload(target)}><Plus size={24} strokeWidth={1.5} /></button>}</div>
            : <button type="button" className="id-upload ec-upload" disabled={!!busy} onClick={() => upload(target)}><Upload size={17} />{tUi(`上传${label}`)}<small>{tUi('或拖拽图片到这里')}</small></button>}
        <div className="id-input-caption"><small>{tUi(target === 'products' ? '同一商品的不同角度' : '每张参考图对应一张结果')}</small><button type="button" disabled={!!busy || draft[target].length >= max} onClick={() => { setQuery(''); setLimit(60); setPicker(target); }}>{tUi('从画布 / 历史选择')}</button></div>
    </section>;
    const select = (key: 'imageType' | 'country' | 'language' | 'ratio', label: string, options: { value: string; label: string }[]) => <div><label>{tUi(label)}</label><NodeParamDropdown scopeId="commerce" dropdownType={key} value={draft[key]} options={options} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} className="id-option" buttonClassName="id-option-trigger" ariaLabel={tUi(label)} menuPlacement="auto" onSelect={value => patch(key === 'imageType' ? { imageType: value as CommerceDraft['imageType'], ratio: value === 'a_plus' ? '970:600' : '1:1' } : { [key]: value })} /></div>;
    if (!host) return null;
    return createPortal(<section className={`id-workspace ec-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('爆款复刻')}>
        <header className="id-header"><button type="button" className="id-icon-button" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('爆款复刻')}</h1><p>{tUi('电商创作 · 商品身份不变，让参考设计为你所用')}</p></div><button type="button" aria-pressed={showRecords} onClick={() => setShowRecords(value => !value)}><History size={15} />{tUi(showRecords ? '返回结果' : '生成记录')}</button></header>
        <div className="id-body"><main className="id-main">
            <div className="id-preview-heading"><div><ShoppingBag size={16} /><strong>{tUi(showRecords ? '生成记录' : '商品套图')}</strong></div>{!showRecords && current.length > 0 && <span className="ec-count">{completed.length} / {current.length} {tUi('张')}</span>}</div>
            {showRecords ? <div className="ec-records">{batches.slice(0, limit).map(item => { const group = commerceBatchItems(results, item.commerce!.batchId); return <button type="button" key={item.id} disabled={!!busy} onClick={() => void action('正在恢复参数…', async () => { await restore(item); })}><ShoppingBag size={20} /><div><strong>{new Date(item.timestamp || item.startTime || 0).toLocaleString()}</strong><small>{group.filter(value => value.status === 'completed').length} / {group.length} · {item.commerce!.draft.ratio} · {MARKETS.find(value => value.value === item.commerce!.draft.country)?.label}</small></div><ArrowUpRight size={15} /></button>; })}{batches.length > limit && <button type="button" onClick={() => setLimit(value => value + 60)}>{tUi('显示更多')}</button>}{!batches.length && <p>{tUi(loading ? '正在读取记录…' : '暂无生成记录')}</p>}</div>
            : current.length ? <><div className="ec-results">{current.map(item => {
                const recipe = item.commerce!;
                const index = recipe.referenceIndex + 1;
                const done = item.status === 'completed';
                const running = item.status === 'generating';
                const hasResult = done || Boolean(item.url);
                const reference = recipe.draft.references[recipe.referenceIndex];
                const status = recipe.phase === 'rendering' && !item.remoteTaskId && !item.progress
                    ? '正在提交出图' : commercePhaseLabel(recipe.phase);
                const entry = hasResult ? studioHistoryImageEntry(item) : null;
                return <article className="ec-result" key={`${recipe.batchId}:${recipe.referenceIndex}`} aria-label={tUi(`第 ${index} 张`)}>
                    <div className="ec-result-image" style={{ aspectRatio: (item.ratio || recipe.draft.ratio || '1:1').replace(':', '/') }}>
                        {entry ? <button type="button" className="ec-image-button" onPointerEnter={preloadLightbox} onFocus={preloadLightbox}
                            aria-label={tUi(`查看第 ${index} 张成品`)} onClick={e => setPreview(studioMediaPreview(entry, e.currentTarget, { title: '爆款复刻', prompt: item.prompt }))}>
                            <StudioGenerationMedia entry={entry} thumbnailOnly={done} />
                        </button> : reference && <MediaImage media={reference} />}
                    </div>
                    {!done && <div className="ec-result-status">
                        {running ? recipe.phase === 'rendering' && Boolean(item.progress)
                            ? <ToolGenerationProgress progress={item.progress || 0} label={tUi(status)} />
                            : <span role="status">{index} · {tUi(status)}</span>
                            : <div className="ec-result-failure">
                                <span role="status">{index} · {item.errorMsg || tUi('未完成')}</span>
                                <button type="button" disabled={!!busy} title={tUi(busy ? '本轮结束后可重试' : '使用右侧所选模型重试此张')}
                                    onClick={() => void submit(item, true)}><RotateCcw size={12} />{tUi('重试此张')}</button>
                            </div>}
                    </div>}
                    {(!running || recipe.analysis || item.remoteTaskId) && <details className="ec-result-menu" key={item.id}>
                        <summary aria-label={tUi(`第 ${index} 张任务详情`)} title={tUi('任务详情')}><MoreHorizontal size={16} /></summary>
                        <div className="ec-result-menu-panel">
                            {!running && <div className="ec-result-actions">
                                {done && <button type="button" disabled={!!busy} onClick={() => void action('正在打开改图…', async () => {
                                    const source = await interiorMediaUrl({ name: '爆款复刻', url: item.originalUrl || item._ossRemoteUrl || item.url, assetId: item._assetId, width: item.width || 1, height: item.height || 1 });
                                    openStudioToolboxImage(source, source);
                                })}>{tUi('继续改图')}</button>}
                                {done && <button type="button" disabled={!!busy} onClick={() => void submit(item, true)}><RotateCcw size={12} />{tUi('重做此张')}</button>}
                                {hasResult && <button type="button" disabled={!!busy} onClick={() => void download([item])}><Download size={12} />{tUi('下载')}</button>}
                                <button type="button" disabled={!!busy} aria-label={tUi('删除此记录')} onClick={() => remove([item])}><Trash2 size={12} /></button>
                            </div>}
                            {recipe.analysis && <details className="ec-task ec-analysis"><summary>{tUi('参考图分析')} · {recipe.analysis.modelName}</summary>
                                {Object.entries(recipe.analysis.blueprint).map(([key, value]) => <p key={key}><strong>{tUi(({ layout: '版式', product: '商品位置', lighting: '光影', palette: '配色', typography: '文字排版', text: '参考文案' } as Record<string, string>)[key] || key)}</strong>{value}</p>)}
                            </details>}
                            {item.remoteTaskId && <details className="ec-task"><summary>{tUi('远程任务')}</summary><code>{item.remoteTaskId}</code></details>}
                        </div>
                    </details>}
                </article>;
            })}</div><div className="ec-batch-actions"><button type="button" disabled={!!busy} onClick={() => void submit(batches.find(item => item.commerce?.batchId === batchId) || current[0])}><RotateCcw size={14} />{tUi('整组重做')}</button><button type="button" disabled={!!busy || !completed.length} onClick={() => void download(completed)}><Download size={14} />{tUi('下载整组')}</button><button type="button" disabled={!!busy || !completed.length || !onSendToCanvas} onClick={() => void action('正在发送到画布…', async () => { if (await onSendToCanvas?.(completed) === false) throw new Error('未能发送到画布，请重试。'); setNotice('已发送到画布。'); })}><ArrowUpRight size={14} />{tUi('发送到画布')}</button><button type="button" disabled={!!busy} onClick={() => remove(current)}><Trash2 size={14} />{tUi('删除整组')}</button></div></>
            : <div className="id-stage"><div className="id-empty"><ShoppingBag strokeWidth={.8} /><strong>{tUi('把参考设计，变成你的商品套图')}</strong><p>{tUi('添加商品原图与参考图，选择市场、文字语言和尺寸。每张参考图单独生成，结果自动保存。')}</p><button type="button" disabled={!!busy} onClick={() => upload('products')}><ImagePlus size={16} />{tUi('添加商品图')}</button></div></div>}
        </main><aside className="id-sidebar"><div className="id-settings">{imageSlot('products', '商品原图', 5)}{imageSlot('references', '参考图', 10)}
            <section><div className="id-toggle-row"><span id="commerce-requirement">{tUi('参考要求（选填）')}</span><button type="button" role="switch" aria-labelledby="commerce-requirement" aria-checked={draft.requirementEnabled} disabled={!!busy} onClick={() => patch({ requirementEnabled: !draft.requirementEnabled })}><i /></button></div>{draft.requirementEnabled && <><textarea aria-label={tUi('参考要求')} disabled={!!busy} maxLength={300} placeholder={tUi('例如：保留版式，标题换成我的商品卖点')} value={draft.requirement} onChange={e => patch({ requirement: e.target.value })} /><p className="id-hint">{draft.requirement.length} / 300</p></>}</section>
            <section><div className="id-section-title"><strong>{tUi('生成设置')}</strong></div><div className="id-select-grid">{select('imageType', '图片类型', [{ value: 'product', label: '商品图' }, { value: 'a_plus', label: 'A+详情页' }])}{select('country', '目标市场', MARKETS)}{select('language', '文字语言', LANGUAGES)}{select('ratio', '图片比例', commerceRatioOptions(draft.imageType))}</div><p className="id-hint">{tUi('图片类型只切换默认尺寸；市场和文字语言可自由组合。')}</p></section>
        </div><footer className="id-generate">
            <div className="ec-model-label">{tUi('分析模型')}<small>{tUi('理解参考图')}</small></div>
            <div className="id-model-row"><ChatModelDropdown scopeId="commerce" dropdownType="commerce-chat" value={chat?.id || draft.chatModel} models={chats} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={chatModel => patch({ chatModel, chatGroup: PLATFORM_GROUP_AUTO })} logoKind="chat" className="id-model-picker" showChannelBar channelKind="chat" menuPlacement="above" buttonTitle={tUi('LLM 分析模型')} disabled={!!busy} />{chat && shouldShowGatewayKeyPicker(chat, apiConfigManager.getGlobalBaseUrl()) && <PlatformGroupPicker modelId={chat.id} modelConfigId={chat.id} modelName={chat.modelName} platformGroup={draft.chatGroup} onGroupChange={chatGroup => patch({ chatGroup })} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" menuPlacement="above" showModelKeyOption persistModelSettings={false} disabled={!!busy} />}</div>
            <div className="ec-model-label">{tUi('出图模型')}<small>{tUi('生成商品套图')}</small></div>
            <div className="id-model-row"><ChatModelDropdown scopeId="commerce" value={model?.id || draft.model} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={model => patch({ model, platformGroup: PLATFORM_GROUP_AUTO })} logoKind="image" className="id-model-picker" showChannelBar channelKind="gen" menuPlacement="above" disabled={!!busy} />{model && <PlatformGroupPicker modelId={model.id} modelConfigId={model.id} modelName={model.modelName} platformGroup={draft.platformGroup} onGroupChange={platformGroup => patch({ platformGroup })} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" persistModelSettings={false} disabled={!!busy} />}</div>
            <button type="button" className="id-primary" disabled={!!busy || !model || !chat || !!problem} onClick={() => void submit()}>{generating ? <Loader2 size={16} className="id-spin" /> : <ShoppingBag size={16} />}{tUi(generating ? busy : `生成 ${draft.references.length || ''} 张套图`)}</button>
            {generating && <button type="button" className="ec-stop" onClick={() => { stop.current = true; setNotice('当前已提交任务继续等待，后续图片不再提交。'); }}>{tUi('停止后续生成')}</button>}
            <p className="id-hint">{tUi(!model ? '请在 API 接入中启用 Gemini 3、GPT Image 或 Seedream 多图编辑模型。' : !chat ? '请在 API 接入中启用支持图片输入的 LLM 分析模型。' : problem || '最多 10 张参考图，同时分析最多 3 张。整组分析结束后批量出图。')}</p>{notice && <p className="id-notice" role="status">{notice}</p>}
        </footer></aside></div>
        <input ref={fileInput} hidden type="file" multiple accept="image/png,image/jpeg,image/webp" aria-label={tUi('电商图片上传')} onChange={e => { const files = Array.from(e.target.files || []); e.target.value = ''; if (files.length) void addFiles(files, fileTarget.current); }} />
        <dialog ref={dialog} className="id-picker" onCancel={() => setPicker(null)} onClick={e => { if (e.target === e.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'products' ? '选择商品原图' : '选择参考图')}</strong><button type="button" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={17} /></button></header><div className="id-picker-tabs">{(['history', 'canvas'] as const).map(tab => <button type="button" key={tab} aria-pressed={pickerTab === tab} onClick={() => setPickerTab(tab)}>{tUi(tab === 'history' ? '历史图片' : '当前画布')}</button>)}</div><input aria-label={tUi('搜索图片')} value={query} placeholder={tUi('搜索图片')} onChange={e => { setQuery(e.target.value); setLimit(60); }} /><div className="id-picker-grid">{picker && shown.slice(0, limit).map(asset => <button type="button" key={asset.id} disabled={!!busy} onClick={() => void chooseAsset(asset)}>{asset.history ? <StudioGenerationMedia entry={studioHistoryImageEntry(asset.history)} thumbnailOnly /> : <img src={asset.thumbnail} alt="" loading="lazy" />}<span>{asset.name}</span></button>)}</div>{shown.length > limit && <button type="button" onClick={() => setLimit(value => value + 60)}>{tUi('显示更多')}</button>}{!shown.length && <p>{tUi('暂无图片，可先上传素材。')}</p>}</dialog>
        {preview && createPortal(<LightboxHost item={preview.item} openingMotion={preview.motion} quickOpen showPromptCopy={false} onClose={() => setPreview(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
