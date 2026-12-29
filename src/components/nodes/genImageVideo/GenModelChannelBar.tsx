import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { apiConfigManager, API_ENDPOINTS } from '../../../config';
import { sharedEndpointId } from '../../../config/endpointConnections';
import { CustomProviderSwitcher, useHasCustomModels } from '../../../features/apiAccess/customModelSelection';
import type { ModelChannelId, ModelChannelTab } from '../../../utils/genModelChannel';
import { GEN_MODEL_CHANNEL_TABS } from '../../../utils/genModelChannel';
import { isTauriEnvironment } from '../../../utils/tauriProxy';
import {
    getOpenRouterSendPlatform,
    OPENROUTER_SEND_PLATFORM_OPTIONS,
    parseOpenRouterSendPlatform,
    setOpenRouterSendPlatform,
    subscribeOpenRouterSendPlatform,
} from '../../../utils/openRouterSoon';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { ModelMenuSwitcher } from '../../UI/ModelMenuSwitcher';
import { getRunwareSendPlatform, RUNWARE_SEND_PLATFORM_OPTIONS, setRunwareSendPlatform, subscribeRunwareSendPlatform } from '../../../utils/runwareSoon';
import { useModelMenuHeightTransition } from '../../UI/useModelMenuHeightTransition';
import { getRunningHubSite, RUNNINGHUB_SITE_OPTIONS, setRunningHubSite, subscribeRunningHubSite } from '../../../utils/runningHubApi';
import { useModelChannelStyle, type ModelChannelStyle } from '../../../utils/modelChannelStyle';
import {
    filterVisibleChannelOptions,
    useConfiguredChannelMap,
    useModelChannelVisibility,
} from '../../../utils/modelChannelVisibility';
import { openCanvasFeaturePage } from '../../canvasFeatures/canvasFeatureTools';
import { bindVerticalEdgeFade } from '../../../utils/scrollEdgeFade';

type Props<T extends string = ModelChannelId> = {
    isDark: boolean;
    selected: T;
    onSelect: (channel: T) => void;
    channels?: readonly ModelChannelTab<T>[];
    showCustomProviders?: boolean;
    menuZIndex?: number;
    trackAnchorAnimation?: boolean;
    menuClassName?: string;
    className?: string;
    /** 当前节点类型下有可用模型的渠道 value 集合，用于「隐藏空渠道」开关 */
    nonEmptyChannelValues?: ReadonlySet<string> | null;
    /** 忽略用户的渠道隐藏设置（用于全局平台令牌管理页） */
    ignoreVisibilityFilter?: boolean;
    /** 强制保留经典下拉样式（用于设置页内嵌切换器） */
    forceClassicSwitcher?: boolean;
    /** 轻量搜索输入（A/B/C 方案顶部内嵌搜索） */
    searchQuery?: string;
    onSearchQueryChange?: (query: string) => void;
    searchPlaceholder?: string;
    /** 方案 C「全部已启用」跨渠道视图状态 */
    groupedAllActive?: boolean;
    onToggleGroupedAll?: (active: boolean) => void;
    /** 方案 B/C 附加右侧控件（如 OpenRouter「免费」筛选） */
    extra?: ReactNode;
    /** 点击底部/角落「管理渠道」后的回调（默认跳转到画布功能→模型渠道） */
    onManageChannels?: () => void;
};

export const MODEL_CHANNEL_RAIL_WIDTH = 108;

const subscribeEndpoint = (listener: () => void) => apiConfigManager.subscribe(listener);
const getBaseUrl = () => apiConfigManager.getGlobalBaseUrl();
const gateways = API_ENDPOINTS.filter(endpoint => sharedEndpointId(endpoint.baseUrl));

function gatewayIdentity(baseUrl: string) {
    let host = '';
    try { host = new URL(baseUrl).hostname.toLowerCase(); } catch { /* Invalid drafts use a neutral gateway mark. */ }
    const id = sharedEndpointId(baseUrl);
    if (id) return { id, name: id === 'comfly' ? 'Comfly' : gateways.find(endpoint => endpoint.id === id)!.name };
    return { id: 'current', name: host || tUi('自定义网关') };
}

