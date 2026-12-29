import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, ChevronRight, Image, Music2, Video } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager, API_ENDPOINTS } from '../../config';
import { sharedEndpointId } from '../../config/endpointConnections';
import { StudioBotSelect } from './StudioBotSelect';
import { GEMINI_WEB_MUSIC_CONFIG, GEMINI_WEB_MUSIC_MODEL, geminiMusicControls } from '../../config/geminiWebMusic';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import { ChatGenerationPrefsContent } from '../../components/panels/ChatGenerationPrefsContent';
import { ModelBrandLogo } from '../../components/UI/ModelBrandLogo';
import { MinimalModelList, type MinimalModelListItem } from '../../components/UI/MinimalModelList';
import { GenModelChannelBar } from '../../components/nodes/genImageVideo/GenModelChannelBar';
import { useAudioModelChannelFilter, useRestoreModelChannelOnOpen } from '../../components/nodes/genImageVideo/useGenModelChannelFilter';
import { AUDIO_MODEL_CHANNEL_TABS, formatCustomModelLabel, isPlatformModelVisibleForGateway, resolveAudioModelChannel, stripChannelFromModelLabel } from '../../utils/genModelChannel';
import { collectNonEmptyChannelValues, resolveChannelBadgeLabel, useConfiguredChannelMap, useModelChannelVisibility, isModelChannelEnabledForAllView } from '../../utils/modelChannelVisibility';
import { useModelChannelStyle } from '../../utils/modelChannelStyle';
import { listAudioModelsForCanvas } from '../../utils/audioNodeScene';
import { openCanvasFeaturePage } from '../../components/canvasFeatures/canvasFeatureTools';
import { conversationMediaModels, type ChatAgentGenPrefs } from '../../utils/chatAgentGenPrefs';
import { currentHarnessImagePrefs } from './studioHarnessImages';
import { useStudioContentTheme } from './studioContentTheme';
import type { BotProfile } from './studioBots';
import { flowImageModel } from '../../config/flowWebModels';
import { normalizeBotFlowPrefs, type BotMediaPatch } from './botMediaParams';

export type { BotMediaPatch };

function modelsFor(kind: 'image' | 'video') {
    return conversationMediaModels(apiConfigManager.getConfigsByType(kind === 'image' ? 'Image' : 'Video'), kind);
}

function mediaPrefs(kind: 'image' | 'video', value: BotMediaPatch, models: ApiConfig[]): ChatAgentGenPrefs {
    const inherited = currentHarnessImagePrefs();
    const modelId = kind === 'image' ? value.imageModelId : value.videoModelId;
    const explicit = !!modelId && modelId !== 'auto' && models.some(model => model.id === modelId);
    const inheritedModel = kind === 'image' && models.some(model => model.id === inherited.modelId) ? inherited.modelId : models[0]?.id;
    return normalizeBotFlowPrefs({
        mediaType: kind,
        auto: modelId === 'auto' || (!modelId && (kind === 'video' || inherited.auto)),
        modelId: explicit ? modelId : inheritedModel,
        ratio: kind === 'image' ? value.imageRatio || (!value.imageModelId ? inherited.ratio : '智能') || '智能' : value.videoRatio || '智能',
        quality: kind === 'image' ? value.imageQuality || (!value.imageModelId ? inherited.quality : undefined) : undefined,
        background: kind === 'image' ? value.imageBackground || (!value.imageModelId ? inherited.background : undefined) : undefined,
        moderation: kind === 'image' ? value.imageModeration || (!value.imageModelId ? inherited.moderation : undefined) : undefined,
        resolution: kind === 'image' ? value.imageResolution || (!value.imageModelId ? inherited.resolution : undefined) : value.videoResolution || '智能',
        geminiImageFormat: kind === 'image' ? value.geminiImageFormat ?? (!modelId ? inherited.geminiImageFormat : undefined) : undefined,
        reasoningEffort: kind === 'image' ? value.imageReasoningEffort ?? (!modelId ? inherited.reasoningEffort : undefined) : value.videoReasoningEffort,
        duration: kind === 'video' ? value.videoDuration || '智能' : undefined,
        platformGroup: (kind === 'image' ? value.imagePlatformGroup : value.videoPlatformGroup) ?? (kind === 'image' && !value.imageModelId ? inherited.platformGroup : ''),
        askMode: 'auto',
    });
}

