import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Film, Folder, Image as ImageIcon, Music, Search } from 'lucide-react';
import type { AtMentionImageAssetItem } from './types/genImageVideoNodeTypes';
import type { PromptReferenceDisplayItem } from '../../../utils/referenceStripAtTag';
import { referenceStripTypeLabel } from '../../../utils/referenceStripAtTag';
import { asElementRef } from '../../../utils/asElementRef';
import { isReferenceStripPosterImage } from '../../../utils/connectedReferenceStripUtils';
import { AT_MENTION_DROPDOWN_MAX_HEIGHT, AT_MENTION_DROPDOWN_WIDTH } from '../../../utils/atMentionDropdownPosition';
import {
    atMentionNavItemKey,
    buildAtMentionNavItems,
    filterAtMentionCategoryAssets,
    filterAtMentionConnected,
    filterAtMentionFolders,
    filterAtMentionConnectors,
    type AtMentionNavItem,
    type AtMentionConnectorItem,
} from '../../../utils/atMentionDropdownNav';
import {
    recoverCompactUiThumbnailImage,
    resolveCompactUiThumbnailUrl,
} from '../../../utils/ossThumbLodUrl';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


const CONNECTED_PREVIEW = 6;
const FOLDER_PREVIEW = 3;
const ASSET_PREVIEW = 9;

function handleRowPointerDown(event: React.PointerEvent, action: () => void) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    action();
}

function MediaKindIcon({
    kind,
    isDark,
    className = 'h-3.5 w-3.5',
}: {
    kind: 'image' | 'video' | 'audio';
    isDark: boolean;
    className?: string;
}) {
    useUiLanguage();
    const cls = `${className} shrink-0 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`;
    if (kind === 'video') return <Film className={cls} aria-hidden />;
    if (kind === 'audio') return <Music className={cls} aria-hidden />;
    return <ImageIcon className={cls} aria-hidden />;
}

function ConnectedThumb({
    item,
    isDark,
}: {
    item: PromptReferenceDisplayItem;
    isDark: boolean;
}) {
    useUiLanguage();
    const safeThumb =
        item.thumbSrc && isReferenceStripPosterImage(item.thumbSrc, item.mediaType)
            ? item.thumbSrc
            : undefined;
    if (safeThumb) {
        return (
            <img
                src={resolveCompactUiThumbnailUrl(safeThumb)}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
                onError={(event) => {
                    recoverCompactUiThumbnailImage(event.currentTarget);
                }}
            />
        );
    }
    if (item.mediaType === 'audio') {
        return (
            <div
                className={`flex h-full w-full items-center justify-center ${
                    isDark ? 'bg-zinc-800' : 'bg-zinc-200'
                }`}
            >
                <Music size={22} className={isDark ? 'text-green-400' : 'text-green-600'} aria-hidden />
            </div>
        );
    }
    return (
        <div
            className={`flex h-full w-full items-center justify-center text-xs ${
                isDark ? 'bg-zinc-800 text-zinc-400' : 'bg-zinc-200 text-zinc-500'
            }`}
        >
            {item.mediaType === 'video' ? '▶' : tUi("图")}
        </div>
    );
}

function AtMentionNameTip({
    label,
    anchor,
    isDark,
}: {
    label: string;
    anchor: DOMRect | null;
    isDark: boolean;
}) {
    useUiLanguage();
    if (!label || !anchor || typeof document === 'undefined') return null;
    const above = anchor.top > 40;
    return createPortal(
        <div
            role="tooltip"
            className={`pointer-events-none fixed z-[10600] max-w-[220px] -translate-x-1/2 truncate rounded-md px-2 py-1 text-[11px] shadow-lg ${
                above ? '-translate-y-full' : ''
            } ${
                isDark
                    ? 'border border-white/10 bg-[#2a2a2a] text-zinc-100'
                    : 'border border-black/10 bg-white text-zinc-800'
            }`}
            style={{
                left: anchor.left + anchor.width / 2,
                top: above ? anchor.top - 6 : anchor.bottom + 6,
            }}
        >
            {label}
        </div>,
        document.body,
    );
}

function resolveAssetMediaKind(item: AtMentionImageAssetItem): 'image' | 'video' | 'audio' {
    if (item.canvasMediaKind === 'video') return 'video';
    const kind = item.materialAsset?.kind;
    if (kind === 'video') return 'video';
    if (kind === 'audio') return 'audio';
    return 'image';
}

