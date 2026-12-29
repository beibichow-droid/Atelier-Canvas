import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Diamond, Download, History, ImagePlus, Loader2, Maximize2, Plus, Trash2, Upload, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config';
import { getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { StudioGenerationMedia, studioHistoryImageEntry, studioMediaPreview } from '../../app/studioShell/StudioGenerationMedia';
import { LightboxHost, preloadLightbox } from '../../app/LightboxHost';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile } from '../../app/studioShell/studioMotionAssets';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { platformGroupForSavedApiKey, savedApiKeyIdFromPlatformGroup } from '../../utils/savedApiKeys';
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
import { createFlowStep, FLOW_KINDS, flowProblem, flowPromptLines, flowSummary, MAX_FLOW_PIXELS, parseFlowDraft, type FlowDraft, type FlowKind, type FlowStep } from './assetFlow';
import { pixelsToPng, runAssetFlow } from './assetFlowRuntime';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './assetFlow.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_asset_flow_v1');
const loadDraft = () => { try { return parseFlowDraft(localStorage.getItem(draftKey())); } catch { return parseFlowDraft(null); } };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const mediaEntry = (media: MatteMedia) => ({ id: media.assetId || '', createdAt: 0, content: media.url, originalUrl: media.url, assetId: media.assetId, thumbnailUrl: media.thumbnailUrl || '', generatedImages: [], mediaType: 'image' as const });
const kindLabel = (kind: FlowKind) => FLOW_KINDS.find(item => item.id === kind)!.label;