function useGenModelGateway() {
    const baseUrl = useSyncExternalStore(subscribeEndpoint, getBaseUrl, getBaseUrl);
    const gateway = gatewayIdentity(baseUrl);
    const gatewayOptions = [
        ...(gateway.id === 'current' ? [{ value: 'platform:current', label: gateway.name }] : []),
        ...gateways.map(endpoint => ({ value: `platform:${endpoint.id}`, label: endpoint.id === 'comfly' ? 'Comfly' : endpoint.name })),
    ];
    const selectGateway = (value: string) => {
        const endpoint = value.slice('platform:'.length);
        if (endpoint !== 'current') apiConfigManager.switchEndpoint(endpoint);
    };
    return { gateway, gatewayOptions, selectGateway };
}

export function useGenModelChannelOptions<T extends string = ModelChannelId>({
    selected,
    onSelect,
    channels = GEN_MODEL_CHANNEL_TABS as unknown as readonly ModelChannelTab<T>[],
    nonEmptyChannelValues,
    ignoreVisibilityFilter = false,
}: Pick<Props<T>, 'selected' | 'onSelect' | 'channels' | 'nonEmptyChannelValues' | 'ignoreVisibilityFilter'>) {
    useUiLanguage();
    const hasCustomModels = useHasCustomModels();
    const { gateway, gatewayOptions, selectGateway } = useGenModelGateway();
    const visibility = useModelChannelVisibility();
    const configuredMap = useConfiguredChannelMap();

    const visibleTabs = channels.filter(
        (channel) =>
            (channel.id !== 'custom' || hasCustomModels) &&
            (channel.id !== 'flow-web' || isTauriEnvironment()),
    );
    const rawOptions = visibleTabs.flatMap(channel => channel.id === 'platform'
        ? gatewayOptions
        : [{ value: channel.id as string, label: tUi(channel.label) }]);
    const metasoIndex = rawOptions.findIndex(option => option.value === 'metaso');
    const t8starIndex = rawOptions.findIndex(option => option.value === 'platform:t8star');
    if (metasoIndex >= 0 && t8starIndex >= 0) {
        [rawOptions[metasoIndex], rawOptions[t8starIndex]] = [rawOptions[t8starIndex], rawOptions[metasoIndex]];
    }
    const activeValue = selected === 'platform' ? `platform:${gateway.id}` : selected;

    const { visible: options, hiddenCount } = ignoreVisibilityFilter
        ? { visible: rawOptions, hiddenCount: 0 }
        : filterVisibleChannelOptions(rawOptions, visibility, configuredMap, {
            activeValue,
            nonEmptyChannelValues,
        });

    const handleSelect = (channel: string) => {
        if (channel.startsWith('platform:')) {
            selectGateway(channel);
            onSelect('platform' as T);
        } else {
            onSelect(channel as T);
        }
    };
    return { options, hiddenCount, totalCount: rawOptions.length, activeValue, gateway, handleSelect, hasCustomModels };
}

export function GenModelSendPlatformSwitcher({ disabled, compact, ...props }: Pick<Props, 'isDark' | 'menuZIndex' | 'trackAnchorAnimation' | 'menuClassName'> & { disabled?: boolean; compact?: boolean }) {
    useUiLanguage();
    const { gateway, gatewayOptions, selectGateway } = useGenModelGateway();
    const visibility = useModelChannelVisibility();
    const configuredMap = useConfiguredChannelMap();
    const activeValue = `platform:${gateway.id}`;
    const { visible } = filterVisibleChannelOptions(gatewayOptions, visibility, configuredMap, {
        activeValue,
    });
    return <ModelMenuSwitcher {...props} label={compact ? '经由' : '发送平台'} value={activeValue}
        unmatchedLabel={gateway.name}
        options={visible} onSelect={selectGateway} disabled={disabled} />;
}