function patchFromPrefs(kind: 'image' | 'video', current: ChatAgentGenPrefs, next: ChatAgentGenPrefs): BotMediaPatch {
    const patch: BotMediaPatch = {};
    const modelKey = kind === 'image' ? 'imageModelId' : 'videoModelId';
    const keyName = kind === 'image' ? 'imagePlatformGroup' : 'videoPlatformGroup';
    if (next.auto !== current.auto || (!next.auto && next.modelId !== current.modelId)) patch[modelKey] = next.auto ? 'auto' : next.modelId || '';
    if ((next.platformGroup || '') !== (current.platformGroup || '')) patch[keyName] = next.platformGroup || '';
    if (kind === 'image' && (next.ratio || '智能') !== (current.ratio || '智能')) patch.imageRatio = next.ratio || '智能';
    if (kind === 'image' && (next.quality || '') !== (current.quality || '')) patch.imageQuality = next.quality || '';
    if (kind === 'image' && (next.resolution || '') !== (current.resolution || '')) patch.imageResolution = next.resolution || '';
    if (kind === 'image' && (next.background || '') !== (current.background || '')) patch.imageBackground = next.background || '';
    if (kind === 'image' && next.geminiImageFormat !== current.geminiImageFormat) patch.geminiImageFormat = next.geminiImageFormat;
    if (kind === 'image' && next.reasoningEffort !== current.reasoningEffort) patch.imageReasoningEffort = next.reasoningEffort;
    if (kind === 'image' && (next.moderation || '') !== (current.moderation || '')) patch.imageModeration = next.moderation || '';
    if (kind === 'video' && (next.resolution || '智能') !== (current.resolution || '智能')) patch.videoResolution = next.resolution || '智能';
    if (kind === 'video' && next.ratio !== current.ratio) patch.videoRatio = next.ratio;
    if (kind === 'video' && next.reasoningEffort !== current.reasoningEffort) patch.videoReasoningEffort = next.reasoningEffort;
    if (kind === 'video' && (next.duration || '智能') !== (current.duration || '智能')) patch.videoDuration = next.duration || '智能';
    return patch;
}

function buttonLabel(kind: 'image' | 'video', value: BotMediaPatch, models: ApiConfig[]) {
    const prefs = mediaPrefs(kind, value, models);
    if (prefs.auto) return kind === 'image' ? '绘画 · AI 选择' : '视频 · AI 选择';
    const model = models.find(item => item.id === prefs.modelId);
    return model?.provider || model?.modelName || (kind === 'image' ? '选择绘画模型' : '选择视频模型');
}

function MediaCard({ kind, value, scope, inline, flyout, disabled, onChange, onClose }: {
    kind: 'image' | 'video';
    value: BotMediaPatch;
    scope: string;
    inline?: boolean;
    flyout?: boolean;
    disabled?: boolean;
    onChange: (patch: BotMediaPatch) => void;
    onClose: () => void;
}) {
    const { isDark } = useStudioContentTheme();
    const [models, setModels] = useState(() => modelsFor(kind));
    useEffect(() => apiConfigManager.subscribe(() => setModels(modelsFor(kind))), [kind]);
    const prefs = mediaPrefs(kind, value, models);
    const imageModels = kind === 'image' ? models : [];
    const videoModels = kind === 'video' ? models : undefined;
    return <div className={`harness-picker harness-image-picker ${isDark ? 'is-dark' : ''}${flyout ? ' is-mac-flyout-card' : ''}`}>
        <ChatGenerationPrefsContent prefs={prefs} onChange={next => { if (disabled) return; const patch = patchFromPrefs(kind, prefs, normalizeBotFlowPrefs(next)); if (Object.keys(patch).length) onChange(patch); }}
            imageConfigs={imageModels} videoConfigs={videoModels} isDark={isDark} onClose={onClose}
            allowAutoRatio={prefs.auto || !flowImageModel(prefs.modelId)}
            showRunMode={false} persistModelSettings={false} lockMedia showQuality={kind === 'image'} showClose={!inline && !flyout} nodeId={`${scope}-${kind}`} />
    </div>;
}

