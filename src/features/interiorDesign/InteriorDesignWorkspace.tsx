import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Building2, Copy, Download, History, House, ImagePlus, Loader2, Paintbrush, Palette, Store, Sun, Trees, Upload, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { apiConfigManager } from '../../config';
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
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { useHorizontalWheelScroll } from '../../hooks/useHorizontalWheelScroll';
import { studioGenerationOptions } from '../../app/studioShell/studioGeneration';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { teachingDraftKey, teachingTag } from '../../utils/teachingMode';
import { createHistoryTimeFields } from '../../utils/historySort';
import { ensureHistorySqliteMigrated, filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority, persistHistoryToStorage } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { scheduleHistoryThumbnailSave } from '../../utils/scheduleHistoryThumbnailSave';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { DESIGN_TOOLS, OUTDOOR_OPTIONS, OUTDOOR_TOOLS, INTERIOR_DRAFT_KEY, INTERIOR_OPTIONS, designHasPrompt, designNeedsReference, interiorModelDraft, interiorProblem, interiorPrompt, materialOutputSize, parseInteriorDraft,
    type InteriorDraft, type InteriorMedia, type InteriorToolId } from './interiorDesign';
import { importInteriorImage, interiorMediaUrl, runInteriorDesign, storeInteriorResult } from './interiorDesignRuntime';
import './interiorDesign.css';

type Drafts = Record<InteriorToolId, InteriorDraft>;
type Picker = 'source' | 'reference' | 'results';
const ICONS = { 'interior-render': House, 'interior-style': Palette, 'interior-lighting': Sun, 'interior-outdoor': Building2,
    'outdoor-landscape': Trees, 'outdoor-renovation': House, 'outdoor-material': Paintbrush, 'outdoor-render': Sun, 'outdoor-style': Palette, 'outdoor-entrance': Store };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
function loadDrafts(): Drafts {
    let saved: Partial<Drafts> = {};
    try { saved = JSON.parse(localStorage.getItem(teachingDraftKey(INTERIOR_DRAFT_KEY)) || '{}') || {}; } catch { /* use defaults */ }
    return Object.fromEntries(DESIGN_TOOLS.map(tool => [tool.id, parseInteriorDraft(tool.id, saved[tool.id])])) as Drafts;
}
function MediaImage({ media }: { media: InteriorMedia | null }) {
    const [url, setUrl] = useState(''), [error, setError] = useState('');
    useEffect(() => {
        let active = true; setUrl(''); setError('');
        if (media) void interiorMediaUrl(media).then(value => { if (active) setUrl(value); }).catch(e => { if (active) setError(errorText(e)); });
        return () => { active = false; };
    }, [media]);
    return error ? <span role="status">{tUi(error)}</span> : url ? <img src={url} alt={media?.name || ''} /> : <ImagePlus size={24} strokeWidth={1.25} />;
}

