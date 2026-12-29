import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Check, Download, History, ImagePlus, Loader2, Maximize2, RotateCcw, Upload, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config';
import { getResolutionsForModel } from '../../config/api.constants';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { StudioGenerationMedia, studioHistoryImageEntry, studioMediaPreview } from '../../app/studioShell/StudioGenerationMedia';
import { LightboxHost, preloadLightbox } from '../../app/LightboxHost';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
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
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { generateNodeDownloadFileName } from '../../utils/downloadFileName';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { LocalMedia } from '../localEdit/localEdit';
import { parseDirectionDraft, directionInputProblem, directionPrompt, DIRECTION_CELLS, DIAGONALS, VIEW_KEYS, VIEW_LABELS, type DirectionDraft, type DirectionId, type DirectionMedia, type ViewKey } from './eightDirections';
import { directionMediaBlob, generateDirectionSheet, loadLocalImage, prepareDirectionViews, saveDirectionMedia } from './eightDirectionsRuntime';
import './eightDirections.css';

export type EightDirectionsRecord = { draft: DirectionDraft; cells: Partial<Record<DirectionId, DirectionMedia>>; warnings: string[] };
const draftKey = () => teachingDraftKey('qiaodoumayi_eight_directions_v1');
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
function MediaImage({ media }: { media?: DirectionMedia }) {
    return media ? <StudioGenerationMedia thumbnailOnly entry={{ id: media.assetId || '', assetId: media.assetId,
        content: media.url, originalUrl: media.url, thumbnailUrl: media.thumbnailUrl || '', mediaType: 'image', createdAt: 0, generatedImages: [] }} /> : <ImagePlus size={22} strokeWidth={1.3} />;
}
function mediaHistory(media: DirectionMedia, id: string, source: HistoryItem): HistoryItem {
    return { ...source, id, url: media.url || '', originalUrl: media.url || undefined, _assetId: media.assetId,
        _ossRemoteUrl: media.assetId ? undefined : media.url, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId,
        thumbnailUrl: media.thumbnailUrl, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, prompt: `角色八方向 · ${media.name}`, width: source.eightDirections!.draft.cellSize, height: source.eightDirections!.draft.cellSize };
}
export default function EightDirectionsWorkspace({ host, apiConfigs, runEditImage, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); useOpenRouterSendPlatform();
    const { isDark } = useStudioContentTheme();
    const savedKeys = useSavedApiKeys().filter(key => !isPlatformSyncedSavedApiKey(key));
    const [draft, setDraft] = useState(() => parseDirectionDraft(localStorage.getItem(draftKey()))), draftRef = useRef(draft); draftRef.current = draft;
    const [result, setResult] = useState<HistoryItem | null>(null), [selected, setSelected] = useState<DirectionId | 'sheet'>('sheet');
    const [unsaved, setUnsaved] = useState(false);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const [preview, setPreview] = useState<Partial<Record<ViewKey, DirectionMedia>>>({});
    const [busy, setBusy] = useState(''), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<ViewKey | 'results' | null>(null), [tab, setTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]), [loadingHistory, setLoadingHistory] = useState(false), [query, setQuery] = useState(''), [limit, setLimit] = useState(60);
    const [revision, setRevision] = useState(0), [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const fileInput = useRef<HTMLInputElement>(null), fileTarget = useRef<ViewKey>('front'), dialog = useRef<HTMLDialogElement>(null);
    const lock = useRef(false), alive = useRef(true), owner = useRef(`eight-directions-${crypto.randomUUID()}`), pendingId = useRef(''), remoteId = useRef('');
    const patch = (value: Partial<DirectionDraft>) => { if (!lock.current) { setDraft(d => ({ ...d, ...value })); setPreview({}); } };
    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current) throw new Error('角色八方向正在处理，请完成后再切换存储位置。'); saveDraft(); }), []);
    useEffect(() => {
        const refresh = () => setRevision(n => n + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        const changed = () => { setDraft(parseDirectionDraft(localStorage.getItem(draftKey()))); setResult(null); setPreview({}); setOlder([]); setPicker(null); setLightbox(null); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => { unsubscribe(); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed); };
    }, []);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            if (remoteId.current) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: remoteId.current } }));
            const id = pendingId.current;
            if (id) setHistory(h => h.map(item => item.id === id && item.status === 'generating' ? { ...item, status: 'failed', errorMsg: '工具已关闭，已停止等待和本地处理。' } : item));
            setStudioBusy('canvas', owner.current, false);
        };
    }, []);
    useEffect(() => { if (!host) { setPicker(null); setActiveDropdown(null); setLightbox(null); } }, [host]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => {
        if (!picker) return;
        let current = true; setLoadingHistory(true); setQuery(''); setLimit(60);
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (current) setOlder(page.items); })
            .catch(error => { if (current) setNotice(errorText(error)); }).finally(() => { if (current) setLoadingHistory(false); });
        return () => { current = false; };
    }, [picker]);
    const models = useMemo(() => buildEditImageConfigList(apiConfigs.filter(c => c.enabled !== false)), [apiConfigs, revision]);
    const config = models.find(c => c.id === draft.modelId) || models[0];
    const selectedKeyId = draft.savedApiKeyId || savedApiKeyIdFromPlatformGroup(draft.group);
    const keyValue = selectedKeyId ? platformGroupForSavedApiKey(selectedKeyId) : draft.group === 'auto' ? PLATFORM_GROUP_AUTO : draft.group;
    const resolutions = config?.resolutions?.length ? config.resolutions : getResolutionsForModel(config?.id || '');
    const resolution = resolutions.includes(draft.resolution) ? draft.resolution : resolutions[0] || '2K';
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()]))
        .filter(item => item.type === 'image' && item.status !== 'generating' && item.status !== 'failed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history]);
    const assets = useMemo(() => tab === 'canvas' ? motionCanvasAssets(picker ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset), [tab, picker, records, getCanvasNodes]);
    const shownAssets = assets.filter(a => a.name.toLowerCase().includes(query.toLowerCase())).slice(0, limit);
    const sessions = records.filter(item => item.studioTool === 'eight-directions' && item.eightDirections).filter(item => (item.prompt || '').toLowerCase().includes(query.toLowerCase()));
    const begin = (message: string) => {
        if (lock.current) return false;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return false; }
        lock.current = true; setBusy(message); setNotice(''); setActiveDropdown(null); setStudioBusy('canvas', owner.current, true); return true;
    };
    const end = () => { lock.current = false; setStudioBusy('canvas', owner.current, false); if (alive.current) setBusy(''); };
    const importFile = async (file: File, key: ViewKey) => {
        if (!begin('正在导入角色图…')) return;
        try {
            if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('请选择 PNG、JPG 或 WebP 图片。');
            if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('单张角色图需大于 0 且不超过 10 MB。');
            const url = URL.createObjectURL(file); let image: HTMLCanvasElement;
            try { image = await loadLocalImage({ url }); } finally { URL.revokeObjectURL(url); }
            if (!alive.current) return;
            const media = await saveDirectionMedia(image, file.name.replace(/\.[^.]+$/, ''), crypto.randomUUID());
            if (alive.current) { setDraft(d => ({ ...d, views: { ...d.views, [key]: media } })); setPreview({}); setPicker(null); }
        } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const upload = (key: ViewKey) => { if (!lock.current) { fileTarget.current = key; fileInput.current?.click(); } };
    const pickAsset = async (asset: MotionAsset) => {
        if (!picker || picker === 'results' || !begin('正在读取原图…')) return;
        const key = picker; let file: File;
        try { file = await readMotionAssetFile(asset); } catch (error) { if (alive.current) setNotice(errorText(error)); end(); return; }
        end(); if (alive.current) await importFile(file, key);
    };
    const alignPreview = async () => {
        const problem = directionInputProblem(draft); if (problem) { setNotice(problem); return; }
        if (!begin('正在预览对齐…')) return;
        try {
            const value = await prepareDirectionViews(structuredClone(draft), () => alive.current);
            if (alive.current) {
                setPreview(Object.fromEntries(Object.entries(value.views).map(([key, image]) => [key, { url: '', thumbnailUrl: image!.toDataURL('image/png'), name: VIEW_LABELS[key as ViewKey] }])));
                setNotice(['对齐预览完成，未调用模型。', ...value.warnings].join(' '));
            }
        } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const generate = async () => {
        const problem = directionInputProblem(draft); if (problem || !config) { setNotice(problem || '请先在 API 接入中配置图像模型。'); return; }
        if (selectedKeyId && !savedKeys.some(key => key.id === selectedKeyId)) { setNotice('所选 Key 已删除或不可用，请重新选择。'); return; }
        if (!begin('正在准备角色参考…')) return;
        const snapshot = structuredClone({ ...draft, savedApiKeyId: selectedKeyId, modelId: config.id, resolution }), model = { ...config }, id = crypto.randomUUID(), started = Date.now();
        pendingId.current = id; remoteId.current = ''; setProgress(0);
        let completedResult: HistoryItem | null = null;
        const pending: HistoryItem = { id, type: 'image', url: '', studioTool: 'eight-directions', modelName: model.modelName,
            prompt: `角色八方向 · ${snapshot.description || snapshot.views.front?.name || '游戏角色'}`, status: 'generating', progress: 0, ...teachingTag(), ...createHistoryTimeFields(started) };
        setHistory(h => [pending, ...h]);
        try {
            setBusy('正在生成角色八方向…');
            const output = await generateDirectionSheet(snapshot, model, runEditImage, () => alive.current, progress => {
                setProgress(progress); setHistory(h => h.map(item => item.id === id ? { ...item, progress } : item));
            }, taskId => { remoteId.current = taskId; });
            if (!alive.current) return;
            setBusy('正在保存方向图…');
            const sheet = await saveDirectionMedia(output.sheet, '八方向总览', id, 512), cells: EightDirectionsRecord['cells'] = {};
            for (const cell of DIRECTION_CELLS) if (output.cells[cell.id]) {
                if (!alive.current) return;
                cells[cell.id] = await saveDirectionMedia(output.cells[cell.id]!, cell.label, `${id}-${cell.id}`);
            }
            if (!alive.current) return;
            const completed: HistoryItem = { ...pending, status: 'completed', progress: 100, url: sheet.url || '', originalUrl: sheet.url || undefined,
                thumbnailUrl: sheet.thumbnailUrl, _assetId: sheet.assetId, ...(sheet.assetId ? {} : { _ossRemoteUrl: sheet.url, _ossThumbnailUrl: sheet.thumbnailUrl, _globalOssUrlOnly: true, ossUploaded: true }),
                width: output.sheet.width, height: output.sheet.height, ratio: '1:1', durationMs: Date.now() - started,
                eightDirections: { draft: snapshot, cells, warnings: output.warnings } };
            // Keep a usable in-memory result even if the subsequent persistent write fails.
            completedResult = completed; setResult(completed); setSelected('sheet'); setUnsaved(true);
            await persistHistoryToStorage([completed], { force: true });
            if (!alive.current) return;
            setHistory(h => h.map(item => item.id === id ? completed : item));
            if (alive.current) { setUnsaved(false); setNotice(output.warnings.length ? output.warnings.join(' ') : '八方向已保存到生成历史，可选择单向或整套发送到画布。'); }
        } catch (error) {
            const message = errorText(error);
            if (alive.current) { setNotice(completedResult ? `图片已生成，历史保存失败：${message}。可重试保存或先导出。` : message);
                setHistory(h => h.map(item => item.id === id ? completedResult || { ...item, status: 'failed', errorMsg: message } : item)); }
        } finally { pendingId.current = ''; remoteId.current = ''; end(); }
    };
    const selectedMedia = selected === 'sheet' ? null : result?.eightDirections?.cells[selected];
    const retrySave = async () => {
        if (!result || !begin('正在保存生成记录…')) return;
        try { await persistHistoryToStorage([result], { force: true }); if (alive.current) { setUnsaved(false); setNotice('生成记录已保存。'); } }
        catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const send = async (all = false) => {
        if (!result || !onSendToCanvas || !begin('正在发送到画布…')) return;
        try {
            const items = all ? DIRECTION_CELLS.filter(c => c.id !== 'center' && result.eightDirections?.cells[c.id]).map(c => mediaHistory(result.eightDirections!.cells[c.id]!, `${result.id}-${c.id}`, result))
                : selectedMedia ? [mediaHistory(selectedMedia, `${result.id}-${selected}`, result)] : [result];
            await onSendToCanvas(items); if (alive.current) setNotice(`已发送 ${items.length} 张图片到画布。`);
        } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const download = async (zip = false) => {
        if (!result || !begin('正在导出方向素材…')) return;
        try {
            const sheet: LocalMedia = { url: result.originalUrl || result._ossRemoteUrl || result.url, assetId: result._assetId };
            let blob: Blob;
            if (zip) {
                const { default: JSZip } = await import('jszip'), archive = new JSZip();
                archive.file('sheet.png', await directionMediaBlob(sheet));
                for (const cell of DIRECTION_CELLS) {
                    const media = result.eightDirections?.cells[cell.id]; if (media) archive.file(`${cell.id}.png`, await directionMediaBlob(media));
                    if (!alive.current) return;
                }
                archive.file('directions.json', JSON.stringify({ cellSize: result.eightDirections!.draft.cellSize, rows: 3, columns: 3,
                    cells: DIRECTION_CELLS.map((cell, index) => ({ direction: cell.id, label: cell.label, row: Math.floor(index / 3), column: index % 3, available: !!result.eightDirections!.cells[cell.id] })),
                    prompt: directionPrompt(result.eightDirections!.draft), warnings: result.eightDirections!.warnings }, null, 2));
                blob = await archive.generateAsync({ type: 'blob' });
            } else blob = await directionMediaBlob(selectedMedia || sheet);
            if (!alive.current) return;
            const name = await generateNodeDownloadFileName({ nodeName: `角色八方向-${zip ? '整套' : selected}`, previewType: 'image' }, 0, undefined, zip ? 'zip' : 'png');
            const saved = await downloadBlobToUserFolder(blob, name, 'image');
            if (!saved.ok) throw new Error(saved.error || '导出未完成，请重试。'); if (alive.current) setNotice(saved.hint);
        } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const restore = async (item: HistoryItem) => {
        if (!begin('正在读取生成记录…')) return;
        try {
            const restored = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) };
            restored.prompt = await resolveHistoryItemPrompt(restored);
            if (!alive.current || !restored.eightDirections) return;
            setDraft(parseDirectionDraft(JSON.stringify(restored.eightDirections.draft))); setResult(restored); setUnsaved(false); setSelected('sheet'); setPreview({}); setPicker(null); setNotice('已恢复生成记录和当时的设置。');
        } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const enlarge = (button: HTMLButtonElement, item = result) => {
        if (item) setLightbox(studioMediaPreview(studioHistoryImageEntry(item), button, { title: '角色八方向', prompt: item.prompt }));
    };
    const problem = directionInputProblem(draft), inputKeys = draft.mode === 'complete' ? VIEW_KEYS : ['front'] as const;
    const generating = !!busy && !!pendingId.current;
    const inputCell = (key: ViewKey) => <div key={key} className="ed-input" onDragOver={e => { e.preventDefault(); e.stopPropagation(); }} onDrop={e => { e.preventDefault(); e.stopPropagation(); const file = e.dataTransfer.files[0]; if (file) void importFile(file, key); }}>
        <div className="ed-row"><strong>{tUi(draft.mode === 'single' ? '角色参考' : VIEW_LABELS[key])}</strong>{draft.views[key] && <button className="ed-icon" aria-label={tUi('移除 {0}', tUi(VIEW_LABELS[key]))} disabled={!!busy} onClick={() => patch({ views: { ...draft.views, [key]: undefined } })}><X size={14} /></button>}</div>
        <button className="ed-upload" style={{ imageRendering: draft.style === 'pixel' ? 'pixelated' : undefined }} disabled={!!busy} onClick={() => upload(key)}><MediaImage media={preview[key] || draft.views[key]} /><span>{draft.views[key]?.name || tUi('添加角色图')}</span></button>
        <div className="ed-input-actions"><button disabled={!!busy} onClick={() => upload(key)}><Upload size={12} />{tUi('上传')}</button><button disabled={!!busy} onClick={() => { setPicker(key); setTab('history'); }}><ImagePlus size={12} />{tUi('从素材选')}</button></div>
    </div>;
    if (!host) return null;
    return createPortal(<section className="ed-workspace" aria-label={tUi('角色八方向')}>
        <input hidden ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importFile(file, fileTarget.current); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('角色八方向')}</h1><p>{tUi('游戏')} <span>/</span> {tUi('同一角色，八个朝向')}</p></div><button disabled={!!busy} onClick={() => setPicker('results')}><History size={15} />{tUi('生成记录')}</button></header>
        <div className="ed-body"><main className="ed-main"><div className="ed-stage-head"><div className="ed-segment" aria-label={tUi('生成模式')}>{(['single', 'complete'] as const).map(mode => <button key={mode} disabled={!!busy} aria-pressed={draft.mode === mode} onClick={() => patch({ mode })}>{tUi(mode === 'single' ? '单图生成' : '补全斜向')}</button>)}</div><small>{tUi('一次生成 · 固定格位')}</small></div>
            <div className="ed-stage" aria-busy={generating}>{generating ? <ToolGenerationProgress label={tUi(busy)} progress={progress} /> : <div className={`ed-grid ${result ? 'has-result' : ''}`} aria-label={tUi('八方向格位')}>
                {DIRECTION_CELLS.map(cell => {
                    const media = result?.eightDirections?.cells[cell.id], diagonal = DIAGONALS.includes(cell.id as typeof DIAGONALS[number]);
                    const placeholder = !result && cell.id === 'center' ? draft.views.front : undefined;
                    return <button key={cell.id} className={`ed-cell ${cell.id === 'center' ? 'is-anchor' : ''}`} style={{ imageRendering: (result?.eightDirections?.draft || draft).style === 'pixel' ? 'pixelated' : undefined }} aria-label={tUi(cell.label)} aria-pressed={selected === cell.id} disabled={!!busy || !media} onClick={() => setSelected(cell.id)} onDoubleClick={e => { if (media && result) enlarge(e.currentTarget, mediaHistory(media, `${result.id}-${cell.id}`, result)); }}>
                        {media && result ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(mediaHistory(media, `${result.id}-${cell.id}`, result))} /> : placeholder ? <MediaImage media={placeholder} /> : <span className="ed-cell-arrow">{cell.arrow}</span>}
                        <span className="ed-cell-label">{tUi(cell.id === 'center' && !draft.views.front && !result ? '角色锚点' : cell.label)}{!result && draft.mode === 'complete' && diagonal && draft.targets.includes(cell.id as typeof DIAGONALS[number]) && <i />}</span>
                    </button>;
                })}
            </div>}</div>
            <div className="ed-result-bar"><div><strong>{tUi(selected === 'sheet' ? '八方向总览' : DIRECTION_CELLS.find(c => c.id === selected)!.label)}</strong><small>{result ? `${result.eightDirections!.draft.cellSize} × ${result.eightDirections!.draft.cellSize} / ${tUi('单格')}` : tUi('生成后可选择任一方向')}</small></div><button disabled={!!busy || !result} aria-pressed={selected === 'sheet'} onClick={() => setSelected('sheet')}>{tUi('总览')}</button><button disabled={!!busy || !result} aria-label={tUi('放大查看原图')} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={e => enlarge(e.currentTarget, selectedMedia && result ? mediaHistory(selectedMedia, `${result.id}-${selected}`, result) : result)}><Maximize2 size={15} /></button><button disabled={!!busy || !result} aria-label={tUi('导出当前 PNG')} onClick={() => void download()}><Download size={15} />PNG</button><button disabled={!!busy || !result || !onSendToCanvas} onClick={() => void send()}><ArrowUpRight size={15} />{tUi('发送到画布')}</button></div>
            {result && <div className="ed-suite-actions">{unsaved && <button disabled={!!busy} onClick={() => void retrySave()}>{tUi('重试保存记录')}</button>}<button disabled={!!busy} onClick={() => void download(true)}>{tUi('整套导出 ZIP')}</button><button disabled={!!busy || !onSendToCanvas} onClick={() => void send(true)}>{tUi('全部方向发送到画布')}</button></div>}
            <p className="ed-stage-note">{tUi(result ? '中心保留角色锚点；切换参数后，点击生成制作新一版。' : '上排背向 · 中排侧向 · 下排正向，中心保留原图。')}</p>
        </main><aside className="ed-sidebar"><div className="ed-settings"><section><div className="ed-section-heading"><strong>{tUi(draft.mode === 'single' ? '角色来源' : '已有视图')}</strong><small>{tUi('PNG / JPG / WebP')}</small></div><div className={`ed-inputs ${draft.mode === 'complete' ? 'is-multiple' : ''}`}>{inputKeys.map(inputCell)}</div><p className="ed-hint">{tUi(draft.mode === 'single' ? '推荐透明底全身图；也可只填描述创建角色。' : '正面、背面必填；缺少一侧时需确认角色对称。')}</p>
                <textarea className="ed-textarea" aria-label={tUi('角色描述与补充要求')} maxLength={2000} rows={3} disabled={!!busy} placeholder={tUi('角色描述或补充要求，例如：保留左腰佩剑、披风和发型。')} value={draft.description} onChange={e => patch({ description: e.target.value })} />
            </section>{draft.mode === 'complete' && <section><strong>{tUi('待补斜向')}</strong><div className="ed-targets">{DIAGONALS.map(id => <button key={id} disabled={!!busy} aria-pressed={draft.targets.includes(id)} onClick={() => patch({ targets: draft.targets.includes(id) ? draft.targets.filter(v => v !== id) : [...draft.targets, id] })}>{draft.targets.includes(id) && <Check size={12} />}{tUi(DIRECTION_CELLS.find(c => c.id === id)!.label)}</button>)}</div><label className="ed-check"><input type="checkbox" checked={draft.symmetry} disabled={!!busy} onChange={e => patch({ symmetry: e.target.checked })} />{tUi('角色左右对称，允许镜像缺失侧面')}</label><button className="ed-preview-button" disabled={!!busy || !!problem} onClick={() => void alignPreview()}><RotateCcw size={13} />{tUi('预览对齐 · 不调用模型')}</button></section>}
            <section><strong>{tUi('画面设置')}</strong><div className="ed-field"><span>{tUi('画风')}</span><NodeParamDropdown scopeId="eight-directions" dropdownType="style" ariaLabel={tUi('画风')} value={draft.style} options={[{ value: 'reference', label: '跟随原图' }, { value: 'pixel', label: '像素风格' }]} onSelect={value => patch({ style: value as DirectionDraft['style'] })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>
                <div className="ed-field"><span>{tUi('单格尺寸')}</span><NodeParamDropdown scopeId="eight-directions" dropdownType="cell-size" ariaLabel={tUi('单格尺寸')} value={String(draft.cellSize)} options={[128, 256, 512].map(size => ({ value: String(size), label: `${size} × ${size}` }))} onSelect={value => patch({ cellSize: Number(value) as DirectionDraft['cellSize'] })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>
                <div className="ed-field"><span>{tUi('对齐')}</span><NodeParamDropdown scopeId="eight-directions" dropdownType="alignment" ariaLabel={tUi('对齐方式')} value={draft.alignment} options={[{ value: 'height', label: '统一身高与脚底线' }, { value: 'pixels', label: '保留像素比例 · 不放大' }]} onSelect={value => patch({ alignment: value as DirectionDraft['alignment'] })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>
                <div className="ed-field"><span>{tUi('背景')}</span><NodeParamDropdown scopeId="eight-directions" dropdownType="background" ariaLabel={tUi('背景')} value={draft.background} options={[{ value: 'transparent', label: '透明背景' }, { value: 'color', label: '纯色背景' }, { value: 'keep', label: '保留原背景' }]} onSelect={value => patch({ background: value as DirectionDraft['background'] })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={!!busy} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>
                {draft.background !== 'keep' && <label className="ed-field"><span>{tUi(draft.background === 'transparent' ? '去底参考色' : '背景颜色')}</span><input type="color" aria-label={tUi('背景颜色')} disabled={!!busy} value={draft.color} onChange={e => patch({ color: e.target.value })} /></label>}
                {draft.background === 'keep' && <p className="ed-hint">{tUi('保留背景时按整格缩放，不单独移动人物。')}</p>}
                {draft.mode === 'single' && <label className="ed-check"><input type="checkbox" checked={draft.pureSide} disabled={!!busy} onChange={e => patch({ pureSide: e.target.checked })} />{tUi('左右侧面使用严格 90° 朝向')}</label>}
            </section><details className="ed-prompt"><summary>{tUi('查看生成提示词')}</summary><pre>{directionPrompt(draft)}</pre></details></div>
            <footer className="ed-generate-panel"><div className="ed-model-row">{config ? <ChatModelDropdown scopeId="eight-directions" value={config.id} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={modelId => patch({ modelId })} dropdownType="eight-directions-model" className="ed-model-picker" logoKind="image" showChannelBar channelKind="gen" menuPlacement="above" disabled={!!busy} /> : <p className="ed-hint">{tUi('请先在 API 接入中配置图像模型。')}</p>}
                    <NodeParamDropdown scopeId="eight-directions" dropdownType="resolution" ariaLabel={tUi('生成分辨率')} value={resolution} onSelect={value => patch({ resolution: value })} options={(resolutions.length ? resolutions : ['2K']).map(value => ({ value, label: value }))} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} menuPlacement="above" trackAnchorAnimation={false} disabled={!!busy} />
                    {config && <PlatformGroupPicker modelId={config.id} modelConfigId={config.id} modelName={config.modelName} uiResolution={resolution} platformGroup={keyValue} onGroupChange={value => { const savedApiKeyId = savedApiKeyIdFromPlatformGroup(value); patch(savedApiKeyId ? { savedApiKeyId } : { savedApiKeyId: '', group: value }); }} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" persistModelSettings={false} className="ed-key-picker" disabled={!!busy} />}</div>
                <button className="ed-primary" disabled={!!busy || !!problem || !config} onClick={() => void generate()}>{busy ? !generating && <Loader2 size={16} className="ed-spin" /> : <ArrowUpRight size={16} />}{tUi(busy || (draft.mode === 'single' ? '生成角色八方向' : '生成选中斜向'))}</button><p className="ed-hint" role={busy ? 'status' : undefined}>{tUi(problem || '每次点击提交一次生成，结果会保存到图片历史。')}</p>
                {notice && <p className="ed-notice" role="status">{tUi(notice)}</p>}
            </footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={e => { if (e.target === e.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '八方向生成记录' : '选择角色原图')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>
            {picker !== 'results' && <div className="ed-segment">{(['history', 'canvas'] as const).map(value => <button key={value} aria-pressed={tab === value} onClick={() => { setTab(value); setLimit(60); }}>{tUi(value === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索素材')} placeholder={tUi('搜索名称或提示词')} value={query} onChange={e => { setQuery(e.target.value); setLimit(60); }} />
            <div className="ed-picker-grid">{picker && (picker === 'results' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={!!busy} onClick={() => void restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{item.prompt}</span></button>) : shownAssets.map(asset => <button key={asset.id} disabled={!!busy} onClick={() => void pickAsset(asset)}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <img src={asset.thumbnail} alt="" />}<span>{asset.name}</span></button>))}</div>
            {loadingHistory && <p className="ed-hint">{tUi('正在读取历史…')}</p>}{!loadingHistory && !(picker === 'results' ? sessions.length : shownAssets.length) && <p className="ed-hint">{tUi('暂无可选素材')}</p>}<button onClick={() => setLimit(n => n + 60)}>{tUi('显示更多')}</button>
        </dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
