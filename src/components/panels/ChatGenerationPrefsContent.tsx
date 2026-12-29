import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronRight, Image as ImageIcon, Search, Sparkles, Video, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config/api.manager';
import { isFlowWebModel } from '../../config/flowWebModels';
import { GEMINI_WEB_EFFORTS, geminiMediaMode, geminiVideoMode, geminiVideoSettings, geminiImageSettings } from '../../config/geminiWebModels';
import { GeminiWebModelList } from '../UI/GeminiWebModelList';
import { ModelBrandLogo } from '../UI/ModelBrandLogo';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { GenModelChannelBar, GenModelChannelRail, GenModelChannelSubBar } from '../nodes/genImageVideo/GenModelChannelBar';
import { useModelChannelStyle } from '../../utils/modelChannelStyle';
import { formatGenModelChannelLabel, useGenModelChannelFilter } from '../nodes/genImageVideo/useGenModelChannelFilter';
import { IMAGE_NODE_CHANNEL_TABS, resolveGenModelChannel } from '../../utils/genModelChannel';
import { collectNonEmptyChannelValues } from '../../utils/modelChannelVisibility';
import { DROPDOWN_OPTION_SELECTED_ATTR, scrollDropdownMenuToSelected } from '../../utils/dropdownScrollToSelected';
import {
    PLATFORM_GROUP_AUTO,
    PLATFORM_GROUP_MODEL_KEY,
    formatPlatformGroupDisplayLabel,
    isPlatformGroupModelKey,
} from '../../utils/platformGroupTokens';
import { getSavedApiKeyById, listUserCustomSavedApiKeys, savedApiKeyIdFromPlatformGroup } from '../../utils/savedApiKeys';
import {
    conversationMediaModels,
    getChatAgentRatioOptions,
    getChatAgentResolutionOptions,
    getChatAgentQualityControls,
    getChatAgentVideoOptions,
    getRememberedChatAgentModelPlatformGroup,
    mergeChatAgentGenPrefs,
    rememberChatAgentModelPlatformGroup,
    resolveChatAgentImagePolicyControls,
    type ChatAgentGenPrefs,
} from '../../utils/chatAgentGenPrefs';
import './conversationPickers.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

const CORE_RATIO_ORDER = ['智能', 'Auto', 'auto', '1:1', '16:9', '9:16', '4:3', '3:4'];
const MAX_COLLAPSED_RATIOS = 6;

function sizeValueLabel(value: string) {
    return value === '智能' ? '由 AI 决定' : value.toLowerCase() === 'auto' ? '自适应' : value;
}

function compactAutoLabel(value: string) {
    if (value === '智能') return 'AI';
    if (value.toLowerCase() === 'auto') return '自适应';
    return value;
}

function ratioFrameSize(ratio: string): { width: number; height: number } | null {
    const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(ratio.trim());
    if (!match) return null;
    const w = Number(match[1]);
    const h = Number(match[2]);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    const maxDim = 11;
    if (w >= h) return { width: maxDim, height: Math.max(5, Math.round((maxDim * h) / w)) };
    return { width: Math.max(5, Math.round((maxDim * w) / h)), height: maxDim };
}

function durationValueToSeconds(value: string | undefined): number | null {
    const raw = String(value ?? '').trim();
    if (!raw || raw === '智能' || raw === '自适应' || raw === '-1' || /^auto$/i.test(raw)) return null;
    const match = /^(\d+)s?$/i.exec(raw);
    if (!match) return null;
    const n = parseInt(match[1], 10);
    return Number.isFinite(n) ? n : null;
}

function contiguousDurationRange(options: string[]): { min: number; max: number; suffix: string } | null {
    const entries = options
        .map((value) => ({ value, sec: durationValueToSeconds(value) }))
        .filter((item): item is { value: string; sec: number } => item.sec !== null);
    const uniqueSecs = [...new Set(entries.map((item) => item.sec))].sort((a, b) => a - b);
    if (uniqueSecs.length < 4) return null;
    const min = uniqueSecs[0];
    const max = uniqueSecs[uniqueSecs.length - 1];
    if (max - min + 1 !== uniqueSecs.length) return null;
    const sample = entries[0]?.value || '';
    const suffix = /s$/i.test(sample) ? sample.slice(-1) : 's';
    return { min, max, suffix };
}