export default function InteriorDesignWorkspace({ toolId, host, apiConfigs, runEditImage, history, setHistory, getCanvasNodes, onSelect, onBack, onSendToCanvas }: {
    toolId: InteriorToolId | null; host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner;
    history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>; getCanvasNodes: () => CanvasNode[];
    onSelect: (id: InteriorToolId) => void; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); useOpenRouterSendPlatform();
    const { isDark } = useStudioContentTheme();
    const lastTool = useRef<InteriorToolId>('interior-render'); if (toolId) lastTool.current = toolId;
    const tool = toolId || lastTool.current, info = DESIGN_TOOLS.find(item => item.id === tool)!, Icon = ICONS[tool];
    const outdoor = OUTDOOR_TOOLS.some(item => item.id === tool), category = '空间设计';
    const tools = DESIGN_TOOLS;
    const tabsRef = useRef<HTMLElement>(null); useHorizontalWheelScroll(tabsRef, tools.length > 3);
    const [drafts, setDrafts] = useState(loadDrafts), draftsRef = useRef(drafts); draftsRef.current = drafts;
    const [revision, setRevision] = useState(0), [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [busy, setBusy] = useState(''), [generating, setGenerating] = useState(false), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<Picker | null>(null), [pickerTab, setPickerTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]), [loadingHistory, setLoadingHistory] = useState(false), [query, setQuery] = useState(''), [limit, setLimit] = useState(60);
    const [selectedId, setSelectedId] = useState(''), [original, setOriginal] = useState(false);
    const [preview, setPreview] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const alive = useRef(true), locked = useRef(false), pendingId = useRef(''), owner = useRef(`interior-${crypto.randomUUID()}`);
    const fileInput = useRef<HTMLInputElement>(null), fileTarget = useRef<'source' | 'reference'>('source'), dialog = useRef<HTMLDialogElement>(null);
    const draft = drafts[tool];
    const outputSize = tool === 'outdoor-material' ? materialOutputSize(draft) : null;
    const models = useMemo(() => buildEditImageConfigList(apiConfigs.filter(item => item.enabled !== false)), [apiConfigs, revision]);
    const model = models.find(item => item.id === draft.model) || (!draft.model ? models[0] : undefined);
    const effective = model ? interiorModelDraft(draft, model) : draft;
    const prompt = interiorPrompt(tool, draft), problem = interiorProblem(tool, draft);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()]))
        .filter(item => item.type === 'image' && item.status === 'completed').sort((a, b) => (b.timestamp || b.startTime || 0) - (a.timestamp || a.startTime || 0)), [older, history]);
    const results = records.filter(item => item.studioTool === 'interior-design' && item.interiorDesign?.tool === tool);
    const selected = results.find(item => item.id === selectedId) || results[0];
    const assets = pickerTab === 'canvas' && picker !== 'results' ? motionCanvasAssets(picker ? getCanvasNodes() : [], 'image')
        : (picker === 'results' ? records.filter(item => item.studioTool === 'interior-design') : records).map(motionHistoryAsset);
    const shown = assets.filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const patch = (value: Partial<InteriorDraft>) => { if (!locked.current) setDrafts(current => ({ ...current, [tool]: { ...current[tool], ...value } })); };
    const saveDrafts = () => localStorage.setItem(teachingDraftKey(INTERIOR_DRAFT_KEY), JSON.stringify(draftsRef.current));
    useEffect(() => { try { saveDrafts(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [drafts]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (locked.current) throw new Error('设计工具正在处理，请完成后再切换存储位置。'); saveDrafts(); }), []);
    useEffect(() => {
        const refresh = () => setRevision(n => n + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        const changed = () => { setDrafts(loadDrafts()); setOlder([]); setSelectedId(''); setPicker(null); setNotice(''); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => { unsubscribe(); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed); };
    }, []);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false; setStudioBusy('canvas', owner.current, false);
            const id = pendingId.current;
            if (id) setHistory(items => items.map(item => item.id === id && item.status === 'generating'
                ? { ...item, status: 'failed', errorMsg: '设计工具已关闭，已停止等待；远程任务记录已保留。' } : item));
        };
    }, [setHistory]);
    useEffect(() => { setActiveDropdown(null); setNotice(''); setOriginal(false); }, [tool]);
    useEffect(() => {
        tabsRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [tool, host]);
    useEffect(() => { if (!host) { setPicker(null); setActiveDropdown(null); setPreview(null); } }, [host]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => {
        if (!picker) return;
        let active = true; setLoadingHistory(true); setQuery(''); setLimit(60);
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (active) setOlder(page.items); })
            .catch(e => { if (active) setNotice(errorText(e)); }).finally(() => { if (active) setLoadingHistory(false); });
        return () => { active = false; };
    }, [picker]);
    const begin = (label: string) => {
        if (locked.current) return false;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return false; }
        locked.current = true; setBusy(label); setNotice(''); setActiveDropdown(null); setStudioBusy('canvas', owner.current, true); return true;
    };
    const end = () => { locked.current = false; setStudioBusy('canvas', owner.current, false); if (alive.current) setBusy(''); };
    const action = async (label: string, run: () => Promise<void>) => {
        if (!begin(label)) return;
        try { await run(); } catch (e) { if (alive.current) setNotice(errorText(e)); } finally { end(); }
    };
    const importFile = (file: File, target: 'source' | 'reference') => action('正在保存图片…', async () => {
        const media = await importInteriorImage(file);
        if (alive.current) { setDrafts(current => ({ ...current, [tool]: { ...current[tool], [target]: media } })); setOriginal(true); setPicker(null); }
    });
    const upload = (target: 'source' | 'reference') => { fileTarget.current = target; fileInput.current?.click(); };
    const chooseAsset = (asset: MotionAsset) => action('正在读取原始图片…', async () => {
        if (picker === 'results' && asset.history) {
            const item = { ...asset.history, ...await lookupHistoryItemByIdFromAuthority(asset.id) }, recipe = item.interiorDesign;
            if (!alive.current) return;
            if (recipe && DESIGN_TOOLS.some(value => value.id === recipe.tool)) {
                setDrafts(current => ({ ...current, [recipe.tool]: parseInteriorDraft(recipe.tool, recipe.draft) })); onSelect(recipe.tool);
                setNotice('已恢复图片与设计参数。');
            }
            setSelectedId(item.id); setOriginal(false); setPicker(null); return;
        }
        if (picker !== 'source' && picker !== 'reference') return;
        const target = picker, media = await importInteriorImage(await readMotionAssetFile(asset));
        if (alive.current) { setDrafts(current => ({ ...current, [tool]: { ...current[tool], [target]: media } })); setOriginal(true); setPicker(null); }
    });
    const submit = async () => {
        if (problem) { setNotice(problem); return; }
        if (!model) { setNotice('请先接入并选择支持改图的图像模型。'); return; }
        if (!begin('正在准备设计…')) return;
        const snapshot = structuredClone({ ...effective, ratio: tool === 'outdoor-material' ? 'Auto' : effective.ratio }), config = { ...model, url: apiConfigManager.getResolvedModelBaseUrl(model.id) || model.url }, id = crypto.randomUUID(), started = Date.now();
        const pending: HistoryItem = { id, type: 'image', url: '', prompt: interiorPrompt(tool, snapshot), modelName: config.modelName,
            studioTool: 'interior-design', interiorDesign: { tool, draft: snapshot }, sourceNodeId: owner.current,
            status: 'generating', progress: 0, ratio: snapshot.ratio, ...teachingTag(), ...createHistoryTimeFields(started) };
        let remoteId = '';
        pendingId.current = id; setGenerating(true); setProgress(0); setOriginal(false);
        setDrafts(current => ({ ...current, [tool]: snapshot })); setHistory(items => [pending, ...items]);
        try {
            await ensureHistorySqliteMigrated();
            const generated = await runInteriorDesign(tool, snapshot, config, runEditImage, value => {
                if (!alive.current) return;
                const n = Math.max(0, Math.min(99, Math.round(value))); setProgress(n); setBusy('正在生成设计…');
                setHistory(items => items.map(item => item.id === id ? { ...item, progress: n } : item));
            }, remoteTaskId => { remoteId = remoteTaskId; setHistory(items => items.map(item => item.id === id ? { ...item, remoteTaskId } : item)); });
            if (!alive.current) return;
            setBusy('正在保存设计…');
            const output = await storeInteriorResult(generated.url, info.label, id, tool === 'outdoor-material' ? materialOutputSize(snapshot) || undefined : undefined);
            const completed: HistoryItem = { ...pending, ...output, remoteTaskId: remoteId || undefined, status: 'completed', progress: 100, durationMs: Date.now() - started,
                apiConfig: { modelId: config.id, baseUrl: config.url, apiKey: '' } };
            await persistHistoryToStorage([completed], { force: true });
            setHistory(items => items.map(item => item.id === id ? { ...completed, remoteTaskId: item.remoteTaskId } : item));
            scheduleHistoryThumbnailSave(id, completed.url, setHistory);
            if (alive.current) { setSelectedId(id); setProgress(100); setNotice('设计已完成，已保存到生成记录。'); }
        } catch (e) {
            const message = errorText(e); setHistory(items => items.map(item => item.id === id ? { ...item, status: 'failed', errorMsg: message } : item));
            if (alive.current) setNotice(message);
        } finally { pendingId.current = ''; if (alive.current) setGenerating(false); end(); }
    };
    const toggle = (key: 'addFixture' | 'addPerson' | 'closedSpace' | 'interiorLight' | 'colorRef' | 'autoPrompt' | 'motionBlur', label: string, hint: string) => <div className="id-toggle-row" key={key}>
        <div><span id={`id-${key}-label`}>{tUi(label)}</span><small>{tUi(hint)}</small></div><button type="button" role="switch" aria-labelledby={`id-${key}-label`} aria-checked={draft[key]} disabled={!!busy} onClick={() => patch({ [key]: !draft[key] })}><i /></button>
    </div>;
    const imageSlot = (target: 'source' | 'reference', label: string, hint: string) => <div className="id-input-image" onDragOver={e => { e.preventDefault(); e.stopPropagation(); }} onDrop={e => {
        e.preventDefault(); e.stopPropagation(); const file = e.dataTransfer.files[0]; if (file) void importFile(file, target);
    }}><div className="id-section-title"><strong>{tUi(label)}</strong>{draft[target] && <button type="button" aria-label={tUi(`移除${label}`)} disabled={!!busy} onClick={() => patch({ [target]: null })}><X size={13} /></button>}</div>
        <button className={`id-upload${draft[target] ? ' has-image' : ''}`} type="button" disabled={!!busy} onClick={() => upload(target)} aria-label={tUi(`上传${label}`)}>
            {draft[target] ? <><MediaImage media={draft[target]} /><span>{draft[target]!.name}</span></> : <><Upload size={19} strokeWidth={1.5} /><span>{tUi('点击或拖入图片')}</span><small>PNG / JPG / WebP · ≤10 MB</small></>}
        </button><div className="id-input-caption"><small>{tUi(hint)}</small><button type="button" disabled={!!busy} onClick={() => { setPickerTab('history'); setPicker(target); }}>{tUi('从素材选择')}</button></div>
    </div>;
    const selectField = (key: keyof typeof INTERIOR_OPTIONS | keyof typeof OUTDOOR_OPTIONS, label: string) => <div key={key}><label htmlFor={`id-select-${key}`}>{tUi(label)}</label><NodeParamDropdown id={`id-select-${key}`} scopeId="interior-design" dropdownType={key} value={draft[key]} options={outdoor && key in OUTDOOR_OPTIONS ? OUTDOOR_OPTIONS[key as keyof typeof OUTDOOR_OPTIONS] : INTERIOR_OPTIONS[key as keyof typeof INTERIOR_OPTIONS]} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={value => patch({ [key]: value })} ariaLabel={tUi(label)} disabled={!!busy} menuPlacement="auto" className="id-option" buttonClassName="id-option-trigger" /></div>;
    if (!host) return null;
    return createPortal(<section className={`id-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi(category)}>
        <header className="id-header"><button type="button" className="id-icon-button" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi(category)}</h1><p>{tUi('保留空间，让设计更接近实景。')}</p></div><button type="button" onClick={() => { setPickerTab('history'); setPicker('results'); }}><History size={15} />{tUi('生成记录')}</button></header>
        <nav ref={tabsRef} className="id-tabs" aria-label={tUi(`${category}工具`)}>{tools.map(item => { const ToolIcon = ICONS[item.id]; return <button type="button" key={item.id} aria-pressed={tool === item.id} disabled={!!busy} onClick={() => onSelect(item.id)}><ToolIcon size={15} />{tUi(item.label)}</button>; })}</nav>
        <div className="id-body"><main className="id-main"><div className="id-preview-heading"><div><Icon size={16} /><strong>{tUi(info.label)}</strong></div><div className="id-compare" role="group" aria-label={tUi('预览切换')}><button type="button" aria-pressed={original || !selected} disabled={!draft.source} onClick={() => setOriginal(true)}>{tUi('原图')}</button><button type="button" aria-pressed={!original && !!selected} disabled={!selected} onClick={() => setOriginal(false)}>{tUi('效果图')}</button></div></div>
            <div className="id-stage" aria-busy={generating}>{generating ? <ToolGenerationProgress label={tUi(busy)} progress={progress} />
                : !original && selected ? <button type="button" className="id-result-preview" aria-label={tUi('放大查看设计')} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={e => setPreview(studioMediaPreview(studioHistoryImageEntry(selected), e.currentTarget, { title: info.label, prompt: selected.prompt }))}><StudioGenerationMedia entry={studioHistoryImageEntry(selected)} /></button>
                    : draft.source ? <div className="id-source-preview"><MediaImage media={draft.source} /></div>
                        : <div className="id-empty"><svg viewBox="0 0 240 170" fill="none" aria-hidden="true"><g stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round"><path d="M28 112 120 160 212 112V50L120 10 28 50ZM28 50l92 44 92-44M120 94v66" /><path d="M48 105V63l37 17v24M153 78V45l37-16v32M60 117l32-16 39 18-33 17ZM98 136v10M131 119v11M60 117v11M157 124v-21l29-14 11 6v21M157 103l11 6 29-14M168 109v22" /></g></svg><strong>{tUi('从一张空间图开始')}</strong><p>{tUi(info.description)}</p><button type="button" onClick={() => upload('source')} disabled={!!busy}><ImagePlus size={16} />{tUi('添加原始图')}</button></div>}
            </div><div className="id-result-actions"><small>{tUi(generating ? '生成结果会自动保存，可切换到画布继续工作。' : draft.source ? `${draft.source.width} × ${draft.source.height} · ${draft.source.name}` : '支持效果图、白模图与空间实拍图')}</small><div>
                <button type="button" disabled={!selected || !!busy} onClick={() => void action('正在下载…', async () => {
                    if (!selected) return; const { downloadLightboxToUserFolder } = await import('../../utils/lightboxDownload');
                    const result = await downloadLightboxToUserFolder(selected.originalUrl || selected.url, `${info.label}-${Date.now()}`, 'image', { assetId: selected._assetId });
                    if (!result.ok) throw new Error(result.error || '下载未完成，请重试。'); if (alive.current) setNotice(result.hint);
                })}><Download size={14} />{tUi('下载原图')}</button><button type="button" disabled={!selected || !!busy || !onSendToCanvas} onClick={() => void action('正在发送…', async () => {
                    if (!selected || !onSendToCanvas) return; if (await onSendToCanvas([selected]) === false) throw new Error('未能发送到画布，请重试。');
                    if (alive.current) setNotice('已发送到画布。');
                })}><ArrowUpRight size={14} />{tUi('发送到画布')}</button></div></div>
            {results.length > 1 && <div className="id-result-strip" aria-label={tUi('本工具生成结果')}>{results.slice(0, 20).map(item => <button type="button" key={item.id} aria-label={tUi('查看设计 {0}', item.id)} aria-pressed={selected?.id === item.id} onClick={() => { setSelectedId(item.id); setOriginal(false); }}><StudioGenerationMedia entry={studioHistoryImageEntry(item)} thumbnailOnly /></button>)}</div>}
        </main><aside className="id-sidebar"><div className="id-settings">
            <section>{imageSlot('source', '原始图', '空间结构、布局与机位依据')}{designNeedsReference(tool) && imageSlot('reference', tool === 'interior-style' ? '风格参考图' : '参考图', tool === 'interior-style' || tool === 'outdoor-style' ? '仅参考材质、色彩与光照气质' : '只参考设计语言，保留原图建筑与场地')}</section>
            {tool === 'interior-render' && <section><div className="id-section-title"><strong>{tUi('空间设置')}</strong><small>01</small></div>{toggle('addFixture', '添加陈设', '在空余位置补充灯具与软装')}{toggle('addPerson', '添加人物', '以少量人物表现空间尺度')}{toggle('closedSpace', '封闭空间', '完整围合，不增加门窗或外景')}{toggle('interiorLight', '室内灯光', '开启原有灯具，协调环境光')}</section>}
            {tool === 'interior-style' && <section><div className="id-section-title"><strong>{tUi('迁移设置')}</strong><small>01</small></div>{toggle('closedSpace', '封闭空间', '保留围合，不引入室外元素')}{toggle('autoPrompt', '自动提取风格', '由所选图像模型理解参考图风格')}</section>}
            {tool === 'interior-lighting' && <section><div className="id-section-title"><strong>{tUi('光照设置')}</strong><small>01</small></div>{toggle('closedSpace', '封闭空间', '保留围合，不引入室外元素')}{toggle('colorRef', '色调参考', '锁定原图主色与白平衡')}<label className="id-strength" htmlFor="id-strength"><span>{tUi('优化强度')}</span><output>{draft.strength.toFixed(2)}</output></label><input id="id-strength" aria-label={tUi('优化强度')} type="range" min="0" max="1" step="0.01" value={draft.strength} disabled={!!busy} onChange={e => patch({ strength: Number(e.target.value) })} /><p className="id-hint">{tUi('轻微校正曝光 → 重塑完整光照')}</p></section>}
            {tool === 'interior-outdoor' && <section>{toggle('colorRef', '色调参考', '保留原图主色与材质色关系')}</section>}
            {outdoor && designNeedsReference(tool) && <section><div className="id-section-title"><strong>{tUi('参考设置')}</strong><small>01</small></div>{toggle('autoPrompt', '自动提取设计', '由所选图像模型理解参考图设计语言')}</section>}
            {tool === 'outdoor-render' && <section><div className="id-section-title"><strong>{tUi('场景设置')}</strong><small>01</small></div>{toggle('addPerson', '增加人物', '少量人物作为建筑尺度参照')}{toggle('motionBlur', '动态模糊', '只作用于行人、车辆或树叶')}{toggle('interiorLight', '室内灯光', '通过原有门窗呈现室内照明')}</section>}
            {tool === 'outdoor-material' && <section><div className="id-section-title"><strong>{tUi('材质设置')}</strong><small>01</small></div><label className="id-strength" htmlFor="id-scale"><span>{tUi('放大系数')}</span><output>{draft.scale.toFixed(1)}</output></label><input id="id-scale" aria-label={tUi('放大系数')} type="range" min="0" max="2" step="0.1" value={draft.scale} disabled={!!busy} onChange={e => patch({ scale: Number(e.target.value) })} /><p className="id-hint">{tUi(outputSize ? `输出 ${outputSize.width} × ${outputSize.height} · ${outputSize.factor}× 原图尺寸` : '最高放大至 2× 原图尺寸')}</p><label className="id-strength" htmlFor="id-material-strength"><span>{tUi('重绘强度')}</span><output>{draft.strength.toFixed(2)}</output></label><input id="id-material-strength" aria-label={tUi('重绘强度')} type="range" min="0" max="1" step="0.01" value={draft.strength} disabled={!!busy} onChange={e => patch({ strength: Number(e.target.value) })} /><p className="id-hint">{tUi('保守修复 → 强力重绘，保留结构与构图')}</p></section>}
            {tool === 'interior-render' && <section><div className="id-section-title"><strong>{tUi('环境与色彩')}</strong><small>02</small></div><div className="id-select-grid">{(['weather', 'time', 'exterior', 'filter'] as const).filter(key => key !== 'exterior' || !draft.closedSpace).map(key => selectField(key, { weather: '天气', time: '时间', exterior: '外景', filter: '滤镜' }[key]))}</div></section>}
            {tool === 'outdoor-render' && <section><div className="id-section-title"><strong>{tUi('环境与光照')}</strong><small>02</small></div><div className="id-select-grid">{(['colorTemp', 'weather', 'time', 'environment', 'distance'] as const).filter(key => key !== 'colorTemp' || draft.interiorLight).map(key => selectField(key, { colorTemp: '灯光色温', weather: '天气', time: '时间', environment: '环境', distance: '远景' }[key]))}</div></section>}
            {designHasPrompt(tool) && <section><div className="id-section-title"><label htmlFor="id-prompt">{tUi('补充描述')}</label><small>{draft.prompt.length}/1200</small></div><textarea id="id-prompt" value={draft.prompt} maxLength={1200} rows={4} disabled={!!busy} placeholder={tUi(tool === 'interior-style' ? '例如：偏暖的木质与米色织物，保留原有家具布局…' : '描述希望调整的材质、光线或氛围…')} onChange={e => patch({ prompt: e.target.value })} onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void submit(); } }} /></section>}
            <details className="id-prompt-details"><summary>{tUi('查看生成提示词')}</summary><pre>{prompt}</pre><button type="button" disabled={!!busy} onClick={() => void action('正在复制…', async () => { await navigator.clipboard.writeText(prompt); if (alive.current) setNotice('提示词已复制。'); })}><Copy size={12} />{tUi('复制提示词')}</button></details>
        </div><footer className="id-generate"><div className="id-model-row"><ChatModelDropdown scopeId="interior-design" value={model?.id || draft.model} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={id => { const next = models.find(item => item.id === id); if (next) patch(interiorModelDraft(draft, next)); }} logoKind="image" className="id-model-picker" showChannelBar channelKind="gen" menuPlacement="above" disabled={!!busy} />
            {model && <PlatformGroupPicker modelId={model.id} modelConfigId={model.id} modelName={model.modelName} platformGroup={effective.platformGroup} onGroupChange={platformGroup => patch({ platformGroup })} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" persistModelSettings={false} />}</div>
            <StudioGenerationParameters scopeId="interior-design" draft={{ kind: 'image', ratio: effective.ratio, resolution: effective.resolution, count: 1, duration: '' }} model={model} options={model && tool === 'outdoor-material' ? { ...studioGenerationOptions(model), ratios: [] } : undefined} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onChange={value => patch({ ratio: value.ratio ?? effective.ratio, resolution: value.resolution ?? effective.resolution })} counts={[1]} isDark={isDark} />
            <button type="button" className="id-primary" disabled={!!busy || !model || !!problem} onClick={() => void submit()}>{busy ? <Loader2 size={16} className="id-spin" /> : <Icon size={16} />}{tUi(busy || '生成设计')}</button><p className="id-hint">{tUi(!model ? '请先在 API 接入中启用支持改图的图像模型。' : problem || '使用所选模型生成 · Ctrl / ⌘ + Enter')}</p>
            {notice && <p className="id-notice" role="status">{tUi(notice)}</p>}
        </footer></aside></div>
        <input ref={fileInput} hidden type="file" accept="image/png,image/jpeg,image/webp" aria-label={tUi(`${category}图片上传`)} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importFile(file, fileTarget.current); }} />
        <dialog ref={dialog} className="id-picker" onCancel={() => setPicker(null)} onClick={e => { if (e.target === e.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '空间设计生成记录' : picker === 'reference' ? '选择参考图' : '选择原始图')}</strong><button type="button" className="id-icon-button" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>
            {picker !== 'results' && <div className="id-picker-tabs">{(['history', 'canvas'] as const).map(tab => <button type="button" key={tab} aria-pressed={pickerTab === tab} onClick={() => setPickerTab(tab)}>{tUi(tab === 'history' ? '历史图片' : '当前画布')}</button>)}</div>}<input aria-label={tUi('搜索图片')} placeholder={tUi('搜索图片描述')} value={query} onChange={e => { setQuery(e.target.value); setLimit(60); }} />
            <div className="id-picker-grid">{picker && shown.slice(0, limit).map(asset => <button type="button" key={asset.id} disabled={!!busy} onClick={() => void chooseAsset(asset)}>{asset.history ? <StudioGenerationMedia entry={studioHistoryImageEntry(asset.history)} thumbnailOnly /> : <img src={asset.thumbnail} alt="" loading="lazy" />}<span>{picker === 'results' ? tUi(DESIGN_TOOLS.find(item => item.id === asset.history?.interiorDesign?.tool)?.label || '设计工具') : asset.name}</span></button>)}</div>
            {loadingHistory && <p role="status">{tUi('正在读取历史…')}</p>}{!loadingHistory && !shown.length && <p>{tUi(picker === 'results' ? '暂无设计生成记录' : '暂无可用图片，可先上传原始图。')}</p>}{shown.length > limit && <button type="button" onClick={() => setLimit(n => n + 60)}>{tUi('显示更多')}</button>}
        </dialog>{preview && createPortal(<LightboxHost item={preview.item} openingMotion={preview.motion} quickOpen showPromptCopy={false} onClose={() => setPreview(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
