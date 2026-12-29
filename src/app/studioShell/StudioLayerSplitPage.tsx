import { useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUp, Download, History, ImagePlus, KeyRound, Loader2, Plus, Search, X } from 'lucide-react';
import { apiConfigManager } from '../../config';
import { getModelProviderDisplayLabel } from '../../config/api.constants';
import type { HistoryItem } from '../../types';
import type { ApiConfig } from '../../config/api.types';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { ModelBrandLogo } from '../../components/UI/ModelBrandLogo';
import { GenerationNodeOverlay } from '../../components/UI/GenerationNodeOverlay';
import { ChatConversationLocator } from '../../components/panels/ChatConversationLocator';
import { LightboxHost } from '../LightboxHost';
import { StudioGenerationMedia, studioMediaPreview } from './StudioGenerationMedia';
import { StudioReferenceDeck } from './StudioReferenceDeck';
import { StudioLayerSplitBoxEditor } from './StudioLayerSplitBoxEditor';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { withToolVisionChatModels } from '../../utils/toolVisionModels';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { ONE_CLICK_LAYER_MAX, ONE_CLICK_LAYER_MIN, clampLayerCount } from '../../utils/oneClickLayerSplit';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { loadAllHistoryPages } from '../../utils/historyPersistence';
import { contentStore } from '../../utils/contentStore';
import { resolveContentRefsForGeneration } from '../../utils/agentAliyunOssMedia';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import type { SplitBBox } from '../../utils/layerSplit';
import {
    groupLayerSplitHistory,
    layerSplitFailureText,
    layerSplitLayerName,
    plannedLayerCount,
    rememberLayerSplitBase64,
    rememberLayerSplitChoice,
    type LayerSplitDraft,
    type LayerSplitJob,
} from './studioLayerSplit';
import { useStudioContentTheme } from './studioContentTheme';
import { studioGenerationLocatorItems } from './studioGenerationTask';
import './studioGeneration.css';
import './studioLayerSplit.css';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';


const BUILTIN_OPTIONS = new Set(['text', 'character', 'background']);

function shownModel(item?: HistoryItem): { id: string; label: string; config?: ApiConfig } {
    const configs = apiConfigManager.getConfigsByType('Image');
    const id = item?.apiConfig?.modelId || '';
    const config = configs.find((model) => model.id === id);
    const stored = (item?.modelName || '').replace(/^(?:一键分层|图层拆分)\s*·\s*/, '');
    const label = config ? (getModelProviderDisplayLabel(config.provider) || config.modelName || config.id) : (stored || '模型不可用');
    return { id: config?.id || id, label, config };
}

async function displayable(url: string): Promise<string> {
    if (/^(https?:|blob:|data:)/i.test(url)) return url;
    try {
        if (contentStore.isContentRef(url)) {
            await contentStore.init();
            const stored = await contentStore.get(contentStore.extractId(url));
            if (stored) return stored;
        }
        const [resolved] = await resolveContentRefsForGeneration([url]);
        if (resolved) return resolved;
    } catch { /* 展示失败时仍保留原地址 */ }
    return url;
}

function mediaOf(item: HistoryItem) {
    return {
        id: item.id,
        createdAt: item.timestamp || item.startTime || 0,
        mediaType: 'image' as const,
        content: item.url || item.thumbnailUrl || '',
        originalUrl: item.originalUrl || item._ossRemoteUrl || item.url || '',
        thumbnailUrl: item.thumbnailUrl || item._ossThumbnailUrl || item.url || '',
        assetId: item._assetId,
        generatedImages: [],
    };
}