function HarnessDurationControl({
    options,
    selected,
    onSelect,
}: {
    options: string[];
    selected: string;
    onSelect: (value: string) => void;
}) {
    useUiLanguage();
    const dialRef = useRef<HTMLDivElement>(null);
    const range = useMemo(() => contiguousDurationRange(options), [options]);
    const currentSec = durationValueToSeconds(selected);
    const [customText, setCustomText] = useState(() => (currentSec === null ? '' : String(currentSec)));

    useEffect(() => {
        setCustomText(currentSec === null ? '' : String(currentSec));
    }, [currentSec]);

    useEffect(() => {
        const row = dialRef.current;
        if (!row) return;
        const syncFade = () => {
            row.style.setProperty('--duration-fade-left', row.scrollLeft > 1 ? '20px' : '0px');
            row.style.setProperty('--duration-fade-right', row.scrollWidth - row.clientWidth - row.scrollLeft > 1 ? '20px' : '0px');
        };
        const onWheel = (event: WheelEvent) => {
            if (row.scrollWidth <= row.clientWidth) return;
            const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
            if (delta === 0) return;
            event.preventDefault();
            event.stopPropagation();
            row.scrollLeft += delta;
        };
        syncFade();
        const resizeObserver = new ResizeObserver(syncFade);
        resizeObserver.observe(row);
        row.addEventListener('scroll', syncFade, { passive: true });
        row.addEventListener('wheel', onWheel, { passive: false });
        return () => {
            resizeObserver.disconnect();
            row.removeEventListener('scroll', syncFade);
            row.removeEventListener('wheel', onWheel);
        };
    }, [options]);

    useEffect(() => {
        const row = dialRef.current;
        if (!row) return;
        const active = row.querySelector<HTMLElement>('[aria-pressed="true"]');
        if (!active) return;
        const left = active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2;
        if (typeof row.scrollTo === 'function') row.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
        else row.scrollLeft = Math.max(0, left);
    }, [selected, options]);

    const resolveOptionForSecond = (sec: number) => {
        if (!range) return null;
        const clamped = Math.min(range.max, Math.max(range.min, Math.round(sec)));
        return options.find((opt) => durationValueToSeconds(opt) === clamped) ?? `${clamped}${range.suffix}`;
    };

    const commitCustomText = () => {
        if (!range) return;
        const parsed = parseInt(customText.trim(), 10);
        if (Number.isFinite(parsed)) {
            const target = resolveOptionForSecond(parsed);
            if (target) {
                onSelect(target);
                setCustomText(String(durationValueToSeconds(target) ?? ''));
                return;
            }
        }
        setCustomText(currentSec === null ? '' : String(currentSec));
    };

    const sliderValue = range ? (currentSec ?? range.min) : 0;
    const sliderPercent = range && range.max > range.min
        ? ((sliderValue - range.min) / (range.max - range.min)) * 100
        : 0;

    return (
        <div className="harness-duration-control">
            <div className="harness-duration-row">
                <div
                    ref={dialRef}
                    className="harness-duration-dial"
                    role="group"
                    aria-label={tUi("选择时长")}
                >
                    {options.map((value) => {
                        const active = selected === value;
                        const fullTitle = value === '智能' ? tUi('由 AI 决定') : tUi(sizeValueLabel(value));
                        return (
                            <button
                                key={value}
                                type="button"
                                className="harness-duration-opt"
                                aria-pressed={active}
                                title={fullTitle}
                                onClick={() => onSelect(value)}
                            >
                                <span>{tUi(compactAutoLabel(value))}</span>
                            </button>
                        );
                    })}
                </div>
                {range ? (
                    <div
                        className="harness-duration-custom"
                        title={tUi("输入 {0}–{1} 秒", range.min, range.max)}
                    >
                        <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={2}
                            aria-label={tUi("自定义时长 {0} 到 {1} 秒", range.min, range.max)}
                            value={customText}
                            placeholder={String(range.min)}
                            onChange={(event) => {
                                const digits = event.target.value.replace(/\D/g, '').slice(0, 2);
                                setCustomText(digits);
                                const n = parseInt(digits, 10);
                                if (Number.isFinite(n) && n >= range.min && n <= range.max) {
                                    const target = resolveOptionForSecond(n);
                                    if (target) onSelect(target);
                                }
                            }}
                            onBlur={commitCustomText}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                    event.preventDefault();
                                    commitCustomText();
                                    event.currentTarget.blur();
                                }
                            }}
                        />
                        <span>s</span>
                    </div>
                ) : null}
            </div>
            {range ? (
                <div className={`harness-duration-slider-wrap${currentSec === null ? ' is-auto' : ''}`}>
                    <span className="harness-duration-tick">{range.min}s</span>
                    <input
                        type="range"
                        className="harness-duration-slider"
                        min={range.min}
                        max={range.max}
                        step={1}
                        value={sliderValue}
                        aria-label={tUi("拖动调整视频时长")}
                        style={{ '--slider-progress': `${currentSec === null ? 0 : sliderPercent}%` } as CSSProperties}
                        onChange={(event) => {
                            const target = resolveOptionForSecond(Number(event.target.value));
                            if (target) onSelect(target);
                        }}
                    />
                    <span className="harness-duration-tick">{range.max}s</span>
                </div>
            ) : null}
        </div>
    );
}