function musicModelsForBot() {
    const configs = typeof apiConfigManager.getConfigs === 'function' ? [...apiConfigManager.getConfigs()] : [];
    if (isTauriEnvironment() && !configs.some(item => item.id === GEMINI_WEB_MUSIC_MODEL)) configs.push(GEMINI_WEB_MUSIC_CONFIG);
    return {
        configs,
        options: listAudioModelsForCanvas(configs)
            .filter(item => item.scene === 'music' && configs.some(config => config.id === item.id))
            .map(item => {
                const config = configs.find(entry => entry.id === item.id);
                return { ...item, provider: config?.provider, url: config?.url };
            }),
    };
}

function MusicCard({ value, disabled, onChange }: { value: BotMediaPatch; disabled: boolean; onChange: (patch: BotMediaPatch) => void }) {
    const { isDark } = useStudioContentTheme();
    const prefs = value.musicPrefs || { modelId: 'auto' };
    const [data, setData] = useState(musicModelsForBot);
    const [picking, setPicking] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [groupedAllActive, setGroupedAllActive] = useState(true);
    useEffect(() => apiConfigManager.subscribe(() => setData(musicModelsForBot())), []);
    const channelStyle = useModelChannelStyle();
    const visibility = useModelChannelVisibility();
    const configuredMap = useConfiguredChannelMap();
    const gatewayId = sharedEndpointId(typeof apiConfigManager.getGlobalBaseUrl === 'function' ? apiConfigManager.getGlobalBaseUrl() : '');
    const activeGatewayValue = gatewayId ? `platform:${gatewayId}` : 'platform:current';
    const activeGatewayLabel = gatewayId
        ? (gatewayId === 'comfly' ? 'Comfly' : API_ENDPOINTS.find(ep => ep.id === gatewayId)?.name || gatewayId)
        : 'API';
    const nonEmptyChannelValues = useMemo(
        () => collectNonEmptyChannelValues(data.options, resolveAudioModelChannel),
        [data.options],
    );
    const { visibleModels, selectedChannel, onSelectChannel, activeGatewayHidden } = useAudioModelChannelFilter(data.options, { channels: AUDIO_MODEL_CHANNEL_TABS });
    const emptyListText = activeGatewayHidden ? '当前网关已隐藏，请先切换至其他可见网关' : undefined;
    const currentModel = data.options.find(item => item.id === prefs.modelId);
    const currentConfig = data.configs.find(item => item.id === currentModel?.id);
    useRestoreModelChannelOnOpen(picking, currentModel, onSelectChannel, resolveAudioModelChannel);
    const isGroupedAllView = channelStyle === 'grouped' && groupedAllActive;
    const displayedModels = useMemo(() => {
        if (!isGroupedAllView) return visibleModels;
        return data.options.filter(item => {
            const ch = resolveAudioModelChannel(item);
            if (ch === 'platform' && !isPlatformModelVisibleForGateway(item.id, gatewayId)) return false;
            return isModelChannelEnabledForAllView(ch, activeGatewayValue, visibility, configuredMap);
        });
    }, [isGroupedAllView, visibleModels, data.options, gatewayId, activeGatewayValue, visibility, configuredMap]);
    const listItems = useMemo<MinimalModelListItem<(typeof data.options)[number]>[]>(() => displayedModels.map(opt => {
        const config = data.configs.find(item => item.id === opt.id);
        const ch = resolveAudioModelChannel(config ?? opt);
        const label = formatCustomModelLabel(
            stripChannelFromModelLabel(opt.label, isGroupedAllView ? ch : selectedChannel, gatewayId),
            config,
        );
        return {
            item: opt, id: opt.id, label, title: label,
            searchText: `${opt.label} ${opt.shortLabel} ${opt.id}`,
            channelKey: ch,
            channelLabel: resolveChannelBadgeLabel(ch, activeGatewayLabel),
            isCustom: ch === 'custom',
        };
    }), [displayedModels, data.configs, isGroupedAllView, selectedChannel, gatewayId, activeGatewayLabel]);
    const displayName = prefs.modelId === 'auto' || !currentModel
        ? 'AI 自动'
        : formatCustomModelLabel(
            stripChannelFromModelLabel(currentModel.label, resolveAudioModelChannel(currentConfig ?? currentModel), gatewayId),
            currentConfig,
            true,
        );
    const pick = (modelId: string) => {
        onChange({ musicPrefs: { ...prefs, modelId } });
        setPicking(false);
        setSearchQuery('');
    };
    if (picking) {
        return <section className="conversation-generation-prefs studio-bot-music-picker" aria-label="选择音乐模型与渠道">
            <div className="studio-bot-music-picker-head">
                <button type="button" className="studio-bot-music-back" aria-label="返回音乐设置" onClick={() => { setPicking(false); setSearchQuery(''); }}><ArrowLeft size={14} /></button>
                <strong>选择音乐模型</strong>
            </div>
            <button type="button" className={`studio-bot-music-auto${prefs.modelId === 'auto' ? ' is-selected' : ''}`} disabled={disabled} onClick={() => pick('auto')}>
                <Music2 size={13} />
                <span>AI 自动选择</span>
                {prefs.modelId === 'auto' && <Check size={13} />}
            </button>
            <GenModelChannelBar
                isDark={isDark}
                selected={selectedChannel}
                onSelect={onSelectChannel}
                channels={AUDIO_MODEL_CHANNEL_TABS}
                nonEmptyChannelValues={nonEmptyChannelValues}
                searchQuery={searchQuery}
                onSearchQueryChange={setSearchQuery}
                groupedAllActive={isGroupedAllView}
                onToggleGroupedAll={channelStyle === 'grouped' ? setGroupedAllActive : undefined}
                onManageChannels={() => openCanvasFeaturePage('channels')}
            />
            <div className="studio-bot-music-list" data-dropdown-list-scroll="true">
                <MinimalModelList
                    items={listItems}
                    isDark={isDark}
                    grouped={channelStyle === 'grouped'}
                    showChannelBadge={isGroupedAllView}
                    searchQuery={searchQuery}
                    isSelected={id => prefs.modelId === id}
                    onSelect={pick}
                    emptyText={emptyListText}
                    renderLogo={opt => <ModelBrandLogo modelId={opt.id} kind={opt.logoKind} isDark={isDark} config={data.configs.find(item => item.id === opt.id)} size={13} fallback={<Music2 size={13} />} />}
                />
            </div>
        </section>;
    }
    return <section className="conversation-generation-prefs" aria-label="音乐生成设置">
        <div className="harness-picker-head">音乐生成</div>
        <button type="button" className="studio-bot-music-model-btn" disabled={disabled} onClick={() => setPicking(true)}>
            <span className="studio-bot-music-model-icon" aria-hidden="true">
                {currentModel
                    ? <ModelBrandLogo modelId={currentModel.id} kind={currentModel.logoKind} isDark={isDark} config={currentConfig} size={14} fallback={<Music2 size={14} />} />
                    : <Music2 size={14} />}
            </span>
            <strong className="studio-bot-music-model-name">{displayName}</strong>
            <ChevronRight size={14} className="studio-bot-music-model-arrow" />
        </button>
        {prefs.modelId === GEMINI_WEB_MUSIC_MODEL ? geminiMusicControls.map(({ key, label, options }) => <div key={key} className="harness-image-setting"><span>{label}</span>
            <StudioBotSelect label={label} disabled={disabled} value={prefs[key] || options[0][0]} options={options.map(([choice]) => ({ value: choice, label: choice }))}
                onSelect={choice => onChange({ musicPrefs: { ...prefs, [key]: choice } })} /></div>)
            : prefs.modelId === 'auto' && <p className="studio-bot-music-hint">根据对话选择合适的画布音乐渠道与模型</p>}
    </section>;
}

