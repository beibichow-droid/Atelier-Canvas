import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { Activity, ArrowLeft, ArrowUpRight, Check, Download, History, ImagePlus, Maximize2, Pause, Play, Search, Square, Upload, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { apiConfigManager } from '../../config';
import { getResolutionsForModel } from '../../config/api.constants';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown, type NodeParamDropdownProps } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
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
import { filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority, persistHistoryToStorage, resolveHistoryItemPrompt } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { directionMediaBlob, loadLocalImage, saveDirectionMedia } from '../eightDirections/eightDirectionsRuntime';
import type { DirectionMedia } from '../eightDirections/eightDirections';
import { ACTION_CATEGORIES, ACTION_DIRECTIONS, CHARACTER_ACTIONS, actionInputProblem, actionPages, actionPrompt, actionSelectionJson, parseActionDraft, readActionSelection, type ActionDraft } from './characterActions';
import { actionArchive, generateActionFrames } from './characterActionsRuntime';
import { ActionCatalogPreview } from './ActionCatalogPreview';
import '../eightDirections/eightDirections.css';
import './characterActions.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_character_actions_v1');
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const recordLabel = (item: HistoryItem) => item.prompt?.split('\n')[0] || '角色全动作';
const loadDraft = () => { try { return parseActionDraft(localStorage.getItem(draftKey())); } catch { return parseActionDraft(null); } };
function ReferenceThumbnail({ media }: { media: DirectionMedia }) {
    return <StudioGenerationMedia thumbnailOnly entry={{ id: media.assetId || '', createdAt: 0, content: media.url, originalUrl: media.url,
        assetId: media.assetId, thumbnailUrl: media.thumbnailUrl || '', generatedImages: [], mediaType: 'image' }} />;
}
function ActionPlayback({ item, items, onSelect, suspended, isDark, activeDropdown, setActiveDropdown }: { item: HistoryItem; items: HistoryItem[]; onSelect: (item: HistoryItem) => void; suspended: boolean } & Pick<NodeParamDropdownProps, 'isDark' | 'activeDropdown' | 'setActiveDropdown'>) {
    const recipe = item.characterActions!, [direction, setDirection] = useState(0), [frame, setFrame] = useState(0);
    const preview = useRef<HTMLCanvasElement>(null), [source, setSource] = useState<HTMLCanvasElement | null>(null), [error, setError] = useState('');
    const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const frames = recipe.frames[direction] || recipe.frames[0], index = frame % frames.length, rect = frames[index];
    const loop = CHARACTER_ACTIONS.find(action => action.id === recipe.actionId)?.loop || false;
    useEffect(() => {
        let active = true, image: HTMLCanvasElement | null = null;
        void loadLocalImage({ url: item.originalUrl || item._ossRemoteUrl || item.url, assetId: item._assetId }).then(value => {
            if (!active) { value.width = value.height = 1; return; }
            image = value; setSource(value);
        }).catch(value => { if (active) setError(errorText(value)); });
        return () => { active = false; if (image) image.width = image.height = 1; };
    }, [item.id, item.originalUrl, item._ossRemoteUrl, item.url, item._assetId]);
    useEffect(() => {
        const target = preview.current;
        if (!source || !target) return;
        target.width = rect.width; target.height = rect.height;
        const ctx = target.getContext('2d')!, sx = source.width / (recipe.columns * rect.width), sy = source.height / (recipe.rows * rect.height);
        ctx.imageSmoothingEnabled = recipe.draft.style !== 'pixel';
        ctx.drawImage(source, rect.x * sx, rect.y * sy, rect.width * sx, rect.height * sy, 0, 0, rect.width, rect.height);
    }, [source, rect, recipe.columns, recipe.rows, recipe.draft.style]);
    useEffect(() => { if (!loop && frame >= frames.length - 1) setPlaying(false); }, [frame, frames.length, loop]);
    useEffect(() => {
        if (!playing || suspended || frames.length < 2) return;
        const timer = window.setInterval(() => { if (!document.hidden) setFrame(value => loop ? (value + 1) % frames.length : Math.min(frames.length - 1, value + 1)); }, 1000 / recipe.draft.fps);
        return () => clearInterval(timer);
    }, [playing, suspended, frames.length, recipe.draft.fps, loop]);
    return <div className="ca-playback"><div className={`ca-player ca-checker ${recipe.draft.style === 'pixel' ? 'is-pixel' : ''}`} aria-label={tUi('动作动画预览')}>
        <canvas ref={preview} />{error && <p className="ed-notice" role="status">{error}</p>}
    </div><div className="ca-player-controls"><button className="ed-icon" aria-label={tUi(playing ? '暂停动画' : '播放动画')} onClick={() => { if (!playing && !loop && index === frames.length - 1) setFrame(0); setPlaying(value => !value); }}>{playing ? <Pause size={15} /> : <Play size={15} />}</button><NodeParamDropdown scopeId="character-actions" dropdownType="generated-action" ariaLabel={tUi('已生成动作')} value={item.id} options={(items.length ? items : [item]).map(value => ({ value: value.id, label: CHARACTER_ACTIONS.find(action => action.id === value.characterActions?.actionId)?.name || '动作' }))} onSelect={value => { const selected = items.find(item => item.id === value); if (selected) onSelect(selected); }} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={false} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} className="ca-action-select" /><small>{index + 1} / {frames.length} · {recipe.draft.fps} fps</small></div>
        <div className="ca-directions" role="group" aria-label={tUi('预览方向')}>{recipe.frames.map((_, index) => <button key={index} aria-label={tUi(ACTION_DIRECTIONS[index])} aria-pressed={direction === index} onClick={() => { setDirection(index); setFrame(0); }}>{tUi(['正面', '右侧', '背面'][index])}</button>)}</div>
        <input aria-label={tUi('帧位置')} type="range" min={0} max={frames.length - 1} value={index} onChange={event => { setPlaying(false); setFrame(Number(event.target.value)); }} />
    </div>;
}