function splitPrimaryRatios(options: string[], selected: string): { primary: string[]; hasMore: boolean } {
    if (options.length <= MAX_COLLAPSED_RATIOS) return { primary: options, hasMore: false };
    const preferred = options.filter((opt) => CORE_RATIO_ORDER.includes(opt));
    const rest = options.filter((opt) => !CORE_RATIO_ORDER.includes(opt));
    const ordered = [...preferred, ...rest];
    const primary = ordered.slice(0, MAX_COLLAPSED_RATIOS);
    if (selected && options.includes(selected) && !primary.includes(selected)) {
        primary[primary.length - 1] = selected;
    }
    return { primary, hasMore: options.length > primary.length };
}

function rememberedKeyBadgeLabel(group: string | undefined): string {
    if (!group || group === PLATFORM_GROUP_AUTO) return '';
    if (isPlatformGroupModelKey(group)) return tUi('模型 Key');
    const savedId = savedApiKeyIdFromPlatformGroup(group);
    if (savedId) return getSavedApiKeyById(savedId)?.label || tUi('自定义 Key');
    return formatPlatformGroupDisplayLabel(group);
}

function defaultPlatformGroupForModel(modelId: string): string {
    const remembered = getRememberedChatAgentModelPlatformGroup(modelId);
    if (remembered) return remembered;
    const config = apiConfigManager.getConfigById(modelId);
    const boundCustomKey = Boolean(config?.savedApiKeyId)
        && listUserCustomSavedApiKeys().some((key) => key.id === config?.savedApiKeyId);
    if (String(config?.key || '').trim() && !boundCustomKey) return PLATFORM_GROUP_MODEL_KEY;
    return PLATFORM_GROUP_AUTO;
}