export default function AssetFlowWorkspace({ host, apiConfigs, runEditImage, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); useOpenRouterSendPlatform();
    const { isDark } = useStudioContentTheme();
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [results, setResults] = useState<HistoryItem[]>([]), [selected, setSelected] = useState(0), [unsaved, setUnsaved] = useState<HistoryItem[] | null>(null);
    const [busy, setBusy] = useState(''), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<'input' | 'results' | null>(null), [tab, setTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [limit, setLimit] = useState(48), [revision, setRevision] = useState(0);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const fileInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null);
    const lock = useRef(false), alive = useRef(true), abort = useRef<AbortController | null>(null), owner = useRef(`asset-flow-${crypto.randomUUID()}`), urls = useRef<string[]>([]);
    const patch = (value: Partial<FlowDraft>) => { if (!lock.current) setDraft(previous => ({ ...previous, ...value })); };
    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current) throw new Error('斜视与散切正在处理，请完成后再切换存储位置。'); saveDraft(); }), []);
    useEffect(() => {
        const refresh = () => setRevision(value => value + 1);
        const unsubscribe = apiConfigManager.subscribe(refresh);
        const changed = () => { setDraft(loadDraft()); setResults([]); setUnsaved(null); setOlder([]); setPicker(null); setLightbox(null); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => { unsubscribe(); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed); };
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
    const models = useMemo(() => buildEditImageConfigList(apiConfigs.filter(config => config.enabled !== false)), [apiConfigs, revision]);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()]))
        .filter(item => item.type === 'image' && item.status === 'completed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history]);
    const sessions = records.filter(item => item.studioTool === 'asset-flow' && item.assetFlow && (item.prompt || '').toLowerCase().includes(query.toLowerCase()));
    const assets = (tab === 'canvas' ? motionCanvasAssets(picker === 'input' ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset)).filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const active = draft.steps.find(step => step.id === draft.activeId) || draft.steps[0];
    const config = models.find(model => model.id === active?.modelId) || models[0];
    const ratios = getRatiosForModel(config?.id || '');
    const resolutions = config?.resolutions?.length ? config.resolutions : getResolutionsForModel(config?.id || '');
    const ratio = ratios.includes(active?.ratio || '') ? active!.ratio : ratios[0] || '1:1';
    const resolution = resolutions.includes(active?.resolution || '') ? active!.resolution : resolutions[0] || '2K';
    const selectedKeyId = active?.savedApiKeyId || savedApiKeyIdFromPlatformGroup(active?.group || '');
    const keyValue = selectedKeyId ? platformGroupForSavedApiKey(selectedKeyId) : active?.group === 'auto' ? PLATFORM_GROUP_AUTO : active?.group || PLATFORM_GROUP_AUTO;
    const lines = active?.kind === 'draw' ? flowPromptLines(active.prompt, active.lineByLine) : [];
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
    const updateStep = (id: string, value: Partial<FlowStep>) => patch({ steps: draft.steps.map(step => step.id === id ? { ...step, ...value } : step) });
    const addStep = (kind: FlowKind) => {
        const step = createFlowStep(kind);
        if (kind === 'draw' && config) step.modelId = config.id;
        patch({ steps: [...draft.steps, step], activeId: step.id });
    };
    const moveStep = (id: string, direction: -1 | 1) => {
        const index = draft.steps.findIndex(step => step.id === id), next = index + direction;
        if (index < 0 || next < 0 || next >= draft.steps.length) return;
        const steps = draft.steps.slice();
        [steps[index], steps[next]] = [steps[next], steps[index]];
        patch({ steps });
    };
    const importFile = async (file: File) => {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('请选择 PNG、JPG 或 WebP 图片。');
        if (!file.size || file.size > 36 * 1024 * 1024) throw new Error('图片需大于 0 且不超过 36 MB。');
        const bitmap = await createImageBitmap(file).catch(() => { throw new Error('无法读取这张图片。'); });
        const { width, height } = bitmap; bitmap.close();
        if (width * height > MAX_FLOW_PIXELS) throw new Error('图片超过 419 万像素，请缩小后重试。');
        const media = await storeMatteMedia(file, file.name, crypto.randomUUID(), width, height);
        if (alive.current) { patch({ source: media }); setPicker(null); }
    };
    const saveResults = async (pending: HistoryItem[], blobs: { blob: Blob; thumbnail: Blob }[]) => {
        const saved: HistoryItem[] = [];
        for (let index = 0; index < pending.length; index++) {
            const file = blobs[index], media = await storeMatteMedia(file.blob, `斜视与散切-${index + 1}`, pending[index].id, pending[index].width!, pending[index].height!, file.thumbnail);
            saved.push({ ...pending[index], url: media.url, originalUrl: media.url || undefined, _assetId: media.assetId, thumbnailUrl: media.thumbnailUrl, _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId });
        }
        if (!alive.current) return;
        setResults(saved);
        setHistory(items => [...saved, ...items.filter(item => !saved.some(next => next.id === item.id))]);
        await persistHistoryToStorage(saved, { force: true });
        urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current = [];
        if (alive.current) { setUnsaved(null); setNotice('结果和步骤已保存到图片历史。'); }
    };
    const run = () => void action('正在处理素材流程…', async () => {
        const snapshot = parseFlowDraft(JSON.stringify(draftRef.current));
        snapshot.steps = snapshot.steps.map(step => step.kind === 'draw' ? { ...step, modelId: (models.find(model => model.id === step.modelId) || models[0])?.id || step.modelId, ratio: step.id === active?.id ? ratio : step.ratio, resolution: step.id === active?.id ? resolution : step.resolution } : step);
        const missingModel = snapshot.steps.some(step => step.kind === 'draw') && !models.length ? '请先在 API 接入中配置图像模型。' : '';
        const problem = flowProblem(snapshot) || missingModel;
        if (problem) throw new Error(problem);
        const controller = new AbortController(); abort.current = controller; setProgress(0);
        const images = await runAssetFlow(snapshot, models, runEditImage, controller.signal, value => { if (alive.current) setProgress(value); });
        if (!alive.current) return;
        const batchId = crypto.randomUUID(), note = snapshot.steps.filter(step => step.kind === 'draw').map(step => flowPromptLines(step.prompt, step.lineByLine)[0] || '').filter(Boolean).join(' / ');
        const files = [];
        for (const image of images) files.push(await pixelsToPng(image));
        const pending = files.map((file, index) => {
            const url = URL.createObjectURL(file.blob), thumb = URL.createObjectURL(file.thumbnail); urls.current.push(url, thumb);
            const item: HistoryItem = { id: crypto.randomUUID(), type: 'image', status: 'completed', progress: 100, url, thumbnailUrl: thumb, width: images[index].width, height: images[index].height,
                prompt: `${flowSummary(snapshot)}${note ? ` · ${note}` : ''}`, modelName: snapshot.steps.some(step => step.kind === 'draw') ? (config?.modelName || '图像模型') : '斜视与散切 · 本地', studioTool: 'asset-flow',
                assetFlow: { draft: snapshot, batchId, index, count: files.length, note }, ...teachingTag(), ...createHistoryTimeFields() };
            return item;
        });
        setResults(pending); setSelected(0); setUnsaved(pending);
        await saveResults(pending, files);
    });
    const restore = (item: HistoryItem) => void action('正在恢复处理记录…', async () => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }; full.prompt = await resolveHistoryItemPrompt(full);
        const recipe = full.assetFlow; if (!recipe) return;
        const siblings = records.filter(entry => entry.assetFlow?.batchId === recipe.batchId).sort((a, b) => (a.assetFlow?.index || 0) - (b.assetFlow?.index || 0));
        if (alive.current) { setDraft(parseFlowDraft(JSON.stringify(recipe.draft))); setResults(siblings.length ? siblings : [full]); setSelected(0); setUnsaved(null); setPicker(null); setNotice('已恢复输入图、步骤和结果。'); }
    });
    const current = results[selected] || results[0];
    const download = (all = false) => void action('正在下载 PNG…', async () => {
        const chosen = all ? results : current ? [current] : [];
        if (!chosen.length) return;
        if (chosen.length === 1) {
            const saved = await downloadBlobToUserFolder(await matteOriginalBlob({ url: chosen[0].originalUrl || chosen[0].url, assetId: chosen[0]._assetId, thumbnailUrl: chosen[0].thumbnailUrl, name: '斜视与散切.png', width: chosen[0].width || 1, height: chosen[0].height || 1 }), `斜视与散切-${chosen[0].width}x${chosen[0].height}.png`, 'image');
            if (!saved.ok) throw new Error(saved.error || '下载未完成。');
            if (alive.current) setNotice(saved.hint); return;
        }
        const { default: JSZip } = await import('jszip'), zip = new JSZip();
        for (let index = 0; index < chosen.length; index++) zip.file(`${String(index + 1).padStart(2, '0')}.png`, await matteOriginalBlob({ url: chosen[index].originalUrl || chosen[index].url, assetId: chosen[index]._assetId, thumbnailUrl: chosen[index].thumbnailUrl, name: `${index}.png`, width: chosen[index].width || 1, height: chosen[index].height || 1 }));
        const saved = await downloadBlobToUserFolder(await zip.generateAsync({ type: 'blob' }), '斜视与散切.zip', 'image');
        if (!saved.ok) throw new Error(saved.error || '下载未完成。');
        if (alive.current) setNotice(saved.hint);
    });
    const numberField = (label: string, value: number, min: number, max: number, onChange: (value: number) => void) => <label key={label}>{tUi(label)}<input type="number" aria-label={tUi(label)} disabled={!!busy} min={min} max={max} value={value} onChange={event => onChange(Math.max(min, Math.min(max, Math.round(Number(event.target.value) || min))))} /></label>;
    if (!host) return null;
    const problem = flowProblem(draft);
    return createPortal(<section className={`ed-workspace im-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('斜视与散切')}>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={fileInput} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void action('正在保存输入图…', () => importFile(file)); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('斜视与散切')}</h1><p>{tUi('游戏')} <span>/</span> {tUi('菱形、散图、收条，按需出图')}</p></div><button disabled={!!busy} onClick={() => setPicker('results')}><History size={15} />{tUi('处理记录')}</button></header>
        <div className="ed-body"><main className="ed-main">
            <div className="ed-stage-head"><strong>{results.length ? `${results.length} ${tUi('张结果')}` : tUi('等待运行')}</strong><small>{current ? `${current.width} × ${current.height}` : draft.source ? `${draft.source.width} × ${draft.source.height}` : ''}</small></div>
            <div className="im-stage im-bg-checker">{busy && progress > 0 && !results.length ? <ToolGenerationProgress label={tUi(busy)} progress={progress} /> : results.length ? <div className="af-results" aria-label={tUi('流程结果')}>{results.map((item, index) => <button key={item.id} aria-pressed={index === selected} disabled={!!busy} onClick={() => setSelected(index)} onDoubleClick={event => setLightbox(studioMediaPreview(studioHistoryImageEntry(item), event.currentTarget, { title: '斜视与散切', prompt: item.prompt }))}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{index + 1} / {item.width}×{item.height}</span></button>)}</div> : draft.source ? <button className="im-preview" disabled={!!busy} aria-label={tUi('放大查看原图')} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => setLightbox(studioMediaPreview(mediaEntry(draft.source!), event.currentTarget, { title: '输入原图' }))}><StudioGenerationMedia thumbnailOnly entry={mediaEntry(draft.source)} /><span><Maximize2 size={13} />{tUi('查看原图')}</span></button> : <div className="im-empty"><Diamond size={42} strokeWidth={1} /><strong>{tUi('把方块、散图和横条收成可用素材')}</strong><p>{tUi('裁剪、缩放、去背和像素整理仍用原来的工具。')}</p><small>{tUi('这里只做斜视、散切、收条、统一画布，以及按当前模型出图。')}</small></div>}</div>
            <div className="im-toolbar">{current && <><button disabled={!!busy} onPointerEnter={preloadLightbox} onClick={event => setLightbox(studioMediaPreview(studioHistoryImageEntry(current), event.currentTarget, { title: '斜视与散切', prompt: current.prompt }))}><Maximize2 size={14} />{tUi('查看原图')}</button><button disabled={!!busy || !!unsaved} onClick={() => download()}><Download size={14} />PNG</button>{results.length > 1 && <button disabled={!!busy || !!unsaved} onClick={() => download(true)}>{tUi('全部 ZIP')}</button>}<button disabled={!!busy || !!unsaved || !onSendToCanvas} onClick={() => void action('正在发送到画布…', async () => { await onSendToCanvas?.(results); if (alive.current) setNotice('已发送到画布。'); })}><ArrowUpRight size={14} />{tUi('发送到画布')}</button></>}</div>
            <p className="ed-stage-note">{tUi('步骤从上到下执行。上一张的结果会交给下一步；切开后，后面的步骤会逐张处理。')}</p>
        </main><aside className="ed-sidebar"><div className="ed-settings">
            <section><div className="ed-section-heading"><strong>{tUi('输入图')}</strong>{draft.source && <button className="ed-icon" disabled={!!busy} aria-label={tUi('移除输入图')} onClick={() => patch({ source: undefined })}><X size={13} /></button>}</div>
                <button className="ed-upload" disabled={!!busy} onClick={() => fileInput.current?.click()} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) void action('正在保存输入图…', () => importFile(file)); }}>{draft.source ? <StudioGenerationMedia thumbnailOnly entry={mediaEntry(draft.source)} /> : <ImagePlus size={22} strokeWidth={1.3} />}</button>
                <div className="ed-input-actions"><button disabled={!!busy} onClick={() => fileInput.current?.click()}><Upload size={12} />{tUi('上传')}</button><button disabled={!!busy} onClick={() => { setTab('history'); setPicker('input'); }}>{tUi('从素材选')}</button></div>
                <small className="im-input-name">{draft.source?.name || 'PNG / JPG / WebP'}</small>
            </section>
            <section><div className="ed-section-heading"><strong>{tUi('步骤')}</strong><small>{draft.steps.length}/6</small></div>
                <div className="af-steps">{draft.steps.map((step, index) => <div className="af-step" key={step.id}><button disabled={!!busy} aria-pressed={step.id === active?.id} onClick={() => patch({ activeId: step.id })}>{index + 1}. {tUi(kindLabel(step.kind))}</button><div className="af-step-actions"><button disabled={!!busy || index === 0} aria-label={tUi('上移')} onClick={() => moveStep(step.id, -1)}><ArrowUp size={12} /></button><button disabled={!!busy || index === draft.steps.length - 1} aria-label={tUi('下移')} onClick={() => moveStep(step.id, 1)}><ArrowDown size={12} /></button><button disabled={!!busy} aria-label={tUi('删除步骤')} onClick={() => { const steps = draft.steps.filter(item => item.id !== step.id); patch({ steps, activeId: steps[0]?.id || '' }); }}><Trash2 size={12} /></button></div></div>)}</div>
                {draft.steps.length < 6 && <div className="af-kinds">{FLOW_KINDS.map(kind => <button key={kind.id} disabled={!!busy} onClick={() => addStep(kind.id)}><Plus size={12} />{tUi(kind.label)}</button>)}</div>}
            </section>
            {active && <section><strong>{tUi(kindLabel(active.kind))}</strong><p className="ed-hint">{tUi(FLOW_KINDS.find(kind => kind.id === active.kind)!.hint)}</p>
                {active.kind === 'draw' && <>
                    <textarea className="ed-textarea" aria-label={tUi('生图提示词')} rows={5} maxLength={4000} disabled={!!busy} value={active.prompt} placeholder={tUi(active.lineByLine ? '一行一条画面，空行会跳过。\n像素骑士正面站立，平涂，单色背景\n同一骑士迈出一步，服装保持不变' : '写成一段画面说明。例如：一块可拼接的石板地砖，边缘干净，没有文字。')} onChange={event => updateStep(active.id, { prompt: event.target.value })} />
                    <label className="ed-check"><input type="checkbox" disabled={!!busy} checked={active.lineByLine} onChange={event => updateStep(active.id, { lineByLine: event.target.checked })} />{tUi('一行一个提示词')}</label>
                    <label className="ed-check"><input type="checkbox" disabled={!!busy} checked={active.useUpstream} onChange={event => updateStep(active.id, { useUpstream: event.target.checked })} />{tUi('用上游图片做参考')}</label>
                    <p className="ed-hint">{tUi(active.lineByLine ? `当前 ${lines.length} 条，空行已跳过，最多 8 条。` : lines.length ? '整段说明会生成 1 张。' : '还没有提示词。')} {tUi(active.useUpstream ? '每张上游图都会按这些说明各出一张。' : '不参考上游时，用一张灰底把说明交给模型。')}</p>
                    {config ? <ChatModelDropdown scopeId="asset-flow" value={config.id} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={modelId => updateStep(active.id, { modelId })} dropdownType="asset-flow-model" className="ed-model-picker" logoKind="image" showChannelBar channelKind="gen" menuPlacement="above" disabled={!!busy} /> : <p className="ed-hint">{tUi('请先在 API 接入中配置图像模型。')}</p>}
                    <div className="ed-field"><span>{tUi('比例')}</span><NodeParamDropdown scopeId="asset-flow" dropdownType="ratio" ariaLabel={tUi('图片比例')} value={ratio} options={(ratios.length ? ratios : ['1:1']).map(value => ({ value, label: value === 'auto' ? '自动' : value }))} onSelect={value => updateStep(active.id, { ratio: value })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>
                    <div className="ed-field"><span>{tUi('分辨率')}</span><NodeParamDropdown scopeId="asset-flow" dropdownType="resolution" ariaLabel={tUi('分辨率')} value={resolution} options={(resolutions.length ? resolutions : ['2K']).map(value => ({ value, label: value }))} onSelect={value => updateStep(active.id, { resolution: value })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>
                    {config && <PlatformGroupPicker modelId={config.id} modelConfigId={config.id} modelName={config.modelName} uiResolution={resolution} platformGroup={keyValue} onGroupChange={value => { const savedApiKeyId = savedApiKeyIdFromPlatformGroup(value); updateStep(active.id, savedApiKeyId ? { savedApiKeyId } : { savedApiKeyId: '', group: value }); }} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" persistModelSettings={false} className="ed-key-picker" disabled={!!busy} />}
                </>}
                {active.kind === 'islands' && <div className="af-fields">{numberField('最小面积', active.minArea, 1, 10000, value => updateStep(active.id, { minArea: value }))}</div>}
                {active.kind === 'tighten' && <div className="af-fields">{numberField('边距', active.margin, 0, 64, value => updateStep(active.id, { margin: value }))}{numberField('帧距', active.gap, 0, 64, value => updateStep(active.id, { gap: value }))}</div>}
                {(active.kind === 'cells' || active.kind === 'tiles') && <div className="af-fields">{numberField('列', active.columns, 1, 16, value => updateStep(active.id, { columns: value }))}{numberField('行', active.rows, 1, 16, value => updateStep(active.id, { rows: value }))}{active.kind === 'cells' && numberField('格宽', active.cellWidth, 1, 512, value => updateStep(active.id, { cellWidth: value }))}{active.kind === 'cells' && numberField('格高', active.cellHeight, 1, 512, value => updateStep(active.id, { cellHeight: value }))}{active.kind === 'tiles' && numberField('重叠', active.overlap, 0, 256, value => updateStep(active.id, { overlap: value }))}</div>}
                {active.kind === 'twins' && <><label className="ed-check"><input type="checkbox" disabled={!!busy} checked={active.matchShape} onChange={event => updateStep(active.id, { matchShape: event.target.checked })} />{tUi('外形接近也视为同一帧')}</label>{active.matchShape && <div className="af-fields">{numberField('轮廓容差', active.tolerance, 0, 40, value => updateStep(active.id, { tolerance: value }))}</div>}</>}
            </section>}
        </div><footer className="ed-generate-panel"><button className="ed-primary" disabled={!!busy || !!problem || !!unsaved} onClick={run}>{busy ? <Loader2 size={16} className="ed-spin" /> : <Diamond size={16} />}{tUi(busy || '运行流程')}</button>{unsaved && <button disabled={!!busy} onClick={() => void action('正在重试保存…', async () => { const files = []; for (const item of unsaved) files.push({ blob: await matteOriginalBlob({ url: item.url, assetId: item._assetId, name: '结果.png', width: item.width || 1, height: item.height || 1 }), thumbnail: await (await fetch(item.thumbnailUrl || item.url)).blob() }); await saveResults(unsaved, files); })}>{tUi('重试保存结果')}</button>}<p className="ed-hint" role={busy ? 'status' : undefined}>{tUi(problem || '本地步骤不需要模型。只有「按提示出图」会调用当前画布的图像模型。')}</p>{notice && <p className="ed-notice" role="status">{tUi(notice)}</p>}</footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={event => { if (event.target === event.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '斜视与散切记录' : '选择输入图')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>
            {picker === 'input' && <div className="ed-segment">{(['history', 'canvas'] as const).map(value => <button key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>{tUi(value === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}
            <input className="ed-search" aria-label={tUi('搜索素材')} placeholder={tUi('搜索名称或提示词')} value={query} onChange={event => { setQuery(event.target.value); setLimit(48); }} />
            <div className="ed-picker-grid">{picker === 'results' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={!!busy} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{item.prompt}</span></button>) : assets.slice(0, limit).map(asset => <button key={asset.id} disabled={!!busy} onClick={() => void action('正在读取素材…', async () => importFile(await readMotionAssetFile(asset)))}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <img src={asset.thumbnail} alt="" />}<span>{asset.name}</span></button>)}</div>
            {!(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}
        </dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