function useSecondaryPlatformControl<T extends string = ModelChannelId>({
    isDark,
    selected,
    showCustomProviders = true,
    menuZIndex,
    trackAnchorAnimation = false,
    menuClassName = '',
    compact = false,
}: Pick<Props<T>, 'isDark' | 'selected' | 'showCustomProviders' | 'menuZIndex' | 'trackAnchorAnimation' | 'menuClassName'> & { compact?: boolean }) {
    useUiLanguage();
    const hasCustomModels = useHasCustomModels();
    const openRouterSend = useSyncExternalStore(subscribeOpenRouterSendPlatform, getOpenRouterSendPlatform, getOpenRouterSendPlatform);
    const runwareSend = useSyncExternalStore(subscribeRunwareSendPlatform, getRunwareSendPlatform, getRunwareSendPlatform);
    const runningHubSite = useSyncExternalStore(subscribeRunningHubSite, getRunningHubSite, getRunningHubSite);

    const routeLabel = compact ? '经由' : '发送平台';

    if (selected === 'fal') {
        return <GenModelSendPlatformSwitcher isDark={isDark} compact={compact} menuZIndex={menuZIndex} trackAnchorAnimation={trackAnchorAnimation} menuClassName={menuClassName} />;
    }
    if (selected === 'openrouter') {
        return <ModelMenuSwitcher label={routeLabel} value={openRouterSend} isDark={isDark}
            menuZIndex={menuZIndex} trackAnchorAnimation={trackAnchorAnimation} menuClassName={menuClassName}
            options={OPENROUTER_SEND_PLATFORM_OPTIONS.map((option) => ({ value: option.value, label: tUi(option.label) }))}
            onSelect={(value) => setOpenRouterSendPlatform(parseOpenRouterSendPlatform(value))} />;
    }
    if (selected === 'runware') {
        return <ModelMenuSwitcher label={routeLabel} value={runwareSend} isDark={isDark}
            menuZIndex={menuZIndex} trackAnchorAnimation={trackAnchorAnimation} menuClassName={menuClassName}
            options={RUNWARE_SEND_PLATFORM_OPTIONS.map(option => ({ value: option.value, label: tUi(option.label) }))}
            onSelect={setRunwareSendPlatform} />;
    }
    if (selected === 'runninghub') {
        return <ModelMenuSwitcher label="站点" value={runningHubSite} isDark={isDark}
            menuZIndex={menuZIndex} trackAnchorAnimation={trackAnchorAnimation} menuClassName={menuClassName}
            options={RUNNINGHUB_SITE_OPTIONS.map(option => ({ value: option.value, label: tUi(option.label) }))}
            onSelect={setRunningHubSite} />;
    }
    if (showCustomProviders && selected === 'custom' && hasCustomModels) {
        return <CustomProviderSwitcher isDark={isDark} menuZIndex={menuZIndex} trackAnchorAnimation={trackAnchorAnimation} menuClassName={menuClassName} />;
    }
    return null;
}

function MinimalSearchInput({
    isDark,
    value,
    onChange,
    placeholder,
}: {
    isDark: boolean;
    value: string;
    onChange: (next: string) => void;
    placeholder?: string;
}) {
    return (
        <div
            className={`model-channel-search${isDark ? ' is-dark' : ''}`}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
        >
            <Search size={12} className="model-channel-search-icon" aria-hidden />
            <input
                type="text"
                value={value}
                onChange={(event) => onChange(event.target.value)}
                onKeyDown={(event) => event.stopPropagation()}
                placeholder={placeholder || tUi('筛选模型...')}
                className="model-channel-search-input"
                aria-label={tUi('筛选模型')}
            />
            {value ? (
                <button
                    type="button"
                    onClick={(event) => {
                        event.stopPropagation();
                        onChange('');
                    }}
                    className="model-channel-search-clear"
                    aria-label={tUi('清空搜索')}
                >
                    <X size={11} />
                </button>
            ) : null}
        </div>
    );
}

