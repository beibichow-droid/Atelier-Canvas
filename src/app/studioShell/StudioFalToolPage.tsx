import { falToolMedia } from './studioFalToolMedia';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type DragEvent, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUp, Download, History, ImagePlus, Images, Loader2, Plus, RotateCcw, Search, Send, Shirt, SlidersHorizontal, Sun, UserRound, Video, X } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { GenRatioResolutionPopover } from '../../components/UI/GenRatioResolutionPopover';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { GenModelSendPlatformSwitcher } from '../../components/nodes/genImageVideo/GenModelChannelBar';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import { PromptInputWithTags } from '../../components/nodes/genImageVideo/PromptInputWithTags';
import { buildGenPromptTextWithInsert, extractGenNodePromptFromContentEditable } from '../../utils/genNodePromptContentEditable';
import { dispatchGenPromptAtMentionApply } from '../../utils/atMentionPromptApply';
import { FIBO2_EDIT_ASPECT_RATIOS, FIBO2_EDIT_MAX_SEED } from '../../utils/fibo2EditFal';
import { BRIA_VIRTUAL_TRY_ON_ASPECT_RATIOS, BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID, VIRTUAL_TRY_ON_FAL_MODEL_ID, VIRTUAL_TRY_ON_MODE_OPTIONS } from '../../utils/virtualTryOnFal';
import { loadAllHistoryPages } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, isGlobalOssUploadEnabled, isMediaHostingOssConfigured } from '../../utils/mediaHostingOss';
import { toastLoading, toastSuccess, toastError, removeToast } from '../../utils/toastStore';
import { LightboxHost } from '../LightboxHost';
import { StudioGenerationMedia, studioMediaPreview } from './StudioGenerationMedia';
import { StudioGenerationLoading } from './StudioGenerationLoading';
import { StudioReferenceDeck } from './StudioReferenceDeck';
import { StudioPromptReferencePreview } from './StudioPromptReferencePreview';
import { goStudioCanvas } from './studioShellStore';
import { useStudioContentTheme } from './studioContentTheme';
import { openStudioGenerationPrompt } from './studioGenerationPromptTransfer';
import { falToolInputError, falToolModels, fiboPromptFromEditor, fiboPromptToEditor, isFalToolHistory, removeFiboPromptImage, type FalTool, type FalToolDraft } from './studioFalTools';
import type { FalToolCanvasSender } from './StudioFalToolWorkspace';
import './studioGeneration.css';
import './studioMotionControl.css';
import './studioFalTools.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const AssetPicker = lazy(() => import('./StudioMotionAssetPicker'));
export default function StudioFalToolPage({ kind, draft, setDraft, busy, notice, setNotice, onGenerate, taskId, history, onBack, getCanvasNodes, onSendToCanvas }: {
    kind: FalTool; draft: FalToolDraft; setDraft: Dispatch<SetStateAction<FalToolDraft>>; busy: boolean;
    notice: string; setNotice: (value: string) => void; onGenerate: (prompt?: string) => Promise<void>; taskId: string;
    history: HistoryItem[]; onBack: () => void; getCanvasNodes: () => CanvasNode[]; onSendToCanvas?: FalToolCanvasSender;
}) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const product = kind === 'product';
    const instruct = kind === 'instruct';
    const relight = kind === 'relight';
    const title = instruct ? '指令改图' : product ? '商品合图' : '光照重置';
    const Icon = instruct ? Images : product ? Shirt : Sun;
    const [showHistory, setShowHistory] = useState(false);
    const [selectedId, setSelectedId] = useState('');
    const [query, setQuery] = useState('');
    const [limit, setLimit] = useState(40);
    const [saved, setSaved] = useState<HistoryItem[]>([]);
    const [preview, setPreview] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const [picker, setPicker] = useState<'primary' | 'references' | null>(null);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [loading, setLoading] = useState(false);
    const [sending, setSending] = useState(false);
    const [hosting, setHosting] = useState(() => ({ configured: isMediaHostingOssConfigured(), global: isGlobalOssUploadEnabled() }));
    const fileInput = useRef<HTMLInputElement>(null);
    const promptRef = useRef<HTMLDivElement>(null);
    const dragDepth = useRef(0);
    const [fileDrag, setFileDrag] = useState(false);
    const [dropOver, setDropOver] = useState<'primary' | 'references' | null>(null);
    const target = useRef<'primary' | 'references' | 'mask'>('primary');
    const replaceIndex = useRef<number | null>(null);
    const advancedAnchor = useRef<HTMLButtonElement>(null);
    const advancedMenu = useRef<HTMLDivElement>(null);
    const reader = useRef<FileReader | null>(null);
    const advanced = activeDropdown?.type === 'advanced';
    const patch = (value: Partial<FalToolDraft>) => setDraft(current => ({ ...current, ...value }));
    const currentPrompt = () => instruct && promptRef.current ? fiboPromptFromEditor(extractGenNodePromptFromContentEditable(promptRef.current)) : draft.prompt;
    const generate = () => { if (!busy && !loading && !invalid) void onGenerate(currentPrompt()); };
    useEffect(() => () => reader.current?.abort(), []);
    useEffect(() => {
        const sync = () => setHosting({ configured: isMediaHostingOssConfigured(), global: isGlobalOssUploadEnabled() });
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
    }, []);
    useEffect(() => {
        let alive = true;
        void loadAllHistoryPages({ mediaType: relight ? 'video' : 'image' }).then(result => { if (alive) setSaved(result.items.filter(item => isFalToolHistory(item, kind))); })
            .catch(() => { if (alive) setNotice('较早的记录读取失败，当前生成仍可正常使用。'); });
        return () => { alive = false; };
    }, [kind, relight, setNotice]);
    useEffect(() => { if (taskId) setSelectedId(taskId); }, [taskId]);
    useEffect(() => {
        if (!advanced) return;
        const close = (event: MouseEvent) => { if (!advancedAnchor.current?.contains(event.target as Node) && !advancedMenu.current?.contains(event.target as Node)) setActiveDropdown(null); };
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setActiveDropdown(null); };
        document.addEventListener('mousedown', close); document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape); };
    }, [advanced]);
    const records = useMemo(() => {
        const merged = new Map(saved.map(item => [item.id, item]));
        history.forEach(item => { if (isFalToolHistory(item, kind)) merged.set(item.id, item); });
        return filterHistoryByCurrentStorageMode([...merged.values()]).sort((a, b) => (b.timestamp || b.startTime || 0) - (a.timestamp || a.startTime || 0));
    }, [saved, history, kind, hosting]);
    const selected = records.find(item => item.id === selectedId) || records[0];
    const results = selected ? records.filter(item => item.status === 'completed' && (selected.studioTool && selected.sourceNodeId ? item.sourceNodeId === selected.sourceNodeId : item.id === selected.id)) : [];
    const visibleHistory = records.filter(item => `${item.prompt} ${item.modelName}`.toLowerCase().includes(query.toLowerCase()));
    const primaryLabel = instruct ? '原图' : product ? draft.mode === 'fibo-edit' ? '基础参考图' : '人物图' : '源视频';
    const referenceLabel = instruct ? '参考图' : product ? draft.mode === 'fibo-edit' ? '补充参考图' : draft.mode === 'product-holding' ? '产品图' : '服装图' : draft.relightMode === 'restyle' ? '风格参考图' : '光照参考图';
    const maxReferences = instruct ? 3 : !product || (draft.mode === 'try-on' && draft.model === VIRTUAL_TRY_ON_FAL_MODEL_ID) ? 1 : 3;
    const invalid = falToolInputError(kind, draft);
    const openPicker = (slot: 'primary' | 'references', index: number | null = null) => { if (!busy) { target.current = slot; replaceIndex.current = index; setPicker(slot); } };
    const addFile = (file?: File) => {
        if (!file || busy) return;
        const slot = target.current;
        const replacing = replaceIndex.current;
        const video = relight && slot === 'primary';
        if (!(video ? file.type.startsWith('video/') : file.type.startsWith('image/'))) { setNotice(`请选择${video ? '视频' : '图片'}文件。`); return; }
        if (slot === 'mask' && draft.references.length) { setNotice('蒙版只适用于单张原图，请先移除参考图。'); return; }
        if (slot === 'references' && replacing === null && draft.references.length >= maxReferences) { setNotice(`当前模式最多使用 ${maxReferences} 张${referenceLabel}，可先移除已有素材。`); return; }
        setNotice(slot === 'references' && draft.mask ? '已移除蒙版。多张图片时不能使用蒙版。' : '');
        if (video) { patch({ primary: { url: URL.createObjectURL(file), name: file.name } }); return; }
        reader.current?.abort(); const next = new FileReader(); reader.current = next; setLoading(true);
        next.onload = () => { const asset = { url: String(next.result), name: file.name }; setDraft(current => slot === 'primary' ? { ...current, primary: asset } : slot === 'mask' ? { ...current, mask: asset } : { ...current, mask: null, references: replacing === null ? [...current.references, asset] : current.references.map((item, index) => index === replacing ? asset : item) }); setLoading(false); };
        next.onerror = () => { setNotice('素材读取失败，请重新选择。'); setLoading(false); };
        next.readAsDataURL(file);
    };
    const readDataUrl = (file: File) => new Promise<{ url: string; name: string }>((resolve, reject) => {
        const next = new FileReader();
        next.onload = () => resolve({ url: String(next.result), name: file.name });
        next.onerror = () => reject(new Error('read'));
        next.readAsDataURL(file);
    });
    const placeDropped = async (files: File[], slot: 'primary' | 'references' | 'auto') => {
        if (!files.length || busy) return;
        const images = files.filter(file => file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name));
        const video = files.find(file => file.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|m4v)$/i.test(file.name));
        const fillPrimary = slot === 'primary' || (slot === 'auto' && !draft.primary);
        if (fillPrimary && relight) {
            if (!video) { setNotice('请选择视频文件。'); return; }
            patch({ primary: { url: URL.createObjectURL(video), name: video.name } });
            if (!images.length) { setNotice(''); return; }
        } else if (!images.length) { setNotice('请选择图片文件。'); return; }
        setLoading(true);
        try {
            const assets = await Promise.all(images.map(readDataUrl));
            let skipped = 0;
            let clearedMask = false;
            setDraft(current => {
                const cap = kind === 'instruct' ? 3 : kind !== 'product' || (current.mode === 'try-on' && current.model === VIRTUAL_TRY_ON_FAL_MODEL_ID) ? 1 : 3;
                const primary = fillPrimary && !relight ? assets[0] : current.primary;
                const incoming = fillPrimary && !relight ? assets.slice(1) : assets;
                const added = incoming.slice(0, Math.max(0, cap - current.references.length));
                skipped = incoming.length - added.length;
                clearedMask = added.length > 0 && !!current.mask;
                return { ...current, primary, mask: added.length ? null : current.mask, references: [...current.references, ...added] };
            });
            setNotice(skipped > 0 ? `当前模式最多使用 ${maxReferences} 张${referenceLabel}，多余图片未添加。` : clearedMask ? '已移除蒙版。多张图片时不能使用蒙版。' : '');
        } catch { setNotice('素材读取失败，请重新选择。'); }
        finally { setLoading(false); }
    };
    const draggingFiles = (event: DragEvent<HTMLElement>) => !busy && Array.from(event.dataTransfer.types).includes('Files');
    const onFileDragEnter = (event: DragEvent<HTMLElement>) => {
        if (!draggingFiles(event)) return;
        event.preventDefault();
        dragDepth.current += 1;
        setFileDrag(true);
    };
    const onFileDragOver = (event: DragEvent<HTMLElement>) => {
        if (!draggingFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        const slot = event.target instanceof Element ? event.target.closest('[data-drop-slot]')?.getAttribute('data-drop-slot') : null;
        const next = slot === 'primary' || slot === 'references' ? slot : null;
        setDropOver(current => current === next ? current : next);
    };
    const onFileDragLeave = () => {
        if (!dragDepth.current) return;
        dragDepth.current -= 1;
        if (!dragDepth.current) { setFileDrag(false); setDropOver(null); }
    };
    const onFileDrop = (event: DragEvent<HTMLElement>) => {
        if (!draggingFiles(event)) return;
        event.preventDefault();
        dragDepth.current = 0;
        setFileDrag(false);
        setDropOver(null);
        const slot = event.target instanceof Element ? event.target.closest('[data-drop-slot]')?.getAttribute('data-drop-slot') : null;
        void placeDropped(Array.from(event.dataTransfer.files), slot === 'primary' || slot === 'references' ? slot : 'auto');
    };
    const dropdown = { scopeId: `studio-${kind}`, isDark, activeDropdown, setActiveDropdown, menuPlacement: 'above' as const, buttonVariant: 'bare' as const, disabled: busy, menuClassName: 'sf-param-menu' };
    const useRecord = (item: HistoryItem) => { if (item.studioFalRecipe) patch({ ...item.studioFalRecipe, seed: item.studioFalRecipe.seed }); else patch({ prompt: item.prompt || '' }); setSelectedId(''); setNotice('已填入提示词和参数，请确认参考素材后生成。'); };
    const download = async (item: HistoryItem) => {
        if (sending) return; setSending(true);
        try {
            const { downloadLightboxToUserFolder } = await import('../../utils/lightboxDownload');
            const result = await downloadLightboxToUserFolder(item.originalUrl || item._ossRemoteUrl || item.url, `${title}-${item.id}`, relight ? 'video' : 'image', { assetId: item._globalOssUrlOnly ? undefined : item._assetId });
            setNotice(result.ok ? result.hint : result.error || '下载未完成');
        } catch (error) { setNotice(error instanceof Error ? error.message : '下载失败'); }
        finally { setSending(false); }
    };
    const sendCanvas = async (item: HistoryItem) => {
        if (!onSendToCanvas || sending) return; setSending(true);
        try { const outcome = await onSendToCanvas([item]); if (outcome !== false) goStudioCanvas(); }
        catch (error) { setNotice(error instanceof Error ? error.message : '发送失败'); }
        finally { setSending(false); }
    };
    const refs = [...(draft.primary ? [{ ...draft.primary, primary: true, position: 1 }] : []), ...draft.references.map((item, index) => ({ ...item, primary: false, position: index + 2 }))];
    const promptReferences = useMemo(() => [
        ...(draft.primary ? [{ position1Based: 1, mediaType: 'image' as const, nodeName: draft.primary.name, displayLabel: tUi('图片1'), thumbSrc: draft.primary.url }] : []),
        ...draft.references.map((asset, index) => ({ position1Based: index + 2, mediaType: 'image' as const, nodeName: asset.name, displayLabel: tUi('图片{0}', index + 2), thumbSrc: asset.url })),
    ], [draft.primary, draft.references]);
    const insertImageToken = (position: number) => {
        const field = promptRef.current;
        if (!field || busy) return;
        const insertion = buildGenPromptTextWithInsert(field, `@${position}`);
        field.focus({ preventScroll: true });
        dispatchGenPromptAtMentionApply(field, { ...insertion, pillUpgrade: true });
        patch({ prompt: fiboPromptFromEditor(insertion.text) });
    };
    const removeImage = (position: number) => {
        if (busy) return;
        const prompt = removeFiboPromptImage(currentPrompt(), position);
        if (promptRef.current) {
            const text = fiboPromptToEditor(prompt);
            dispatchGenPromptAtMentionApply(promptRef.current, { text, cursor: text.length, pillUpgrade: true });
        }
        patch({ prompt, ...(position === 1 ? { primary: null } : { references: draft.references.filter((_, index) => index + 2 !== position) }) });
    };
    const isGoogleTryOn = product && draft.mode === 'try-on' && draft.model === VIRTUAL_TRY_ON_FAL_MODEL_ID;
    const productPrimaryShort = draft.mode === 'fibo-edit' ? '基础图' : '人物图';
    const productRefShort = draft.mode === 'fibo-edit' ? '参考图' : draft.mode === 'product-holding' ? '产品图' : '服装图';
    const productEmptyHint = draft.mode === 'fibo-edit' ? '上传基础图与参考图，自由组合编辑画面' : draft.mode === 'product-holding' ? '上传人物与产品，生成自然手持画面' : '上传人物与服装，自然呈现上身效果';
    const selectedRatio = selected?.studioFalRecipe?.ratio || 'Auto';
    const selectedPrompt = selected?.prompt?.trim() || '';
    const hasCustomPrompt = Boolean(selectedPrompt && selectedPrompt !== title);
    const removeReferenceAt = (index: number) => { if (!busy) patch({ references: draft.references.filter((_, i) => i !== index) }); };
    const ratioLabel = (ratio: string) => ratio === 'Auto' ? tUi('自适应') : ratio;
    const hostingToggle = (hosting.configured || hosting.global) && <label className={product ? 'sf-product-hosting' : 'motion-hosting'}><input type="checkbox" checked={hosting.global || draft.useHosting} disabled={hosting.global || busy} onChange={event => patch({ useHosting: event.target.checked })} /><span>{tUi("图床")}</span></label>;
    const advancedPanel = <FloatingPortalMenu open={advanced} anchorRef={advancedAnchor} placement="above" isDark={isDark} className="sf-advanced" unstyled><div ref={advancedMenu}><h3>{tUi("高级参数")}</h3><p>{instruct ? tUi("单张原图保持原比例。蒙版只改白色区域，且只能用于这一张原图。") : product ? tUi("Fal · 细调画面，保留商品与人物的特征。") : tUi("控制光照转换强度与视频输出。")}</p>
            {instruct ? <><label>{tUi("随机种子")}<input aria-label={tUi("随机种子")} type="number" min={0} max={FIBO2_EDIT_MAX_SEED} value={draft.seed ?? 5555} disabled={busy} onChange={e => patch({ seed: Math.max(0, Math.min(FIBO2_EDIT_MAX_SEED, Math.round(Number(e.target.value) || 0))) })} /></label><label>{tUi("蒙版")}<button type="button" className="sf-text-action" disabled={busy || draft.references.length > 0} onClick={() => { target.current = 'mask'; fileInput.current?.click(); }}>{draft.mask ? tUi("更换") : tUi("添加")}</button></label>{draft.mask ? <small>{draft.mask.name} <button type="button" disabled={busy} onClick={() => patch({ mask: null })}>{tUi("移除")}</button></small> : <small>{draft.references.length ? tUi("多张图片时不使用蒙版。") : tUi("白色重绘，黑色保留，尺寸需与原图一致。")}</small>}</> : isGoogleTryOn ? <p>{tUi("Google 试穿使用人物图与 1 张服装图，生成数量可在工具栏调整。")}</p> : product ? <label>{tUi("随机种子")}<input aria-label={tUi("随机种子")} type="number" min={0} value={draft.seed ?? 5555} disabled={busy} onChange={e => patch({ seed: Math.max(0, Number(e.target.value)) })} /></label> : <>
                <label>{tUi("时长跟随源视频")}<input aria-label={tUi("自动匹配时长")} type="checkbox" checked={draft.autoFrames} disabled={busy} onChange={e => patch({ autoFrames: e.target.checked })} /></label><label>{tUi("输出帧数")}<input aria-label={tUi("输出帧数")} type="number" min={17} max={241} disabled={busy || draft.autoFrames} value={draft.frames} onChange={e => patch({ frames: Math.max(17, Math.min(241, Number(e.target.value))) })} /></label><small>{tUi("自动模式按 16 fps 换算，最多 241 帧。")}</small>
                {([['steps', '推理步数', 2, 40, 1], ['guidance', '提示词引导', 1, 10, .1], ['strength', '参考强度', 0, 2, .1], ['seed', '随机种子', 0, 2147483647, 1]] as const).map(([key, label, min, max, step]) => <label key={key}>{label}<input aria-label={label} type="number" min={min} max={max} step={step} disabled={busy} value={draft[key] ?? ''} placeholder={key === 'seed' ? tUi("随机") : undefined} onChange={e => patch({ [key]: key === 'seed' && !e.target.value ? undefined : Math.max(min, Math.min(max, Number(e.target.value))) })} /></label>)}{draft.relightMode === 'restyle' && <label>{tUi("分割对象")}<input aria-label={tUi("分割对象")} placeholder={tUi("可选，例如 person")} disabled={busy} value={draft.segmentation} onChange={e => patch({ segmentation: e.target.value })} /></label>}
            </>}
        </div></FloatingPortalMenu>;
    const sharedOverlays = <>
        {showHistory && <aside className={`sg-asset-sidebar sf-history${instruct ? '' : ' motion-history'}`} aria-label={tUi("{0}生成历史", title)}><div className="sg-asset-picker-head"><div className="sg-asset-tabs"><button type="button" aria-pressed="true">{tUi("生成历史")}</button></div><button type="button" className="sf-history-close" aria-label={tUi("关闭生成历史")} onClick={() => setShowHistory(false)}><X size={16} /></button></div><label className="sg-asset-search"><Search size={14} /><input aria-label={tUi("搜索生成记录")} placeholder={tUi("搜索提示词或模型")} value={query} onChange={e => { setQuery(e.target.value); setLimit(40); }} />{query && <button type="button" aria-label={tUi("清空搜索")} onClick={() => setQuery('')}><X size={13} /></button>}</label><p className="sg-muted">{tUi("点击查看作品，悬停可看提示词")}</p><div className="sg-asset-scroll"><div className="sg-asset-grid">{visibleHistory.slice(0, limit).map(item => <button key={item.id} aria-label={tUi("查看记录：{0}", item.prompt)} aria-pressed={selected?.id === item.id} onClick={() => setSelectedId(item.id)}>{item.status === 'completed' ? <StudioGenerationMedia entry={falToolMedia(item)} thumbnailOnly /> : <Icon size={18} />}{item.status !== 'completed' && <small className="sg-asset-status">{item.status === 'failed' ? tUi("生成失败") : tUi("生成中")}</small>}<span className="sg-asset-caption">{item.prompt}</span></button>)}</div>{!visibleHistory.length && <p className="sg-asset-empty">{query ? tUi("没有匹配的记录") : tUi("完成的作品会出现在这里")}</p>}{visibleHistory.length > limit && <button className="sg-load-more" onClick={() => setLimit(limit + 40)}>{tUi("加载更多")}</button>}</div></aside>}
        {advancedPanel}
        <input ref={fileInput} type="file" aria-label={tUi("上传创作素材")} hidden accept={relight && target.current === 'primary' ? 'video/*' : 'image/*'} onChange={event => { addFile(event.target.files?.[0]); event.target.value = ''; }} />
        {picker && <Suspense fallback={<div className="motion-upload-backdrop" role="status">{tUi("正在打开素材选择…")}</div>}><AssetPicker title={tUi("选择{0}", picker === 'primary' ? primaryLabel : referenceLabel)} kind={relight && picker === 'primary' ? 'video' : 'image'} history={history} getCanvasNodes={getCanvasNodes} onClose={() => setPicker(null)} onUpload={() => { setPicker(null); fileInput.current?.click(); }} onPick={file => { setPicker(null); addFile(file); }} /></Suspense>}
        {preview && createPortal(<LightboxHost key={preview.item.id} item={preview.item} openingMotion={preview.motion} showPromptCopy={false} onClose={() => setPreview(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </>;
    if (product) {
        const PrimaryIcon = draft.mode === 'fibo-edit' ? Images : UserRound;
        const statusHint = busy ? tUi("生成中…") : invalid;
        return <section className={`studio-motion studio-fal is-product${showHistory ? ' has-history' : ''}`} aria-label={tUi("{0}工作区", title)}>
            <header className="motion-header sf-p-header">
                <div className="sf-p-header-left">
                    <button type="button" className="motion-icon" onClick={onBack} aria-label={tUi("返回工具")}><ArrowLeft size={17} /></button>
                    <h1>{tUi(title)}</h1>
                </div>
                <nav className="sg-mode sf-p-modes" aria-label={tUi("创作模式")}>
                    {VIRTUAL_TRY_ON_MODE_OPTIONS.map(mode => (
                        <button key={mode.id} type="button" aria-pressed={draft.mode === mode.id} disabled={busy} onClick={() => { patch({ mode: mode.id, ...(mode.id === 'try-on' ? {} : { model: BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID }) }); setActiveDropdown(null); }}>
                            {tUi(mode.label)}
                        </button>
                    ))}
                </nav>
                <button type="button" className="motion-history-toggle sf-p-history-btn" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
                    <History size={15} /><span>{tUi("生成历史")}</span>{records.length > 0 && <em className="sf-p-count">{records.length}</em>}
                </button>
            </header>
            <div className="motion-body">
                <main className={`motion-main sf-p-main${fileDrag ? ' is-file-drag' : ''}`} onDragEnter={onFileDragEnter} onDragOver={onFileDragOver} onDragLeave={onFileDragLeave} onDrop={onFileDrop}>
                    <div className="motion-result-scroll sf-p-stage">
                        {!selected && (
                            <div className="sf-p-empty">
                                <h2>{tUi("让商品，融入真实画面")}</h2>
                                <p>{tUi(productEmptyHint)}</p>
                                <div className="sf-p-drop-pair">
                                    <div data-drop-slot="primary" className={`sf-p-drop-card${draft.primary ? ' is-filled' : ''}${dropOver === 'primary' ? ' is-drop' : ''}`}>
                                        {draft.primary ? <>
                                            <button type="button" className="sf-p-drop-preview" disabled={busy} onClick={() => openPicker('primary')} aria-label={tUi("更换{0}", primaryLabel)}>
                                                <img src={draft.primary.url} alt={draft.primary.name} draggable={false} />
                                                <span className="sf-p-drop-caption">{tUi(productPrimaryShort)}</span>
                                            </button>
                                            <button type="button" className="sf-p-slot-remove" disabled={busy} aria-label={tUi("移除{0}", primaryLabel)} onClick={() => { if (!busy) patch({ primary: null }); }}><X size={11} /></button>
                                        </> : (
                                            <button type="button" className="sf-p-drop-trigger" disabled={busy} onClick={() => openPicker('primary')}>
                                                <PrimaryIcon size={22} strokeWidth={1.5} />
                                                <strong>{tUi(primaryLabel)}</strong>
                                                <span>{dropOver === 'primary' ? tUi("松开添加") : tUi("拖入或点击上传")}</span>
                                            </button>
                                        )}
                                    </div>
                                    <Plus size={14} className="sf-p-drop-plus" aria-hidden="true" />
                                    <div data-drop-slot="references" className={`sf-p-drop-card${draft.references.length ? ' is-filled' : ''}${dropOver === 'references' ? ' is-drop' : ''}`}>
                                        {draft.references.length ? (
                                            <div className="sf-p-drop-gallery">
                                                {draft.references.map((asset, index) => (
                                                    <div className="sf-p-drop-thumb" key={`${index}-${asset.name}`}>
                                                        <button type="button" className="sf-p-drop-preview" disabled={busy} onClick={() => openPicker('references', index)} aria-label={tUi("更换{0}", asset.name)}>
                                                            <img src={asset.url} alt={asset.name} draggable={false} />
                                                        </button>
                                                        <button type="button" className="sf-p-slot-remove" disabled={busy} aria-label={tUi("移除{0}", asset.name)} onClick={() => removeReferenceAt(index)}><X size={11} /></button>
                                                    </div>
                                                ))}
                                                {draft.references.length < maxReferences && (
                                                    <button type="button" className="sf-p-drop-more" disabled={busy || loading} onClick={() => openPicker('references')} aria-label={tUi("继续添加{0}", referenceLabel)}>
                                                        <Plus size={16} />
                                                    </button>
                                                )}
                                                <span className="sf-p-drop-caption">{tUi(productRefShort)}{maxReferences > 1 ? ` ${draft.references.length}/${maxReferences}` : ''}</span>
                                            </div>
                                        ) : (
                                            <button type="button" className="sf-p-drop-trigger" disabled={busy} onClick={() => openPicker('references')}>
                                                <ImagePlus size={22} strokeWidth={1.5} />
                                                <strong>{tUi(referenceLabel)}</strong>
                                                <span>{dropOver === 'references' ? tUi("松开添加") : tUi(maxReferences > 1 ? "最多 {0} 张" : "拖入或点击上传", maxReferences)}</span>
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                        {selected && (
                            <article className="sf-p-showcase" key={selected.id}>
                                {hasCustomPrompt && <p className="sf-p-prompt-caption" title={selectedPrompt}>{selectedPrompt}</p>}
                                {selected.status === 'generating' && (
                                    <div className="sf-p-placeholder is-generating" aria-busy="true" style={draft.ratio !== 'Auto' ? { aspectRatio: draft.ratio.replace(':', ' / ') } : undefined}>
                                        <Loader2 size={20} className="motion-spin" />
                                        <span>{tUi("正在创作 · {0}%", Math.round(selected.progress || 5))}</span>
                                    </div>
                                )}
                                {selected.status === 'failed' && (
                                    <div className="sf-p-placeholder is-error" role="alert">
                                        <Icon size={20} strokeWidth={1.5} />
                                        <strong>{tUi("这次生成未完成")}</strong>
                                        {selected.errorMsg && <p>{selected.errorMsg}</p>}
                                        <button type="button" className="sf-p-action-btn is-bordered" disabled={busy} onClick={() => useRecord(selected)}>
                                            <RotateCcw size={13} />{tUi("重新编辑")}
                                        </button>
                                    </div>
                                )}
                                {!!results.length && (
                                    <>
                                        <div className={`sf-p-results${results.length > 1 ? ' is-multi' : ''}`} style={{ '--sf-result-count': results.length } as CSSProperties}>
                                            {results.map(item => (
                                                <div className="sf-p-result" key={item.id}>
                                                    <button type="button" className="sf-p-media-btn" aria-label={tUi("查看生成结果")} onClick={event => setPreview(studioMediaPreview(falToolMedia(item), event.currentTarget, { title, prompt: item.prompt }))}>
                                                        <StudioGenerationMedia entry={falToolMedia(item)} large />
                                                    </button>
                                                    <div className="sf-p-actions">
                                                        <button type="button" className="sf-p-action-btn" disabled={sending} onClick={() => void download(item)}><Download size={13} /><span>{tUi("下载")}</span></button>
                                                        {onSendToCanvas && <button type="button" className="sf-p-action-btn" disabled={sending} onClick={() => void sendCanvas(item)}><Send size={13} /><span>{tUi("发送到画布")}</span></button>}
                                                        <button type="button" className="sf-p-action-btn" onClick={() => openStudioGenerationPrompt(item.prompt || '')}><Send size={13} /><span>{tUi("提示词到言绘")}</span></button>
                                                        {results.length === 1 && <button type="button" className="sf-p-action-btn" disabled={busy} onClick={() => useRecord(selected)}><RotateCcw size={13} /><span>{tUi("重新编辑")}</span></button>}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                        <div className="sf-p-meta">
                                            <span>{selected.modelName?.replace(/^Fal \/ /, '')}</span>
                                            <i>·</i>
                                            <span>{ratioLabel(selectedRatio)}</span>
                                            {results.length > 1 && <>
                                                <i>·</i>
                                                <button type="button" className="sf-p-meta-btn" disabled={busy} onClick={() => useRecord(selected)}><RotateCcw size={12} /><span>{tUi("重新编辑")}</span></button>
                                            </>}
                                        </div>
                                    </>
                                )}
                            </article>
                        )}
                    </div>
                    <div className="sf-p-compose-wrap">
                        {notice && (
                            <div className="sf-p-notice" role="status">
                                <span>{notice}</span>
                                <button type="button" aria-label={tUi("关闭提示")} onClick={() => setNotice('')}><X size={13} /></button>
                            </div>
                        )}
                        <div className="sf-p-composer">
                            <div className={`sf-p-compose-row${selected ? ' has-slots' : ''}`}>
                                {selected && (
                                    <div className="sf-p-slots" role="group" aria-label={tUi("参考素材")}>
                                        <div data-drop-slot="primary" className={`sf-p-slot${draft.primary ? ' is-filled' : ''}${dropOver === 'primary' ? ' is-drop' : ''}`}>
                                            {draft.primary ? <>
                                                <button type="button" className="sf-p-slot-btn" title={tUi("更换{0}", draft.primary.name)} aria-label={tUi("更换{0}", primaryLabel)} disabled={busy} onClick={() => openPicker('primary')}>
                                                    <img src={draft.primary.url} alt="" draggable={false} />
                                                </button>
                                                <button type="button" className="sf-p-slot-remove" aria-label={tUi("移除{0}", primaryLabel)} disabled={busy} onClick={() => { if (!busy) patch({ primary: null }); }}><X size={10} /></button>
                                            </> : (
                                                <button type="button" className="sf-p-slot-btn is-empty" title={tUi("添加{0}", primaryLabel)} aria-label={tUi("添加{0}", primaryLabel)} disabled={busy} onClick={() => openPicker('primary')}>
                                                    <PrimaryIcon size={15} strokeWidth={1.6} />
                                                    <span>{tUi(productPrimaryShort)}</span>
                                                </button>
                                            )}
                                        </div>
                                        <div data-drop-slot="references" className={`sf-p-ref-group${dropOver === 'references' ? ' is-drop' : ''}`}>
                                            {draft.references.map((asset, index) => (
                                                <div className="sf-p-slot is-filled" key={`${index}-${asset.name}`}>
                                                    <button type="button" className="sf-p-slot-btn" title={tUi("更换{0}", asset.name)} aria-label={tUi("更换{0}", asset.name)} disabled={busy} onClick={() => openPicker('references', index)}>
                                                        <img src={asset.url} alt="" draggable={false} />
                                                    </button>
                                                    <button type="button" className="sf-p-slot-remove" aria-label={tUi("移除{0}", asset.name)} disabled={busy} onClick={() => removeReferenceAt(index)}><X size={10} /></button>
                                                </div>
                                            ))}
                                            {draft.references.length < maxReferences && (
                                                <div className="sf-p-slot">
                                                    <button type="button" className="sf-p-slot-btn is-empty" title={tUi("添加{0}", referenceLabel)} aria-label={tUi("添加{0}", referenceLabel)} disabled={busy || loading} onClick={() => openPicker('references')}>
                                                        {draft.references.length ? <Plus size={15} strokeWidth={1.6} /> : <ImagePlus size={15} strokeWidth={1.6} />}
                                                        {!draft.references.length && <span>{tUi(productRefShort)}</span>}
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                                <textarea
                                    aria-label={tUi("创作提示词")}
                                    value={draft.prompt}
                                    readOnly={busy}
                                    rows={2}
                                    placeholder={isGoogleTryOn ? tUi("记录这次试穿的创作意图（可选）…") : tUi("描述商品如何融入画面，保持材质与细节一致…")}
                                    onChange={event => patch({ prompt: event.target.value })}
                                    onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); generate(); } }}
                                />
                            </div>
                            <div className="sf-p-toolbar">
                                <div className="sf-p-controls">
                                    <div className="sf-model-picker sf-p-model-picker">
                                        <ChatModelDropdown {...dropdown} models={falToolModels(draft, kind)} value={draft.model} onSelect={model => patch({ model })} logoKind="image" buttonTitle="选择创作模型" leadingIcon={<Shirt size={13} />} />
                                    </div>
                                    <span className="sf-p-divider" aria-hidden="true" />
                                    <GenModelSendPlatformSwitcher isDark={isDark} compact disabled={busy} menuClassName="sf-param-menu" />
                                    {!isGoogleTryOn ? (
                                        <GenRatioResolutionPopover nodeId={`studio-${kind}`} dropdownType="ratio" isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} buttonVariant="bare" className="sf-ratio" disabled={busy} selectedRatio={draft.ratio} ratioOptions={[...BRIA_VIRTUAL_TRY_ON_ASPECT_RATIOS]} onSelectRatio={ratio => patch({ ratio })} />
                                    ) : (
                                        <NodeParamDropdown {...dropdown} dropdownType="count" ariaLabel={tUi("生成数量")} value={String(draft.count)} options={[1, 2, 3, 4].map(n => ({ value: String(n), label: `${n} 张` }))} onSelect={value => patch({ count: Number(value) })} />
                                    )}
                                    {hostingToggle}
                                    <button type="button" ref={advancedAnchor} className="motion-icon sf-p-adv-btn" aria-label={tUi("高级参数")} title={tUi("高级参数")} aria-expanded={advanced} onClick={() => setActiveDropdown(advanced ? null : { nodeId: `studio-${kind}`, type: 'advanced' })}>
                                        <SlidersHorizontal size={14} />
                                    </button>
                                </div>
                                <div className="sf-p-submit-group">
                                    {statusHint && <span className="sf-p-hint" role="status">{statusHint}</span>}
                                    <button type="button" className="motion-submit sf-p-submit" aria-label={tUi("开始{0}", title)} title={invalid || tUi("开始{0}（Ctrl + Enter）", title)} disabled={busy || loading || Boolean(invalid)} onClick={generate}>
                                        {busy || loading ? <Loader2 size={16} className="motion-spin" /> : <ArrowUp size={17} />}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </main>
            </div>
            {sharedOverlays}
        </section>;
    }
    return <section className={`studio-motion studio-fal${instruct ? ' studio-generation is-instruct' : ''}${showHistory ? ' has-history' : ''}`} aria-label={tUi("{0}工作区", title)}>
        <header className="motion-header"><button className="motion-icon" onClick={onBack} aria-label={tUi("返回工具")}><ArrowLeft size={18} /></button><div><small>{tUi("工具箱 / 影像创作")}</small><h1>{tUi(title)}</h1><p>{instruct ? tUi("第一张是原图，其余是参考。按指令换背景或重排商品。") : product ? tUi("让人物与商品，自然出现在同一个画面里。") : tUi("保留视频里的动作，重新设计画面的光与氛围。")}</p></div><button className="motion-history-toggle" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}><History size={16} />{tUi("生成历史")}<span>{records.length || ''}</span></button></header>
        <div className="motion-body"><main className={`motion-main${fileDrag ? ' is-file-drag' : ''}`} onDragEnter={onFileDragEnter} onDragOver={onFileDragOver} onDragLeave={onFileDragLeave} onDrop={onFileDrop}><div className="motion-result-scroll sf-results">
            {!selected && <div className="motion-empty"><div className="motion-empty-mark"><Icon size={28} strokeWidth={1.3} /></div><h2>{instruct ? tUi("同一件产品，换一种画面") : product ? tUi("让商品，融入真实的故事") : tUi("同一个瞬间，另一种光")}</h2><p>{instruct ? tUi("最多四张图。提示词里用 <image_1>、<image_2> 指代它们。") : product ? tUi("试穿服装、组合多张素材，或让人物自然手持产品。") : tUi("用一张参考图，重塑视频的光照、色彩与视觉风格。")}</p><div className="sf-source-pair"><button type="button" data-drop-slot="primary" className={dropOver === 'primary' ? 'is-drop' : undefined} disabled={busy} onClick={() => openPicker('primary')}>{instruct ? <Images size={23} /> : relight ? <Video size={23} /> : <Shirt size={23} />}<strong>{tUi(primaryLabel)}</strong><span>{dropOver === 'primary' ? tUi("松开添加") : draft.primary ? draft.primary.name : tUi(relight ? "拖入视频，或从本地、历史、画布选择" : "拖入图片，或从本地、历史、画布选择")}</span></button><Plus size={16} /><button type="button" data-drop-slot="references" className={dropOver === 'references' ? 'is-drop' : undefined} disabled={busy} onClick={() => openPicker('references')}><ImagePlus size={23} /><strong>{tUi(referenceLabel)}</strong><span>{dropOver === 'references' ? tUi("松开添加") : draft.references.length ? tUi("已添加 {0} 张", draft.references.length) : tUi("拖入图片，或点击选择")}</span></button></div></div>}
            {selected && <article className="sg-round sf-round"><div className="sg-sent-header"><div className="sg-sent-description"><p className="sg-prompt-copy">{selected.prompt}</p><div className="sg-round-meta"><span className="sg-model-name">{selected.modelName}</span>{(instruct || product) && <span>{draft.ratio === 'Auto' || (instruct && !draft.references.length) ? tUi("自适应") : draft.ratio}</span>}<button disabled={busy} onClick={() => useRecord(selected)}><RotateCcw size={12} />{tUi("使用参数")}</button></div></div></div>
                {selected.status === 'generating' && <div className="sg-results"><div className="sg-result"><div className="sg-placeholder is-generating" aria-busy="true" style={(instruct || product) && draft.ratio !== 'Auto' && draft.references.length ? { aspectRatio: draft.ratio.replace(':', ' / ') } : undefined}>{instruct ? <StudioGenerationLoading label={tUi("正在创作 · {0}%", Math.round(selected.progress || 5))} progress={selected.progress || 5} /> : <><Loader2 size={22} className="motion-spin" /><span className="sg-generating-label">{tUi("正在创作 · ")}{Math.round(selected.progress || 5)}%</span></>}</div></div></div>}
                {selected.status === 'failed' && <div className="sg-results"><div className="sg-result"><div className="sg-placeholder is-error" role="alert"><Icon size={22} /><strong>{tUi("这次生成未完成")}</strong><p>{selected.errorMsg}</p><button className="sf-text-action" disabled={busy} onClick={() => useRecord(selected)}>{tUi("检查提示词与参数")}</button></div></div></div>}
                {!!results.length && <div className="sg-results" style={{ '--sg-result-count': results.length } as CSSProperties}>{results.map(item => <div className="sg-result" key={item.id}><button type="button" className="sg-media-button" aria-label={tUi("查看生成结果")} onClick={event => setPreview(studioMediaPreview(falToolMedia(item), event.currentTarget, { title, prompt: item.prompt }))}><StudioGenerationMedia entry={falToolMedia(item)} large={!relight} /></button><div className="sg-result-actions"><button disabled={sending} onClick={() => void download(item)}><Download size={14} />{tUi("下载")}</button>{onSendToCanvas && <button disabled={sending} onClick={() => void sendCanvas(item)}><Send size={14} />{tUi("发送到画布")}</button>}<button onClick={() => openStudioGenerationPrompt(item.prompt || '')}><Send size={14} />{tUi("提示词到言绘")}</button>{instruct && <button className="sf-reedit" disabled={busy} onClick={() => useRecord(item)}>{tUi("重新编辑")}</button>}</div></div>)}</div>}
                {(!instruct || !results.length) && <div className="sg-round-actions"><button disabled={busy} onClick={() => useRecord(selected)}>{tUi("重新编辑")}</button></div>}
            </article>}
        </div><div className="motion-compose-wrap sf-compose-wrap">
            <div className={`motion-composer${instruct ? ' sg-composer' : ''}`}><div className={`motion-compose-content${instruct ? ' sg-composer-content' : ''}`}>
            {instruct ? <><StudioReferenceDeck disabled={busy || loading || (!!draft.primary && draft.references.length >= maxReferences)} onAdd={() => openPicker(draft.primary ? 'references' : 'primary')} items={refs.map(asset => ({
                id: String(asset.position), title: asset.name, label: `@${asset.position}`,
                selectLabel: tUi('插入 <image_{0}>', asset.position), onSelect: () => insertImageToken(asset.position),
                removeLabel: tUi('移除{0}', asset.name), onRemove: () => removeImage(asset.position),
                preview: <img src={asset.url} alt={asset.name} draggable={false} />,
            }))} />
                <div className="sg-rich-prompt" onKeyDownCapture={event => { if (event.nativeEvent.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) event.stopPropagation(); }}>
                    <PromptInputWithTags nodeId="studio-instruct-prompt" nodeType="gen-image" value={fiboPromptToEditor(draft.prompt)} onChange={prompt => patch({ prompt: fiboPromptFromEditor(prompt) })}
                        placeholder={tUi('描述画面，点击缩略图或输入 @ 引用图片…')} isDark={isDark} editorRef={promptRef} editorLabel={tUi('创作提示词')}
                        atMentionVariant="studio" atMentionPreferAbove promptReferenceItems={promptReferences} compactFloatingPromptPanel expandControlOnReferenceStrip disabled={busy} onCmdEnterSubmit={generate} />
                    <StudioPromptReferencePreview editorRef={promptRef} references={promptReferences} />
                </div>
            </> : <>{!!refs.length && <div className="sf-ref-row" role="group" aria-label={tUi("参考缩略图")}>{refs.map((asset, index) => <div className="sf-ref" key={`${index}-${asset.name}`}><button type="button" className="sf-ref-thumb" title={tUi("更换{0}", asset.name)} aria-label={tUi("更换{0}", asset.name)} disabled={busy} onClick={() => openPicker(asset.primary ? 'primary' : 'references', asset.primary ? null : index - (draft.primary ? 1 : 0))}>{relight && asset.primary ? <Video size={18} /> : <img src={asset.url} alt="" />}</button><button type="button" className="sf-ref-remove" aria-label={tUi("移除{0}", asset.name)} disabled={busy} onClick={() => { if (!busy) asset.primary ? patch({ primary: null }) : patch({ references: draft.references.filter((_, i) => i !== index - (draft.primary ? 1 : 0)) }); }}><X size={10} /></button></div>)}<button type="button" className="sf-ref-add" aria-label={tUi("继续添加参考素材")} disabled={busy || loading || (!!draft.primary && draft.references.length >= maxReferences)} onClick={() => openPicker(draft.primary ? 'references' : 'primary')}><Plus size={16} /></button></div>}
            <textarea aria-label={tUi("创作提示词")} value={draft.prompt} readOnly={busy} placeholder={product ? draft.model === VIRTUAL_TRY_ON_FAL_MODEL_ID && draft.mode === 'try-on' ? tUi("记录这次试穿的创作意图（Google 试穿依据人物图与服装图生成）…") : tUi("描述商品如何融入画面，例如：让人物自然手持产品，保持材质、细节和身份一致…") : tUi("描述想要的光照与氛围，例如：温暖的日落侧光，保留人物表情与动作…")} onChange={event => patch({ prompt: event.target.value })} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); generate(); } }} /></>}
            </div>
                <div className="motion-toolbar"><button className="motion-icon" aria-label={tUi("添加{0}", primaryLabel)} title={tUi(primaryLabel)} disabled={busy} onClick={() => openPicker('primary')}>{instruct ? <Images size={17} /> : product ? <Shirt size={17} /> : <Video size={17} />}</button><button className="motion-icon" aria-label={tUi("添加{0}", referenceLabel)} title={tUi(referenceLabel)} disabled={busy} onClick={() => openPicker('references')}><ImagePlus size={17} /></button>
                    <div className={`sf-model-picker${instruct ? ' sg-model-picker' : ''}`}><ChatModelDropdown {...dropdown} models={falToolModels(draft, kind)} value={draft.model} onSelect={model => patch({ model })} logoKind={relight ? 'video' : 'image'} buttonTitle="选择创作模型" leadingIcon={<Icon size={14} />} /></div>
                    <span className="sf-channel">Fal</span><button ref={advancedAnchor} className="motion-icon" aria-label={tUi("高级参数")} aria-expanded={advanced} onClick={() => setActiveDropdown(advanced ? null : { nodeId: `studio-${kind}`, type: 'advanced' })}><SlidersHorizontal size={16} /></button>
                    <button className={`motion-submit${instruct ? ' sg-submit' : ''}`} aria-label={tUi("开始{0}", title)} title={invalid || tUi("开始{0}", title)} disabled={busy || loading || Boolean(invalid)} onClick={generate}>{busy || loading ? <Loader2 size={17} className="motion-spin" /> : <ArrowUp size={19} />}</button></div>
                {instruct && notice && <p className="sf-notice" role="status">{notice}</p>}
            </div><div className="motion-dock sf-dock"><div className="sf-parameters">
                <GenModelSendPlatformSwitcher isDark={isDark} disabled={busy} menuClassName="sf-param-menu" />
                {instruct || (product && !(draft.model === VIRTUAL_TRY_ON_FAL_MODEL_ID && draft.mode === 'try-on')) ? <GenRatioResolutionPopover nodeId={`studio-${kind}`} dropdownType="ratio" isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} buttonVariant="bare" className="sf-ratio" disabled={busy || (instruct && !draft.references.length)} selectedRatio={instruct && !draft.references.length ? 'Auto' : draft.ratio} ratioOptions={instruct ? ['Auto', ...FIBO2_EDIT_ASPECT_RATIOS] : [...BRIA_VIRTUAL_TRY_ON_ASPECT_RATIOS]} onSelectRatio={ratio => patch({ ratio })} /> : product ? <NodeParamDropdown {...dropdown} dropdownType="count" ariaLabel={tUi("生成数量")} value={String(draft.count)} options={[1, 2, 3, 4].map(n => ({ value: String(n), label: `${n} 张` }))} onSelect={value => patch({ count: Number(value) })} /> : <NodeParamDropdown {...dropdown} dropdownType="resolution" ariaLabel={tUi("输出分辨率")} value={draft.resolution} options={['480p', '720p'].map(value => ({ value, label: value }))} onSelect={value => patch({ resolution: value as FalToolDraft['resolution'] })} />}
                {relight && <span className="sf-frame-label">{draft.autoFrames ? tUi("时长跟随源视频") : tUi("{0} 帧", draft.frames)}</span>}
                {(hosting.configured || hosting.global) && <label className="motion-hosting"><input type="checkbox" checked={hosting.global || draft.useHosting} disabled={hosting.global || busy} onChange={event => patch({ useHosting: event.target.checked })} />{tUi("图床")}</label>}
            </div>{!instruct && <div className="sg-mode" aria-label={tUi("创作模式")}>{product ? VIRTUAL_TRY_ON_MODE_OPTIONS.map(mode => <button key={mode.id} aria-pressed={draft.mode === mode.id} disabled={busy} onClick={() => { patch({ mode: mode.id, ...(mode.id === 'try-on' ? {} : { model: BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID }) }); setActiveDropdown(null); }}>{tUi(mode.label)}</button>) : (['relight', 'restyle'] as const).map(mode => <button key={mode} aria-pressed={draft.relightMode === mode} disabled={busy} onClick={() => patch({ relightMode: mode })}>{mode === 'relight' ? tUi("光照重置") : tUi("风格重绘")}</button>)}</div>}</div>
            {!instruct && <div className="sf-footer" role="status">{notice || (busy ? tUi("正在生成，完成后自动保留到历史") : invalid || tUi("素材已就绪 · Ctrl + Enter 开始创作"))}</div>}
        </div></main></div>
        {sharedOverlays}
    </section>;
}
