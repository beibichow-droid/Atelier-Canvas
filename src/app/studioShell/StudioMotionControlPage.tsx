import { lazy, Suspense, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUp, Download, Film, History, ImagePlus, Loader2, Plus, RotateCcw, Search, Trash2, Video, X } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { KLING_MOTION_FAL_MODEL_IDS, KLING_MOTION_OFFICIAL_MODEL_IDS, resolveKlingMotionControlChannel } from '../../utils/klingVideoFal';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, getMediaHostingNodeToggleLabel, isGlobalOssUploadEnabled, isMediaHostingOssConfigured } from '../../utils/mediaHostingOss';
import { loadAllHistoryPages } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import type { CompactGenResultEntry } from '../../utils/compactGenVersions';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { GenModelSendPlatformSwitcher } from '../../components/nodes/genImageVideo/GenModelChannelBar';
import { StudioGenerationMedia, studioHistoryVideoEntry, studioMediaPreview, studioVideoPlaybackUrl } from './StudioGenerationMedia';
import { LightboxHost } from '../LightboxHost';
import { toastLoading, toastSuccess, toastError, removeToast } from '../../utils/toastStore';
import { useStudioContentTheme } from './studioContentTheme';
import { changeMotionChannel, mergeMotionHistory, motionDraftFromHistory, type MotionDraft, type motionTaskView } from './studioMotionControl';
import { StudioReferenceDeck } from './StudioReferenceDeck';
import { GenerationNodeOverlay } from '../../components/UI/GenerationNodeOverlay';
import { ModelBrandLogo } from '../../components/UI/ModelBrandLogo';
import type { useMotionVideoPreparation } from './useMotionVideoPreparation';
import './studioGeneration.css';
import './studioMotionControl.css';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';


const AssetPicker = lazy(() => import('./StudioMotionAssetPicker'));
const VideoTrim = lazy(() => import('./StudioMotionVideoTrim'));
const hiddenFailuresKey = 'studio-motion-hidden-failures';