function AssetThumb({ item, isDark }: { item: AtMentionImageAssetItem; isDark: boolean }) {
    useUiLanguage();
    const mediaKind = resolveAssetMediaKind(item);
    if (mediaKind === 'audio') {
        return (
            <div
                className={`flex h-full w-full items-center justify-center ${
                    isDark ? 'bg-zinc-800 text-green-400' : 'bg-zinc-200 text-green-600'
                }`}
            >
                <Music size={22} aria-hidden />
            </div>
        );
    }
    if (item.thumbnailUrl) {
        return (
            <img
                src={resolveCompactUiThumbnailUrl(item.thumbnailUrl)}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
                onError={(event) => {
                    recoverCompactUiThumbnailImage(event.currentTarget);
                }}
            />
        );
    }
    return (
        <div
            className={`flex h-full w-full items-center justify-center ${
                isDark ? 'bg-zinc-800 text-zinc-500' : 'bg-zinc-200 text-zinc-400'
            }`}
        >
            <MediaKindIcon kind={mediaKind} isDark={isDark} className="h-5 w-5" />
        </div>
    );
}

export type GenPromptAtMentionDropdownProps = {
    isDark: boolean;
    position: { left: number; top: number };
    searchQuery: string;
    onSearchQueryChange: (value: string) => void;
    connectedNodes: PromptReferenceDisplayItem[];
    connectors?: AtMentionConnectorItem[];
    onSelectConnector?: (item: AtMentionConnectorItem) => void;
    referenceSectionLabel?: string;
    variant?: 'default' | 'studio';
    onSelectConnectedSlot: (position1Based: number) => void;
    folderCategories: Array<{ id: string; label: string; count: number }>;
    assetItems: AtMentionImageAssetItem[];
    categoryView: string | null;
    onCategoryViewChange: (category: string | null) => void;
    onSelectAsset: (item: AtMentionImageAssetItem) => void;
    onPointerDownCapture: (e: React.PointerEvent) => void;
    onMouseDown: (e: React.MouseEvent) => void;
    dropdownRef?: React.RefObject<HTMLDivElement | null>;
    /** 键盘 ↑↓ 当前高亮项（与 buildAtMentionNavItems 顺序一致） */
    activeNavIndex?: number;
};