export function StudioBotMediaSettings({ bot, disabled, onChange }: { bot: BotProfile; disabled: boolean; onChange: (patch: BotMediaPatch) => void }) {
    const scope = `bot-settings-${bot.id}`;
    const hasMusic = isTauriEnvironment() || musicModelsForBot().options.length > 0;
    return <div className="studio-bot-media-stack">
        <MediaCard kind="image" value={bot} scope={scope} inline disabled={disabled} onChange={onChange} onClose={() => {}} />
        <button type="button" className="studio-bot-text-button" disabled={disabled} onClick={() => onChange({ imageModelId: '' })}>{bot.imageModelId ? '恢复使用现有生图偏好' : '沿用现有生图偏好'}</button>
        {hasMusic && <MusicCard value={bot} disabled={disabled} onChange={onChange} />}
        <MediaCard kind="video" value={bot} scope={scope} inline disabled={disabled} onChange={onChange} onClose={() => {}} />
    </div>;
}

function rowValueLabel(kind: 'image' | 'video', value: BotMediaPatch, models: ApiConfig[]) {
    const prefs = mediaPrefs(kind, value, models);
    if (prefs.auto) return 'AI 自动';
    const model = models.find(item => item.id === prefs.modelId);
    return model?.provider || model?.modelName || '未选择';
}