export function ChatGenerationPrefsContent({ prefs, onChange, imageConfigs, videoConfigs, isDark, onClose, showRunMode = true, persistModelSettings = false, allowAutoSelection = true, allowAutoRatio = allowAutoSelection, editImage = false, lockMedia = false, showSize = true, showQuality, showClose = true, keyInline = false, nodeId = 'chat-generation-prefs', children, afterModel }: {
    prefs: ChatAgentGenPrefs;
    onChange: (next: ChatAgentGenPrefs) => void;
    imageConfigs: ApiConfig[];
    editImage?: boolean;
    videoConfigs?: ApiConfig[];
    isDark: boolean;
    onClose: () => void;
    showRunMode?: boolean;
    persistModelSettings?: boolean;
    allowAutoSelection?: boolean;
    allowAutoRatio?: boolean;
    lockMedia?: boolean;
    showSize?: boolean;
    showQuality?: boolean;
    showClose?: boolean;
    keyInline?: boolean;
    nodeId?: string;
    children?: ReactNode;
    afterModel?: ReactNode;
}) {
    useUiLanguage();
    const isSplitChannelStyle = useModelChannelStyle() === 'split';
    const [showModels, setShowModels] = useState(false);
    const [modelSearch, setModelSearch] = useState('');
    const [showAllRatios, setShowAllRatios] = useState(false);
    const contentRef = useRef<HTMLElement>(null);
    const isVideo = Boolean(videoConfigs) && prefs.mediaType === 'video';
    const images = useMemo(() => editImage ? imageConfigs : conversationMediaModels(imageConfigs, 'image'), [imageConfigs, editImage]);
    const videos = useMemo(() => conversationMediaModels(videoConfigs || [], 'video'), [videoConfigs]);
    const configs = isVideo ? videos : images;
    const showGeminiChannel = configs.some(config => geminiMediaMode(config.id));
    const model = configs.find((config) => config.id === prefs.modelId) ?? configs[0];
    const { visibleModels, selectedChannel, onSelectChannel, activeGatewayHidden } = useGenModelChannelFilter(
        configs,
        showGeminiChannel ? { channels: IMAGE_NODE_CHANNEL_TABS } : undefined,
    );
    const nonEmptyChannelValues = useMemo(
        () => collectNonEmptyChannelValues(configs, resolveGenModelChannel),
        [configs],
    );
    const filteredModels = useMemo(() => {
        const query = modelSearch.trim().toLowerCase();
        if (!query) return visibleModels;
        return visibleModels.filter((config) => {
            const haystack = `${formatGenModelChannelLabel(config) || ''} ${config.provider || ''} ${config.modelName || ''} ${config.id || ''}`.toLowerCase();
            return haystack.includes(query);
        });
    }, [visibleModels, modelSearch]);
    const geminiMode = !prefs.auto && geminiMediaMode(model?.id);
    const showKeyGroup = !geminiMode && (prefs.auto || !isFlowWebModel(model?.id));
    const webVideo = !!geminiVideoMode(model?.id);
    const gemini = geminiMode && webVideo ? geminiVideoSettings({ ...prefs }) : geminiMode ? geminiImageSettings({ ...prefs }) : undefined;
    const ratios = getChatAgentRatioOptions(model?.id, prefs.geminiImageFormat).filter(ratio => allowAutoRatio || ratio !== '智能');
    if (editImage && !ratios.some(ratio => ratio.toLowerCase() === 'auto')) ratios.unshift('Auto');
    const video = isVideo ? getChatAgentVideoOptions(model?.id, prefs) : undefined;
    const resolutions = video?.resolutions || getChatAgentResolutionOptions(model?.id);
    const primarySizeField = {
        key: isVideo && !webVideo ? 'duration' as const : 'ratio' as const,
        label: isVideo && !webVideo ? '时长' : '比例',
        options: isVideo && !webVideo ? video!.durations : ratios,
        selected: isVideo && !webVideo ? prefs.duration || '智能' : prefs.ratio || ratios[0],
        visible: webVideo || (video?.showDuration ?? true),
    };
    const resolutionField = {
        key: 'resolution' as const,
        label: '清晰度',
        options: resolutions,
        selected: resolutions.includes(prefs.resolution || '') ? prefs.resolution! : resolutions[0],
        visible: (video?.showResolution ?? true) && resolutions.length > 0,
    };
    const quality = getChatAgentQualityControls(model?.id);
    const qualityTotalCount = (quality.options?.length || 0) + (allowAutoSelection ? 1 : 0);
    const qualityStacked = qualityTotalCount > 4 || ((allowAutoSelection ? 'AI' : '') + (quality.options?.map(o => o.label).join('') || '')).length > 15;
    const selectedQuality = quality.options?.find(option => option.value === prefs.quality);
    const activeQualityValue = selectedQuality?.value || (!allowAutoSelection ? quality.selected : '智能');
    const imageControls = resolveChatAgentImagePolicyControls(model?.id);
    const backgroundControl = imageControls.background;
    const backgroundTotalCount = (backgroundControl?.options.length || 0) + (allowAutoSelection ? 1 : 0);
    const backgroundStacked = backgroundTotalCount > 4 || ((allowAutoSelection ? 'AI' : '') + (backgroundControl?.options.map(o => o.label).join('') || '')).length > 15;
    const selectedBackground = backgroundControl?.options.find(option => option.value === prefs.background);
    const activeBackgroundValue = selectedBackground?.value || (!allowAutoSelection ? backgroundControl?.selected : '智能');
    const moderationStacked = (imageControls.moderation?.options.length || 0) > 4 || (imageControls.moderation?.options.map(o => o.label).join('') || '').length > 15;
    const activeModerationValue = prefs.moderation || imageControls.moderation?.selected;

    const update = (patch: Partial<ChatAgentGenPrefs>) => {
        const next = mergeChatAgentGenPrefs(prefs, { ...patch, ...(isVideo && (patch.resolution || patch.duration) ? { sizeLocked: true } : {}) });
        if (!allowAutoSelection && next.ratio === '智能') next.ratio = editImage ? 'Auto' : getChatAgentRatioOptions(next.modelId, next.geminiImageFormat).find(ratio => ratio !== '智能') || '1:1';
        if (!allowAutoSelection && (!next.quality || next.quality === '智能')) next.quality = getChatAgentQualityControls(next.modelId).selected;
        if (!allowAutoSelection) {
            const background = resolveChatAgentImagePolicyControls(next.modelId).background;
            if (background && (!next.background || next.background === '智能')) next.background = background.selected;
        }
        onChange(next);
    };
    const selectModel = (id: string) => {
        update({ auto: false, modelId: id, platformGroup: defaultPlatformGroupForModel(id) });
        setShowModels(false);
        setModelSearch('');
        setShowAllRatios(false);
    };
    const handlePlatformGroupChange = (platformGroup: string) => {
        if (!prefs.auto && model?.id) rememberChatAgentModelPlatformGroup(model.id, platformGroup);
        update({ platformGroup });
    };
    const qualityVisible = showQuality ?? showSize;
    const modelKind = isVideo ? '视频' : '生图';
    const title = showModels ? `${modelKind}模型` : lockMedia ? (isVideo ? '视频生成' : '图片生成') : videoConfigs ? '生成偏好' : '图片生成';

    useEffect(() => {
        if (!showModels) return;
        const escape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            setShowModels(false);
            setModelSearch('');
        };
        document.addEventListener('keydown', escape, true);
        return () => document.removeEventListener('keydown', escape, true);
    }, [showModels]);

    useLayoutEffect(() => {
        if (!showModels) return;
        const frame = requestAnimationFrame(() => scrollDropdownMenuToSelected(contentRef.current));
        return () => cancelAnimationFrame(frame);
    }, [showModels, selectedChannel, prefs.modelId, prefs.auto]);

    const ratioSplit = primarySizeField.key === 'ratio'
        ? splitPrimaryRatios(primarySizeField.options, primarySizeField.selected)
        : { primary: primarySizeField.options, hasMore: false };
    const shownPrimaryOptions = showAllRatios ? primarySizeField.options : ratioSplit.primary;

    const renderModelOption = (config: ApiConfig) => {
        const selected = !prefs.auto && model?.id === config.id;
        const keyBadge = rememberedKeyBadgeLabel(getRememberedChatAgentModelPlatformGroup(config.id));
        return (
            <button
                key={config.id}
                type="button"
                className="harness-picker-option"
                aria-pressed={selected}
                {...(selected ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' } : {})}
                onClick={() => selectModel(config.id)}
            >
                <ModelBrandLogo modelId={config.id} kind={isVideo ? 'video' : 'image'} config={config} isDark={isDark} size={14} />
                <span>{formatGenModelChannelLabel(config) || config.modelName || config.id}</span>
                {keyBadge ? <em className="harness-model-key-hint">{keyBadge}</em> : null}
                {selected && <Check size={14} />}
            </button>
        );
    };

    const renderModelListBody = () => (
        <>
            {allowAutoSelection && !modelSearch.trim() && (
                <button type="button" className="harness-picker-option" aria-pressed={prefs.auto} onClick={() => { update({ auto: true }); setShowModels(false); setModelSearch(''); }}>
                    <Sparkles size={14} /><span>{tUi("自动选择")}</span>{prefs.auto && <Check size={14} />}
                </button>
            )}
            {selectedChannel === 'gemini-web' && showGeminiChannel && !editImage && !modelSearch.trim()
                ? <GeminiWebModelList image={!isVideo} video={isVideo} value={prefs.auto ? '' : prefs.modelId || ''} isDark={isDark} onSelect={selectModel} />
                : filteredModels.map(renderModelOption)}
            {selectedChannel !== 'gemini-web' && filteredModels.length === 0 && (
                <p className="harness-picker-empty">{tUi(modelSearch.trim() ? "没有匹配的模型" : activeGatewayHidden ? "当前网关已隐藏，请先切换至其他可见网关" : "当前渠道暂无可用模型")}</p>
            )}
        </>
    );

    const keyPickerNode = showKeyGroup ? (
        <PlatformGroupPicker
            inline
            preserveSelectionOnModelChange
            nodeId={nodeId}
            platformGroup={prefs.platformGroup || ''}
            modelId={model?.id}
            modelConfigId={model?.id}
            modelName={model?.modelName}
            uiResolution={prefs.resolution}
            isDark={isDark}
            onGroupChange={handlePlatformGroupChange}
            persistModelSettings={persistModelSettings}
            compact
            plainTextButtonLabel
            buttonVariant="bare"
            menuPlacement="auto"
        />
    ) : null;

    return <section ref={contentRef} role="dialog" aria-label={tUi(title)} className={`conversation-generation-prefs ${showModels ? 'is-models' : ''}`}>
        <div className="harness-picker-head">
            {showModels && <button type="button" className="harness-picker-icon" aria-label={tUi("返回生成设置")} onClick={() => { setShowModels(false); setModelSearch(''); }}><ArrowLeft size={15} /></button>}
            <span>{tUi(title)}</span>
            {!showModels && !keyInline && showRunMode && (
                <div className="harness-seg-bar harness-seg-bar--compact" role="group" aria-label={tUi("运行方式")}>
                    <button type="button" aria-pressed={prefs.askMode !== 'auto'} onClick={() => update({ askMode: 'inquire' })}>{tUi("生成前问询")}</button>
                    <button type="button" aria-pressed={prefs.askMode === 'auto'} onClick={() => update({ askMode: 'auto' })}>{tUi("自动")}</button>
                </div>
            )}
            {showClose && <button type="button" className="harness-picker-icon" aria-label={tUi("关闭生成设置")} onClick={onClose}><X size={14} /></button>}
        </div>

        {showModels ? (isSplitChannelStyle ? <div className="conversation-generation-split">
            <GenModelChannelRail isDark={isDark} selected={selectedChannel} channels={showGeminiChannel ? IMAGE_NODE_CHANNEL_TABS : undefined} nonEmptyChannelValues={nonEmptyChannelValues} onSelect={onSelectChannel} />
            <div className="model-channel-main">
                <GenModelChannelSubBar isDark={isDark} selected={selectedChannel} />
                <div className="harness-picker-search harness-model-inline-search">
                    <Search size={12} aria-hidden="true" />
                    <input
                        type="text"
                        value={modelSearch}
                        onChange={(event) => setModelSearch(event.target.value)}
                        placeholder={tUi("搜索模型…")}
                        aria-label={tUi("搜索模型")}
                    />
                    {modelSearch && <button type="button" className="harness-picker-icon" aria-label={tUi("清除搜索")} onClick={() => setModelSearch('')}><X size={11} /></button>}
                </div>
                <div key={selectedChannel} className="harness-picker-list model-channel-results" data-dropdown-list-scroll="true" data-scrollable="true">
                    {renderModelListBody()}
                </div>
            </div>
        </div> : <>
            <div className="harness-picker-search harness-model-inline-search">
                <Search size={12} aria-hidden="true" />
                <input
                    type="text"
                    value={modelSearch}
                    onChange={(event) => setModelSearch(event.target.value)}
                    placeholder={tUi("搜索模型…")}
                    aria-label={tUi("搜索模型")}
                />
                {modelSearch && <button type="button" className="harness-picker-icon" aria-label={tUi("清除搜索")} onClick={() => setModelSearch('')}><X size={11} /></button>}
            </div>
            <div className="conversation-generation-channels">
                <GenModelChannelBar isDark={isDark} selected={selectedChannel} channels={showGeminiChannel ? IMAGE_NODE_CHANNEL_TABS : undefined} nonEmptyChannelValues={nonEmptyChannelValues} onSelect={onSelectChannel} />
            </div>
            <div className="harness-picker-list" data-dropdown-list-scroll="true" data-scrollable="true">
                {renderModelListBody()}
            </div>
        </>) : <div className="harness-prefs-body">
            {!lockMedia && videoConfigs && (videos.length > 0 || isVideo) && <div className="conversation-generation-media harness-seg-bar" aria-label={tUi("生成类型")}>
                <button type="button" aria-pressed={!isVideo} onClick={() => { update({ mediaType: 'image', modelId: images[0]?.id }); setShowAllRatios(false); }}><ImageIcon size={13} />{tUi("图片")}</button>
                <button type="button" aria-pressed={isVideo} onClick={() => { update({ mediaType: 'video', modelId: videos[0]?.id }); setShowAllRatios(false); }}><Video size={13} />{tUi("视频")}</button>
            </div>}
            {children}

            {/* Unified Engine Card: Model Selector + Inline Direct Key Group Picker */}
            <div className="harness-engine-card">
                <button
                    type="button"
                    className="harness-engine-model"
                    aria-label={tUi("选择{0}模型", modelKind)}
                    onClick={() => {
                        if (!prefs.auto && model) onSelectChannel(resolveGenModelChannel(model));
                        setShowModels(true);
                    }}
                >
                    <span className="harness-engine-model__icon" aria-hidden="true">
                        {prefs.auto
                            ? <Sparkles size={13} />
                            : model ? <ModelBrandLogo modelId={model.id} kind={isVideo ? 'video' : 'image'} config={model} isDark={isDark} size={14} /> : null}
                    </span>
                    <strong className="harness-engine-model__name">
                        {prefs.auto ? tUi("自动选择") : model?.provider || model?.modelName || model?.id || tUi("选择模型")}
                    </strong>
                    <ChevronRight size={13} className="harness-engine-model__chevron" />
                </button>
                {keyPickerNode}
            </div>

            {afterModel}

            {prefs.auto && !afterModel ? (
                <p className="harness-picker-hint">{tUi(isVideo ? "根据对话选择合适的模型、时长与清晰度" : "根据对话选择合适的模型、尺寸与质量")}</p>
            ) : !afterModel && showSize && (
                <>
                    {primarySizeField.visible && primarySizeField.options.length > 0 && (
                        <div className="harness-param-block">
                            <div className="harness-param-block__head">
                                <span className="harness-param-label">{tUi(primarySizeField.label)}</span>
                                {primarySizeField.key === 'duration' ? (
                                    <span className="harness-duration-readout">
                                        {tUi(sizeValueLabel(primarySizeField.selected))}
                                    </span>
                                ) : ratioSplit.hasMore ? (
                                    <button
                                        type="button"
                                        className="harness-param-more-btn"
                                        aria-expanded={showAllRatios}
                                        onClick={() => setShowAllRatios((open) => !open)}
                                    >
                                        <span>{tUi(showAllRatios ? "收起" : "更多比例")}</span>
                                        <ChevronDown size={11} />
                                    </button>
                                ) : null}
                            </div>
                            {primarySizeField.key === 'duration' ? (
                                <HarnessDurationControl
                                    options={primarySizeField.options}
                                    selected={primarySizeField.selected}
                                    onSelect={(value) => update({ duration: value })}
                                />
                            ) : (
                                <div className="harness-param-pills" role="group" aria-label={tUi("选择{0}", primarySizeField.label)}>
                                    {shownPrimaryOptions.map((value) => {
                                        const active = primarySizeField.selected === value;
                                        const frame = ratioFrameSize(value);
                                        const fullTitle = value === '智能'
                                            ? tUi('由模型决定')
                                            : tUi(sizeValueLabel(value));
                                        return (
                                            <button
                                                key={value}
                                                type="button"
                                                className="harness-pill-opt"
                                                aria-pressed={active}
                                                title={fullTitle}
                                                onClick={() => update({ ratio: value })}
                                            >
                                                {frame ? <span className="harness-ratio-frame" style={{ width: `${frame.width}px`, height: `${frame.height}px` }} aria-hidden="true" /> : null}
                                                <span>{tUi(compactAutoLabel(value))}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {resolutionField.visible && (
                        <div className={`harness-param-row${resolutionField.options.length > 5 || resolutionField.options.join('').length > 18 ? ' is-stacked' : ''}`}>
                            <span className="harness-param-label">{tUi(resolutionField.label)}</span>
                            <div className="harness-seg-bar" role="group" aria-label={tUi("选择清晰度")}>
                                {resolutionField.options.map((value) => {
                                    const active = resolutionField.selected === value;
                                    return (
                                        <button
                                            key={value}
                                            type="button"
                                            aria-pressed={active}
                                            title={tUi(sizeValueLabel(value))}
                                            onClick={() => update({ resolution: value })}
                                        >
                                            {tUi(compactAutoLabel(value))}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </>
            )}

            {gemini && <>
                {!webVideo && <div className="harness-param-row">
                    <span className="harness-param-label">{tUi('格式')}</span>
                    <div className="harness-seg-bar" role="group" aria-label={tUi('格式')}>
                        {['image', 'gif'].map(value => (
                            <button key={value} type="button" aria-pressed={gemini.format === value} onClick={() => update({ geminiImageFormat: value })}>
                                {value === 'gif' ? 'GIF' : tUi('图片')}
                            </button>
                        ))}
                    </div>
                </div>}
                {geminiMode !== 'auto' && <div className="harness-param-row">
                    <span className="harness-param-label">{tUi('思考等级')}</span>
                    <div className="harness-seg-bar" role="group" aria-label={tUi('思考等级')}>
                        {GEMINI_WEB_EFFORTS.map(({ value, label }) => (
                            <button key={value} type="button" aria-pressed={gemini.effort === value} onClick={() => update({ reasoningEffort: value })}>
                                {tUi(label)}
                            </button>
                        ))}
                    </div>
                </div>}
            </>}

            {!prefs.auto && !isVideo && qualityVisible && !!quality.options?.length && (
                <div className={`harness-param-row${qualityStacked ? ' is-stacked' : ''}`}>
                    <span className="harness-param-label">{tUi("质量")}</span>
                    <div className="harness-seg-bar" role="group" aria-label={tUi("选择生成质量")}>
                        {allowAutoSelection && (
                            <button
                                type="button"
                                aria-pressed={activeQualityValue === '智能'}
                                title={tUi("由 AI 决定")}
                                onClick={() => update({ quality: '智能' })}
                            >
                                {tUi("AI")}
                            </button>
                        )}
                        {quality.options.map((option) => (
                            <button
                                key={option.value}
                                type="button"
                                aria-pressed={activeQualityValue === option.value}
                                onClick={() => update({ quality: option.value })}
                            >
                                {tUi(option.label)}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {!prefs.auto && !isVideo && showSize && backgroundControl && (
                <div className={`harness-param-row${backgroundStacked ? ' is-stacked' : ''}`}>
                    <span className="harness-param-label">{tUi("背景")}</span>
                    <div className="harness-seg-bar" role="group" aria-label={tUi("选择背景")}>
                        {allowAutoSelection && (
                            <button
                                type="button"
                                aria-pressed={activeBackgroundValue === '智能'}
                                title={tUi("由 AI 决定")}
                                onClick={() => update({ background: '智能' })}
                            >
                                {tUi("AI")}
                            </button>
                        )}
                        {backgroundControl.options.map((option) => (
                            <button
                                key={option.value}
                                type="button"
                                aria-pressed={activeBackgroundValue === option.value}
                                onClick={() => update({ background: option.value })}
                            >
                                {tUi(option.label)}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {!prefs.auto && !isVideo && showSize && imageControls.moderation && (
                <div className={`harness-param-row${moderationStacked ? ' is-stacked' : ''}`}>
                    <span className="harness-param-label">{tUi("审核")}</span>
                    <div className="harness-seg-bar" role="group" aria-label={tUi("选择审核")}>
                        {imageControls.moderation.options.map((option) => (
                            <button
                                key={option.value}
                                type="button"
                                aria-pressed={activeModerationValue === option.value}
                                onClick={() => update({ moderation: option.value })}
                            >
                                {tUi(option.label)}
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>}
    </section>;
}