export function GenPromptAtMentionDropdown({
    isDark,
    position,
    searchQuery,
    onSearchQueryChange,
    connectedNodes,
    connectors = [],
    onSelectConnector,
    referenceSectionLabel = '已连接节点',
    variant = 'default',
    onSelectConnectedSlot,
    folderCategories,
    assetItems,
    categoryView,
    onCategoryViewChange,
    onSelectAsset,
    onPointerDownCapture,
    onMouseDown,
    dropdownRef,
    activeNavIndex = -1,
}: GenPromptAtMentionDropdownProps) {
    useUiLanguage();
    const [connectedExpanded, setConnectedExpanded] = useState(false);
    const [foldersExpanded, setFoldersExpanded] = useState(false);
    const [assetsExpanded, setAssetsExpanded] = useState(false);
    const [nameTip, setNameTip] = useState<{ label: string; anchor: DOMRect } | null>(null);
    const listScrollRef = useRef<HTMLDivElement>(null);

    const showNameTip = (el: HTMLElement, label: string) => {
        const text = label.trim();
        if (!text) {
            setNameTip(null);
            return;
        }
        setNameTip({ label: text, anchor: el.getBoundingClientRect() });
    };

    const filteredConnected = useMemo(
        () => filterAtMentionConnected(connectedNodes, searchQuery),
        [connectedNodes, searchQuery],
    );
    const filteredConnectors = useMemo(() => filterAtMentionConnectors(connectors, searchQuery), [connectors, searchQuery]);

    const filteredFolders = useMemo(
        () => filterAtMentionFolders(folderCategories, searchQuery),
        [folderCategories, searchQuery],
    );

    const filteredCategoryAssets = useMemo(
        () => filterAtMentionCategoryAssets(assetItems, categoryView, searchQuery),
        [assetItems, categoryView, searchQuery],
    );

    const navItems = useMemo(
        () =>
            buildAtMentionNavItems({
                categoryView,
                connectedNodes,
                folderCategories,
                assetItems,
                searchQuery,
                connectors,
            }),
        [categoryView, connectedNodes, folderCategories, assetItems, searchQuery, connectors],
    );

    const activeNavItem: AtMentionNavItem | null =
        activeNavIndex >= 0 && activeNavIndex < navItems.length ? navItems[activeNavIndex] : null;
    const activeNavKey = activeNavItem ? atMentionNavItemKey(activeNavItem) : null;

    useEffect(() => {
        if (!activeNavItem) return;
        if (activeNavItem.kind === 'connected') {
            const idx = filteredConnected.findIndex(
                (n) => n.position1Based === activeNavItem.position1Based,
            );
            if (idx >= CONNECTED_PREVIEW) setConnectedExpanded(true);
        } else if (activeNavItem.kind === 'folder') {
            const idx = filteredFolders.findIndex((c) => c.id === activeNavItem.categoryId);
            if (idx >= FOLDER_PREVIEW) setFoldersExpanded(true);
        } else if (activeNavItem.kind === 'asset') {
            const idx = filteredCategoryAssets.findIndex((a) => a.id === activeNavItem.item.id);
            if (idx >= ASSET_PREVIEW) setAssetsExpanded(true);
        }
    }, [activeNavItem, filteredConnected, filteredFolders, filteredCategoryAssets]);

    useEffect(() => {
        setNameTip(null);
    }, [categoryView, searchQuery]);

    useEffect(() => {
        if (!activeNavKey || !listScrollRef.current) return;
        const row = listScrollRef.current.querySelector<HTMLElement>(
            `[data-at-mention-nav-key="${activeNavKey}"]`,
        );
        row?.scrollIntoView({ block: 'nearest' });
    }, [activeNavKey, connectedExpanded, foldersExpanded, assetsExpanded]);

    const visibleConnected = connectedExpanded
        ? filteredConnected
        : filteredConnected.slice(0, CONNECTED_PREVIEW);
    const hiddenConnected = Math.max(0, filteredConnected.length - CONNECTED_PREVIEW);

    const visibleFolders = foldersExpanded ? filteredFolders : filteredFolders.slice(0, FOLDER_PREVIEW);
    const hiddenFolders = Math.max(0, filteredFolders.length - FOLDER_PREVIEW);

    const visibleAssets = assetsExpanded
        ? filteredCategoryAssets
        : filteredCategoryAssets.slice(0, ASSET_PREVIEW);
    const hiddenAssets = Math.max(0, filteredCategoryAssets.length - ASSET_PREVIEW);

    const shellCls = isDark
        ? 'bg-[#1f1f1f] border-zinc-800 text-zinc-100 shadow-none'
        : 'bg-white border-[rgba(0,0,0,0.18)] text-zinc-900 shadow-none';

    const rowHover = isDark ? 'hover:bg-zinc-800/80' : 'hover:bg-zinc-100';
    const rowActive = isDark ? 'bg-zinc-700 text-zinc-50' : 'bg-zinc-100 text-zinc-900';
    const muted = isDark ? 'text-zinc-500' : 'text-zinc-400';
    const sectionLabel = `px-3 pt-2 pb-1 text-[10px] font-medium tracking-wide ${muted}`;
    const connectorsOnly = categoryView === null && filteredConnectors.length > 0 && !filteredConnected.length && !filteredFolders.length;

    const rowClass = (navKey: string) =>
        `flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left ${
            activeNavKey === navKey ? rowActive : rowHover
        }`;

    return (
        <div
            ref={asElementRef(dropdownRef)}
            data-asset-at-mention-dropdown
            className={`fixed z-[10400] overflow-hidden rounded-2xl border ${shellCls} ${variant === 'studio' ? `sg-mention-menu ${connectors.length ? 'sg-mention-menu--connectors' : ''}` : ''}`}
            style={{
                left: position.left,
                top: position.top,
                width: variant === 'studio' ? 240 : AT_MENTION_DROPDOWN_WIDTH,
                maxHeight: AT_MENTION_DROPDOWN_MAX_HEIGHT,
            }}
            onPointerDown={onPointerDownCapture}
            onMouseDown={onMouseDown}
            onMouseLeave={() => setNameTip(null)}
        >
            {variant === 'studio' ? <div className="sg-mention-heading">{tUi(connectorsOnly ? '连接器' : '可 @ 的内容')}</div> : <div className={`px-2.5 py-2 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                <div
                    className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 ${
                        isDark ? 'bg-zinc-800/80' : 'bg-zinc-100'
                    }`}
                >
                    <Search size={14} className={`shrink-0 ${muted}`} />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => onSearchQueryChange(e.target.value)}
                        placeholder={tUi("搜索")}
                        className={`min-w-0 flex-1 bg-transparent text-xs outline-none ${
                            isDark ? 'text-zinc-100 placeholder:text-zinc-500' : 'text-zinc-900 placeholder:text-zinc-400'
                        }`}
                    />
                </div>
            </div>}

            <div
                ref={listScrollRef}
                className="max-h-[280px] overflow-y-auto rh-scroll-minimal"
                onScroll={() => setNameTip(null)}
            >
                {categoryView === null ? (
                    <>
                        {filteredConnected.length > 0 ? (
                            <section>
                                {variant !== 'studio' && <div className={sectionLabel}>{tUi(referenceSectionLabel)}</div>}
                                <div className="grid grid-cols-3 gap-1.5 px-2 pb-2">
                                    {visibleConnected.map((item) => {
                                        const navKey = `conn-${item.position1Based}`;
                                        const referenceLabel = referenceStripTypeLabel(item.mediaType, item.position1Based, connectedNodes);
                                        return (
                                        <button
                                            key={navKey}
                                            type="button"
                                            data-at-mention-nav-key={navKey}
                                            aria-label={item.nodeName}
                                            onMouseEnter={(e) => showNameTip(e.currentTarget, item.nodeName)}
                                            onMouseLeave={() => setNameTip(null)}
                                            onPointerDown={(e) =>
                                                handleRowPointerDown(e, () =>
                                                    onSelectConnectedSlot(item.position1Based),
                                                )
                                            }
                                            className={`relative aspect-square overflow-hidden rounded-xl ${
                                                activeNavKey === navKey
                                                    ? isDark
                                                        ? 'ring-2 ring-zinc-300'
                                                        : 'ring-2 ring-zinc-400'
                                                    : isDark
                                                      ? 'ring-1 ring-white/10 hover:ring-white/30'
                                                      : 'ring-1 ring-black/10 hover:ring-black/20'
                                            }`}
                                        >
                                            <ConnectedThumb item={item} isDark={isDark} />
                                            <span className="absolute left-1 top-1 rounded bg-black/65 px-1 text-[9px] leading-4 text-white">
                                                @{referenceLabel}
                                            </span>
                                            {item.mediaType !== 'image' ? (
                                                <span
                                                    className={`absolute bottom-1 right-1 rounded-md p-0.5 ${
                                                        isDark ? 'bg-black/55' : 'bg-white/80'
                                                    }`}
                                                >
                                                    <MediaKindIcon kind={item.mediaType} isDark={isDark} />
                                                </span>
                                            ) : null}
                                        </button>
                                        );
                                    })}
                                </div>
                                {!connectedExpanded && hiddenConnected > 0 ? (
                                    <button
                                        type="button"
                                        onPointerDown={(e) =>
                                            handleRowPointerDown(e, () => setConnectedExpanded(true))
                                        }
                                        className={`mx-2 mb-1 w-[calc(100%-16px)] rounded-lg py-1.5 text-center text-[11px] ${
                                            isDark
                                                ? 'bg-zinc-800/60 text-zinc-400 hover:bg-zinc-800'
                                                : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200'
                                        }`}
                                    >
                                        {tUi("… 还有 ")}{hiddenConnected}{tUi(" 个结果")}</button>
                                ) : null}
                            </section>
                        ) : null}

                        {filteredConnectors.length > 0 && <section>
                            {!(variant === 'studio' && connectorsOnly) && <div className={sectionLabel}>{tUi('连接器')}</div>}
                            <div className="px-1.5 pb-2">{filteredConnectors.map(item => {
                                const key = `connector-${item.id}`;
                                return <button key={key} type="button" data-at-mention-nav-key={key} data-connector-option data-connector-active={activeNavKey === key} className={rowClass(key)} aria-label={tUi('引用 {0} 连接器', item.name)}
                                    onPointerDown={event => handleRowPointerDown(event, () => onSelectConnector?.(item))}>
                                    {item.icon}<span className="min-w-0 flex-1 truncate text-xs">{item.name}</span>
                                </button>;
                            })}</div>
                        </section>}

                        {(filteredConnected.length > 0 || filteredConnectors.length > 0) && filteredFolders.length > 0 ? (
                            <div className={`mx-3 border-t ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`} />
                        ) : null}

                        {filteredFolders.length > 0 ? (
                            <section>
                                <div className={sectionLabel}>{tUi("个人素材库")}</div>
                                <div className="px-1.5 pb-2">
                                    {visibleFolders.map((cat) => {
                                        const navKey = `folder-${cat.id}`;
                                        return (
                                        <button
                                            key={navKey}
                                            type="button"
                                            data-at-mention-nav-key={navKey}
                                            onPointerDown={(e) =>
                                                handleRowPointerDown(e, () => onCategoryViewChange(cat.id))
                                            }
                                            className={rowClass(navKey)}
                                        >
                                            <Folder
                                                size={15}
                                                className={`shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}
                                            />
                                            <span className="min-w-0 flex-1 truncate text-xs text-center sm:text-left">
                                                {tUi(cat.label)}
                                            </span>
                                            <span className={`shrink-0 text-[10px] ${muted}`}>{cat.count}</span>
                                            <ChevronRight size={13} className={`shrink-0 ${muted}`} />
                                        </button>
                                        );
                                    })}
                                    {!foldersExpanded && hiddenFolders > 0 ? (
                                        <button
                                            type="button"
                                            onPointerDown={(e) =>
                                                handleRowPointerDown(e, () => setFoldersExpanded(true))
                                            }
                                            className={`mx-2 w-[calc(100%-16px)] rounded-lg py-1.5 text-center text-[11px] ${
                                                isDark
                                                    ? 'bg-zinc-800/60 text-zinc-400 hover:bg-zinc-800'
                                                    : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200'
                                            }`}
                                        >
                                            {tUi("… 还有 ")}{hiddenFolders}{tUi(" 个结果")}</button>
                                    ) : null}
                                </div>
                            </section>
                        ) : null}

                        {filteredConnected.length === 0 && filteredFolders.length === 0 && filteredConnectors.length === 0 ? (
                            <div className={`px-3 py-8 text-center text-xs ${muted}`}>{tUi("无匹配结果")}</div>
                        ) : null}
                    </>
                ) : (
                    <section>
                        <div className={`flex items-center gap-1 px-2 py-2 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                            <button
                                type="button"
                                data-at-mention-nav-key="back"
                                onPointerDown={(e) =>
                                    handleRowPointerDown(e, () => {
                                        onCategoryViewChange(null);
                                        setAssetsExpanded(false);
                                    })
                                }
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] ${
                                    activeNavKey === 'back' ? rowActive : rowHover
                                }`}
                            >
                                <ChevronLeft size={13} />
                                {tUi("返回")}</button>
                            <span className={`ml-1 truncate text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                                {folderCategories.find((c) => c.id === categoryView)?.label ?? categoryView}
                            </span>
                        </div>
                        <div className="px-1.5 py-1.5">
                            {visibleAssets.length === 0 ? (
                                <div className={`px-2 py-6 text-center text-xs ${muted}`}>{tUi("当前分类暂无素材")}</div>
                            ) : (
                                <div className="grid grid-cols-3 gap-1.5">
                                {visibleAssets.map((item) => {
                                    const navKey = `asset-${item.id}`;
                                    const mediaKind = resolveAssetMediaKind(item);
                                    return (
                                    <button
                                        key={navKey}
                                        type="button"
                                        data-at-mention-nav-key={navKey}
                                        aria-label={item.name}
                                        onMouseEnter={(e) => showNameTip(e.currentTarget, item.name)}
                                        onMouseLeave={() => setNameTip(null)}
                                        onPointerDown={(e) =>
                                            handleRowPointerDown(e, () => onSelectAsset(item))
                                        }
                                        className={`relative aspect-square overflow-hidden rounded-xl ${
                                            activeNavKey === navKey
                                                ? isDark
                                                    ? 'ring-2 ring-zinc-300'
                                                    : 'ring-2 ring-zinc-400'
                                                : rowHover
                                        }`}
                                    >
                                        <AssetThumb item={item} isDark={isDark} />
                                        {mediaKind !== 'image' ? (
                                            <span
                                                className={`absolute bottom-1 right-1 rounded-md p-0.5 ${
                                                    isDark ? 'bg-black/55' : 'bg-white/80'
                                                }`}
                                            >
                                                <MediaKindIcon kind={mediaKind} isDark={isDark} />
                                            </span>
                                        ) : null}
                                    </button>
                                    );
                                })}
                                </div>
                            )}
                            {!assetsExpanded && hiddenAssets > 0 ? (
                                <button
                                    type="button"
                                    onPointerDown={(e) =>
                                        handleRowPointerDown(e, () => setAssetsExpanded(true))
                                    }
                                    className={`mx-2 mt-1.5 mb-1 w-[calc(100%-16px)] rounded-lg py-1.5 text-center text-[11px] ${
                                        isDark
                                            ? 'bg-zinc-800/60 text-zinc-400 hover:bg-zinc-800'
                                            : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200'
                                    }`}
                                >
                                    {tUi("… 还有 ")}{hiddenAssets}{tUi(" 个结果")}</button>
                            ) : null}
                        </div>
                    </section>
                )}
            </div>
            <AtMentionNameTip label={nameTip?.label ?? ''} anchor={nameTip?.anchor ?? null} isDark={isDark} />
        </div>
    );
}

export function getAtMentionFolderLabel(categoryId: string): string {
    if (categoryId === 'from-canvas') return '从画布上选择';
    return categoryId;
}