/** 方案 A · 极简分段双栏左侧渠道竖栏：去冗余表头、左侧细指示条、底部直达渠道管理。 */
export function GenModelChannelRail<T extends string = ModelChannelId>({
    isDark,
    selected,
    onSelect,
    channels = GEN_MODEL_CHANNEL_TABS as unknown as readonly ModelChannelTab<T>[],
    nonEmptyChannelValues,
    ignoreVisibilityFilter = false,
    onManageChannels,
    className = '',
}: Pick<Props<T>, 'isDark' | 'selected' | 'onSelect' | 'channels' | 'nonEmptyChannelValues' | 'ignoreVisibilityFilter' | 'onManageChannels' | 'className'> & { title?: string }) {
    const { options, hiddenCount, activeValue, handleSelect } = useGenModelChannelOptions({
        selected,
        onSelect,
        channels,
        nonEmptyChannelValues,
        ignoreVisibilityFilter,
    });
    const listRef = useRef<HTMLDivElement>(null);
    const userClickedRef = useRef(false);

    useLayoutEffect(() => {
        const fromUserClick = userClickedRef.current;
        userClickedRef.current = false;
        const alignActive = () => {
            const list = listRef.current;
            const active = list?.querySelector<HTMLElement>('[data-channel-active="true"]');
            if (!list || !active || list.clientHeight <= 0) return;
            const listRect = list.getBoundingClientRect();
            const activeRect = active.getBoundingClientRect();
            const maxScroll = Math.max(0, list.scrollHeight - list.clientHeight);
            if (fromUserClick) {
                const topGap = activeRect.top - listRect.top;
                const bottomGap = listRect.bottom - activeRect.bottom;
                if (topGap < 8) {
                    list.scrollTop = Math.max(0, list.scrollTop + topGap - 8);
                } else if (bottomGap < 24) {
                    list.scrollTop = Math.min(maxScroll, list.scrollTop + (24 - bottomGap));
                }
                return;
            }
            const targetTop = list.scrollTop + (activeRect.top - listRect.top) - (list.clientHeight - activeRect.height) / 2;
            list.scrollTop = Math.max(0, Math.min(targetTop, maxScroll));
        };
        alignActive();
        const rafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(alignActive) : 0;
        return () => {
            if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
        };
    }, [activeValue]);

    useEffect(() => {
        const list = listRef.current;
        if (!list) return;
        return bindVerticalEdgeFade(list, 22);
    }, [options.length]);

    const openManager = (event: React.MouseEvent) => {
        event.stopPropagation();
        if (onManageChannels) {
            onManageChannels();
            return;
        }
        openCanvasFeaturePage('channels');
    };

    return (
        <div
            className={`model-channel-rail${isDark ? ' is-dark' : ''}${className ? ` ${className}` : ''}`}
            data-gen-model-channel-bar="true"
            data-gen-model-channel-rail="true"
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
        >
            <div ref={listRef} className="model-channel-rail-list scrollbar-hide" data-scrollable="true">
                {options.map((opt) => {
                    const isActive = opt.value === activeValue;
                    return (
                        <button
                            key={opt.value}
                            type="button"
                            title={opt.label}
                            aria-pressed={isActive}
                            data-channel-active={isActive ? 'true' : undefined}
                            onClick={(event) => {
                                event.stopPropagation();
                                userClickedRef.current = true;
                                handleSelect(opt.value);
                            }}
                            className={`model-channel-rail-item${isActive ? ' is-active' : ''}`}
                        >
                            {isActive ? <span className="model-channel-rail-indicator" aria-hidden="true" /> : null}
                            <span className="model-channel-rail-label">{opt.label}</span>
                        </button>
                    );
                })}
            </div>
            {!ignoreVisibilityFilter ? (
                <div className="model-channel-rail-foot">
                    <button
                        type="button"
                        onClick={openManager}
                        className="model-channel-rail-manage"
                        title={tUi('自定义显示或隐藏渠道')}
                    >
                        <span className="model-channel-rail-manage-label">{tUi('管理渠道')}</span>
                        {hiddenCount > 0 ? (
                            <span className="model-channel-rail-hidden-badge">-{hiddenCount}</span>
                        ) : (
                            <SlidersHorizontal size={11} className="opacity-65 shrink-0" aria-hidden />
                        )}
                    </button>
                </div>
            ) : null}
        </div>
    );
}