export function StudioBotGenerationModels({ value, scope, disabled, onChange, variant = 'icons' }: {
    value: BotMediaPatch;
    scope: string;
    disabled: boolean;
    onChange: (patch: BotMediaPatch) => void;
    variant?: 'icons' | 'menu-rows';
}) {
    const { isDark } = useStudioContentTheme();
    const [open, setOpen] = useState<'image' | 'video' | 'music' | null>(null);
    const [models, setModels] = useState(() => ({ image: modelsFor('image'), video: modelsFor('video'), music: musicModelsForBot().options }));
    const imageAnchor = useRef<HTMLButtonElement>(null);
    const videoAnchor = useRef<HTMLButtonElement>(null);
    const musicAnchor = useRef<HTMLButtonElement>(null);
    useEffect(() => apiConfigManager.subscribe(() => setModels({ image: modelsFor('image'), video: modelsFor('video'), music: musicModelsForBot().options })), []);
    useEffect(() => { if (disabled) setOpen(null); }, [disabled]);
    useEffect(() => {
        if (!open) return;
        const dismiss = (event: PointerEvent) => {
            const target = event.target as Element | null;
            const anchor = open === 'music' ? musicAnchor.current : open === 'image' ? imageAnchor.current : videoAnchor.current;
            if (anchor?.contains(target) || target?.closest('[data-bot-media-prefs], [data-platform-group-picker-menu], .node-dropdown-menu')) return;
            setOpen(null);
        };
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(null); (open === 'music' ? musicAnchor : open === 'image' ? imageAnchor : videoAnchor).current?.focus(); } };
        document.addEventListener('pointerdown', dismiss, true);
        document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('pointerdown', dismiss, true); document.removeEventListener('keydown', escape); };
    }, [open]);
    const [flyoutPos, setFlyoutPos] = useState<{ left: number; bottom: number; maxHeight: number; flipped: boolean } | null>(null);
    const selectedMusic = value.musicPrefs?.modelId && value.musicPrefs.modelId !== 'auto'
        ? models.music.find(item => item.id === value.musicPrefs!.modelId)
        : undefined;
    const musicLabel = selectedMusic
        ? (selectedMusic.shortLabel || selectedMusic.label)
        : value.musicPrefs?.modelId === GEMINI_WEB_MUSIC_MODEL
            ? 'Gemini 音乐'
            : 'AI 自动';
    const showMusic = isTauriEnvironment() || models.music.length > 0;
    useLayoutEffect(() => {
        if (variant !== 'menu-rows' || !open) { setFlyoutPos(null); return; }
        const update = () => {
            const anchor = (open === 'music' ? musicAnchor : open === 'image' ? imageAnchor : videoAnchor).current;
            if (!anchor) return;
            const hostRect = anchor.closest('.studio-bot-mac-popover')?.getBoundingClientRect() || anchor.getBoundingClientRect();
            const width = open === 'music' ? 380 : 420;
            const gap = 8;
            const pad = 12;
            const fitsRight = hostRect.right + gap + width <= window.innerWidth - pad;
            const left = fitsRight ? hostRect.right + gap : Math.max(pad, hostRect.left - gap - width);
            const bottom = Math.max(pad, window.innerHeight - hostRect.bottom);
            setFlyoutPos({ left, bottom, maxHeight: Math.max(260, window.innerHeight - pad * 2), flipped: !fitsRight });
        };
        update();
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
    }, [variant, open]);
    if (variant === 'menu-rows') {
        const activeRow = open;
        return <div className="studio-bot-prefs-rows">
            {(['image', 'video'] as const).map(kind => {
                const anchor = kind === 'image' ? imageAnchor : videoAnchor;
                const Icon = kind === 'image' ? Image : Video;
                const title = kind === 'image' ? '图片生成' : '视频生成';
                const current = rowValueLabel(kind, value, models[kind]);
                return <button key={kind} ref={anchor} type="button" className={`studio-bot-prefs-row${open === kind ? ' is-open' : ''}`} disabled={disabled} aria-expanded={open === kind} aria-haspopup="dialog" aria-label={kind === 'image' ? '选择绘画模型' : '选择视频模型'} onClick={() => setOpen(cur => cur === kind ? null : kind)}>
                    <Icon size={14} strokeWidth={1.75} />
                    <span className="studio-bot-prefs-row-label">{title}</span>
                    <span className="studio-bot-prefs-row-value">{current}</span>
                    <ChevronRight size={12} className="studio-bot-prefs-row-arrow" />
                </button>;
            })}
            {showMusic && <button ref={musicAnchor} type="button" className={`studio-bot-prefs-row${open === 'music' ? ' is-open' : ''}`} aria-label="音乐生成设置" aria-expanded={open === 'music'} disabled={disabled} onClick={() => setOpen(open === 'music' ? null : 'music')}>
                <Music2 size={14} strokeWidth={1.75} />
                <span className="studio-bot-prefs-row-label">音乐生成</span>
                <span className="studio-bot-prefs-row-value">{musicLabel}</span>
                <ChevronRight size={12} className="studio-bot-prefs-row-arrow" />
            </button>}
            {activeRow && flyoutPos && typeof document !== 'undefined' && createPortal(
                <div data-bot-media-prefs className={`studio-bot-mac-flyout${isDark ? ' is-dark' : ''}${flyoutPos.flipped ? ' is-flipped' : ''}`}
                    style={{ left: flyoutPos.left, bottom: flyoutPos.bottom, width: activeRow === 'music' ? 356 : 'max-content', maxWidth: 'min(440px, calc(100vw - 24px))', maxHeight: flyoutPos.maxHeight, zIndex: 10250 }}>
                    {activeRow === 'music'
                        ? <div className={`harness-picker harness-image-picker ${isDark ? 'is-dark' : ''} is-mac-flyout-card`}><MusicCard value={value} disabled={disabled} onChange={onChange} /></div>
                        : <MediaCard kind={activeRow} value={value} scope={scope} flyout disabled={disabled} onChange={onChange} onClose={() => setOpen(null)} />}
                </div>,
                document.body,
            )}
        </div>;
    }
    return <>{(['image', 'video'] as const).map(kind => {
        const anchor = kind === 'image' ? imageAnchor : videoAnchor;
        return <span className="studio-bot-model-label" key={kind}>
            <button ref={anchor} type="button" className="studio-bot-media-trigger" title={buttonLabel(kind, value, models[kind])} disabled={disabled} aria-expanded={open === kind} aria-haspopup="dialog" aria-label={kind === 'image' ? '选择绘画模型' : '选择视频模型'} onClick={() => setOpen(current => current === kind ? null : kind)}>
                {kind === 'image' ? <Image size={15} strokeWidth={1.75} /> : <Video size={15} strokeWidth={1.75} />}
            </button>
            <FloatingPortalMenu open={open === kind} anchorRef={anchor} isDark={isDark} placement="above" gap={10} unstyled zIndex={10250} minWidth={320} dataPortalAttr="data-bot-media-prefs">
                <div className={`studio-bot-mac-flyout-inline${isDark ? ' is-dark' : ''}`}>
                    <MediaCard kind={kind} value={value} scope={scope} flyout disabled={disabled} onChange={onChange} onClose={() => setOpen(null)} />
                </div>
            </FloatingPortalMenu>
        </span>;
    })}{showMusic && <span className="studio-bot-model-label">
        <button ref={musicAnchor} type="button" className="studio-bot-media-trigger" aria-label="音乐生成设置" title={`音乐 · ${musicLabel}`} aria-expanded={open === 'music'} disabled={disabled} onClick={() => setOpen(open === 'music' ? null : 'music')}><Music2 size={15} strokeWidth={1.75} /></button>
        <FloatingPortalMenu open={open === 'music'} anchorRef={musicAnchor} isDark={isDark} placement="above" gap={10} unstyled zIndex={10250} minWidth={356} dataPortalAttr="data-bot-media-prefs">
            <div className={`studio-bot-mac-flyout-inline${isDark ? ' is-dark' : ''}`} style={{ width: 356 }}>
                <div className={`harness-picker harness-image-picker ${isDark ? 'is-dark' : ''} is-mac-flyout-card`}><MusicCard value={value} disabled={disabled} onChange={onChange} /></div>
            </div>
        </FloatingPortalMenu>
    </span>}</>;
}