export default function StudioMotionControlPage({ draft, sentDraft, videoPreparation, setDraft, onGenerate, busy, task, history, onBack, getCanvasNodes, taskId, onDismissTask }: {
    taskId?: string; onDismissTask: () => void;
    sentDraft?: MotionDraft; videoPreparation: ReturnType<typeof useMotionVideoPreparation>;
    draft: MotionDraft; setDraft: Dispatch<SetStateAction<MotionDraft>>; onGenerate: (draft?: MotionDraft) => Promise<void>;
    busy: boolean; task: ReturnType<typeof motionTaskView>; history: HistoryItem[];
    onBack: () => void;
    getCanvasNodes: () => CanvasNode[];
}) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const [pickerKind, setPickerKind] = useState<'image' | 'video' | 'all' | null>(null);
    const [trimOpen, setTrimOpen] = useState(false);
    const [preview, setPreview] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const [hiddenFailures, setHiddenFailures] = useState<string[]>(() => {
        try { const saved = JSON.parse(localStorage.getItem(hiddenFailuresKey) || '[]'); return Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []; } catch { return []; }
    });
    useEffect(() => { setTrimOpen(Boolean(videoPreparation.trim)); }, [videoPreparation.trim?.file]);
    const [showHistory, setShowHistory] = useState(false);
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [savedHistory, setSavedHistory] = useState<HistoryItem[]>([]);
    const [historyLimit, setHistoryLimit] = useState(40);
    const [historyQuery, setHistoryQuery] = useState('');
    const [selectedId, setSelectedId] = useState('');
    const [notice, setNotice] = useState('');
    const [imageLoading, setImageLoading] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [hosting, setHosting] = useState(() => ({ configured: isMediaHostingOssConfigured(), global: isGlobalOssUploadEnabled() }));
    const imageInput = useRef<HTMLInputElement>(null);
    const reader = useRef<FileReader | null>(null);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; reader.current?.abort(); };
    }, []);
    useEffect(() => {
        const sync = () => setHosting({ configured: isMediaHostingOssConfigured(), global: isGlobalOssUploadEnabled() });
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
    }, []);
    useEffect(() => {
        if (!hosting.configured && draft.useHosting) setDraft(current => ({ ...current, useHosting: false }));
    }, [hosting.configured, draft.useHosting, setDraft]);
    useEffect(() => {
        let active = true;
        void loadAllHistoryPages({ mediaType: 'video' }).then(result => {
            if (active) setSavedHistory(result.items.filter(item => item.klingTaskType === 'motion-control'));
        }).catch(() => { if (active) setNotice('较早的记录读取失败，当前生成仍可正常使用。'); });
        return () => { active = false; };
    }, []);
    const records = useMemo(() => {
        const merged = new Map(savedHistory.map(item => [item.id, item]));
        history.forEach(item => { if (item.klingTaskType === 'motion-control') merged.set(item.id, merged.has(item.id) ? mergeMotionHistory(merged.get(item.id)!, item) : item); });
        return filterHistoryByCurrentStorageMode([...merged.values()]).filter(item => item.status !== 'failed' || (!hiddenFailures.includes(item.id) && !hiddenFailures.includes(item.sourceNodeId || ''))).sort((a, b) => (b.timestamp || b.startTime || 0) - (a.timestamp || a.startTime || 0));
    }, [savedHistory, history, hosting, hiddenFailures]);
    const historyQueryText = historyQuery.trim().toLocaleLowerCase();
    const visibleRecords = historyQueryText ? records.filter(item => `${item.prompt || ''} ${item.errorMsg || ''}`.toLocaleLowerCase().includes(historyQueryText)) : records;
    useEffect(() => { setHistoryLimit(40); }, [historyQuery]);
    useEffect(() => {
        if (!showHistory) return;
        const close = (event: KeyboardEvent) => { if (event.key === 'Escape' && !pickerKind && !trimOpen) setShowHistory(false); };
        window.addEventListener('keydown', close);
        return () => window.removeEventListener('keydown', close);
    }, [showHistory, pickerKind, trimOpen]);
    const selected = records.find(item => item.id === selectedId);
    const recent = selected || (!task ? records.find(item => item.status === 'completed') : undefined);
    const entry: CompactGenResultEntry | undefined = recent?.status === 'completed' ? studioHistoryVideoEntry(recent) : selected ? undefined : task?.entries[0];
    const cardDraft = (selected ? motionDraftFromHistory(selected) : sentDraft) || (recent ? motionDraftFromHistory(recent) : undefined);
    const channel = resolveKlingMotionControlChannel(draft.model);
    const models = channel === 'fal' ? KLING_MOTION_FAL_MODEL_IDS : KLING_MOTION_OFFICIAL_MODEL_IDS;
    const patch = (value: Partial<MotionDraft>) => setDraft(current => ({ ...current, ...value }));
    const cardError = selected ? (selected.status === 'failed' ? selected.errorMsg || '生成未完成' : '') : task?.error;
    const cardLabel = selected ? '正在生成' : task?.label || '正在生成';
    const dismissFailure = () => {
        if (!cardError || entry || (!selected && busy)) return;
        const ids = selected ? [selected.id, selected.sourceNodeId] : [taskId];
        const next = [...new Set([...hiddenFailures, ...ids.filter((id): id is string => Boolean(id))])];
        setHiddenFailures(next);
        try { localStorage.setItem(hiddenFailuresKey, JSON.stringify(next)); } catch { /* Still dismiss for this session. */ }
        if (!selected || selected.sourceNodeId === taskId) onDismissTask();
        setSelectedId('');
    };
    const dropdownProps = {
        scopeId: 'studio-motion', isDark, activeDropdown, setActiveDropdown,
        menuPlacement: 'above' as const, buttonVariant: 'bare' as const,
        minMenuWidth: 140, className: 'motion-param', menuClassName: 'motion-param-menu',
    };
    const addImage = (file?: File) => {
        if (!file) return;
        if (!file.type.startsWith('image/')) { setNotice('请选择图片文件。'); return; }
        reader.current?.abort();
        const next = new FileReader(); reader.current = next;
        setImageLoading(true); setNotice('');
        next.onload = () => { patch({ image: String(next.result || ''), imageFile: file, imageName: file.name }); setImageLoading(false); };
        next.onerror = () => { setNotice('图片读取失败，请重新选择。'); setImageLoading(false); };
        next.readAsDataURL(file);
    };
    const addVideo = (file: File) => patch({ videoFile: file, videoUrl: '', videoPoster: '' });
    const importFile = (file?: File) => {
        if (!file) return;
        if (file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name)) addVideo(file);
        else addImage(file);
    };
    const download = async () => {
        if (!entry || downloading) return;
        setDownloading(true); setNotice('');
        try {
            const { downloadLightboxToUserFolder } = await import('../../utils/lightboxDownload');
            const playback = studioVideoPlaybackUrl(entry);
            const result = await downloadLightboxToUserFolder(playback, `动作迁移-${Date.now()}`, 'video', { assetId: entry.globalOssUrlOnly ? undefined : entry.assetId });
            if (mounted.current) setNotice(result.ok ? result.hint : result.error || '下载未完成。');
        } catch (error) { if (mounted.current) setNotice(error instanceof Error ? error.message : '下载失败。'); }
        finally { if (mounted.current) setDownloading(false); }
    };
    return <section className={`studio-motion${showHistory ? ' has-history' : ''}`} aria-label={tUi("动作迁移工作区")} data-studio-workspace="motion"
        onDragOver={event => { event.preventDefault(); event.stopPropagation(); }}
        onDrop={event => { event.preventDefault(); event.stopPropagation(); Array.from(event.dataTransfer.files).forEach(importFile); }}
        onPaste={event => { const file = event.clipboardData.files[0]; if (file) { event.preventDefault(); event.stopPropagation(); Array.from(event.clipboardData.files).forEach(importFile); } }}>
        <header className="motion-header">
            <button className="motion-icon" onClick={onBack} aria-label={tUi("返回工具")}><ArrowLeft size={18} /></button>
            <div><h1>{tUi("动作迁移")}</h1><p>{tUi("用一张角色图，演绎视频里的动作。")}</p></div>
            <button className={`motion-history-toggle${showHistory ? ' is-active' : ''}`} onClick={() => setShowHistory(value => !value)} aria-expanded={showHistory} aria-controls="motion-history-panel"><History size={16} />{tUi("生成历史")}{records.length > 0 && <span>{records.length}</span>}</button>
        </header>
        <div className="motion-body">
            <div className="motion-main">
                <div className="motion-result-scroll" tabIndex={0} aria-label={tUi("动作迁移结果")}>
                    {(entry || task || selected) ? <article className="sg-round motion-round" key={selected?.id || entry?.id || 'current'}>
                        <div className="sg-sent-header">
                            {(cardDraft?.image || cardDraft?.videoPoster) && <div className="sg-sent-refs" aria-label={tUi("本次参考素材")}>{cardDraft.image && <span className="sg-sent-ref"><img src={cardDraft.image} alt={tUi("角色图")} /></span>}<span className="sg-sent-ref">{cardDraft.videoPoster ? <img src={cardDraft.videoPoster} alt={tUi("动作视频")} /> : <Video size={18} />}</span></div>}
                            <div className="sg-sent-description"><p className="sg-prompt-copy">{cardDraft?.prompt || selected?.prompt || recent?.prompt || tUi("将参考视频中的动作迁移到角色图，保持角色外观一致。")}</p><div className="sg-round-meta"><span>{tUi("视频模型")}</span><span className="sg-model-name"><ModelBrandLogo modelId={cardDraft?.model || draft.model} kind="video" isDark={isDark} isHidden={false} size={14} />{tUi("Kling · 动作迁移")}</span>{cardDraft && <><span>{cardDraft.model.includes('v3') ? '3.0' : 'v2.6'}</span><span>{cardDraft.quality.toUpperCase()}</span></>}</div></div>
                        </div>
                        <div className="sg-results"><div className="sg-result">
                            {entry ? <button type="button" className="sg-media-button motion-card-media" data-node-id={`studio-${entry.id}`} aria-label={tUi("放大查看作品")} onClick={event => setPreview(studioMediaPreview(entry, event.currentTarget, { title: '动作迁移', prompt: recent?.prompt || sentDraft?.prompt }))}><StudioGenerationMedia key={entry.id} entry={entry} suspended={Boolean(preview)} /></button> : <div className={`sg-placeholder${cardError ? ' is-error' : ' is-generating'}`}>
                                {cardError ? <><Film size={24} /><strong>{tUi("这次生成未完成")}</strong><p>{cardError}</p><button className="motion-dismiss-failure" onClick={dismissFailure} aria-label={tUi("删除失败任务显示")}><Trash2 size={14} />{tUi("删除显示")}</button></> : <><GenerationNodeOverlay className="sg-generation-animation" seed={selected?.id || 'motion-task'} isDark={isDark} hasUnderlyingContent={false} label={tUi(cardLabel)} /><span className="sg-generating-label" role="status">{tUi(cardLabel)}</span></>}
                            </div>}
                            {entry && <div className="sg-result-actions"><button onClick={() => void download()} disabled={downloading}><Download size={14} />{downloading ? tUi("下载中") : tUi("下载视频")}</button><time>{new Date(entry.createdAt).toLocaleString(getUiLocale(), { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</time></div>}
                        </div></div>
                        {cardDraft && <div className="sg-round-actions"><button onClick={() => { setDraft({ ...cardDraft }); setNotice('已载入这次的提示词和参考素材。'); }}>{tUi("重新编辑")}</button><button disabled={busy || !cardDraft.image || (!cardDraft.videoFile && !cardDraft.videoUrl)} onClick={() => { setSelectedId(''); setNotice(''); setDraft({ ...cardDraft }); void onGenerate(cardDraft); }}><RotateCcw size={12} />{tUi("再次生成")}</button></div>}
                    </article> : <div className="motion-empty"><span className="motion-empty-mark"><Film size={28} /></span><h2>{tUi("让角色动起来")}</h2><p>{tUi("添加一张角色图和一段动作视频，素材会自动识别。")}</p><div className="motion-steps"><span>{tUi("01 角色图")}</span><i>＋</i><span>{tUi("02 动作视频")}</span><i>→</i><span>{tUi("新的视频")}</span></div></div>}
                </div>
                <div className="motion-compose-wrap">
                    {notice && <div className="motion-notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label={tUi("关闭提示")}><X size={14} /></button></div>}
                    <div className="motion-composer">
                        <div className="motion-compose-content">
                            <StudioReferenceDeck onAdd={() => imageInput.current?.click()} items={[
                                ...(draft.image ? [{ id: 'character', title: draft.imageName || '角色图', label: '角色', selectLabel: '更换角色图', removeLabel: '移除角色图', onSelect: () => setPickerKind('image'), onRemove: () => { reader.current?.abort(); setImageLoading(false); patch({ image: '', imageFile: undefined, imageName: '' }); }, preview: <img src={draft.image} alt={tUi("角色图")} /> }] : []),
                                ...(draft.videoFile || draft.videoUrl ? [{ id: 'motion', title: draft.videoFile?.name || '动作视频', label: '动作', selectLabel: '更换动作视频', removeLabel: '移除动作视频', onSelect: () => setPickerKind('video'), onRemove: () => patch({ videoFile: undefined, videoUrl: '', videoPoster: '' }), preview: draft.videoPoster ? <img src={draft.videoPoster} alt={tUi("动作视频")} /> : <Video size={24} /> }] : []),
                            ]} />
                            <textarea aria-label={tUi("动作迁移补充描述")} placeholder={tUi("描述想要的演绎效果，或拖入角色图和动作视频…")} value={draft.prompt} onChange={event => patch({ prompt: event.target.value })} />
                        </div>
                        <input ref={imageInput} type="file" accept="image/*,video/mp4,video/quicktime,.mov" multiple hidden aria-label={tUi("添加参考素材")} onChange={event => { Array.from(event.target.files || []).forEach(importFile); event.target.value = ''; }} />
                        {(imageLoading || videoPreparation.label) && <div className="motion-preparation" role="status">{imageLoading ? tUi("正在读取角色图…") : videoPreparation.label}{videoPreparation.trim && <button onClick={() => setTrimOpen(true)}>{tUi("裁剪视频")}</button>}{videoPreparation.failed && <button onClick={videoPreparation.retry}>{tUi("重试")}</button>}</div>}
                        <div className="motion-toolbar"><button className="motion-icon" aria-label={tUi("添加本地素材")} title={tUi("自动识别角色图和动作视频")} onClick={() => imageInput.current?.click()}><Plus size={18} /></button><button className="motion-icon" aria-label={tUi("参考素材库")} title={tUi("从生成历史或当前画布选择")} onClick={() => setPickerKind('all')}><ImagePlus size={17} /></button>
                            <span className="motion-model-label"><ModelBrandLogo modelId={draft.model} kind="video" isDark={isDark} isHidden={false} size={15} />Kling</span>
                            <NodeParamDropdown {...dropdownProps} dropdownType="version" ariaLabel={tUi("动作迁移版本")} value={draft.model} options={models.map((model, index) => ({ value: model, label: index ? '3.0' : 'v2.6' }))} onSelect={value => patch({ model: value })} />
                            <button className="motion-submit" aria-label={tUi("生成动作迁移视频")} disabled={busy || imageLoading || !videoPreparation.ready || !draft.image || (!draft.videoFile && !draft.videoUrl)} title={busy ? tUi("正在生成") : tUi("生成动作迁移视频")} onClick={() => { setSelectedId(''); setNotice(''); void onGenerate(); }}>{busy ? <Loader2 size={19} className="motion-spin" /> : <ArrowUp size={19} />}</button>
                        </div>
                    </div>
                    <div className="motion-dock">
                        <div className="motion-dock-chip">
                            <NodeParamDropdown {...dropdownProps} dropdownType="channel" ariaLabel={tUi("动作迁移渠道")} value={channel} options={[{ value: 'platform', label: 'API' }, { value: 'fal', label: 'Fal' }]} onSelect={value => setDraft(current => changeMotionChannel(current, value as 'platform' | 'fal'))} />
                            {channel === 'fal' && <GenModelSendPlatformSwitcher isDark={isDark} disabled={busy} menuClassName="motion-param-menu" />}
                            <NodeParamDropdown {...dropdownProps} dropdownType="quality" ariaLabel={tUi("动作迁移画质")} value={draft.quality} options={[{ value: 'std', label: 'STD' }, { value: 'pro', label: 'PRO' }, ...(channel === 'platform' ? [{ value: '4k', label: '4K' }] : [])]} onSelect={value => patch({ quality: value as MotionDraft['quality'] })} />
                            <NodeParamDropdown {...dropdownProps} dropdownType="orientation" ariaLabel={tUi("角色朝向")} value={draft.orientation} options={[{ value: 'image', label: '朝向·角色图' }, { value: 'video', label: '朝向·动作视频' }]} onSelect={value => patch({ orientation: value as MotionDraft['orientation'] })} />
                            {hosting.configured && <label className="motion-hosting"><input type="checkbox" checked={hosting.global || draft.useHosting} disabled={hosting.global} onChange={event => patch({ useHosting: event.target.checked })} />{getMediaHostingNodeToggleLabel()}{hosting.global ? tUi("（全局）") : ''}</label>}
                        </div>
                        <div className="sg-mode" role="group" aria-label={tUi("原声与水印")}>
                            <button type="button" aria-pressed={draft.keepSound === 'yes'} onClick={() => patch({ keepSound: draft.keepSound === 'yes' ? 'no' : 'yes' })}>{tUi("原声")}{draft.keepSound === 'yes' ? tUi("开") : tUi("关")}</button>
                            {channel === 'platform' && <button type="button" aria-pressed={draft.watermark} onClick={() => patch({ watermark: !draft.watermark })}>{tUi("水印")}{draft.watermark ? tUi("开") : tUi("关")}</button>}
                        </div>
                    </div>
                </div>
            </div>
        </div>
            {showHistory && <aside id="motion-history-panel" className="sg-asset-sidebar motion-history" aria-label={tUi("动作迁移生成历史")}>
                <div className="sg-asset-picker-head"><strong>{tUi("生成历史")}</strong><button className="motion-icon" aria-label={tUi("关闭生成历史")} onClick={() => setShowHistory(false)}><X size={16} /></button></div>
                <label className="sg-asset-search"><Search size={14} /><input aria-label={tUi("搜索生成记录")} placeholder={tUi("搜索素材或提示词")} value={historyQuery} onChange={event => setHistoryQuery(event.target.value)} />{historyQuery && <button type="button" aria-label={tUi("清空搜索")} onClick={() => setHistoryQuery('')}><X size={13} /></button>}</label>
                <p className="sg-muted">{tUi("与画布共用历史，点击查看作品")}</p>
                <div className="sg-asset-scroll">
                    <div className="sg-asset-grid">{visibleRecords.slice(0, historyLimit).map(item => <button type="button" key={item.id} title={item.prompt || tUi("动作迁移")} aria-label={tUi("查看记录：{0}", item.prompt || '动作迁移')} aria-pressed={selectedId === item.id} onClick={() => setSelectedId(item.id)}>
                        <StudioGenerationMedia entry={studioHistoryVideoEntry(item)} />
                        <span className="sg-asset-caption">{item.prompt || tUi("动作迁移")}</span>
                        {item.status !== 'completed' && <small className="sg-asset-status">{item.status === 'generating' ? tUi("生成中") : tUi("生成失败")}</small>}
                    </button>)}</div>
                    {!visibleRecords.length && <p className="sg-asset-empty">{historyQuery ? tUi("没有匹配的记录") : tUi("完成的演绎会留在这里")}</p>}
                    {visibleRecords.length > historyLimit && <button type="button" className="sg-load-more" onClick={() => setHistoryLimit(value => value + 40)}>{tUi("加载更多")}</button>}
                </div>
            </aside>}
        {preview && createPortal(<LightboxHost key={preview.item.id} item={preview.item} openingMotion={preview.motion} showPromptCopy={false} onClose={() => setPreview(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
        {trimOpen && videoPreparation.trim && <Suspense fallback={<div className="motion-upload-backdrop" role="status">{tUi("正在打开视频裁剪…")}</div>}><VideoTrim key={videoPreparation.trim.file.name} file={videoPreparation.trim.file} duration={videoPreparation.trim.duration} keepSound={draft.keepSound === 'yes'} onClose={() => setTrimOpen(false)} onConfirm={(file, keepSound) => {
            const source = videoPreparation.trim?.file;
            setDraft(current => current.videoFile === source ? { ...current, videoFile: file, videoUrl: '', videoPoster: '', keepSound: keepSound ? 'yes' : 'no' } : current);
            setTrimOpen(false);
        }} /></Suspense>}
        {pickerKind && <Suspense fallback={<div className="motion-upload-backdrop" role="status">{tUi("正在打开素材选择…")}</div>}><AssetPicker kind={pickerKind} history={history} getCanvasNodes={getCanvasNodes} onClose={() => setPickerKind(null)} onUpload={() => { setPickerKind(null); imageInput.current?.click(); }} onPick={file => { setPickerKind(null); importFile(file); }} /></Suspense>}
    </section>;
}