/** 方案 A 右侧顶部子栏：合并轻搜索条与紧凑路由胶囊；两者皆无时不占空间。 */
export function GenModelChannelSubBar<T extends string = ModelChannelId>({
    isDark,
    selected,
    showCustomProviders = true,
    menuZIndex,
    trackAnchorAnimation = false,
    menuClassName = '',
    searchQuery,
    onSearchQueryChange,
    searchPlaceholder,
    extra,
}: Pick<Props<T>, 'isDark' | 'selected' | 'showCustomProviders' | 'menuZIndex' | 'trackAnchorAnimation' | 'menuClassName' | 'searchQuery' | 'onSearchQueryChange' | 'searchPlaceholder'> & { extra?: ReactNode }) {
    const secondary = useSecondaryPlatformControl({
        isDark,
        selected,
        showCustomProviders,
        menuZIndex,
        trackAnchorAnimation,
        menuClassName,
        compact: Boolean(onSearchQueryChange),
    });

    if (!secondary && !extra && !onSearchQueryChange) return null;

    return (
        <div
            className={`model-channel-subbar${isDark ? ' is-dark' : ''}${onSearchQueryChange ? ' has-search' : ''}`}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
        >
            {onSearchQueryChange ? (
                <div className="model-channel-subbar-search">
                    <MinimalSearchInput
                        isDark={isDark}
                        value={searchQuery ?? ''}
                        onChange={onSearchQueryChange}
                        placeholder={searchPlaceholder}
                    />
                </div>
            ) : null}
            {secondary ? (
                <div className={`model-channel-subbar-switcher${onSearchQueryChange ? ' is-compact' : ''}`}>
                    {secondary}
                </div>
            ) : null}
            {extra}
        </div>
    );
}

