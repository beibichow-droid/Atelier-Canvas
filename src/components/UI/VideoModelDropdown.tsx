/**
 * 视频模型下拉（与文本节点「视觉反推」ChatModelDropdown 一致：Portal + provider 显示名）
 * 第三方模型显示品牌 Logo；不常用维持无 Logo。
 */
import React, { useRef, useCallback, useLayoutEffect, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { apiConfigManager, API_ENDPOINTS } from '../../config';
import { sharedEndpointId } from '../../config/endpointConnections';
import { getModelProviderDisplayLabel } from '../../config/api.constants';
import { scrollDropdownMenuToSelected, DROPDOWN_OPTION_SELECTED_ATTR, DROPDOWN_OPTION_KEY_ATTR } from '../../utils/dropdownScrollToSelected';
import { formatCustomModelLabel, isPlatformModelVisibleForGateway, resolveGenModelChannel, stripChannelFromModelLabel } from '../../utils/genModelChannel';
import { ModelBrandLogo } from './ModelBrandLogo';
import { MinimalModelList, type MinimalModelListItem } from './MinimalModelList';
import { useModalNestedMenuZIndex } from './Modal';
import { GenModelChannelBar, GenModelChannelRail, GenModelChannelSubBar, MODEL_CHANNEL_RAIL_WIDTH } from '../nodes/genImageVideo/GenModelChannelBar';
import { useModelChannelStyle } from '../../utils/modelChannelStyle';
import { useGenModelChannelFilter, useRestoreModelChannelOnOpen } from '../nodes/genImageVideo/useGenModelChannelFilter';
import {
    collectNonEmptyChannelValues,
    isModelChannelEnabledForAllView,
    resolveChannelBadgeLabel,
    useConfiguredChannelMap,
    useModelChannelVisibility,
} from '../../utils/modelChannelVisibility';
import { sortModelsByVendor } from '../settings/settingsModelVendor';
import { openCanvasFeaturePage } from '../canvasFeatures/canvasFeatureTools';
import { bindVerticalEdgeFade } from '../../utils/scrollEdgeFade';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export interface VideoModelConfig {
    id: string;
    provider?: string;
    modelName?: string;
    url?: string;
}

export type VideoModelDropdownActive = { nodeId: string; type: string } | null;

export interface VideoModelDropdownProps {
    scopeId: string;
    value: string;
    models: VideoModelConfig[];
    isDark: boolean;
    activeDropdown: VideoModelDropdownActive;
    setActiveDropdown: React.Dispatch<React.SetStateAction<VideoModelDropdownActive>>;
    onSelect: (modelId: string) => void;
    dropdownType?: string;
    disabled?: boolean;
    className?: string;
    menuPlacement?: 'below' | 'auto';
    menuZIndex?: number;
    isModelHiddenInList?: (modelId: string) => boolean;
}

function modelLabel(m: VideoModelConfig, gatewayId?: string | null): string {
    const raw = m.provider ? getModelProviderDisplayLabel(m.provider) : m.modelName || m.id;
    return formatCustomModelLabel(stripChannelFromModelLabel(raw, resolveGenModelChannel(m), gatewayId), m);
}

export function VideoModelDropdown({
    scopeId,
    value,
    models,
    isDark,
    activeDropdown,
    setActiveDropdown,
    onSelect,
    dropdownType = 'video-model',
    disabled = false,
    className = '',
    menuPlacement = 'auto',
    menuZIndex,
    isModelHiddenInList,
}: VideoModelDropdownProps) {
    useUiLanguage();
    const resolvedMenuZIndex = useModalNestedMenuZIndex(menuZIndex);
    const isOpen = activeDropdown?.nodeId === scopeId && activeDropdown.type === dropdownType;
    const { visibleModels, selectedChannel, onSelectChannel, menuWidth, activeGatewayHidden } = useGenModelChannelFilter(
        models,
    );
    const emptyListText = activeGatewayHidden
        ? tUi('当前网关已隐藏，请先切换至其他可见网关')
        : undefined;
    const selected = models.find((m) => m.id === value) ?? visibleModels.find((m) => m.id === value);
    useRestoreModelChannelOnOpen(isOpen, selected, onSelectChannel, resolveGenModelChannel);
    const channelStyle = useModelChannelStyle();
    const isSplitMenu = channelStyle === 'split' && models.length > 0;
    const [searchQuery, setSearchQuery] = useState('');
    const [groupedAllActive, setGroupedAllActive] = useState(true);
    const visibility = useModelChannelVisibility();
    const configuredMap = useConfiguredChannelMap();
    const globalBaseUrl = useSyncExternalStore(
        (listener) => apiConfigManager.subscribe(listener),
        () => apiConfigManager.getGlobalBaseUrl(),
        () => apiConfigManager.getGlobalBaseUrl(),
    );
    const gatewayId = sharedEndpointId(globalBaseUrl);
    const activeGatewayValue = gatewayId ? `platform:${gatewayId}` : 'platform:current';
    const activeGatewayLabel = gatewayId
        ? (gatewayId === 'comfly' ? 'Comfly' : API_ENDPOINTS.find((ep) => ep.id === gatewayId)?.name || gatewayId)
        : tUi('API');

    useEffect(() => {
        if (!isOpen) setSearchQuery('');
    }, [isOpen]);

    const nonEmptyChannelValues = useMemo(
        () => collectNonEmptyChannelValues(models, resolveGenModelChannel),
        [models],
    );

    const isGroupedAllView = channelStyle === 'grouped' && groupedAllActive;

    useEffect(() => {
        if (!isOpen) return;
        const scroller = menuRef.current?.querySelector<HTMLElement>('[data-dropdown-list-scroll]');
        if (!scroller) return;
        return bindVerticalEdgeFade(scroller, 24);
    }, [isOpen, selectedChannel, isGroupedAllView, channelStyle]);
    const displayedModels = useMemo(() => {
        if (!isGroupedAllView) return visibleModels;
        const pooled = models.filter((m) => {
            const ch = resolveGenModelChannel(m);
            if (ch === 'platform' && !isPlatformModelVisibleForGateway(m.id, gatewayId)) return false;
            return isModelChannelEnabledForAllView(ch, activeGatewayValue, visibility, configuredMap);
        });
        return sortModelsByVendor(pooled);
    }, [isGroupedAllView, visibleModels, models, gatewayId, activeGatewayValue, visibility, configuredMap]);

    const minimalItems = useMemo<MinimalModelListItem<VideoModelConfig>[]>(() => {
        return displayedModels.map((m) => {
            const ch = resolveGenModelChannel(m);
            const label = modelLabel(m, gatewayId);
            const isCustom = ch === 'custom';
            return {
                item: m,
                id: m.id,
                label,
                title: m.modelName || m.provider || label,
                subtitle: isCustom && m.modelName && m.modelName !== m.provider ? m.modelName : undefined,
                searchText: `${m.modelName || ''} ${m.provider || ''} ${m.id}`,
                channelKey: ch,
                channelLabel: resolveChannelBadgeLabel(ch, activeGatewayLabel),
                isCustom,
            };
        });
    }, [displayedModels, gatewayId, activeGatewayLabel]);

    const handleManageChannels = () => {
        setActiveDropdown(null);
        openCanvasFeaturePage('channels');
    };

    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const placementRef = useRef<'below' | 'above'>('below');
    const menuMinWidthRef = useRef(192);

    const lockPlacement = useCallback(() => {
        const btn = buttonRef.current;
        if (!btn || typeof window === 'undefined') return;
        const rect = btn.getBoundingClientRect();
        const gap = 4;
        const viewportPad = 8;
        const estimatedMenuHeight = Math.max(displayedModels.length, 1) * 34 + 72;
        const spaceBelow = window.innerHeight - rect.bottom - gap - viewportPad;
        const spaceAbove = rect.top - gap - viewportPad;
        placementRef.current =
            menuPlacement === 'below' ||
            spaceBelow >= estimatedMenuHeight ||
            spaceBelow >= spaceAbove
                ? 'below'
                : 'above';
        const styleTargetWidth = isSplitMenu
            ? Math.max(menuWidth, 380)
            : channelStyle === 'pills'
                ? Math.min(Math.max(menuWidth, 296), 320)
                : channelStyle === 'grouped'
                    ? Math.min(Math.max(menuWidth, 340), 368)
                    : Math.max(rect.width, menuWidth, 192);
        menuMinWidthRef.current = Math.min(window.innerWidth - viewportPad * 2, styleTargetWidth);
    }, [displayedModels.length, menuPlacement, menuWidth, isSplitMenu, channelStyle]);

    const syncMenuPosition = useCallback(() => {
        const btn = buttonRef.current;
        const menu = menuRef.current;
        if (!btn || !menu || typeof window === 'undefined') return;
        const rect = btn.getBoundingClientRect();
        const gap = 4;
        const viewportPad = 8;
        const openBelow = placementRef.current === 'below';
        const availableWidth = Math.max(0, window.innerWidth - viewportPad * 2);
        const targetWidth = Math.min(menuMinWidthRef.current, availableWidth);
        const preferredLeft = rect.left - (isSplitMenu ? MODEL_CHANNEL_RAIL_WIDTH : 0);
        const clampedLeft = Math.max(viewportPad, Math.min(preferredLeft, window.innerWidth - viewportPad - targetWidth));
        menu.style.position = 'fixed';
        menu.style.left = `${clampedLeft}px`;
        menu.style.width = isSplitMenu ? `${targetWidth}px` : '';
        menu.style.minWidth = `${targetWidth}px`;
        menu.style.maxWidth = 'calc(100vw - 16px)';
        menu.style.zIndex = String(resolvedMenuZIndex);
        menu.style.visibility = 'visible';
        const available = openBelow
            ? Math.max(window.innerHeight - rect.bottom - gap - viewportPad, 120)
            : Math.max(rect.top - gap - viewportPad, 120);
        const nextHeight = Math.min(available, 420);
        menu.style.maxHeight = `${nextHeight}px`;
        if (openBelow) {
            menu.style.top = `${rect.bottom + gap}px`;
            menu.style.bottom = '';
        } else {
            menu.style.top = '';
            menu.style.bottom = `${window.innerHeight - rect.top + gap}px`;
        }
    }, [resolvedMenuZIndex, isSplitMenu]);

    useLayoutEffect(() => {
        if (!isOpen) return;
        lockPlacement();
        syncMenuPosition();
        scrollDropdownMenuToSelected(menuRef.current);
        let rafId = 0;
        const tick = () => {
            syncMenuPosition();
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [isOpen, lockPlacement, syncMenuPosition, value, visibleModels.length]);

    useEffect(() => {
        if (!isOpen) return;
        const onDocPointerDown = (evt: PointerEvent) => {
            const target = evt.target as HTMLElement | null;
            if (!target) return;
            if (
                target.closest('.node-dropdown-menu') ||
                target.closest('.node-dropdown-button') ||
                target.closest('[data-model-select-area]')
            ) {
                return;
            }
            setActiveDropdown(null);
        };
        window.addEventListener('pointerdown', onDocPointerDown, true);
        return () => window.removeEventListener('pointerdown', onDocPointerDown, true);
    }, [isOpen, setActiveDropdown]);

    const menuContent = isOpen ? (
        <div
            ref={menuRef}
            className={`node-dropdown-menu text-node-chat-model-menu rounded-xl shadow-xl p-1.5 border overflow-hidden scrollbar-hide ${
                isSplitMenu ? 'model-channel-menu model-channel-split' : 'flex flex-col'
            } ${
                isDark ? 'border-zinc-700 is-dark' : 'border-zinc-200'
            }`}
            style={{
                position: 'fixed',
                visibility: 'hidden',
                zIndex: resolvedMenuZIndex,
                backgroundColor: isDark ? '#1f1f1f' : '#ffffff',
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
        >
            {models.length === 0 ? (
                <div className={`px-2 py-1.5 text-xs rounded-lg whitespace-nowrap ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                    {tUi("请先在模型配置中添加 Video 模型")}</div>
            ) : (
                <>
                    {isSplitMenu ? (
                        <GenModelChannelRail
                            isDark={isDark}
                            selected={selectedChannel}
                            onSelect={onSelectChannel}
                            nonEmptyChannelValues={nonEmptyChannelValues}
                            onManageChannels={handleManageChannels}
                        />
                    ) : null}
                    <div className={isSplitMenu ? 'model-channel-main' : 'min-h-0 flex-1 flex flex-col overflow-hidden'}>
                        {isSplitMenu ? (
                            <GenModelChannelSubBar
                                isDark={isDark}
                                selected={selectedChannel}
                                menuZIndex={resolvedMenuZIndex + 1}
                                searchQuery={searchQuery}
                                onSearchQueryChange={setSearchQuery}
                            />
                        ) : (
                            <div className="shrink-0">
                                <GenModelChannelBar
                                    isDark={isDark}
                                    selected={selectedChannel}
                                    onSelect={onSelectChannel}
                                    menuZIndex={resolvedMenuZIndex + 1}
                                    nonEmptyChannelValues={nonEmptyChannelValues}
                                    searchQuery={searchQuery}
                                    onSearchQueryChange={setSearchQuery}
                                    groupedAllActive={isGroupedAllView}
                                    onToggleGroupedAll={channelStyle === 'grouped' ? setGroupedAllActive : undefined}
                                    onManageChannels={handleManageChannels}
                                />
                            </div>
                        )}
                        <div
                            data-dropdown-list-scroll
                            data-scrollable="true"
                            className="model-channel-results min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide"
                        >
                        {channelStyle !== 'bubbles' ? (
                            <MinimalModelList
                                items={minimalItems}
                                isDark={isDark}
                                grouped={channelStyle === 'grouped'}
                                showChannelBadge={isGroupedAllView}
                                searchQuery={searchQuery}
                                isSelected={(id) => value === id}
                                onSelect={(id) => {
                                    onSelect(id);
                                    setActiveDropdown(null);
                                }}
                                emptyText={emptyListText}
                                renderLogo={(m) => (
                                    <ModelBrandLogo
                                        modelId={m.id}
                                        kind="video"
                                        isDark={isDark}
                                        config={m}
                                        isHidden={isModelHiddenInList?.(m.id)}
                                        size={14}
                                    />
                                )}
                            />
                        ) : visibleModels.length === 0 ? (
                            <div className={`px-2 py-3 text-center text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                {emptyListText || tUi("当前渠道下没有模型")}</div>
                        ) : visibleModels.map((m) => (
                        <button
                            key={m.id}
                            type="button"
                            {...(value === m.id ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})}
                            {...{ [DROPDOWN_OPTION_KEY_ATTR]: m.id }}
                            onClick={(e) => {
                                e.stopPropagation();
                                onSelect(m.id);
                                setActiveDropdown(null);
                            }}
                            className={`w-full flex items-center gap-1.5 px-2 py-[7px] rounded-lg text-left text-xs transition-colors ${
                                isDark ? 'hover:bg-white/[0.06] text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'
                            } ${value === m.id ? (isDark ? 'bg-white/[0.08] text-white' : 'bg-zinc-100 text-zinc-900') : ''}`}
                        >
                            <ModelBrandLogo
                                modelId={m.id}
                                kind="video"
                                isDark={isDark}
                                config={m}
                                isHidden={isModelHiddenInList?.(m.id)}
                                size={14}
                            />
                            <span className={`min-w-0 font-medium ${resolveGenModelChannel(m) === 'custom' ? 'whitespace-normal break-all' : 'whitespace-nowrap'}`} title={m.modelName || m.provider}>{modelLabel(m, gatewayId)}
                                {resolveGenModelChannel(m) === 'custom' && m.modelName && m.modelName !== m.provider && <span className="block text-[10px] opacity-55">{m.modelName}</span>}
                            </span>
                        </button>
                        ))}
                        </div>
                    </div>
                </>
            )}
        </div>
    ) : null;

    return (
        <div className={`relative overflow-visible shrink-0 ${className}`} data-model-select-area>
            <button
                ref={buttonRef}
                type="button"
                disabled={disabled}
                title={selected ? modelLabel(selected, gatewayId) : undefined}
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (disabled) return;
                    setActiveDropdown(isOpen ? null : { nodeId: scopeId, type: dropdownType });
                }}
                onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                }}
                className={`node-dropdown-button w-full min-w-0 flex items-center justify-between gap-1 px-2 py-1 text-xs rounded border outline-none transition-colors text-node-chat-select ${
                    disabled
                        ? isDark
                            ? 'opacity-50 cursor-not-allowed bg-transparent text-white/50 border-white/20'
                            : 'opacity-50 cursor-not-allowed bg-zinc-100 text-zinc-400 border-zinc-200'
                        : isDark
                          ? 'bg-transparent hover:bg-white/5 text-white border-white/30 cursor-pointer'
                          : 'bg-white border-zinc-300 text-zinc-800 cursor-pointer'
                }`}
            >
                <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                    {selected ? (
                        <ModelBrandLogo
                            modelId={selected.id}
                            kind="video"
                            isDark={isDark}
                            config={selected}
                            isHidden={isModelHiddenInList?.(selected.id)}
                            size={13}
                        />
                    ) : null}
                    <span className="truncate min-w-0 leading-normal">
                        {models.length === 0 ? tUi("请添加 Video 模型") : formatCustomModelLabel(modelLabel(selected || models[0], gatewayId), selected || models[0], true)}
                    </span>
                </span>
                <ChevronDown size={14} className={`shrink-0 opacity-70 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {menuContent && typeof document !== 'undefined' ? createPortal(menuContent, document.body) : null}
        </div>
    );
}
