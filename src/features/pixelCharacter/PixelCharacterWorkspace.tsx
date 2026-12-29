import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Download, History, ImagePlus, Maximize2, Sparkles, Square, Upload, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { apiConfigManager } from '../../config';
import { getResolutionsForModel } from '../../config/api.constants';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { StudioGenerationParameters } from '../../app/studioShell/StudioGenerationParameters';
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
import { PIXEL_BACKGROUNDS, parsePixelCharacterDraft, pixelCharacterPrompt, pixelCharacterVariant, processPixelCharacter, type PixelCharacterDraft } from './pixelCharacter';
import templateUrl from './assets/template.png';
import '../eightDirections/eightDirections.css';
import './pixelCharacter.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_pixel_character_v1');
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const recordLabel = (item: HistoryItem) => item.prompt?.split('\n')[0] || '预设像素角色';
const loadDraft = () => { try { return parsePixelCharacterDraft(localStorage.getItem(draftKey())); } catch { return parsePixelCharacterDraft(null); } };
function ReferenceThumbnail({ media }: { media: DirectionMedia }) {
    return <StudioGenerationMedia thumbnailOnly entry={{ id: media.assetId || '', createdAt: 0, content: media.url, originalUrl: media.url,
        assetId: media.assetId, thumbnailUrl: media.thumbnailUrl || '', generatedImages: [], mediaType: 'image' }} />;
}
export default function PixelCharacterWorkspace({ host, apiConfigs, runEditImage, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); useOpenRouterSendPlatform();
    const { isDark } = useStudioContentTheme(), savedKeys = useSavedApiKeys().filter(key => !isPlatformSyncedSavedApiKey(key));
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [result, setResult] = useState<HistoryItem | null>(null), [processed, setProcessed] = useState(false), [unsaved, setUnsaved] = useState<HistoryItem | null>(null);
    const [busy, setBusy] = useState(''), [progress, setProgress] = useState(0), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<'reference' | 'results' | null>(null), [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [loading, setLoading] = useState(false), [limit, setLimit] = useState(48);
    const [revision, setRevision] = useState(0), [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const fileInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null);
    const lock = useRef(false), alive = useRef(true), token = useRef(0), pendingId = useRef(''), remoteId = useRef(''), owner = useRef(`pixel-character-${crypto.randomUUID()}`);
    const patch = (value: Partial<PixelCharacterDraft>) => { if (!lock.current) setDraft(previous => ({ ...previous, ...value })); };
    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current) throw new Error('预设像素角色正在处理，请完成后再切换存储位置。'); saveDraft(); }), []);
    useEffect(() => {
        const refresh = () => setRevision(value => value + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        const changed = () => { setDraft(loadDraft()); setResult(null); setOlder([]); setUnsaved(null); setPicker(null); setLightbox(null); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => { unsubscribe(); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed); };
    }, []);
    const cancel = () => {
        token.current++;
        if (remoteId.current) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: remoteId.current } }));
        const id = pendingId.current;
        if (id) setHistory(items => items.map(item => item.id === id && item.status === 'generating' ? { ...item, status: 'failed', errorMsg: '已停止生成。' } : item));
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
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()]))
        .filter(item => item.type === 'image' && item.status === 'completed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history]);
    const sessions = records.filter(item => item.studioTool === 'pixel-character' && item.pixelCharacter);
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
            let media: DirectionMedia;
            try { media = await saveDirectionMedia(image, file.name.replace(/\.[^.]+$/, ''), crypto.randomUUID()); }
            finally { image.width = image.height = 1; }
            if (alive.current) { setDraft(value => ({ ...value, reference: media })); setPicker(null); }
        } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const pickSource = async (asset: MotionAsset) => {
        if (!begin('正在读取角色原图…')) return;
        let file: File;
        try { file = await readMotionAssetFile(asset); } catch (error) { if (alive.current) setNotice(errorText(error)); end(); return; }
        end(); if (alive.current) await importReference(file);
    };
    const generate = async () => {
        if (!draft.description.trim() && !draft.reference) { setNotice('请填写角色描述或添加角色参考图。'); return; }
        if (!config) { setNotice('请先配置图像模型。'); return; }
        if (selectedKeyId && !savedKeys.some(key => key.id === selectedKeyId)) { setNotice('所选 Key 已不可用，请重新选择。'); return; }
        if (!begin('正在准备角色模板…')) return;
        const generation = ++token.current, valid = () => alive.current && generation === token.current;
        const snapshot = structuredClone({ ...draft, modelId: config.id, resolution, savedApiKeyId: selectedKeyId || '' });
        const id = crypto.randomUUID(), started = Date.now(), prompt = pixelCharacterPrompt(snapshot);
        const pending: HistoryItem = { id, type: 'image', url: '', studioTool: 'pixel-character', status: 'generating', progress: 0,
            modelName: config.modelName, prompt: `预设像素角色 · ${snapshot.description || snapshot.reference?.name || '游戏角色'}\n\n${prompt}`, ...teachingTag(), ...createHistoryTimeFields(started) };
        pendingId.current = id; remoteId.current = ''; setProgress(0); setHistory(items => [pending, ...items]);
        let completed: HistoryItem | null = null, receiving = true;
        try {
            const template = await loadLocalImage({ url: new URL(templateUrl, window.location.href).href });
            const firstImage = template.toDataURL('image/png'); template.width = template.height = 1;
            const references: string[] = [];
            if (snapshot.reference) {
                const image = await loadLocalImage(snapshot.reference); references.push(image.toDataURL('image/png')); image.width = image.height = 1;
            }
            if (!valid()) return;
            setBusy('正在生成像素角色…');
            const urls = await runEditImage(firstImage, prompt, { ...config }, '1:1', resolution, {
                rawPrompt: true, refImages: references, platformGroup: snapshot.group, savedApiKeyId: snapshot.savedApiKeyId || undefined,
                sourceSettings: { gptImageOutputFormat: 'png', gptImageBackground: 'opaque' },
                onProgress: value => { if (valid() && receiving) { setProgress(value); setHistory(items => items.map(item => item.id === id ? { ...item, progress: value } : item)); } },
                onRemoteTaskId: taskId => { remoteId.current = taskId; if (!valid()) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId } })); },
            });
            receiving = false;
            if (!valid()) return;
            if (!urls?.[0]) throw new Error('模型没有返回图片，请重试。');
            setBusy('正在保存角色原图…');
            const image = await loadLocalImage({ url: urls[0] });
            let original: DirectionMedia;
            const width = image.width, height = image.height;
            try { original = await saveDirectionMedia(image, '像素角色原图', id, 512); } finally { image.width = image.height = 1; }
            if (!valid()) return;
            completed = pixelCharacterVariant({ ...pending, status: 'completed', progress: 100, durationMs: Date.now() - started,
                pixelCharacter: { draft: snapshot, original, originalWidth: width, originalHeight: height } }, false);
            setResult(completed); setProcessed(false); setUnsaved(completed);
            setHistory(items => items.map(item => item.id === id ? completed! : item));
            await persistHistoryToStorage([completed], { force: true });
            if (valid()) { setUnsaved(null); setNotice('已保存原图。可一键处理为 256 × 256 透明精灵表。'); }
        } catch (error) {
            if (valid()) {
                const message = errorText(error);
                if (!completed) setHistory(items => items.map(item => item.id === id ? { ...item, status: 'failed', errorMsg: message } : item));
                setNotice(completed ? `图片已保留，历史保存失败：${message}。请重试保存。` : message);
            }
        } finally { receiving = false; pendingId.current = ''; remoteId.current = ''; end(); }
    };
    const runAction = async (message: string, action: () => Promise<void>) => {
        if (!begin(message)) return;
        try { await action(); } catch (error) { if (alive.current) setNotice(errorText(error)); } finally { end(); }
    };
    const process = () => void runAction('正在缩放并去除连通底色…', async () => {
        if (!result?.pixelCharacter) return;
        const image = await loadLocalImage(result.pixelCharacter.original);
        try {
            if (!alive.current) return;
            const source = image.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, image.width, image.height);
            const output = document.createElement('canvas'); output.width = output.height = 256;
            let media: DirectionMedia;
            try {
                output.getContext('2d')!.putImageData(new ImageData(processPixelCharacter(source.data, image.width, image.height), 256, 256), 0, 0);
                media = await saveDirectionMedia(output, '像素角色透明图', `${result.id}-processed`, 256);
            } finally { output.width = output.height = 1; }
            if (!alive.current) return;
            const next = pixelCharacterVariant({ ...result, pixelCharacter: { ...result.pixelCharacter, processed: media } }, true);
            setResult(next); setProcessed(true); setUnsaved(next); setHistory(items => items.map(item => item.id === next.id ? next : item));
            await persistHistoryToStorage([next], { force: true });
            if (alive.current) { setUnsaved(null); setNotice('已保存 256 × 256 透明图，生成原图仍保留。'); }
        } finally { image.width = image.height = 1; }
    });
    const displayed = result?.pixelCharacter ? pixelCharacterVariant(result, processed) : null;
    const restore = (item: HistoryItem) => void runAction('正在读取生成记录…', async () => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }; full.prompt = await resolveHistoryItemPrompt(full);
        if (!alive.current || !full.pixelCharacter) return;
        setDraft(parsePixelCharacterDraft(JSON.stringify(full.pixelCharacter.draft))); setResult(full); setProcessed(!!full.pixelCharacter.processed); setPicker(null); setUnsaved(null); setNotice('已恢复角色设置、原图和处理结果。');
    });
    const download = () => void runAction('正在读取原图并下载…', async () => {
        if (!displayed) return;
        const blob = await directionMediaBlob({ url: displayed.originalUrl || displayed._ossRemoteUrl || displayed.url, assetId: displayed._assetId });
        const saved = await downloadBlobToUserFolder(blob, `像素角色-${processed ? '256透明' : '生成原图'}.png`, 'image');
        if (!saved.ok) throw new Error(saved.error || '下载未完成，请重试。'); if (alive.current) setNotice(saved.hint);
    });
    const send = () => void runAction('正在发送到画布…', async () => { if (displayed && onSendToCanvas) { await onSendToCanvas([displayed]); if (alive.current) setNotice('已发送到画布。'); } });
    const retrySave = () => void runAction('正在保存记录…', async () => { if (unsaved) { await persistHistoryToStorage([unsaved], { force: true }); if (alive.current) setUnsaved(null); } });
    const generating = !!busy && !!pendingId.current;
    if (!host) return null;
    return createPortal(<section className={`ed-workspace pc-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('预设像素角色')}>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={fileInput} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void importReference(file); }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('预设像素角色')}</h1><p>{tUi('游戏')} / {tUi('V2.3OT · 2:1 角色模板')}</p></div><button disabled={!!busy} onClick={() => setPicker('results')}><History size={15} />{tUi('生成记录')}</button></header>
        <div className="ed-body"><main className="ed-main"><div className="ed-stage-head"><strong>{tUi(displayed ? '角色帧图' : '模板预览')}</strong><small>8 × 4 · 32 {tUi('格')}</small></div>
            <div className="pc-stage">{generating ? <ToolGenerationProgress label={tUi(busy)} progress={progress} /> : displayed ? <button className={`pc-sheet ${processed ? 'is-processed' : ''}`} aria-label={tUi('放大查看角色原图')} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => setLightbox(studioMediaPreview(studioHistoryImageEntry(displayed), event.currentTarget, { title: '预设像素角色', prompt: recordLabel(displayed) }))}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(displayed)} /><span><Maximize2 size={13} />{tUi('查看原图')}</span></button> : <div className="pc-template"><img src={templateUrl} alt={tUi('8 列 4 行像素角色姿势模板')} /><strong>{tUi('一个角色，32 格姿态')}</strong><p>{tUi('模板决定姿势与布局，你的参考图与描述决定角色外观。')}</p><small>{tUi('256 × 256 · 每格 32 × 64')}</small></div>}</div>
            {displayed && !generating && <div className="pc-result-actions"><div className="ed-segment"><button disabled={!!busy} aria-pressed={!processed} onClick={() => setProcessed(false)}>{tUi('生成原图')}</button><button disabled={!!busy || !result?.pixelCharacter?.processed} aria-pressed={processed} onClick={() => setProcessed(true)}>{tUi('透明图')} · 256</button></div><div><button disabled={!!busy} onClick={process}><Sparkles size={14} />{tUi('一键处理')}</button><button disabled={!!busy} onClick={download}><Download size={14} />PNG</button><button disabled={!!busy || !onSendToCanvas} onClick={send}><ArrowUpRight size={14} />{tUi('发送到画布')}</button></div></div>}
            <p className="ed-stage-note">{tUi(displayed ? '预览使用缩略图；放大与下载读取原图。一键处理：最近邻缩至 256 × 256，再从左上角去除连通底色。' : '按模板生成完整精灵表，生成记录沿用画布历史保存。')}</p>
            {unsaved && <button disabled={!!busy} onClick={retrySave}>{tUi('重试保存记录')}</button>}
        </main><aside className="ed-sidebar"><div className="ed-settings"><section><div className="ed-section-heading"><strong>{tUi('角色参考')}</strong>{draft.reference && <button className="ed-icon" aria-label={tUi('移除角色参考图')} disabled={!!busy} onClick={() => patch({ reference: undefined })}><X size={14} /></button>}</div><button className="ed-upload" disabled={!!busy} onClick={() => fileInput.current?.click()} onDragOver={event => { event.preventDefault(); event.stopPropagation(); }} onDrop={event => { event.preventDefault(); event.stopPropagation(); const file = event.dataTransfer.files[0]; if (file) void importReference(file); }}>{draft.reference ? <ReferenceThumbnail media={draft.reference} /> : <ImagePlus size={24} strokeWidth={1.2} />}<span>{draft.reference?.name || tUi('添加角色参考图')}</span></button><div className="ed-input-actions"><button disabled={!!busy} onClick={() => fileInput.current?.click()}><Upload size={12} />{tUi('上传')}</button><button disabled={!!busy} onClick={() => { setPicker('reference'); setSourceTab('history'); }}><ImagePlus size={12} />{tUi('从素材选')}</button></div></section>
            <section><strong>{tUi('角色描述')}</strong><textarea className="ed-textarea pc-description" aria-label={tUi('角色描述')} placeholder={tUi('描述发型、服装、配色等；有参考图时可留空。')} maxLength={2000} rows={5} value={draft.description} disabled={!!busy} onChange={event => patch({ description: event.target.value })} /><p className="ed-hint">{tUi('角色描述和参考图至少提供一项。')}</p></section>
            <section><strong>{tUi('画面设置')}</strong><div className="pc-colors" aria-label={tUi('背景颜色')}>{PIXEL_BACKGROUNDS.map(item => <button key={item.color} aria-pressed={draft.color === item.color} disabled={!!busy} onClick={() => patch({ color: item.color })}><i style={{ background: item.color }} />{tUi(item.label)}</button>)}</div><p className="ed-hint">{tUi('选择角色身上较少出现的颜色，便于后续去底。')}</p><label className="ed-check"><input type="checkbox" checked={draft.unarmed} disabled={!!busy} onChange={event => patch({ unarmed: event.target.checked })} />{tUi('空手，不携带武器或物品')}</label></section>
            <details className="ed-prompt"><summary>{tUi('查看生成提示词')}</summary><pre>{pixelCharacterPrompt(draft)}</pre></details>
        </div><footer className="ed-generate-panel"><div className="ed-model-row">{config ? <ChatModelDropdown scopeId="pixel-character" value={config.id} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={modelId => patch({ modelId })} dropdownType="pixel-character-model" className="ed-model-picker" logoKind="image" showChannelBar channelKind="gen" menuPlacement="above" disabled={!!busy} /> : <p className="ed-hint">{tUi('请先配置图像模型。')}</p>}{config && <PlatformGroupPicker modelId={config.id} modelConfigId={config.id} modelName={config.modelName} uiResolution={resolution} platformGroup={keyValue} onGroupChange={value => { const savedApiKeyId = savedApiKeyIdFromPlatformGroup(value); patch(savedApiKeyId ? { savedApiKeyId } : { savedApiKeyId: '', group: value }); }} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" persistModelSettings={false} className="ed-key-picker" disabled={!!busy} />}</div>
            <StudioGenerationParameters scopeId="pixel-character" draft={{ kind: 'image', ratio: '1:1', resolution, count: 1, duration: '' }} model={busy ? undefined : config} options={{ ratios: ['1:1'], resolutions: resolutions.length ? resolutions : ['1K'], durations: [] }} counts={[1]} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onChange={value => { if (value.resolution) patch({ resolution: value.resolution }); }} isDark={isDark} />
            <button className="ed-primary" disabled={!!busy || !config || (!draft.reference && !draft.description.trim())} onClick={() => void generate()}><ImagePlus size={16} />{tUi('生成像素角色')}</button>{generating && <button className="pc-stop" onClick={() => { cancel(); setBusy('正在停止…'); }}><Square size={12} />{tUi('停止生成')}</button>}<p className="ed-hint">{tUi('使用当前模型与 Key；一键处理在本地完成，不消耗生图额度。')}</p>{notice && <p className="ed-notice" role="status">{tUi(notice)}</p>}
        </footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={event => { if (event.target === event.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? '预设像素角色生成记录' : '选择角色原图')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'reference' && <div className="ed-segment">{(['history', 'canvas'] as const).map(tab => <button key={tab} aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>{tUi(tab === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索记录或素材')} placeholder={tUi('搜索角色描述')} value={query} onChange={event => { setQuery(event.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker && (picker === 'results' ? shownSessions.slice(0, limit).map(item => <button key={item.id} disabled={!!busy} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{recordLabel(item)}</span></button>) : shownAssets.slice(0, limit).map(asset => <button key={asset.id} disabled={!!busy} onClick={() => void pickSource(asset)}>{asset.history ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} /> : <ReferenceThumbnail media={{ url: asset.node?.content || '', assetId: asset.assetId, thumbnailUrl: asset.node?.thumbnailUrl || '' }} />}<span>{asset.name}</span></button>))}</div>{loading ? <p className="ed-hint">{tUi('正在读取历史…')}</p> : !(picker === 'results' ? shownSessions.length : shownAssets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}{(picker === 'results' ? shownSessions.length : shownAssets.length) > limit && <button onClick={() => setLimit(value => value + 48)}>{tUi('显示更多')}</button>}</dialog>
        {lightbox && createPortal(<LightboxHost item={lightbox.item} openingMotion={lightbox.motion} quickOpen showPromptCopy={false} onClose={() => setLightbox(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