export default function CharacterActionsWorkspace({ host, apiConfigs, runEditImage, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); useOpenRouterSendPlatform();
    const { isDark } = useStudioContentTheme(), savedKeys = useSavedApiKeys().filter(key => !isPlatformSyncedSavedApiKey(key));
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [category, setCategory] = useState('基础动作'), [search, setSearch] = useState(''), [stage, setStage] = useState<'catalog' | 'result'>('catalog');
    const [savedResult, setResult] = useState<HistoryItem | null>(null), [batchId, setBatchId] = useState(''), [unsaved, setUnsaved] = useState<HistoryItem[]>([]);
    const [busy, setBusy] = useState(''), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<'reference' | 'results' | null>(null), [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [loading, setLoading] = useState(false), [limit, setLimit] = useState(48);
    const [revision, setRevision] = useState(0), [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null), [noteId, setNoteId] = useState('');
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const fileInput = useRef<HTMLInputElement>(null), fileKind = useRef<'reference' | 'selection'>('reference'), dialog = useRef<HTMLDialogElement>(null);
    const lock = useRef(false), alive = useRef(true), token = useRef(0), pendingId = useRef(''), remoteId = useRef(''), owner = useRef(`character-actions-${crypto.randomUUID()}`);
    const patch = (value: Partial<ActionDraft>) => { if (!lock.current) setDraft(previous => ({ ...previous, ...value })); };
    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current) throw new Error('角色全动作正在处理，请完成后再切换存储位置。'); saveDraft(); }), []);
    useEffect(() => {
        const refresh = () => setRevision(value => value + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        const changed = () => { setDraft(loadDraft()); setResult(null); setBatchId(''); setOlder([]); setUnsaved([]); setPicker(null); setLightbox(null); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => { unsubscribe(); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed); };
    }, []);
    const cancel = () => {
        token.current++;
        if (remoteId.current) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: remoteId.current } }));
        const id = pendingId.current;
        if (id) setHistory(items => items.map(item => item.id === id && item.status === 'generating' ? { ...item, status: 'failed', errorMsg: '已停止生成，已完成动作仍保留。' } : item));
    };
    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; cancel(); setStudioBusy('canvas', owner.current, false); };
    }, []);
    useEffect(() => { if (!host) { setPicker(null); setLightbox(null); setActiveDropdown(null); } }, [host]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => {
        if (!picker) return;
        let current = true; setLoading(true); setQuery(''); setLimit(48);
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (current) setOlder(page.items); })
            .catch(error => { if (current) setNotice(errorText(error)); }).finally(() => { if (current) setLoading(false); });
        return () => { current = false; };
    }, [picker]);
    const models = useMemo(() => buildEditImageConfigList(apiConfigs.filter(config => config.enabled !== false)), [apiConfigs, revision]);
    const config = models.find(model => model.id === draft.modelId) || models[0];
    const resolutions = config?.resolutions?.length ? config.resolutions : getResolutionsForModel(config?.id || '');
    const resolution = resolutions.includes(draft.resolution) ? draft.resolution : resolutions[0] || '2K';
    const selectedKeyId = draft.savedApiKeyId || savedApiKeyIdFromPlatformGroup(draft.group);
    const keyValue = selectedKeyId ? platformGroupForSavedApiKey(selectedKeyId) : draft.group === 'auto' ? PLATFORM_GROUP_AUTO : draft.group;
    const chosen = CHARACTER_ACTIONS.filter(action => draft.selected.includes(action.id));
    const visible = CHARACTER_ACTIONS.filter(action => (category === '全部' || action.category === category) && action.name.toLowerCase().includes(search.toLowerCase()));
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()]))
        .filter(item => item.type === 'image' && item.status === 'completed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history]);
    const sessions = records.filter(item => item.studioTool === 'character-actions' && item.characterActions);
    const batchItems = sessions.filter(item => item.characterActions?.batchId === batchId && draft.selected.includes(item.characterActions.actionId));
    const result = savedResult && savedResult.characterActions!.batchId === batchId && draft.selected.includes(savedResult.characterActions!.actionId) ? savedResult : batchItems[0] || null;
    const assets = sourceTab === 'canvas' ? motionCanvasAssets(picker === 'reference' ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset);
    const shownAssets = assets.filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const shownSessions = sessions.filter(item => (item.prompt || '').toLowerCase().includes(query.toLowerCase()));
    const begin = (message: string) => {
        if (lock.current) return false;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return false; }
        lock.current = true; setBusy(message); setNotice(''); setActiveDropdown(null); setStudioBusy('canvas', owner.current, true); return true;
    };
    const end = () => { lock.current = false; setStudioBusy('canvas', owner.current, false); if (alive.current) setBusy(''); };
    const importReference = async (file: File) => {
        if (!begin('正在导入角色…')) return;
        try {
            if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('请选择 PNG、JPG 或 WebP 角色图。');
            if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('角色图需大于 0 且不超过 10 MB。');
            const url = URL.createObjectURL(file);
            let image: HTMLCanvasElement;
            try { image = await loadLocalImage({ url }); } finally { URL.revokeObjectURL(url); }
            if (!alive.current) { image.width = image.height = 1; return; }
            const media = await saveDirectionMedia(image, file.name.replace(/\.[^.]+$/, ''), crypto.randomUUID());
            image.width = image.height = 1;
            if (alive.current) { setDraft(value => ({ ...value, reference: media })); setPicker(null); }
        } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const pickSource = async (asset: MotionAsset) => {
        if (!begin('正在读取角色原图…')) return;
        let file: File;
        try { file = await readMotionAssetFile(asset); } catch (error) { if (alive.current) setNotice(errorText(error)); end(); return; }
        end(); if (alive.current) await importReference(file);
    };
    const upload = (kind: 'reference' | 'selection') => { if (!lock.current && fileInput.current) { fileKind.current = kind; fileInput.current.accept = kind === 'selection' ? '.json,application/json' : 'image/png,image/jpeg,image/webp'; fileInput.current.click(); } };
    const fileChanged = async (file: File) => {
        if (fileKind.current === 'reference') return importReference(file);
        try { if (file.size > 256 * 1024) throw new Error('动作选择文件不能超过 256 KB。'); patch(readActionSelection(await file.text())); setNotice('已导入动作选择，角色与模型设置保留。'); }
        catch (error) { if (alive.current) setNotice(errorText(error)); }
    };
    const generate = async (remaining = false) => {
        const problem = actionInputProblem(draft); if (problem || !config) { setNotice(problem || '请先配置图像模型。'); return; }
        if (selectedKeyId && !savedKeys.some(key => key.id === selectedKeyId)) { setNotice('所选 Key 已不可用，请重新选择。'); return; }
        const actions = remaining ? chosen.filter(action => !batchItems.some(item => item.characterActions?.actionId === action.id)) : chosen;
        if (!actions.length || !begin('正在准备动作…')) return;
        const snapshot = structuredClone({ ...draft, savedApiKeyId: selectedKeyId || '', modelId: config.id, resolution }), model = { ...config };
        const currentBatch = remaining && batchId ? batchId : crypto.randomUUID(), generation = ++token.current;
        const valid = () => alive.current && generation === token.current;
        const totalPages = actions.reduce((sum, action) => sum + actionPages(action).length, 0);
        let completedPages = 0, completedCount = 0;
        setBatchId(currentBatch); setStage('result'); setProgress(0);
        try {
            for (const action of actions) {
                if (!valid()) break;
                const id = crypto.randomUUID(), started = Date.now(); pendingId.current = id; remoteId.current = '';
                const pending: HistoryItem = { id, type: 'image', url: '', studioTool: 'character-actions', modelName: model.modelName,
                    prompt: `角色全动作 · ${action.name} · ${snapshot.description || snapshot.reference?.name || '游戏角色'}`, status: 'generating', progress: 0, ...teachingTag(), ...createHistoryTimeFields(started) };
                setHistory(items => [pending, ...items]); setBusy(`正在生成 ${action.name} · ${completedCount + 1}/${actions.length}`);
                let completed: HistoryItem | null = null;
                try {
                    const output = await generateActionFrames(action, snapshot, model, runEditImage, valid, value => {
                        const nextProgress = Math.round((completedPages + value / 100 * actionPages(action).length) / totalPages * 100);
                        setProgress(nextProgress); setHistory(items => items.map(item => item.id === id ? { ...item, progress: value } : item));
                    }, taskId => { remoteId.current = taskId; if (!valid()) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId } })); });
                    if (!valid()) break;
                    setBusy(`正在保存 ${action.name}…`);
                    const sheet = await saveDirectionMedia(output.sheet, action.name, id, 512);
                    if (!valid()) { output.sheet.width = output.sheet.height = output.anchor.width = output.anchor.height = 1; break; }
                    if (!snapshot.reference) {
                        snapshot.reference = await saveDirectionMedia(output.anchor, '自动保留的角色锚点', `${currentBatch}-identity`);
                        if (valid()) setDraft(value => ({ ...value, reference: snapshot.reference }));
                    }
                    output.sheet.width = output.sheet.height = 1; output.anchor.width = output.anchor.height = 1;
                    if (!valid()) break;
                    completed = { ...pending, status: 'completed', progress: 100, url: sheet.url, originalUrl: sheet.url || undefined,
                        _assetId: sheet.assetId, thumbnailUrl: sheet.thumbnailUrl,
                        ...(sheet.assetId ? {} : { _ossRemoteUrl: sheet.url, _ossThumbnailUrl: sheet.thumbnailUrl, _globalOssUrlOnly: true, ossUploaded: true }),
                        width: output.layout.columns * snapshot.cellSize, height: output.layout.rows * snapshot.cellSize, durationMs: Date.now() - started,
                        prompt: `${pending.prompt}\n\n${output.prompt}`, characterActions: { batchId: currentBatch, actionId: action.id, draft: structuredClone(snapshot), ...output.layout } };
                    setResult(completed); setUnsaved(items => [...items, completed!]);
                    setHistory(items => items.map(item => item.id === id ? completed! : item));
                    await persistHistoryToStorage([completed], { force: true });
                    if (!valid()) break;
                    setUnsaved(items => items.filter(item => item.id !== id));
                    completedCount++; completedPages += actionPages(action).length; setProgress(Math.round(completedPages / totalPages * 100));
                } catch (error) {
                    if (!valid()) break;
                    const message = errorText(error);
                    if (!completed) setHistory(items => items.map(item => item.id === id ? { ...item, status: 'failed', errorMsg: message } : item));
                    setNotice(completed ? `图片已生成，历史保存失败：${message}。可重试保存。` : `${action.name}生成失败：${message}。已完成的动作已保留，可重试未完成动作。`);
                    return;
                } finally { pendingId.current = ''; remoteId.current = ''; }
            }
            if (alive.current) setNotice(valid() ? `${completedCount} 个动作已保存，可播放检查、导出或发送到画布。` : '已停止，已完成的动作仍保留在生成历史中。');
        } finally { end(); }
    };
    const runAction = async (message: string, action: () => Promise<void>) => {
        if (!begin(message)) return;
        try { await action(); } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const restore = (item: HistoryItem) => void runAction('正在读取生成记录…', async () => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }; full.prompt = await resolveHistoryItemPrompt(full);
        if (!alive.current || !full.characterActions) return;
        setDraft(parseActionDraft(JSON.stringify(full.characterActions.draft))); setResult(full); setBatchId(full.characterActions.batchId); setStage('result'); setPicker(null); setNotice('已恢复动作、角色和生成设置。');
    });
    const download = (all = false) => void runAction('正在读取原图并导出…', async () => {
        if (!result) return;
        const blob = all ? await actionArchive(batchItems.length ? batchItems : [result]) : await directionMediaBlob({ url: result.originalUrl || result._ossRemoteUrl || result.url, assetId: result._assetId });
        const saved = await downloadBlobToUserFolder(blob, `角色全动作-${all ? '游戏素材' : result.characterActions!.actionId}.${all ? 'zip' : 'png'}`, 'image');
        if (!saved.ok) throw new Error(saved.error || '导出未完成，请重试。'); if (alive.current) setNotice(saved.hint);
    });
    const send = (all = false) => void runAction('正在发送到画布…', async () => {
        if (!result || !onSendToCanvas) return;
        const items = all && batchItems.length ? batchItems : [result]; await onSendToCanvas(items); if (alive.current) setNotice(`已发送 ${items.length} 张动作帧图到画布。`);
    });
    const retrySave = () => void runAction('正在保存动作记录…', async () => { await persistHistoryToStorage(unsaved, { force: true }); if (alive.current) { setUnsaved([]); setNotice('动作记录已保存。'); } });
    const toggle = (id: string) => patch({ selected: draft.selected.includes(id) ? draft.selected.filter(value => value !== id) : [...draft.selected, id] });
    const selectedNote = chosen.find(action => action.id === noteId) || chosen[0];
    const calls = chosen.reduce((sum, action) => sum + actionPages(action).length, 0), totalFrames = chosen.reduce((sum, action) => sum + action.frames.reduce((count, frames) => count + frames, 0), 0);
    const generating = !!busy && !!pendingId.current, problem = actionInputProblem(draft);
    if (!host) return null;
    return createPortal(<section className={`ed-workspace ca-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('角色全动作')}>
        <input hidden type="file" ref={fileInput} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void fileChanged(file); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('角色全动作')}</h1><p>{tUi('游戏')} / {tUi('一个角色，一套动作')}</p></div><button disabled={!!busy} onClick={() => setPicker('results')}><History size={15} />{tUi('生成记录')}</button></header>
        <div className="ed-body"><main className="ed-main ca-main"><div className="ca-topbar"><div className="ed-segment"><button aria-pressed={stage === 'catalog'} onClick={() => setStage('catalog')}>{tUi('动作库')} <small>{CHARACTER_ACTIONS.length}</small></button><button aria-pressed={stage === 'result'} onClick={() => setStage('result')}>{tUi('动作预览')}</button></div><small>{tUi('已选 {0} 个动作', chosen.length)}</small></div>
            {stage === 'catalog' ? <><div className="ca-search"><Search size={15} /><input aria-label={tUi('搜索动作')} placeholder={tUi('搜索行走、攻击、表情…')} value={search} onChange={event => setSearch(event.target.value)} /></div><div className="ca-categories" aria-label={tUi('动作分类')}>{['全部', ...ACTION_CATEGORIES].map(name => <button key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>{tUi(name)}</button>)}</div>
                <div className="ca-selection-tools"><button disabled={!!busy || !visible.length} onClick={() => patch({ selected: [...new Set([...draft.selected, ...visible.map(action => action.id)])] })}>{tUi('选中当前分类')}</button><button disabled={!!busy || !chosen.length} onClick={() => patch({ selected: [] })}>{tUi('清空选择')}</button><button disabled={!!busy} onClick={() => upload('selection')}>{tUi('导入选择')}</button><button disabled={!!busy || !chosen.length} onClick={() => void runAction('正在导出动作选择…', async () => { const saved = await downloadBlobToUserFolder(new Blob([actionSelectionJson(draft)], { type: 'application/json' }), '角色动作选择.json', 'image'); if (!saved.ok) throw new Error(saved.error || '导出未完成'); })}>{tUi('导出选择')}</button></div>
                <div className="ca-catalog">{visible.map(action => <button className="ca-action" key={action.id} disabled={!!busy} aria-pressed={draft.selected.includes(action.id)} onClick={() => toggle(action.id)}><span className="ca-action-title"><i>{draft.selected.includes(action.id) && <Check size={11} />}</i><strong>{tUi(action.name)}</strong></span><div className="ca-action-sketch" aria-hidden><ActionCatalogPreview action={action} /></div><small>{action.frames.length} {tUi('方向')} · {action.frames.reduce((sum, count) => sum + count, 0)} {tUi('帧')}</small></button>)}</div>{!visible.length && <p className="ed-hint">{tUi('没有匹配的动作，请切换分类或关键词。')}</p>}<p className="ed-hint">{tUi('AI 动作示意不限定角色外观；生成以你的图片、描述和动作要求为准。')}</p></>
                : <div className="ca-results">{generating ? <ToolGenerationProgress label={tUi(busy)} progress={progress} /> : result ? <><div className="ca-preview-layout"><ActionPlayback isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} key={result.id} item={result} items={batchItems} onSelect={setResult} suspended={!!picker || !host} /><button className="ca-sheet ca-checker" aria-label={tUi('放大查看动作帧图')} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => setLightbox(studioMediaPreview(studioHistoryImageEntry(result), event.currentTarget, { title: '角色全动作', prompt: recordLabel(result) }))}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(result)} /><span><Maximize2 size={13} />{tUi('帧图原图')}</span></button></div><div className="ca-result-actions"><button disabled={!!busy} onClick={() => download()}><Download size={14} />PNG</button><button disabled={!!busy} onClick={() => download(true)}>{tUi('整套 ZIP')}</button><button disabled={!!busy || !onSendToCanvas} onClick={() => send()}><ArrowUpRight size={14} />{tUi('发送当前')}</button><button disabled={!!busy || !onSendToCanvas} onClick={() => send(true)}>{tUi('发送整套到画布')}</button></div><p className="ed-hint">{tUi('动画按原图逐帧播放；ZIP 包含帧图、动画索引和 Godot 工程。')}</p>{!!unsaved.length && <button disabled={!!busy} onClick={retrySave}>{tUi('重试保存记录')}</button>}</> : <div className="ca-empty"><Activity size={46} strokeWidth={1} /><strong>{tUi('让角色动起来')}</strong><p>{tUi('选择动作与角色，生成后在这里播放检查。')}</p></div>}</div>}
        </main><aside className="ed-sidebar"><div className="ed-settings"><section><div className="ed-section-heading"><strong>{tUi('角色')}</strong>{draft.reference && <button className="ed-icon" aria-label={tUi('移除角色参考图')} disabled={!!busy} onClick={() => patch({ reference: undefined })}><X size={14} /></button>}</div><button className="ed-upload" disabled={!!busy} onClick={() => upload('reference')} onDragOver={event => { event.preventDefault(); event.stopPropagation(); }} onDrop={event => { event.preventDefault(); event.stopPropagation(); const file = event.dataTransfer.files[0]; if (file) void importReference(file); }}>{draft.reference ? <ReferenceThumbnail media={draft.reference} /> : <ImagePlus size={24} strokeWidth={1.2} />}<span>{draft.reference?.name || tUi('添加角色参考图')}</span></button><div className="ed-input-actions"><button disabled={!!busy} onClick={() => upload('reference')}><Upload size={12} />{tUi('上传')}</button><button disabled={!!busy} onClick={() => { setPicker('reference'); setSourceTab('history'); }}><ImagePlus size={12} />{tUi('从素材选')}</button></div><textarea className="ed-textarea" aria-label={tUi('角色描述')} placeholder={tUi('角色描述或补充细节，也可以只上传角色图。')} maxLength={2000} rows={3} value={draft.description} disabled={!!busy} onChange={event => patch({ description: event.target.value })} /></section>
            <section><strong>{tUi('动作方案')}</strong><div className="ca-presets">{[['常用全套', ['motion-001', 'motion-005', 'motion-012', 'motion-026', 'motion-283']], ['战斗动作', CHARACTER_ACTIONS.filter(action => action.category === '基础攻击动作').map(action => action.id)], ['生活互动', CHARACTER_ACTIONS.filter(action => ['日常姿态', '表情互动', '道具使用'].includes(action.category)).map(action => action.id)]].map(([name, selected]) => <button key={name as string} disabled={!!busy} onClick={() => patch({ selected: selected as string[] })}>{tUi(name as string)}</button>)}</div>{selectedNote && <><div className="ed-field"><span>{tUi('当前动作')}</span><NodeParamDropdown scopeId="character-actions" dropdownType="selected-action" ariaLabel={tUi('选择单个动作')} value={chosen.length === 1 ? selectedNote.id : ''} options={[...(chosen.length > 1 ? [{ value: '', label: tUi('已选 {0} 个动作', chosen.length), disabled: true }] : []), ...chosen.map(action => ({ value: action.id, label: action.name }))]} onSelect={value => { setNoteId(value); patch({ selected: [value] }); }} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} className="ca-action-select" maxMenuHeight={360} /></div><textarea className="ed-textarea" aria-label={tUi('动作补充要求')} placeholder={tUi('补充动作姿态、节奏或道具细节；留空使用动作名称。')} maxLength={1000} rows={2} value={draft.notes[selectedNote.id] || ''} disabled={!!busy} onChange={event => patch({ notes: { ...draft.notes, [selectedNote.id]: event.target.value } })} /></>}</section>
            <section><strong>{tUi('画面设置')}</strong>{[
                { key: 'style', label: '画风', value: draft.style, options: [{ value: 'pixel', label: '像素风格' }, { value: 'reference', label: '跟随原图' }] },
                { key: 'cellSize', label: '单帧尺寸', value: String(draft.cellSize), options: [128, 256].map(size => ({ value: String(size), label: `${size} × ${size}` })) },
                { key: 'fps', label: '播放帧率', value: String(draft.fps), options: [6, 8, 12, 16].map(fps => ({ value: String(fps), label: `${fps} fps` })) },
                { key: 'background', label: '背景', value: draft.background, options: [{ value: 'transparent', label: '去底为透明' }, { value: 'color', label: '保留纯色底' }] },
            ].map(field => <div className="ed-field" key={field.key}><span>{tUi(field.label)}</span><NodeParamDropdown scopeId="character-actions" dropdownType={field.key} ariaLabel={tUi(field.label)} value={field.value} options={field.options} onSelect={value => patch({ [field.key]: ['cellSize', 'fps'].includes(field.key) ? Number(value) : value })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>)}<label className="ed-field"><span>{tUi('去底参考色')}</span><input type="color" aria-label={tUi('背景颜色')} value={draft.color} disabled={!!busy} onChange={event => patch({ color: event.target.value })} /></label><p className="ed-hint">{tUi('选择角色身上没有的颜色；透明模式会按格去除外侧底色。')}</p><label className="ed-check"><input type="checkbox" checked={draft.unarmed} disabled={!!busy} onChange={event => patch({ unarmed: event.target.checked })} />{tUi('空手动作，不携带武器或物品')}</label></section>
            <details className="ed-prompt"><summary>{tUi('查看生成提示词')}</summary><pre>{selectedNote ? actionPrompt(selectedNote, draft, actionPages(selectedNote)[0]) : tUi('先选择动作。')}</pre></details>
        </div><footer className="ed-generate-panel"><div className="ed-model-row">{config ? <ChatModelDropdown scopeId="character-actions" value={config.id} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={modelId => patch({ modelId })} dropdownType="character-actions-model" className="ed-model-picker" logoKind="image" showChannelBar channelKind="gen" menuPlacement="above" disabled={!!busy} /> : <p className="ed-hint">{tUi('请先配置图像模型。')}</p>}{config && <PlatformGroupPicker modelId={config.id} modelConfigId={config.id} modelName={config.modelName} uiResolution={resolution} platformGroup={keyValue} onGroupChange={value => { const savedApiKeyId = savedApiKeyIdFromPlatformGroup(value); patch(savedApiKeyId ? { savedApiKeyId } : { savedApiKeyId: '', group: value }); }} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" persistModelSettings={false} className="ed-key-picker" disabled={!!busy} />}<NodeParamDropdown scopeId="character-actions" dropdownType="resolution" ariaLabel={tUi('生成分辨率')} value={resolution} options={(resolutions.length ? resolutions : ['2K']).map(value => ({ value, label: value }))} onSelect={value => patch({ resolution: value })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="above" trackAnchorAnimation={false} /></div><div className="ca-cost"><small>{chosen.length} {tUi('动作')} · {totalFrames} {tUi('帧')} · {calls} {tUi('次生图')}</small></div>
            <button className="ed-primary" disabled={!!busy || !!problem || !config} onClick={() => void generate()}><Activity size={16} />{tUi('生成所选动作')}</button>{generating && <button className="ca-stop" onClick={() => { cancel(); setBusy('正在停止…'); }}><Square size={12} />{tUi('停止生成')}</button>}{!busy && batchItems.length > 0 && chosen.some(action => !batchItems.some(item => item.characterActions?.actionId === action.id)) && <button className="ca-stop" onClick={() => void generate(true)}>{tUi('重试未完成动作')}</button>}<p className="ed-hint">{tUi(problem || '按实际生图次数消耗当前 API 额度；动作串行生成，可随时停止。')}</p>{notice && <p className="ed-notice" role="status">{tUi(notice)}</p>}
        </footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={event => { if (event.target === event.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '角色全动作生成记录' : '选择角色原图')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'reference' && <div className="ed-segment">{(['history', 'canvas'] as const).map(tab => <button key={tab} aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>{tUi(tab === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索记录或素材')} placeholder={tUi('搜索动作或角色描述')} value={query} onChange={event => { setQuery(event.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker && (picker === 'results' ? shownSessions.slice(0, limit).map(item => <button key={item.id} disabled={!!busy} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{recordLabel(item)}</span></button>) : shownAssets.slice(0, limit).map(asset => <button key={asset.id} disabled={!!busy} onClick={() => void pickSource(asset)}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <img src={asset.thumbnail} alt="" />}<span>{asset.name}</span></button>))}</div>{loading ? <p className="ed-hint">{tUi('正在读取历史…')}</p> : !(picker === 'results' ? shownSessions.length : shownAssets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}{(picker === 'results' ? shownSessions.length : shownAssets.length) > limit && <button onClick={() => setLimit(value => value + 48)}>{tUi('显示更多')}</button>}</dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