/** 方案 B（单栏胶囊流）与方案 C（系列折叠聚合）顶部极简单栏控制头。 */
function GenModelChannelMinimalHeader<T extends string = ModelChannelId>({
    style,
    isDark,
    selected,
    onSelect,
    channels,
    showCustomProviders = true,
    menuZIndex,
    trackAnchorAnimation = false,
    menuClassName = '',
    nonEmptyChannelValues,
    ignoreVisibilityFilter = false,
    searchQuery,
    onSearchQueryChange,
    searchPlaceholder,
    groupedAllActive,
    onToggleGroupedAll,
    extra,
    onManageChannels,
}: Props<T> & { style: Extract<ModelChannelStyle, 'pills' | 'grouped'> }) {
    useUiLanguage();
    const [overflowOpen, setOverflowOpen] = useState(false);
    const pillsStripRef = useRef<HTMLDivElement>(null);
    const { options, hiddenCount, activeValue, handleSelect } = useGenModelChannelOptions({
        selected,
        onSelect,
        channels,
        nonEmptyChannelValues,
        ignoreVisibilityFilter,
    });
    const secondary = useSecondaryPlatformControl({
        isDark,
        selected,
        showCustomProviders,
        menuZIndex,
        trackAnchorAnimation,
        menuClassName,
        compact: true,
    });

    const isGrouped = style === 'grouped';
    const allowAll = isGrouped && Boolean(onToggleGroupedAll);

    // 方案 C 横向渠道胶囊条：支持鼠标滚轮上下滚动转横向滑动、鼠标按住横拖，以及左右动态渐隐提示
    useEffect(() => {
        const track = pillsStripRef.current;
        if (!isGrouped || !track) return;

        const syncEdgeFade = () => {
            const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
            const leftFade = maxScroll > 2 && track.scrollLeft > 2 ? Math.min(20, track.scrollLeft) : 0;
            const rightRemain = maxScroll - track.scrollLeft;
            const rightFade = maxScroll > 2 && rightRemain > 2 ? Math.min(24, rightRemain) : 0;
            track.style.setProperty('--pills-fade-left', `${leftFade}px`);
            track.style.setProperty('--pills-fade-right', `${rightFade}px`);
            if (maxScroll > 2) track.dataset.pillsScrollable = 'true';
            else delete track.dataset.pillsScrollable;
        };

        syncEdgeFade();
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(syncEdgeFade) : null;
        observer?.observe(track);
        track.addEventListener('scroll', syncEdgeFade, { passive: true });

        const onWheel = (event: WheelEvent) => {
            if (event.ctrlKey || track.scrollWidth <= track.clientWidth + 1) return;
            const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
            if (!delta) return;
            event.preventDefault();
            event.stopPropagation();
            track.scrollLeft += delta;
        };

        let drag: { pointerId: number; x: number; scrollLeft: number } | null = null;
        let suppressClick = false;
        const onPointerDown = (event: PointerEvent) => {
            suppressClick = false;
            if (event.pointerType !== 'mouse' || event.button !== 0 || track.scrollWidth <= track.clientWidth + 1) return;
            drag = { pointerId: event.pointerId, x: event.clientX, scrollLeft: track.scrollLeft };
        };
        const onPointerMove = (event: PointerEvent) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            const delta = event.clientX - drag.x;
            if (!suppressClick && Math.abs(delta) < 6) return;
            if (!suppressClick) {
                track.setPointerCapture(event.pointerId);
                track.dataset.pillsDragging = 'true';
                suppressClick = true;
            }
            event.preventDefault();
            track.scrollLeft = drag.scrollLeft - delta;
        };
        const onPointerEnd = (event: PointerEvent) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            if (track.hasPointerCapture(event.pointerId)) track.releasePointerCapture(event.pointerId);
            drag = null;
            delete track.dataset.pillsDragging;
            if (event.type === 'pointercancel') suppressClick = false;
        };
        const onClickCapture = (event: MouseEvent) => {
            if (!suppressClick) return;
            suppressClick = false;
            event.preventDefault();
            event.stopPropagation();
        };

        track.addEventListener('wheel', onWheel, { passive: false });
        track.addEventListener('pointerdown', onPointerDown);
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerEnd);
        window.addEventListener('pointercancel', onPointerEnd);
        track.addEventListener('click', onClickCapture, true);

        return () => {
            observer?.disconnect();
            track.removeEventListener('scroll', syncEdgeFade);
            track.removeEventListener('wheel', onWheel);
            track.removeEventListener('pointerdown', onPointerDown);
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerEnd);
            window.removeEventListener('pointercancel', onPointerEnd);
            track.removeEventListener('click', onClickCapture, true);
            delete track.dataset.pillsDragging;
            delete track.dataset.pillsScrollable;
        };
    }, [isGrouped, options.length, allowAll]);

    // 切换渠道时将当前高亮胶囊平滑滚入视口
    useLayoutEffect(() => {
        const track = pillsStripRef.current;
        if (!isGrouped || !track) return;
        const activeBtn = track.querySelector<HTMLElement>('.model-channel-pill.is-active');
        if (!activeBtn) return;
        const trackRect = track.getBoundingClientRect();
        const btnRect = activeBtn.getBoundingClientRect();
        if (btnRect.left < trackRect.left + 12) {
            track.scrollLeft += btnRect.left - trackRect.left - 16;
        } else if (btnRect.right > trackRect.right - 12) {
            track.scrollLeft += btnRect.right - trackRect.right + 16;
        }
    }, [isGrouped, activeValue, groupedAllActive]);

    const openManager = (event: React.MouseEvent) => {
        event.stopPropagation();
        if (onManageChannels) {
            onManageChannels();
            return;
        }
        openCanvasFeaturePage('channels');
    };

    // 方案 B：最多直接展示 4 个横向胶囊，其余收纳进 +N 展开行；若当前选中在溢出里则换入前 4 个
    const MAX_INLINE_PILLS = 4;
    let inlineTabs = options;
    let overflowTabs: typeof options = [];
    if (!isGrouped && options.length > MAX_INLINE_PILLS) {
        inlineTabs = options.slice(0, MAX_INLINE_PILLS);
        overflowTabs = options.slice(MAX_INLINE_PILLS);
        const activeInOverflow = overflowTabs.find((opt) => opt.value === activeValue);
        if (activeInOverflow) {
            const popped = inlineTabs[inlineTabs.length - 1];
            inlineTabs = [...inlineTabs.slice(0, -1), activeInOverflow];
            overflowTabs = [popped, ...overflowTabs.filter((opt) => opt.value !== activeValue)];
        }
    }

    const activeLabel = options.find((opt) => opt.value === activeValue)?.label || '';

    return (
        <div
            className={`model-channel-minimal-head${isDark ? ' is-dark' : ''}${isGrouped ? ' is-grouped' : ' is-pills'}`}
            data-gen-model-channel-bar="true"
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
        >
            {isGrouped ? (
                <>
                    {onSearchQueryChange ? (
                        <div className="model-channel-minimal-row">
                            <MinimalSearchInput
                                isDark={isDark}
                                value={searchQuery ?? ''}
                                onChange={onSearchQueryChange}
                                placeholder={searchPlaceholder || tUi('跨渠道搜索模型...')}
                            />
                            {!groupedAllActive && secondary ? (
                                <div className="model-channel-subbar-switcher is-compact">{secondary}</div>
                            ) : null}
                            {!ignoreVisibilityFilter ? (
                                <button
                                    type="button"
                                    onClick={openManager}
                                    className="model-channel-manage-icon-btn"
                                    title={hiddenCount > 0 ? `${tUi('管理渠道')} (${tUi('已隐藏')} ${hiddenCount})` : tUi('管理渠道')}
                                    aria-label={tUi('管理渠道')}
                                >
                                    <SlidersHorizontal size={12} />
                                </button>
                            ) : null}
                        </div>
                    ) : null}
                    <div ref={pillsStripRef} className="model-channel-pills-strip nowheel scrollbar-hide" data-scrollable="true">
                        {allowAll ? (
                            <button
                                type="button"
                                aria-pressed={Boolean(groupedAllActive)}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onToggleGroupedAll?.(true);
                                }}
                                className={`model-channel-pill${groupedAllActive ? ' is-active' : ''}`}
                            >
                                {tUi('全部')}
                            </button>
                        ) : null}
                        {options.map((opt) => {
                            const isActive = !groupedAllActive && opt.value === activeValue;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        onToggleGroupedAll?.(false);
                                        handleSelect(opt.value);
                                    }}
                                    className={`model-channel-pill${isActive ? ' is-active' : ''}`}
                                >
                                    {opt.label}
                                </button>
                            );
                        })}
                        {!onSearchQueryChange && !ignoreVisibilityFilter ? (
                            <button
                                type="button"
                                onClick={openManager}
                                className="model-channel-manage-icon-btn ml-auto"
                                title={tUi('管理渠道')}
                                aria-label={tUi('管理渠道')}
                            >
                                <SlidersHorizontal size={12} />
                            </button>
                        ) : null}
                    </div>
                    {!onSearchQueryChange && !groupedAllActive && (secondary || extra) ? (
                        <div className="model-channel-minimal-row">
                            {secondary ? <div className="model-channel-subbar-switcher is-compact">{secondary}</div> : null}
                            {extra}
                        </div>
                    ) : extra ? (
                        <div className="model-channel-minimal-row">{extra}</div>
                    ) : null}
                </>
            ) : (
                <>
                    <div className="model-channel-pills-wrap">
                        {inlineTabs.map((opt) => {
                            const isActive = opt.value === activeValue;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        setOverflowOpen(false);
                                        handleSelect(opt.value);
                                    }}
                                    className={`model-channel-pill${isActive ? ' is-active' : ''}`}
                                >
                                    {opt.label}
                                </button>
                            );
                        })}
                        {overflowTabs.length > 0 ? (
                            <button
                                type="button"
                                aria-expanded={overflowOpen}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    setOverflowOpen((prev) => !prev);
                                }}
                                className={`model-channel-pill is-overflow${overflowOpen ? ' is-open' : ''}`}
                                title={tUi('展开更多渠道')}
                            >
                                +{overflowTabs.length}
                            </button>
                        ) : null}
                        {!ignoreVisibilityFilter ? (
                            <button
                                type="button"
                                onClick={openManager}
                                className="model-channel-manage-icon-btn ml-auto"
                                title={hiddenCount > 0 ? `${tUi('管理渠道')} (${tUi('已隐藏')} ${hiddenCount})` : tUi('管理渠道')}
                                aria-label={tUi('管理渠道')}
                            >
                                <SlidersHorizontal size={12} />
                            </button>
                        ) : null}
                    </div>

                    {overflowOpen && overflowTabs.length > 0 ? (
                        <div className="model-channel-pills-overflow">
                            {overflowTabs.map((opt) => (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        setOverflowOpen(false);
                                        handleSelect(opt.value);
                                    }}
                                    className="model-channel-pill is-secondary"
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    ) : null}

                    {(onSearchQueryChange || secondary || extra) ? (
                        <div className="model-channel-minimal-row">
                            {onSearchQueryChange ? (
                                <MinimalSearchInput
                                    isDark={isDark}
                                    value={searchQuery ?? ''}
                                    onChange={onSearchQueryChange}
                                    placeholder={searchPlaceholder || (activeLabel ? `${tUi('在')} ${activeLabel} ${tUi('中查找...')}` : tUi('筛选模型...'))}
                                />
                            ) : null}
                            {secondary ? (
                                <div className={`model-channel-subbar-switcher${onSearchQueryChange ? ' is-compact' : ''}`}>
                                    {secondary}
                                </div>
                            ) : null}
                            {extra}
                        </div>
                    ) : null}
                </>
            )}
        </div>
    );
}