export default function StudioLayerSplitPage({
    draft, setDraft, job, busy, history, onRun, onCancel, onBack, onDeleteFailed,
}: {
    draft: LayerSplitDraft;
    setDraft: Dispatch<SetStateAction<LayerSplitDraft>>;
    job: LayerSplitJob | null;
    busy: boolean;
    history: HistoryItem[];
    onRun: () => void;
    onCancel: () => void;
    onBack: () => void;
    onDeleteFailed: (items: HistoryItem[]) => void;
}) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const [notice, setNotice] = useState('');
    const [showHistory, setShowHistory] = useState(false);
    const [assetTab, setAssetTab] = useState<'splits' | 'source'>('splits');
    const [query, setQuery] = useState('');
    const [historyLimit, setHistoryLimit] = useState(80);
    const [saved, setSaved] = useState<HistoryItem[]>([]);
    const [modelRevision, setModelRevision] = useState(0);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [preview, setPreview] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const [customLabel, setCustomLabel] = useState('');
    const [addingOption, setAddingOption] = useState(false);
    const customRef = useRef<HTMLInputElement>(null);
    const [boxOpen, setBoxOpen] = useState(false);
    const [pageSize, setPageSize] = useState(20);
    const fileRef = useRef<HTMLInputElement>(null);
    const feed = useRef<HTMLDivElement>(null);
    const follow = useRef(true);

    useEffect(() => apiConfigManager.subscribe(() => setModelRevision((value) => value + 1)), []);
    useEffect(() => {
        if (!showHistory) return;
        let active = true;
        void loadAllHistoryPages({ mediaType: 'image' }).then((result) => { if (active) setSaved(result.items); }).catch(() => { if (active) setNotice('较早的记录读取失败，当前拆分仍可继续。'); });
        return () => { active = false; };
    }, [showHistory]);
    const imageModels = useMemo(() => apiConfigManager.getConfigsByType('Image').filter((item) => item.enabled !== false), [modelRevision]);
    const chatModels = useMemo(() => withToolVisionChatModels(
        apiConfigManager.getConfigsByType('Chat').filter((item) => item.enabled !== false),
        [draft.chatModelId],
        { requireImages: true },
    ), [modelRevision, draft.chatModelId]);
    const imageValue = imageModels.some((model) => model.id === draft.imageModelId) ? draft.imageModelId : imageModels[0]?.id || '';
    const chatValue = chatModels.some((model) => model.id === draft.chatModelId) ? draft.chatModelId : chatModels[0]?.id || '';
    const imageConfig = imageModels.find((model) => model.id === imageValue);
    const chatConfig = chatModels.find((model) => model.id === chatValue);
    const globalBase = apiConfigManager.getGlobalBaseUrl();
    useOpenRouterSendPlatform();
    const showImageKey = Boolean(imageConfig && shouldShowGatewayKeyPicker(imageConfig, globalBase));
    const showChatKey = Boolean(chatConfig && shouldShowGatewayKeyPicker(chatConfig, globalBase));
    const count = plannedLayerCount(draft);

    const records = useMemo(() => {
        const merged = new Map(saved.map((item) => [item.id, item]));
        history.forEach((item) => merged.set(item.id, item));
        return filterHistoryByCurrentStorageMode([...merged.values()]);
    }, [saved, history]);
    const rounds = useMemo(() => groupLayerSplitHistory(records), [records]);
    const visibleRounds = query.trim()
        ? rounds.filter((round) => round.items.some((item) => `${item.prompt || ''} ${layerSplitLayerName(item)}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())))
        : rounds;
    const sourceImages = records.filter((item) => item.type === 'image' && item.status === 'completed' && item.url && `${item.prompt || ''} ${item.modelName || ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
    const shownRounds = visibleRounds.slice(-pageSize);
    useEffect(() => { if (follow.current && feed.current) feed.current.scrollTop = feed.current.scrollHeight; }, [rounds.length, job?.status]);
    useEffect(() => { if (addingOption) customRef.current?.focus(); }, [addingOption]);

    const patch = (value: Partial<LayerSplitDraft>) => { setNotice(''); setDraft((current) => ({ ...current, ...value })); };
    const setMode = (mode: LayerSplitDraft['mode']) => {
        patch({ mode, picking: mode === 'regions' });
        if (mode === 'regions' && draft.imageUrl) setBoxOpen(true);
    };
    const readFile = (file?: File) => {
        if (!file) return;
        if (!file.type.startsWith('image/')) { setNotice('请选择图片文件。'); return; }
        const reader = new FileReader();
        reader.onload = () => patch({ imageUrl: String(reader.result || ''), imageName: file.name, regions: [], naturalWidth: 0, naturalHeight: 0 });
        reader.onerror = () => setNotice('图片读取失败，请重新选择。');
        reader.readAsDataURL(file);
    };
    const useSource = async (item: HistoryItem) => {
        const url = await displayable(item.originalUrl || item.url);
        patch({ imageUrl: url, imageName: layerSplitLayerName(item), regions: [], naturalWidth: item.width || 0, naturalHeight: item.height || 0 });
        setShowHistory(false);
    };
    const addRegion = (bbox: SplitBBox) => {
        setDraft((current) => current.regions.length >= 8 ? current : { ...current, regions: [...current.regions, { refId: `oc${current.regions.length + 1}-${Date.now()}`, bbox }] });
    };
    const locatorItems = studioGenerationLocatorItems(rounds.map((round) => {
        const ready = round.items.filter((item) => item.status === 'completed' && item.url);
        const names = ready.map(layerSplitLayerName).filter((name) => name && name !== '图层');
        return { id: round.id, prompt: names.join('、') || '图层拆分', running: round.running, failed: round.failed };
    }));
    const jump = (id: string) => {
        follow.current = false;
        const index = rounds.findIndex((round) => round.id === id);
        if (index < 0) return;
        const need = rounds.length - index;
        if (need > pageSize) setPageSize(need);
        requestAnimationFrame(() => feed.current?.querySelector(`[data-round-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'start', behavior: 'instant' }));
    };
    const removeFailed = (items: HistoryItem[]) => {
        const ids = new Set(items.map((item) => item.id));
        setSaved((list) => list.filter((item) => !ids.has(item.id)));
        onDeleteFailed(items);
    };
    const download = async (item: HistoryItem) => {
        const { downloadLightboxToUserFolder } = await import('../../utils/lightboxDownload');
        const result = await downloadLightboxToUserFolder(item.originalUrl || item.url, `图层拆分-${layerSplitLayerName(item)}-${Date.now()}`, 'image', { assetId: item._assetId });
        setNotice(result.ok ? result.hint : result.error || '下载未完成。');
    };

    return <section className="studio-generation studio-layer-split" aria-label={tUi("图层拆分")} data-studio-workspace="layer-split"
        onDragOver={(event) => { event.preventDefault(); event.stopPropagation(); }}
        onDrop={(event) => { event.preventDefault(); event.stopPropagation(); readFile(event.dataTransfer.files?.[0]); }}>
        <header className="sg-header">
            <div className="sg-heading">
                <button type="button" className="ls-back" aria-label={tUi("返回工具")} onClick={onBack}><ArrowLeft size={16} /></button>
                <span className="ls-title">{tUi("图层拆分")}</span>
            </div>
            <div className="sg-header-actions">
                <button type="button" className="sg-history-trigger" aria-label={tUi("生成历史")} aria-expanded={showHistory} aria-controls="ls-history" onClick={() => setShowHistory((value) => !value)}><History size={15} />{tUi("生成历史")}{rounds.length > 0 ? ` ${rounds.length}` : ''}</button>
            </div>
        </header>
        <div className="sg-workspace"><div className="sg-main">
            <div className="sg-feed-wrap">
            <div className="sg-feed" ref={feed} onScroll={(event) => { const element = event.currentTarget; follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80; }}>
                {shownRounds.length ? <div className="sg-rounds">{visibleRounds.length > pageSize ? <button type="button" className="sg-load-more" onClick={() => setPageSize((value) => value + 20)}>{tUi("加载更早的拆分")}</button> : null}{shownRounds.map((round) => {
                    const ready = round.items.filter((item) => item.status === 'completed' && item.url);
                    const names = ready.map(layerSplitLayerName).filter((name) => name && name !== '图层');
                    const title = job?.groupId === round.id ? job.status : round.running ? '正在拆分图层…' : round.failed ? '这次拆分没有完成' : (names.join('、') || '图层拆分');
                    const when = round.time ? new Date(round.time).toLocaleString(getUiLocale(), { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
                    const model = shownModel(round.items[0]);
                    return <article className="sg-round" key={round.id} data-round-id={round.id}>
                        <div className="sg-sent-header">
                            <div className="sg-sent-description"><p className="sg-prompt-copy">{title}</p>
                                <div className="sg-round-meta"><span className="sg-model-kind">{tUi("图片模型")}</span><span className="sg-model-name"><ModelBrandLogo modelId={model.id || imageValue} config={model.config} kind="image" isDark={isDark} size={14} />{model.label}</span><span>{ready.length || round.items.length}{tUi(" 层")}</span></div>
                            </div>
                        </div>
                        {ready.length ? <div className="sg-results" style={{ '--sg-result-count': ready.length } as CSSProperties}>{ready.map((item) => <div className="sg-result" key={item.id}>
                            <div className="sg-result-media"><button type="button" className="sg-media-button" aria-label={tUi("放大查看{0}", layerSplitLayerName(item))} onClick={(event) => setPreview(studioMediaPreview(mediaOf(item), event.currentTarget, { title: layerSplitLayerName(item), prompt: item.prompt }))}><StudioGenerationMedia entry={mediaOf(item)} large suspended={Boolean(preview)} /></button></div>
                            <div className="sg-result-actions"><button type="button" aria-label={tUi("下载{0}", layerSplitLayerName(item))} onClick={() => void download(item)}><Download size={14} />{tUi("下载")}</button>{when ? <time>{when}</time> : null}</div>
                        </div>)}</div> : <div className="sg-results" style={{ '--sg-result-count': 1 } as CSSProperties}><div className="sg-result"><div className={`sg-placeholder${round.failed ? ' is-error' : ' is-generating'}`}>
                            {round.failed ? <><strong>{tUi("这次拆分没有完成")}</strong><p>{layerSplitFailureText(round.error) || tUi("可以调整模型和图片后再试。")}</p><button type="button" className="sg-error-dismiss" aria-label={tUi("删除失败任务")} onClick={() => removeFailed(round.items)}>{tUi("删除")}</button></> : <><GenerationNodeOverlay className="sg-generation-animation" seed={round.id} isDark={isDark} hasUnderlyingContent={false} label={title} /><span className="sg-generating-label" role="status">{title}</span></>}
                        </div></div></div>}
                    </article>;
                })}</div> : !(draft.mode === 'regions' && draft.imageUrl) ? <div className="sg-empty"><h2>{query ? tUi("还没有匹配的图层") : tUi("图层拆分")}</h2></div> : null}
            </div>
            <ChatConversationLocator items={locatorItems} isDark={isDark} onJump={(item) => jump(item.id)} />
            </div>
            <div className="sg-bottom">
                <div className="sg-composer-shell"><div className="sg-composer">
                    <div className="sg-composer-content">
                        {draft.imageUrl ? <StudioReferenceDeck disabled={busy} onAdd={() => fileRef.current?.click()} items={[{
                            id: 'source', title: draft.imageName || '原图', label: '原图', selectLabel: '更换图片', removeLabel: '移除图片',
                            onSelect: () => setMode('regions'), onRemove: () => patch({ imageUrl: '', imageName: '', regions: [], naturalWidth: 0, naturalHeight: 0 }),
                            preview: <img src={draft.imageUrl} alt="" onLoad={(event) => patch({ naturalWidth: event.currentTarget.naturalWidth, naturalHeight: event.currentTarget.naturalHeight })} />,
                        }]} /> : null}
                    </div>
                    <div className="sg-composer-bar"><div className="sg-bar-left">
                        <button type="button" className="sg-icon-button" aria-label={tUi("添加本地图片")} disabled={busy} onClick={() => fileRef.current?.click()}><Plus size={18} /></button>
                        <button type="button" className="sg-icon-button" aria-label={tUi("从生成历史选图")} onClick={() => { setAssetTab('source'); setShowHistory(true); }}><History size={16} /></button>
                        <span className="sg-toolbar-divider" />
                        <span className="ls-model-label">{tUi("生图")}</span>
                        <ChatModelDropdown scopeId="studio-layer-split" dropdownType="layer-image" value={imageValue} models={imageModels} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown}
                            onSelect={(id) => { rememberLayerSplitChoice('imageModel', id); patch({ imageModelId: id }); }} disabled={busy} showChannelBar channelKind="gen" logoKind="image" menuPlacement="above" buttonVariant="transparent" buttonTitle="生图模型" className="sg-model-picker" menuClassName="sg-popup" />
                        {draft.mode === 'auto' ? <><span className="ls-model-label">{tUi("看图")}</span><ChatModelDropdown scopeId="studio-layer-split" dropdownType="layer-chat" value={chatValue} models={chatModels} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown}
                            onSelect={(id) => { rememberLayerSplitChoice('chatModel', id); patch({ chatModelId: id }); }} disabled={busy} showChannelBar channelKind="chat" logoKind="chat" menuPlacement="above" buttonVariant="transparent" buttonTitle="看图模型" className="sg-model-picker" menuClassName="sg-popup" /></> : null}
                    </div><div className="sg-bar-right">
                        {busy ? <button type="button" className="sg-icon-button" aria-label={tUi("取消图层拆分")} onClick={onCancel}><X size={16} /></button> : null}
                        <button type="button" className="sg-submit" aria-label={tUi("运行图层拆分")} disabled={busy || !draft.imageUrl || count < 1 || !imageConfig || (draft.mode === 'auto' && !chatConfig)} onClick={onRun}>{busy ? <Loader2 size={18} className="sg-spin" /> : <ArrowUp size={18} />}</button>
                    </div></div>
                    <input ref={fileRef} type="file" accept="image/*" hidden aria-label={tUi("选择待拆分图片")} onChange={(event) => { readFile(event.target.files?.[0]); event.target.value = ''; }} />
                </div>
                <div className="sg-composer-dock"><div className="sg-parameters">
                    {draft.mode === 'auto' ? <label className={`ls-count${busy ? ' is-busy' : ''}`}><span>{tUi("分层数量")}</span><span className="ls-range" style={{ '--ls-p': `${((draft.layerCount - ONE_CLICK_LAYER_MIN) / (ONE_CLICK_LAYER_MAX - ONE_CLICK_LAYER_MIN)) * 100}%` } as CSSProperties}><input type="range" min={ONE_CLICK_LAYER_MIN} max={ONE_CLICK_LAYER_MAX} step={1} value={draft.layerCount} disabled={busy} aria-label={tUi("分层数量")} onChange={(event) => patch({ layerCount: clampLayerCount(event.target.value) })} /></span><span>{draft.layerCount}</span></label> : null}
                    {draft.mode === 'options' ? <div className="ls-chips">{draft.options.map((option) => <button key={option.id} type="button" aria-pressed={option.selected} disabled={busy} onClick={() => patch({ options: draft.options.map((item) => item.id === option.id ? { ...item, selected: !item.selected } : item) })}>{tUi(option.label)}{!BUILTIN_OPTIONS.has(option.id) ? <span role="button" aria-label={tUi("移除{0}", option.label)} onClick={(event) => { event.stopPropagation(); patch({ options: draft.options.filter((item) => item.id !== option.id) }); }}>×</span> : null}</button>)}
                        {addingOption ? <form onSubmit={(event) => { event.preventDefault(); const label = customLabel.trim(); if (!label) { setAddingOption(false); return; } patch({ options: [...draft.options, { id: `custom-${Date.now()}`, label: label.slice(0, 24), selected: true }] }); setCustomLabel(''); setAddingOption(false); }}>
                            <input ref={customRef} aria-label={tUi("自定义提取项")} value={customLabel} disabled={busy} placeholder={tUi("自定义")} onChange={(event) => setCustomLabel(event.target.value)} onBlur={() => { if (!customLabel.trim()) setAddingOption(false); }} />
                        </form> : <button type="button" aria-label={tUi("自定义提取项")} disabled={busy} onClick={() => setAddingOption(true)}><Plus size={12} /></button>}
                    </div> : null}
                    {draft.mode === 'regions' ? <div className="ls-chips">{draft.regions.map((region, index) => <button key={region.refId} type="button" disabled={busy} aria-label={tUi("移除框选 {0}", index + 1)} onClick={() => patch({ regions: draft.regions.filter((item) => item.refId !== region.refId) })}>{index + 1} <X size={11} /></button>)}</div> : null}
                    <label className="sg-b64-toggle" title={tUi("拆分参考图改用 Base64 发送，不再上传图床")}>
                        <input
                            type="checkbox"
                            checked={draft.ossImageBase64}
                            disabled={busy}
                            onChange={(event) => {
                                const next = event.target.checked;
                                rememberLayerSplitBase64(next);
                                patch({ ossImageBase64: next });
                            }}
                        />
                        <span>B64</span>
                    </label>
                    {showImageKey || (draft.mode === 'auto' && showChatKey) ? <div className="sg-key-picker"><KeyRound size={12} />{showImageKey ? <PlatformGroupPicker platformGroup={draft.imageGroup || PLATFORM_GROUP_AUTO} modelId={imageValue} modelConfigId={imageValue} modelName={imageConfig?.modelName || imageValue} isDark={isDark} compact buttonVariant="bare" menuPlacement="above" menuClassName="sg-popup" showModelKeyOption persistModelSettings={false} onGroupChange={(group) => { rememberLayerSplitChoice('imageGroup', group); patch({ imageGroup: group }); }} /> : null}{draft.mode === 'auto' && showChatKey ? <PlatformGroupPicker platformGroup={draft.chatGroup || PLATFORM_GROUP_AUTO} modelId={chatValue} modelConfigId={chatValue} modelName={chatConfig?.modelName || chatValue} isDark={isDark} compact buttonVariant="bare" menuPlacement="above" menuClassName="sg-popup" showModelKeyOption persistModelSettings={false} onGroupChange={(group) => { rememberLayerSplitChoice('chatGroup', group); patch({ chatGroup: group }); }} /> : null}</div> : null}
                </div><div className="sg-mode" role="group" aria-label={tUi("拆分方式")}>
                    {([['auto', '自动'], ['options', '选项'], ['regions', '框选']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={draft.mode === id} disabled={busy} onClick={() => setMode(id)}>{label}</button>)}
                </div></div>
                {notice ? <div className="sg-footer" aria-live="polite"><span className="sg-notice" role="status">{notice}</span></div> : null}
                </div>
            </div>
        </div>
        {showHistory ? <aside id="ls-history" className="sg-asset-sidebar" aria-label={tUi("图层拆分生成历史")}>
            <div className="sg-asset-picker-head"><div className="sg-asset-tabs"><button type="button" aria-pressed={assetTab === 'splits'} onClick={() => setAssetTab('splits')}>{tUi("拆分记录")}</button><button type="button" aria-pressed={assetTab === 'source'} onClick={() => setAssetTab('source')}>{tUi("选原图")}</button></div><button type="button" aria-label={tUi("关闭生成历史")} onClick={() => setShowHistory(false)}><X size={16} /></button></div>
            <label className="sg-asset-search"><Search size={14} /><input aria-label={tUi("搜索生成记录")} placeholder={tUi("搜索图层或提示词")} value={query} onChange={(event) => setQuery(event.target.value)} />{query ? <button type="button" aria-label={tUi("清空搜索")} onClick={() => setQuery('')}><X size={13} /></button> : null}</label>
            <div className="sg-asset-scroll"><div className="sg-asset-grid">
                {assetTab === 'splits' ? visibleRounds.slice(-historyLimit).map((round) => {
                    const cover = [...round.items].reverse().find((item) => item.url) || round.items[0];
                    return <button type="button" key={round.id} aria-label={tUi("查看记录：{0}", round.items.map(layerSplitLayerName).join('、') || '图层拆分')} onClick={() => jump(round.id)}>
                        {cover?.url ? <StudioGenerationMedia entry={mediaOf(cover)} /> : <ImagePlus size={18} />}
                        <span className="sg-asset-caption">{round.items.map(layerSplitLayerName).join('、') || tUi("图层拆分")}</span>
                        {round.running || round.failed ? <small className="sg-asset-status">{round.running ? tUi("拆分中") : tUi("失败")}</small> : null}
                    </button>;
                }) : sourceImages.slice(0, historyLimit).map((item) => <button type="button" key={item.id} aria-label={tUi("用作原图：{0}", item.prompt || '生成作品')} onClick={() => void useSource(item)}>
                    <StudioGenerationMedia entry={mediaOf(item)} />
                    <span className="sg-asset-caption">{item.prompt || tUi("生成作品")}</span>
                </button>)}
            </div>
            {!(assetTab === 'splits' ? visibleRounds : sourceImages).length ? <p className="sg-asset-empty">{query ? tUi("没有匹配的记录") : tUi("完成的图层会留在这里")}</p> : null}
            {(assetTab === 'splits' ? visibleRounds : sourceImages).length > historyLimit ? <button type="button" className="sg-load-more" onClick={() => setHistoryLimit((value) => value + 80)}>{tUi("加载更多")}</button> : null}
            </div>
        </aside> : null}
        </div>
        {boxOpen && draft.imageUrl ? <StudioLayerSplitBoxEditor imageUrl={draft.imageUrl} regions={draft.regions} onAdd={addRegion} onRemove={(refId) => patch({ regions: draft.regions.filter((item) => item.refId !== refId) })} onClose={() => setBoxOpen(false)} /> : null}
        {preview ? createPortal(<LightboxHost key={preview.item.id} item={preview.item} openingMotion={preview.motion} showPromptCopy={false} onClose={() => setPreview(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body) : null}
    </section>;
}