/** 根据全局「模型列表样式」设置，自动返回双栏（方案 A）或单栏极简（方案 B / C）/ 经典气泡的菜单插槽。 */
export function useModelChannelMenuSlots<T extends string = ModelChannelId>(
    props: (Props<T> & { enabled?: boolean }) | null | undefined,
): { style: ModelChannelStyle; isSplit: boolean; sidebar?: ReactNode; header?: ReactNode } {
    const style = useModelChannelStyle();
    const isSplit = style === 'split';
    if (!props || props.enabled === false) return { style, isSplit };
    const { enabled: _enabled, extra, ...barProps } = props;
    if (isSplit) {
        return {
            style,
            isSplit: true,
            sidebar: <GenModelChannelRail
                isDark={barProps.isDark}
                selected={barProps.selected}
                onSelect={barProps.onSelect}
                channels={barProps.channels}
                nonEmptyChannelValues={barProps.nonEmptyChannelValues}
                ignoreVisibilityFilter={barProps.ignoreVisibilityFilter}
                onManageChannels={barProps.onManageChannels}
                className={barProps.className}
            />,
            header: <GenModelChannelSubBar
                isDark={barProps.isDark}
                selected={barProps.selected}
                showCustomProviders={barProps.showCustomProviders}
                menuZIndex={barProps.menuZIndex}
                trackAnchorAnimation={barProps.trackAnchorAnimation}
                menuClassName={barProps.menuClassName}
                searchQuery={barProps.searchQuery}
                onSearchQueryChange={barProps.onSearchQueryChange}
                searchPlaceholder={barProps.searchPlaceholder}
                extra={extra}
            />,
        };
    }
    return {
        style,
        isSplit: false,
        sidebar: undefined,
        header: <GenModelChannelBar {...barProps} extra={extra} />,
    };
}

/** 独立内联渠道入口（框选工具条、平台设置页、单栏胶囊 / 系列聚合 / 经典气泡模式）。 */
export function GenModelChannelBar<T extends string = ModelChannelId>(props: Props<T>) {
    const style = useModelChannelStyle();
    if (!props.forceClassicSwitcher && (style === 'pills' || style === 'grouped')) {
        return <GenModelChannelMinimalHeader {...props} style={style} />;
    }
    return <GenModelChannelClassicBar {...props} />;
}

function GenModelChannelClassicBar<T extends string = ModelChannelId>({
    isDark,
    selected,
    onSelect,
    channels = GEN_MODEL_CHANNEL_TABS as unknown as readonly ModelChannelTab<T>[],
    showCustomProviders = true,
    menuZIndex,
    trackAnchorAnimation = false,
    menuClassName = '',
    className,
    nonEmptyChannelValues,
    ignoreVisibilityFilter = false,
    extra,
}: Props<T>) {
    const channelRef = useRef<HTMLDivElement>(null);
    useModelMenuHeightTransition(channelRef);
    const { options, activeValue, gateway, handleSelect } = useGenModelChannelOptions({
        selected,
        onSelect,
        channels,
        nonEmptyChannelValues,
        ignoreVisibilityFilter,
    });
    const secondary = useSecondaryPlatformControl({
        isDark,
        selected,
        showCustomProviders,
        menuZIndex,
        trackAnchorAnimation,
        menuClassName,
        compact: false,
    });

    return (
        <div
            ref={channelRef}
            className={className ?? 'min-w-0 pb-1.5'}
            data-gen-model-channel-bar="true"
            onMouseDown={event => event.stopPropagation()}
        >
            <ModelMenuSwitcher
                label="切换渠道"
                value={activeValue}
                unmatchedLabel={activeValue.startsWith('platform:') ? gateway.name : undefined}
                isDark={isDark}
                menuZIndex={menuZIndex}
                trackAnchorAnimation={trackAnchorAnimation}
                menuClassName={menuClassName}
                options={options}
                onSelect={handleSelect}
            />
            {secondary}
            {extra}
        </div>
    );
}
