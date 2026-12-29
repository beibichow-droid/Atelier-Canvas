import { creationTools as creationToolsCatalog, gameTools as gameToolsCatalog } from '../../features/toolbox/toolboxCatalog';
import { FileInput } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction, type PointerEvent as ReactPointerEvent } from 'react';
import {
    WandSparkles, Scan, Compass, Map as MapIcon, Activity, Box, Diamond, FastForward, Scissors, Images, House, Palette, Building2, Trees, Store, Gamepad2,
    Grid3X3, Shirt, Sun, ArrowLeft, ArrowUp, ArrowUpRight, Blend, BookOpen, ChevronRight, Clock, CornerDownLeft, Download, Eraser, Eye, EyeOff, Film, History, ImagePlus, LayoutGrid, Layers, Layers2, List, Loader2, Lock, Maximize, Move, Paintbrush, Plus, Redo2, Search, Sparkles, SquareDashed, Trash2, Undo2, Upload, X,
} from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import { getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import { apiConfigManager } from '../../config/api.manager';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import type { CropSelection } from '../../components/nodes/CropSelectOverlay';
import { EDIT_IMAGE_MAX_REFERENCES, EDIT_IMAGE_RATIO_OPTIONS, isEditImageRefReplaceIntent } from '../../components/nodes/inputImage/editor/editImageDomain';
import { resolveEditImageDefaultModelId, resolveEditImageUiRatio, resolveEditImageUiResolution } from '../../components/nodes/inputImage/utils/inputImageEditImageHelpers';
import { defaultEditImageExecutionIO } from '../generation/editImage/defaultEditImageExecutionIO';
import { executeEditImage, type EditImageRunner } from '../generation/editImage/editImageExecution';
import { isGptImage2OfficialSizeUiModel } from '../../utils/gptImage2OfficialSize';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { resolveEditImageResultForDownstream } from '../../utils/resolveEditImageResult';
import { contentStore } from '../../utils/contentStore';
import { resolveContentRefsForGeneration } from '../../utils/agentAliyunOssMedia';
import { TRACKPAD_ZOOM_EXP_SENSITIVITY, zoomCanvasViewAtOrigin } from '../../utils/canvasTrackpadGestures';
import { shouldAcceptCanvasPanButton } from '../canvasInteraction/canvasPointerKind';
import { getStudioToolboxServerSurface, getStudioToolboxSurface, subscribeStudioToolboxImage } from './studioToolboxSession';
import { useStudioShellValue } from './studioShellStore';
import { useStudioContentTheme } from './studioContentTheme';
import type { ToolboxScreen } from './StudioToolboxWorkspace';
import { patternTools } from '../../features/patternStudio/patternCatalog';
import { DESIGN_TOOLS } from '../../features/interiorDesign/interiorDesign';
import { COMMERCE_TOOLS } from '../../features/commerce/commerce';
import { LISTING_TOOLS } from '../../features/commerce/listingSuite';

import { StudioGenerationParameters } from './StudioGenerationParameters';
import { StudioReferenceDeck } from './StudioReferenceDeck';
import { StudioGenerationMedia } from './StudioGenerationMedia';
import { findNearestRatioLabel } from '../../utils/cropAspectRatioRecommend';
import { mergeEditImageLayersToContentRef } from '../../utils/mergeEditImageLayers';
import { resolveHistoryItemForInputImageCanvas } from '../../utils/inputImageCanvasDrop';
import { scheduleHistoryThumbnailSave } from '../../utils/scheduleHistoryThumbnailSave';
import { untombstoneLiveHistoryItems } from '../../utils/historyPersistence';
import { expandPromptReferenceTags, PROMPT_REFERENCE_TOKEN_REGEX, parsePromptReferenceTokenPosition } from '../../utils/referenceStripAtTag';
import { encodeLayeredPsd } from './toolboxPsd';
import { removeToast, toastCanvasNotice, toastLoading } from '../../utils/toastStore';
import { downloadFolderHint } from '../download/downloadNotifications';
import './studioToolbox.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const SELECTION_RATIOS = ['free', '1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3'] as const;

const creationToolsIcons = { 'image-wash': Sparkles, 'image-upscale': Maximize, 'tile': Grid3X3, 'product': Shirt, 'instruct': Images, 'relight': Sun, 'script': BookOpen, 'edit': Paintbrush, 'cutout-repair': SquareDashed, 'dual-alpha': Blend, 'motion': Film, 'layers': Layers2, 'local-edit': Scan, 'media-download': Download, 'see-through': Layers, 'psd-workbench': Layers2, 'image-extract': Layers, 'svg-editor': Layers2, 'parallax-poster': Film, 'blueprint-editor': Box, 'image-brush': Paintbrush, 'collage-studio': Scissors, 'sticker-maker': Sparkles, 'form-fill': Blend, 'smart-object-edit': Scan };
const creationTools = creationToolsCatalog.map(tool => ({ ...tool, icon: tool.id === 'file-convert' ? FileInput : creationToolsIcons[tool.id] }));
const gameToolsIcons = { 'terrain-editor': MapIcon, 'hd2d-optimize': Box, 'gif-merge': Film, 'sprite-sheet-adjust': Film, 'tile-adjust': Grid3X3, 'starter-character': ImagePlus, 'hd2d-character': Grid3X3, 'effect-library': Sparkles, 'pixel-character': Grid3X3, 'eight-directions': Compass, 'scene-generation': MapIcon, 'character-actions': Activity, 'image-matte': Eraser, 'free-sequence': Film, 'video-frames': Film, 'map-stitch': MapIcon, 'layer-composer': Layers2, 'spine-lab': Layers2, 'image-process': WandSparkles, 'pixel-optimize': Scan, 'asset-flow': Diamond, 'frame-tween': FastForward, 'character-parts': Scissors, 'psd-ui': Layers2, 'map-border-expand': Maximize, 'sketch-ui-psd': Paintbrush, 'sprite-hop': Gamepad2 };
const gameTools = gameToolsCatalog.map(tool => ({ ...tool, icon: gameToolsIcons[tool.id] }));

const designTools = DESIGN_TOOLS.map((tool, index) => ({ ...tool, icon: [House, Palette, Sun, Building2, Trees, House, Paintbrush, Sun, Palette, Store][index] }));

const commerceTools = [...COMMERCE_TOOLS, ...LISTING_TOOLS].map(tool => ({ ...tool, icon: tool.id === 'fashion-suite' ? Shirt : tool.id === 'batch-suite' ? Images : Store }));

export function toolboxScreenLabel(id: string): string {
    return commerceTools.find((tool) => tool.id === id)?.label || creationTools.find((tool) => tool.id === id)?.label || gameTools.find((tool) => tool.id === id)?.label || DESIGN_TOOLS.find((tool) => tool.id === id)?.label || patternTools.find((tool) => tool.id === id)?.label || id;
}

type ToolboxHomeSectionId = 'creation' | 'commerce' | 'space' | 'games' | 'patterns';
type ToolboxHomeCategory = 'all' | 'starred' | 'recent' | ToolboxHomeSectionId;
type ToolboxViewMode = 'grid' | 'list';

const TOOLBOX_STARRED_STORAGE_KEY = 'qdm_studio_toolbox_starred_tools_v1';
const TOOLBOX_RECENT_STORAGE_KEY = 'qdm_studio_toolbox_recent_tools_v1';
const TOOLBOX_VIEW_MODE_STORAGE_KEY = 'qdm_studio_toolbox_view_mode_v1';
const OVERVIEW_SECTION_LIMIT = 6;
const MAX_RECENT_TOOLS = 6;

function loadStoredIdList(key: string): string[] {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
    } catch {
        return [];
    }
}

function saveStoredIdList(key: string, ids: string[]): void {
    try {
        localStorage.setItem(key, JSON.stringify(ids));
    } catch {
        /* 存储不可用时不影响工具使用 */
    }
}

function loadViewMode(): ToolboxViewMode {
    try {
        return localStorage.getItem(TOOLBOX_VIEW_MODE_STORAGE_KEY) === 'list' ? 'list' : 'grid';
    } catch {
        return 'grid';
    }
}

function saveViewMode(mode: ToolboxViewMode): void {
    try {
        localStorage.setItem(TOOLBOX_VIEW_MODE_STORAGE_KEY, mode);
    } catch {
        /* 存储不可用时不影响工具使用 */
    }
}

function ToolboxStarGlyph({ filled }: { filled: boolean }) {
    if (!filled) {
        return (
            <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <polygon points="12 2.4 15.05 8.58 21.86 9.57 16.93 14.37 18.09 21.15 12 17.95 5.91 21.15 7.07 14.37 2.14 9.57 8.95 8.58 12 2.4" />
            </svg>
        );
    }
    return (
        <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="url(#tb-star-titanium-grad)" stroke="#ffffff" strokeOpacity="0.32" strokeWidth="0.7" strokeLinejoin="round" aria-hidden>
            <polygon points="12 2.4 15.05 8.58 21.86 9.57 16.93 14.37 18.09 21.15 12 17.95 5.91 21.15 7.07 14.37 2.14 9.57 8.95 8.58 12 2.4" />
        </svg>
    );
}

type ToolboxEntry = {
    id: ToolboxScreen;
    label: string;
    description: string;
    icon: (typeof creationTools)[number]['icon'];
    sectionId: ToolboxHomeSectionId;
    sectionTitle: string;
};

/** 列表只跟语言和主题走。进出工具不改 props，卡片不会整表重绘。 */
const ToolboxHome = memo(function ToolboxHome({ onOpen }: { onOpen: (id: ToolboxScreen) => void }) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const rootRef = useRef<HTMLElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [activeCategory, setActiveCategory] = useState<ToolboxHomeCategory>('all');
    const [query, setQuery] = useState('');
    const [searchFocused, setSearchFocused] = useState(false);
    const [viewMode, setViewMode] = useState<ToolboxViewMode>(loadViewMode);
    const [starredIds, setStarredIds] = useState<string[]>(() => loadStoredIdList(TOOLBOX_STARRED_STORAGE_KEY));
    const [recentIds, setRecentIds] = useState<string[]>(() => loadStoredIdList(TOOLBOX_RECENT_STORAGE_KEY));
    const [poppedStarId, setPoppedStarId] = useState<string | null>(null);

    const sections = useMemo(() => [
        { id: 'creation' as const, headingId: 'tb-creation-heading', title: '图像与创作', en: 'IMAGING & CREATION', items: creationTools },
        { id: 'commerce' as const, headingId: 'tb-commerce-heading', title: '电商创作', en: 'COMMERCE STUDIO', items: commerceTools },
        { id: 'space' as const, headingId: 'tb-space-heading', title: '空间设计', en: 'SPATIAL & ARCHITECTURE', items: designTools },
        { id: 'games' as const, headingId: 'tb-game-heading', title: '游戏', en: 'GAME ASSETS & PIPELINE', items: gameTools },
        { id: 'patterns' as const, headingId: 'tb-pattern-heading', title: '图形与纹理', en: 'PROCEDURAL PATTERNS', items: patternTools },
    ], []);

    const { toolIndex, allEntries } = useMemo(() => {
        const map = new Map<string, ToolboxEntry>();
        const list: ToolboxEntry[] = [];
        for (const section of sections) {
            for (const item of section.items) {
                const entry: ToolboxEntry = {
                    ...item,
                    id: item.id as ToolboxScreen,
                    sectionId: section.id,
                    sectionTitle: section.title,
                };
                map.set(entry.id, entry);
                list.push(entry);
            }
        }
        return { toolIndex: map, allEntries: list };
    }, [sections]);

    const starredSet = useMemo(() => new Set(starredIds), [starredIds]);
    const starredItems = useMemo(
        () => starredIds.map((id) => toolIndex.get(id)).filter((item): item is ToolboxEntry => Boolean(item)),
        [starredIds, toolIndex],
    );
    const recentItems = useMemo(
        () => recentIds.map((id) => toolIndex.get(id)).filter((item): item is ToolboxEntry => Boolean(item)),
        [recentIds, toolIndex],
    );

    const normalizedQuery = query.trim().toLowerCase();
    const isSearching = normalizedQuery.length > 0;

    const searchResults = useMemo(() => {
        if (!normalizedQuery) return [];
        const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
        const scored: Array<{ entry: ToolboxEntry; score: number }> = [];
        for (const entry of allEntries) {
            const label = tUi(entry.label).toLowerCase();
            const rawLabel = entry.label.toLowerCase();
            const desc = tUi(entry.description).toLowerCase();
            const cat = tUi(entry.sectionTitle).toLowerCase();
            const haystack = `${label} ${rawLabel} ${desc} ${entry.description.toLowerCase()} ${cat} ${entry.sectionTitle.toLowerCase()} ${entry.id.toLowerCase()}`;
            if (!tokens.every((token) => haystack.includes(token))) continue;
            let score = 0;
            if (label === normalizedQuery || rawLabel === normalizedQuery) score = 100;
            else if (label.startsWith(normalizedQuery) || rawLabel.startsWith(normalizedQuery)) score = 70;
            else if (label.includes(normalizedQuery) || rawLabel.includes(normalizedQuery)) score = 50;
            else if (tokens.every((token) => label.includes(token) || rawLabel.includes(token))) score = 40;
            else if (desc.includes(normalizedQuery)) score = 20;
            else score = 10;
            if (starredSet.has(entry.id)) score += 3;
            scored.push({ entry, score });
        }
        return scored.sort((a, b) => b.score - a.score).map((item) => item.entry);
    }, [allEntries, normalizedQuery, starredSet]);

    useEffect(() => {
        if (activeCategory === 'starred' && starredItems.length === 0) {
            setActiveCategory('all');
        } else if (activeCategory === 'recent' && recentItems.length === 0) {
            setActiveCategory('all');
        }
    }, [activeCategory, starredItems.length, recentItems.length]);

    // 仅在工具主页可见时响应 / 快捷键，避免影响画布或子工具输入
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
            const root = rootRef.current;
            if (!root || root.closest('.tb-home-slot.is-away') || root.closest('[hidden]') || root.getClientRects().length === 0) return;
            const target = event.target as HTMLElement | null;
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
            event.preventDefault();
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    const selectCategory = (next: ToolboxHomeCategory) => {
        setQuery('');
        setActiveCategory(next);
        rootRef.current?.scrollTo({ top: 0 });
    };

    const handleViewMode = (mode: ToolboxViewMode) => {
        setViewMode(mode);
        saveViewMode(mode);
    };

    const handleOpen = (id: ToolboxScreen) => {
        setRecentIds((prev) => {
            const next = [id, ...prev.filter((item) => item !== id)].slice(0, MAX_RECENT_TOOLS);
            saveStoredIdList(TOOLBOX_RECENT_STORAGE_KEY, next);
            return next;
        });
        onOpen(id);
    };

    const clearRecent = () => {
        setRecentIds([]);
        saveStoredIdList(TOOLBOX_RECENT_STORAGE_KEY, []);
        if (activeCategory === 'recent') setActiveCategory('all');
    };

    const toggleStar = (id: string) => {
        setStarredIds((prev) => {
            const next = prev.includes(id) ? prev.filter((item) => item !== id) : [id, ...prev];
            saveStoredIdList(TOOLBOX_STARRED_STORAGE_KEY, next);
            return next;
        });
        setPoppedStarId(id);
        window.setTimeout(() => setPoppedStarId((current) => (current === id ? null : current)), 280);
    };

    const activeSection = sections.find((section) => section.id === activeCategory);
    const total = allEntries.length;

    const headerTitle = isSearching
        ? tUi("搜索结果")
        : activeCategory === 'starred'
            ? tUi("常用工具")
            : activeCategory === 'recent'
                ? tUi("最近使用")
                : activeSection
                    ? tUi(activeSection.title)
                    : tUi("工具");

    const headerSubtitle = isSearching
        ? (searchResults.length > 0 ? tUi("找到 {0} 件工具", searchResults.length) : tUi("换个关键词试试"))
        : activeCategory === 'starred'
            ? tUi("已置顶 {0} 件常用工具", starredItems.length)
            : activeCategory === 'recent'
                ? tUi("最近打开的 {0} 件工具", recentItems.length)
                : activeSection
                    ? tUi("{0} 件工具", activeSection.items.length)
                    : tUi("选一件工具，单独做完。");

    const onCardPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.style.setProperty('--tb-mx', `${event.clientX - rect.left}px`);
        event.currentTarget.style.setProperty('--tb-my', `${event.clientY - rect.top}px`);
    };

    const collectionClass = (count: number, opts?: { dense?: boolean }) => {
        if (viewMode === 'list') return 'tb-home-list';
        if (count === 1) return 'tb-home-grid tb-home-grid--1';
        if (count === 2) return 'tb-home-grid tb-home-grid--2';
        if (count === 4) return 'tb-home-grid tb-home-grid--4';
        if (count === 5) return 'tb-home-grid tb-home-grid--5';
        if (opts?.dense && count >= 10) return 'tb-home-grid tb-home-grid--4';
        return 'tb-home-grid tb-home-grid--3';
    };

    const renderToolItem = (
        entry: ToolboxEntry,
        opts: { keyPrefix?: string; showCategory?: boolean; isPinnedSurface?: boolean; isTopSearchHit?: boolean } = {},
    ) => {
        const { id, label, description, icon: Icon, sectionId, sectionTitle } = entry;
        const starred = starredSet.has(id);
        const key = opts.keyPrefix ? `${opts.keyPrefix}-${id}` : id;
        return (
            <div
                key={key}
                role="button"
                tabIndex={0}
                className={`tb-home-card tb-home-card--${sectionId}${opts.isPinnedSurface ? ' is-pinned-card' : ''}${starred ? ' is-starred' : ''}`}
                onClick={() => handleOpen(id)}
                onPointerMove={viewMode === 'grid' ? onCardPointerMove : undefined}
                onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        handleOpen(id);
                    }
                }}
            >
                {viewMode === 'list' ? (
                    <>
                        <span className="tb-home-mark" aria-hidden>
                            <Icon size={16} strokeWidth={1.45} />
                        </span>
                        <span className="tb-home-copy">
                            <span className="tb-home-copy-title">
                                <strong>{tUi(label)}</strong>
                                {opts.showCategory && <em className="tb-home-card-cat">{tUi(sectionTitle)}</em>}
                            </span>
                            <small>{tUi(description)}</small>
                        </span>
                        <span className="tb-home-actions">
                            {opts.isTopSearchHit && (
                                <kbd className="tb-home-enter-hint" aria-hidden>
                                    <CornerDownLeft size={11} strokeWidth={1.8} />
                                </kbd>
                            )}
                            <button
                                type="button"
                                className={`tb-home-star${starred ? ' is-starred' : ''}${poppedStarId === id ? ' is-pop' : ''}`}
                                aria-label={starred ? tUi("取消常用星标") : tUi("设为常用并置顶")}
                                aria-pressed={starred}
                                title={starred ? tUi("取消常用星标") : tUi("设为常用并置顶")}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    toggleStar(id);
                                }}
                            >
                                <ToolboxStarGlyph filled={starred} />
                            </button>
                            <span className="tb-home-open-chevron" aria-hidden>
                                <ChevronRight size={14} strokeWidth={1.6} />
                            </span>
                        </span>
                    </>
                ) : (
                    <>
                        <div className="tb-home-card-top">
                            <span className="tb-home-mark" aria-hidden>
                                <Icon size={18} strokeWidth={1.4} />
                            </span>
                            <span className="tb-home-actions">
                                {opts.isTopSearchHit && (
                                    <kbd className="tb-home-enter-hint" aria-hidden>
                                        <CornerDownLeft size={11} strokeWidth={1.8} />
                                    </kbd>
                                )}
                                {!opts.isPinnedSurface && (
                                    <span className="tb-home-open-arrow" aria-hidden>
                                        <ArrowUpRight size={14} strokeWidth={1.5} />
                                    </span>
                                )}
                                <button
                                    type="button"
                                    className={`tb-home-star${starred ? ' is-starred' : ''}${poppedStarId === id ? ' is-pop' : ''}`}
                                    aria-label={starred ? tUi("取消常用星标") : tUi("设为常用并置顶")}
                                    aria-pressed={starred}
                                    title={starred ? tUi("取消常用星标") : tUi("设为常用并置顶")}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        toggleStar(id);
                                    }}
                                >
                                    <ToolboxStarGlyph filled={starred} />
                                </button>
                            </span>
                        </div>
                        <span className="tb-home-copy">
                            <span className="tb-home-copy-title">
                                <strong>{tUi(label)}</strong>
                                {opts.showCategory && <em className="tb-home-card-cat">{tUi(sectionTitle)}</em>}
                            </span>
                            <small>{tUi(description)}</small>
                        </span>
                    </>
                )}
            </div>
        );
    };

    const formatCount = (n: number) => String(n).padStart(2, '0');

    return (
        <section ref={rootRef} className={`tb-home ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi("工具")}>
            <svg width="0" height="0" aria-hidden style={{ position: 'absolute', pointerEvents: 'none' }}>
                <defs>
                    <linearGradient id="tb-star-titanium-grad" x1="15%" y1="5%" x2="85%" y2="95%">
                        <stop offset="0%" stopColor="#FFFFFF" />
                        <stop offset="50%" stopColor="#DCE2EE" />
                        <stop offset="100%" stopColor="#8B96AC" />
                    </linearGradient>
                </defs>
            </svg>
            <div className="tb-home-inner">
                <header className="tb-home-head">
                    <div className="tb-home-title">
                        <h1>{headerTitle}</h1>
                        <p>{headerSubtitle}</p>
                    </div>
                    <div className="tb-home-controls">
                        <div className={`tb-home-search${isSearching ? ' has-value' : ''}`}>
                            <Search size={14} strokeWidth={1.65} aria-hidden />
                            <input
                                ref={searchInputRef}
                                type="search"
                                value={query}
                                placeholder={tUi("搜索工具…")}
                                aria-label={tUi("搜索工具")}
                                onFocus={() => setSearchFocused(true)}
                                onBlur={() => setSearchFocused(false)}
                                onChange={(event) => setQuery(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === 'Escape') {
                                        if (query) {
                                            event.preventDefault();
                                            setQuery('');
                                        } else {
                                            event.currentTarget.blur();
                                        }
                                    } else if (event.key === 'Enter' && isSearching && searchResults[0]) {
                                        event.preventDefault();
                                        handleOpen(searchResults[0].id);
                                    }
                                }}
                            />
                            {isSearching ? (
                                <button
                                    type="button"
                                    className="tb-home-search-clear"
                                    aria-label={tUi("清除搜索")}
                                    onClick={() => {
                                        setQuery('');
                                        searchInputRef.current?.focus();
                                    }}
                                >
                                    <X size={13} strokeWidth={1.8} />
                                </button>
                            ) : (
                                !searchFocused && <kbd className="tb-home-search-kbd" aria-hidden>/</kbd>
                            )}
                        </div>
                        <div className="tb-home-view-switch" role="group" aria-label={tUi("视图模式")}>
                            <button
                                type="button"
                                aria-label={tUi("卡片视图")}
                                title={tUi("卡片视图")}
                                aria-pressed={viewMode === 'grid'}
                                onClick={() => handleViewMode('grid')}
                            >
                                <LayoutGrid size={14} strokeWidth={1.65} />
                            </button>
                            <button
                                type="button"
                                aria-label={tUi("列表视图")}
                                title={tUi("列表视图")}
                                aria-pressed={viewMode === 'list'}
                                onClick={() => handleViewMode('list')}
                            >
                                <List size={14} strokeWidth={1.65} />
                            </button>
                        </div>
                    </div>
                </header>

                <div className="tb-home-bar">
                    <nav className="tb-home-tabs" aria-label={tUi("工具分类筛选")}>
                        <button
                            type="button"
                            className={`tb-home-tab${!isSearching && activeCategory === 'all' ? ' is-active' : ''}`}
                            aria-current={!isSearching && activeCategory === 'all' ? 'true' : undefined}
                            onClick={() => selectCategory('all')}
                        >
                            <span>{tUi("全部")}</span>
                            <em className="tb-home-tab-count">{total}</em>
                        </button>
                        {starredItems.length > 0 && (
                            <button
                                type="button"
                                className={`tb-home-tab tb-home-tab--starred${!isSearching && activeCategory === 'starred' ? ' is-active' : ''}`}
                                aria-current={!isSearching && activeCategory === 'starred' ? 'true' : undefined}
                                onClick={() => selectCategory('starred')}
                            >
                                <span className="tb-home-tab-star" aria-hidden>
                                    <ToolboxStarGlyph filled />
                                </span>
                                <span>{tUi("常用")}</span>
                                <em className="tb-home-tab-count">{formatCount(starredItems.length)}</em>
                            </button>
                        )}
                        {recentItems.length > 0 && (
                            <button
                                type="button"
                                className={`tb-home-tab${!isSearching && activeCategory === 'recent' ? ' is-active' : ''}`}
                                aria-current={!isSearching && activeCategory === 'recent' ? 'true' : undefined}
                                onClick={() => selectCategory('recent')}
                            >
                                <Clock size={12.5} strokeWidth={1.65} className="tb-home-tab-icon" aria-hidden />
                                <span>{tUi("最近")}</span>
                                <em className="tb-home-tab-count">{formatCount(recentItems.length)}</em>
                            </button>
                        )}
                        <span className="tb-home-tab-sep" aria-hidden />
                        {sections.map((section) => {
                            const active = !isSearching && activeCategory === section.id;
                            return (
                                <button
                                    key={section.id}
                                    type="button"
                                    className={`tb-home-tab tb-home-tab--${section.id}${active ? ' is-active' : ''}`}
                                    aria-current={active ? 'true' : undefined}
                                    onClick={() => selectCategory(section.id)}
                                >
                                    <span className="tb-home-tab-dot" aria-hidden />
                                    <span>{tUi(section.title)}</span>
                                    <em className="tb-home-tab-count">{formatCount(section.items.length)}</em>
                                </button>
                            );
                        })}
                    </nav>
                </div>

                <div className="tb-home-content">
                    {isSearching ? (
                        searchResults.length > 0 ? (
                            <section className="tb-home-section" aria-label={tUi("搜索结果")}>
                                <div className={collectionClass(searchResults.length, { dense: true })}>
                                    {searchResults.map((entry, index) => renderToolItem(entry, {
                                        keyPrefix: 'search',
                                        showCategory: true,
                                        isTopSearchHit: searchFocused && index === 0,
                                    }))}
                                </div>
                            </section>
                        ) : (
                            <div className="tb-home-empty" role="status">
                                <span className="tb-home-empty-icon" aria-hidden>
                                    <Search size={18} strokeWidth={1.45} />
                                </span>
                                <p>{tUi("没有找到匹配「{0}」的工具", query.trim())}</p>
                                <button
                                    type="button"
                                    className="tb-home-empty-btn"
                                    onClick={() => {
                                        setQuery('');
                                        searchInputRef.current?.focus();
                                    }}
                                >
                                    {tUi("清除搜索")}
                                </button>
                            </div>
                        )
                    ) : activeCategory === 'starred' ? (
                        <section className="tb-home-section tb-home-section--starred" aria-label={tUi("常用工具")}>
                            <div className={collectionClass(starredItems.length, { dense: true })}>
                                {starredItems.map((entry) => renderToolItem(entry, {
                                    keyPrefix: 'starred',
                                    showCategory: true,
                                    isPinnedSurface: true,
                                }))}
                            </div>
                        </section>
                    ) : activeCategory === 'recent' ? (
                        <section className="tb-home-section" aria-label={tUi("最近使用")}>
                            <div className="tb-home-section-head">
                                <div className="tb-home-section-title">
                                    <Clock size={12.5} strokeWidth={1.65} className="tb-home-section-icon" aria-hidden />
                                    <h2>{tUi("最近使用")}</h2>
                                    <span className="tb-home-section-en" aria-hidden>RECENTLY USED</span>
                                </div>
                                <span className="tb-home-section-rule" aria-hidden />
                                <div className="tb-home-section-right">
                                    <button type="button" className="tb-home-section-action" onClick={clearRecent}>
                                        {tUi("清空记录")}
                                    </button>
                                </div>
                            </div>
                            <div className={collectionClass(recentItems.length, { dense: true })}>
                                {recentItems.map((entry) => renderToolItem(entry, {
                                    keyPrefix: 'recent',
                                    showCategory: true,
                                }))}
                            </div>
                        </section>
                    ) : activeSection ? (
                        <section className={`tb-home-section tb-home-section--${activeSection.id}`} aria-labelledby={activeSection.headingId}>
                            <div className="tb-home-section-head">
                                <div className="tb-home-section-title">
                                    <span className="tb-home-section-dot" aria-hidden />
                                    <h2 id={activeSection.headingId}>{tUi(activeSection.title)}</h2>
                                    <span className="tb-home-section-en" aria-hidden>{activeSection.en}</span>
                                </div>
                                <span className="tb-home-section-rule" aria-hidden />
                                <div className="tb-home-section-right">
                                    <span className="tb-home-section-count">{formatCount(activeSection.items.length)}</span>
                                </div>
                            </div>
                            <div className={collectionClass(activeSection.items.length, { dense: true })}>
                                {activeSection.items.map((item) => {
                                    const entry = toolIndex.get(item.id);
                                    return entry ? renderToolItem(entry) : null;
                                })}
                            </div>
                        </section>
                    ) : (
                        <>
                            {starredItems.length > 0 && (
                                <section className="tb-home-section tb-home-section--starred" aria-labelledby="tb-starred-heading">
                                    <div className="tb-home-section-head">
                                        <div className="tb-home-section-title">
                                            <span className="tb-home-section-star" aria-hidden>
                                                <ToolboxStarGlyph filled />
                                            </span>
                                            <h2 id="tb-starred-heading">{tUi("常用工具")}</h2>
                                            <span className="tb-home-section-en" aria-hidden>PINNED FAVORITES</span>
                                        </div>
                                        <span className="tb-home-section-rule" aria-hidden />
                                        <div className="tb-home-section-right">
                                            <span className="tb-home-section-count">{formatCount(starredItems.length)}</span>
                                            {starredItems.length > OVERVIEW_SECTION_LIMIT && (
                                                <button type="button" className="tb-home-section-action" onClick={() => selectCategory('starred')}>
                                                    <span>{tUi("查看全部")}</span>
                                                    <ChevronRight size={12.5} strokeWidth={1.75} aria-hidden />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    <div className={collectionClass(Math.min(starredItems.length, OVERVIEW_SECTION_LIMIT))}>
                                        {starredItems.slice(0, OVERVIEW_SECTION_LIMIT).map((entry) => renderToolItem(entry, {
                                            keyPrefix: 'pinned',
                                            showCategory: true,
                                            isPinnedSurface: true,
                                        }))}
                                    </div>
                                </section>
                            )}

                            {sections.map((section) => {
                                const capped = section.items.length > OVERVIEW_SECTION_LIMIT;
                                const previewItems = capped ? section.items.slice(0, OVERVIEW_SECTION_LIMIT) : section.items;
                                return (
                                    <section
                                        key={section.id}
                                        className={`tb-home-section tb-home-section--${section.id}`}
                                        aria-labelledby={section.headingId}
                                    >
                                        <div className="tb-home-section-head">
                                            <div className="tb-home-section-title">
                                                <span className="tb-home-section-dot" aria-hidden />
                                                <h2 id={section.headingId}>{tUi(section.title)}</h2>
                                                <span className="tb-home-section-en" aria-hidden>{section.en}</span>
                                            </div>
                                            <span className="tb-home-section-rule" aria-hidden />
                                            <div className="tb-home-section-right">
                                                <span className="tb-home-section-count">
                                                    {capped ? `${formatCount(previewItems.length)} / ${formatCount(section.items.length)}` : formatCount(section.items.length)}
                                                </span>
                                                {capped && (
                                                    <button
                                                        type="button"
                                                        className="tb-home-section-action"
                                                        onClick={() => selectCategory(section.id)}
                                                    >
                                                        <span>{tUi("查看全部")}</span>
                                                        <ChevronRight size={12.5} strokeWidth={1.75} aria-hidden />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                        <div className={collectionClass(previewItems.length)}>
                                            {previewItems.map((item) => {
                                                const entry = toolIndex.get(item.id);
                                                return entry ? renderToolItem(entry) : null;
                                            })}
                                        </div>
                                    </section>
                                );
                            })}
                        </>
                    )}
                </div>
            </div>
        </section>
    );
});

type PatchLayer = { id: string; name: string; content: string; bounds: { x: number; y: number; width: number; height: number }; opacity: number; visible: boolean; mask?: string };
type Snap = { preview: string; source: string; label: string; mask: string; selection: CropSelection | null; maskActive: boolean; patches: PatchLayer[]; baseMask?: string; recordChange?: { item: ResultItem; index: number; restore: boolean } };
type ResultItem = { id: string; url: string; source: string; label: string; patches?: PatchLayer[] };
type Tool = 'move' | 'select' | 'brush' | 'eraser';

function ratioNumber(token: string): number | null {
    if (token === 'free') return null;
    const [w, h] = token.split(':').map(Number);
    return w > 0 && h > 0 ? w / h : null;
}

function dragRect(ax: number, ay: number, bx: number, by: number, ratio: number | null, maxW: number, maxH: number): CropSelection {
    let x2 = bx;
    let y2 = by;
    if (ratio) y2 = ay + Math.sign(by - ay || 1) * Math.abs(bx - ax) / ratio;
    const left = Math.min(ax, x2);
    const top = Math.min(ay, y2);
    const x = Math.max(0, Math.min(left, maxW));
    const y = Math.max(0, Math.min(top, maxH));
    return { x, y, width: Math.max(0, Math.min(Math.abs(x2 - ax), maxW - x)), height: Math.max(0, Math.min(Math.abs(y2 - ay), maxH - y)), shape: 'rect' };
}

function referenceGuide(count: number): string {
    if (count <= 0) return '';
    return `【图片说明】第一张输入图片是待修改原图；提示词中的图片1${count > 1 ? `至图片${count}` : ''}，依次指后续 ${count} 张额外参考图。\n`;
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
    } catch { /* 展示失败时仍把原引用交给生成 */ }
    return url;
}

function maskPayload(canvas: HTMLCanvasElement, feather: number) {
    const width = canvas.width;
    const height = canvas.height;
    const src = canvas.getContext('2d');
    if (!src || !width || !height) return null;
    const pixels = src.getImageData(0, 0, width, height);
    let hit = false;
    for (let i = 3; i < pixels.data.length; i += 4) {
        if (pixels.data[i] > 8) { hit = true; break; }
    }
    if (!hit) return null;
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    const binary = ctx.createImageData(width, height);
    for (let i = 0; i < pixels.data.length; i += 4) {
        const on = pixels.data[i + 3] > 8 ? 255 : 0;
        binary.data[i] = binary.data[i + 1] = binary.data[i + 2] = on;
        binary.data[i + 3] = 255;
    }
    ctx.putImageData(binary, 0, 0);
    const target = feather > 0 ? document.createElement('canvas') : out;
    if (feather > 0) {
        target.width = width;
        target.height = height;
        const soft = target.getContext('2d');
        if (!soft) return null;
        soft.filter = `blur(${Math.min(120, feather)}px)`;
        soft.drawImage(out, 0, 0);
    }
    return { mask: (target.toDataURL('image/png').split(',')[1] || ''), width, height };
}

export function StudioToolboxPage({ screen, setScreen, apiConfigs, runEditImage, history, setHistory }: { screen: ToolboxScreen; setScreen: Dispatch<SetStateAction<ToolboxScreen>>; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>> }) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const view = useStudioShellValue('view');
    const surface = useSyncExternalStore(subscribeStudioToolboxImage, getStudioToolboxSurface, getStudioToolboxServerSurface);
    const [imageLabel, setImageLabel] = useState('');
    const [tool, setTool] = useState<Tool>('select');
    const [previewUrl, setPreviewUrl] = useState('');
    const [sourceUrl, setSourceUrl] = useState('');
    const [natural, setNatural] = useState({ w: 0, h: 0 });
    const [viewport, setViewport] = useState({ w: 800, h: 600 });
    const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 1 });
    const { zoom, ...pan } = camera;
    const cameraRef = useRef(camera);
    cameraRef.current = camera;
    const [panning, setPanning] = useState(false);
    const [showHistory, setShowHistory] = useState(false);
    const [historyLimit, setHistoryLimit] = useState(80);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [removedHistory, setRemovedHistory] = useState<{ item: HistoryItem; index: number } | null>(null);
    const [showImages, setShowImages] = useState(true);
    const [showLayers, setShowLayers] = useState(true);
    const [patches, setPatches] = useState<PatchLayer[]>([]);
    const [selectedLayerId, setSelectedLayerId] = useState('base');
    const [baseMask, setBaseMask] = useState('');
    const [baseVisible, setBaseVisible] = useState(true);
    const [baseOpacity, setBaseOpacity] = useState(100);
    const layerUploadRef = useRef<HTMLInputElement>(null);
    const [generatingBounds, setGeneratingBounds] = useState<CropSelection | null>(null);
    const patchesRef = useRef<PatchLayer[]>([]);
    const selectedRef = useRef('base');
    const maskCanvases = useRef(new Map<string, HTMLCanvasElement>());
    patchesRef.current = patches;
    selectedRef.current = selectedLayerId;
    const [selection, setSelection] = useState<CropSelection | null>(null);
    const [selectionRatio, setSelectionRatio] = useState<(typeof SELECTION_RATIOS)[number]>('free');
    const [maskActive, setMaskActive] = useState(false);
    const [brushSize, setBrushSize] = useState(32);
    const [opacity, setOpacity] = useState(100);
    const [feather, setFeather] = useState(24);
    const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
    const [prompt, setPrompt] = useState('');
    const [refs, setRefs] = useState<string[]>([]);
    const [modelId, setModelId] = useState('');
    const [ratio, setRatio] = useState('Auto');
    const [resolution, setResolution] = useState('2K');
    const [count, setCount] = useState(1);
    const [platformGroup, setPlatformGroup] = useState(PLATFORM_GROUP_AUTO);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [format, setFormat] = useState<'png' | 'jpg' | 'webp' | 'psd'>('png');
    const [results, setResults] = useState<ResultItem[]>([]);
    const [activeId, setActiveId] = useState<string | null>(null);
    const [past, setPast] = useState<Snap[]>([]);
    const [future, setFuture] = useState<Snap[]>([]);
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState(0);
    const [status, setStatus] = useState('');
    const viewportRef = useRef<HTMLDivElement>(null);
    const paintRef = useRef<HTMLCanvasElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const refFileRef = useRef<HTMLInputElement>(null);
    const promptRef = useRef<HTMLTextAreaElement>(null);
    const imageRevision = useRef(0);
    const pendingMask = useRef('');
    const sizedFor = useRef('');
    const seenRequest = useRef(0);
    const seenCatalog = useRef(surface.catalog);
    const seenReopen = useRef(surface.reopen);
    const screenRef = useRef(screen);
    screenRef.current = screen;
    const busyRef = useRef(false);
    const drag = useRef<{ kind: 'pan' | 'select' | 'paint' | 'layer'; x: number; y: number; px: number; py: number; id?: string } | null>(null);
    const live = useRef({ previewUrl, sourceUrl, selection, maskActive, tool, brushSize, opacity, feather, selectionRatio, natural });
    live.current = { previewUrl, sourceUrl, selection, maskActive, tool, brushSize, opacity, feather, selectionRatio, natural };
    const actions = useRef({ generate: () => {}, undo: () => {}, redo: () => {}, clearMask: () => {} });

    const models = useMemo(
        () => buildEditImageConfigList(apiConfigs.filter((item) => item.enabled !== false)),
        [apiConfigs],
    );
    const config = models.find((item) => item.id === modelId);
    useOpenRouterSendPlatform();
    const thirdParty = !!config && shouldShowGatewayKeyPicker(config, apiConfigManager.getGlobalBaseUrl());
    const ratioOptions = useMemo(() => {
        const options = getRatiosForModel(modelId);
        return options.length ? options : [...EDIT_IMAGE_RATIO_OPTIONS];
    }, [modelId]);
    const resolutionOptions = useMemo(() => getResolutionsForModel(modelId), [modelId]);
    const recommendedRatio = selection && selection.width >= 8 && selection.height >= 8 && !maskActive
        ? findNearestRatioLabel(selection.width, selection.height, ratioOptions) : null;
    const imageHistory = useMemo(() => history.filter(item => item.type === 'image'), [history]);
    const fit = natural.w > 0 ? Math.min(1, Math.max(1, viewport.w - 96) / natural.w, Math.max(1, viewport.h - 120) / natural.h) : 1;
    const frameW = Math.max(1, Math.round((natural.w || 1) * (natural.w ? fit : 1)));
    const frameH = Math.max(1, Math.round((natural.h || 1) * (natural.h ? fit : 1)));
    const matchedId = results.find((item) => item.url === previewUrl && item.source === sourceUrl)?.id;
    const currentId = activeId && results.some((item) => item.id === activeId) ? activeId : matchedId;
    const resetView = () => {
        cameraRef.current = { x: 0, y: 0, zoom: 1 };
        setCamera(cameraRef.current);
    };

    const capture = (): Snap => ({
        preview: live.current.previewUrl,
        source: live.current.sourceUrl,
        label: imageLabel,
        mask: paintRef.current?.toDataURL('image/png') || '',
        selection: live.current.selection,
        maskActive: live.current.maskActive,
        patches: patchesRef.current.map((layer) => ({ ...layer, bounds: { ...layer.bounds } })),
        baseMask,
    });
    const paintMask = (url: string) => {
        const canvas = paintRef.current;
        if (!canvas) { pendingMask.current = url; return; }
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
        if (!url || !ctx) return;
        const img = new Image();
        img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        img.src = url;
    };
    const restore = (snap: Snap) => {
        imageRevision.current++;
        const same = snap.preview === live.current.previewUrl;
        pendingMask.current = snap.mask;
        setPreviewUrl(snap.preview);
        setSourceUrl(snap.source);
        setImageLabel(snap.label);
        if (snap.recordChange) {
            const { item, index, restore: reinsert } = snap.recordChange;
            setResults(list => {
                if (!reinsert) return list.filter(entry => entry.id !== item.id);
                if (list.some(entry => entry.id === item.id)) return list;
                const next = [...list];
                next.splice(Math.min(index, next.length), 0, item);
                return next;
            });
        }
        setSelection(snap.selection);
        setMaskActive(snap.maskActive);
        maskCanvases.current.clear();
        setPatches(snap.patches || []);
        setBaseMask(snap.baseMask || '');
        setSelectedLayerId(snap.patches?.slice(-1)[0]?.id || 'base');
        if (same) paintMask(snap.mask);
    };
    const pushUndo = () => {
        const snap = capture();
        setPast((items) => [...items.slice(-29), snap]);
        setFuture([]);
    };
    const replaceImage = (preview: string, source: string, remember: boolean, keepView = false) => {
        imageRevision.current++;
        if (remember && live.current.previewUrl) pushUndo();
        pendingMask.current = '';
        setMaskActive(false);
        setSelection(null);
        maskCanvases.current.clear();
        setPatches([]);
        setBaseMask('');
        setBaseVisible(true);
        setBaseOpacity(100);
        setSelectedLayerId('base');
        setPreviewUrl(preview);
        setSourceUrl(source);
        if (!keepView) resetView();
    };
    actions.current.undo = () => setPast((items) => {
        const snap = items[items.length - 1];
        if (!snap) return items;
        setFuture((next) => [{ ...capture(), recordChange: snap.recordChange && { ...snap.recordChange, restore: !snap.recordChange.restore } }, ...next].slice(0, 30));
        restore(snap);
        return items.slice(0, -1);
    });
    actions.current.redo = () => setFuture((items) => {
        const snap = items[0];
        if (!snap) return items;
        setPast((next) => [...next, { ...capture(), recordChange: snap.recordChange && { ...snap.recordChange, restore: !snap.recordChange.restore } }].slice(-30));
        restore(snap);
        return items.slice(1);
    });
    actions.current.clearMask = () => {
        const canvas = paintRef.current;
        if (!canvas || !live.current.maskActive) return;
        pushUndo();
        canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
        setMaskActive(false);
    };

    useEffect(() => {
        setModelId((current) => (current && models.some((item) => item.id === current) ? current : resolveEditImageDefaultModelId(models) || ''));
    }, [models]);
    useEffect(() => {
        if (!modelId) return;
        setRatio((current) => resolveEditImageUiRatio(modelId, current));
        setResolution((current) => resolveEditImageUiResolution(modelId, current));
    }, [modelId]);
    useEffect(() => {
        const el = viewportRef.current;
        if (!el) return;
        const sync = () => setViewport({ w: el.clientWidth, h: el.clientHeight });
        sync();
        const observer = new ResizeObserver(sync);
        observer.observe(el);
        const onWheel = (event: WheelEvent) => {
            if (!live.current.previewUrl || drag.current) return;
            event.preventDefault();
            const rect = el.getBoundingClientRect();
            const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1);
            cameraRef.current = zoomCanvasViewAtOrigin(cameraRef.current, Math.exp(-delta * TRACKPAD_ZOOM_EXP_SENSITIVITY),
                event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2,
                { minZoom: 0.2, maxZoom: 6 });
            setCamera(cameraRef.current);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => { observer.disconnect(); el.removeEventListener('wheel', onWheel); };
    }, [screen, previewUrl, view]);
    useEffect(() => {
        // 清理已移除功能保存的目录和连接状态。
        try {
            localStorage.removeItem('qdm_studio_connector_source_root');
            localStorage.removeItem('qdm_studio_connector_probes');
        } catch { /* 存储不可用时不影响工具 */ }
    }, []);
    useEffect(() => {
        if (surface.catalog === seenCatalog.current) return;
        seenCatalog.current = surface.catalog;
        setScreen('home');
    }, [surface]);
    useLayoutEffect(() => {
        if (surface.reopen === seenReopen.current) return;
        seenReopen.current = surface.reopen;
        const id = surface.activeTool?.id;
        if (id) setScreen(id as ToolboxScreen);
    }, [surface]);
    useEffect(() => { setActiveDropdown(null); }, [screen, view, tool]);
    useEffect(() => {
        const request = surface.request;
        if (!request || request.id === seenRequest.current) return;
        seenRequest.current = request.id;
        setScreen('edit');
        setImageLabel('当前图片');
        void (async () => {
            const preview = await displayable(request.previewUrl || request.sourceUrl);
            const source = request.sourceUrl || request.previewUrl;
            replaceImage(preview, source, true);
            const item = { id: `src-${request.id}`, url: preview, source, label: '当前图片' };
            setResults((list) => [item, ...list.filter((entry) => entry.id !== item.id)]);
            setActiveId(item.id);
            setStatus('');
        })();
    }, [surface]);
    useEffect(() => {
        if (view !== 'toolbox') return;
        const onKey = (event: KeyboardEvent) => {
            if (screenRef.current !== 'edit') return;
            const target = event.target as HTMLElement | null;
            const typing = !!target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.isContentEditable);
            if (event.key === 'Escape') {
                setShowHistory(false);
                setActiveDropdown(null);
                return;
            }
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                event.preventDefault();
                actions.current.generate();
                return;
            }
            if (typing) return;
            const key = event.key.toLowerCase();
            if ((event.ctrlKey || event.metaKey) && key === 'z') {
                event.preventDefault();
                if (event.shiftKey) actions.current.redo();
                else actions.current.undo();
            } else if (key === 'v') setTool('move');
            else if (key === 'm') setTool('select');
            else if (key === 'b') setTool('brush');
            else if (key === 'e') setTool('eraser');
            else if (key === 'delete' || key === 'backspace') actions.current.clearMask();
        };
        const onPaste = (event: ClipboardEvent) => {
            if (screenRef.current === 'image-upscale' || screenRef.current === 'map-border-expand' || screenRef.current === 'sketch-ui-psd' || DESIGN_TOOLS.some(item => item.id === screenRef.current)) return;
            const file = Array.from(event.clipboardData?.files || []).find((item) => item.type.startsWith('image/'));
            if (!file) return;
            event.preventDefault();
            loadFile(file);
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('paste', onPaste);
        return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('paste', onPaste); };
    }, [view]);

    const selectedPatch = () => patchesRef.current.find((layer) => layer.id === selectedRef.current) || null;
    const ensureLayerMask = (layer: PatchLayer) => {
        const cached = maskCanvases.current.get(layer.id);
        if (cached) return cached;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(layer.bounds.width));
        canvas.height = Math.max(1, Math.round(layer.bounds.height));
        const ctx = canvas.getContext('2d');
        if (ctx) {
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            if (layer.mask) {
                const image = new Image();
                image.onload = () => { ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(image, 0, 0, canvas.width, canvas.height); };
                image.src = layer.mask;
            }
        }
        maskCanvases.current.set(layer.id, canvas);
        return canvas;
    };
    const stampLayer = (layer: PatchLayer, point: { x: number; y: number }) => {
        const canvas = ensureLayerMask(layer);
        const ctx = canvas.getContext('2d');
        const frame = paintRef.current?.getBoundingClientRect();
        if (!ctx || !frame) return;
        const scale = frame.width > 0 ? (paintRef.current?.width || layer.bounds.width) / frame.width : 1;
        const radius = Math.max(1, live.current.brushSize * scale / 2);
        const soft = Math.max(0, live.current.feather * scale);
        const alpha = Math.max(0.05, live.current.opacity / 100);
        const lx = point.x - layer.bounds.x;
        const ly = point.y - layer.bounds.y;
        ctx.save();
        ctx.globalCompositeOperation = live.current.tool === 'eraser' ? 'destination-out' : 'source-over';
        const shade = ctx.createRadialGradient(lx, ly, Math.max(0, radius - soft), lx, ly, radius + soft);
        shade.addColorStop(0, live.current.tool === 'eraser' ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`);
        shade.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = shade;
        ctx.beginPath();
        ctx.arc(lx, ly, radius + soft, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        const mask = canvas.toDataURL('image/png');
        setPatches((list) => list.map((item) => item.id === layer.id ? { ...item, mask } : item));
    };
    const rasterMask = (width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) => {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width));
        canvas.height = Math.max(1, Math.round(height));
        const ctx = canvas.getContext('2d');
        if (!ctx) return '';
        paint(ctx);
        if (feather <= 0) return canvas.toDataURL('image/png');
        const soft = document.createElement('canvas');
        soft.width = canvas.width;
        soft.height = canvas.height;
        const softCtx = soft.getContext('2d');
        if (!softCtx) return canvas.toDataURL('image/png');
        softCtx.filter = `blur(${feather}px)`;
        softCtx.drawImage(canvas, 0, 0);
        return soft.toDataURL('image/png');
    };
    const applySelectionMask = () => {
        const active = selectedPatch();
        const painted = maskActive ? paintRef.current : null;
        if (!selection && !painted) {
            if (selectedLayerId === 'base' && baseMask) { pushUndo(); setBaseMask(''); setStatus('已清除选中图层蒙版'); return; }
            if (active?.mask) {
                pushUndo();
                maskCanvases.current.delete(active.id);
                setPatches((list) => list.map((item) => item.id === active.id ? { ...item, mask: undefined } : item));
                setStatus('已清除选中图层蒙版');
                return;
            }
            setStatus('请先绘制蒙版或框选区域');
            return;
        }
        pushUndo();
        if (!active) {
            setBaseMask(rasterMask(natural.w, natural.h, (ctx) => {
                ctx.fillStyle = '#fff';
                if (selection) ctx.fillRect(selection.x, selection.y, selection.width, selection.height);
                else if (painted) ctx.drawImage(painted, 0, 0);
            }));
        } else {
            const url = rasterMask(active.bounds.width, active.bounds.height, (ctx) => {
                ctx.fillStyle = '#fff';
                if (selection) ctx.fillRect(selection.x - active.bounds.x, selection.y - active.bounds.y, selection.width, selection.height);
                else if (painted) ctx.drawImage(painted, active.bounds.x, active.bounds.y, active.bounds.width, active.bounds.height, 0, 0, active.bounds.width, active.bounds.height);
            });
            maskCanvases.current.delete(active.id);
            setPatches((list) => list.map((item) => item.id === active.id ? { ...item, mask: url } : item));
        }
        setSelection(null);
        setStatus('已应用到选中图层蒙版');
    };
    const addUploadedLayer = (file: File) => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => {
            const id = crypto.randomUUID();
            pushUndo();
            setPatches((list) => [...list, { id, name: file.name.replace(/\.[a-z0-9]+$/i, '') || '新图层', content: url, bounds: { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight }, opacity: 100, visible: true }]);
            setSelectedLayerId(id);
            setShowLayers(true);
        };
        image.src = url;
    };
    const pointOf = (event: ReactPointerEvent<HTMLDivElement>) => {
        const canvas = paintRef.current;
        const rect = (canvas || event.currentTarget).getBoundingClientRect();
        const width = canvas?.width || live.current.natural.w;
        const height = canvas?.height || live.current.natural.h;
        return {
            x: Math.max(0, Math.min(width, (event.clientX - rect.left) / rect.width * width)),
            y: Math.max(0, Math.min(height, (event.clientY - rect.top) / rect.height * height)),
        };
    };
    const stroke = (from: { x: number; y: number }, to: { x: number; y: number }, dot = false) => {
        const canvas = paintRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        const rect = canvas.getBoundingClientRect();
        const scale = rect.width > 0 ? canvas.width / rect.width : 1;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(1, live.current.brushSize * scale);
        ctx.globalAlpha = live.current.tool === 'eraser' ? 1 : live.current.opacity / 100;
        ctx.globalCompositeOperation = live.current.tool === 'eraser' ? 'destination-out' : 'source-over';
        ctx.strokeStyle = 'rgba(255,45,45,1)';
        ctx.fillStyle = 'rgba(255,45,45,1)';
        ctx.beginPath();
        if (dot) {
            ctx.arc(to.x, to.y, ctx.lineWidth / 2, 0, Math.PI * 2);
            ctx.fill();
        } else {
            ctx.moveTo(from.x, from.y);
            ctx.lineTo(to.x, to.y);
            ctx.stroke();
        }
        ctx.restore();
        setMaskActive(true);
    };
    const onFrameDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!previewUrl || !shouldAcceptCanvasPanButton(event.button, event.pointerType)) return;
        if ((event.target as HTMLElement).closest('button')) return;
        event.preventDefault();
        setShowHistory(false);
        event.currentTarget.setPointerCapture(event.pointerId);
        const point = pointOf(event);
        const insideFrame = (event.target as HTMLElement).closest('.tb-frame');
        const activeLayer = selectedPatch();
        if (insideFrame && live.current.tool === 'move' && activeLayer && point.x >= activeLayer.bounds.x && point.y >= activeLayer.bounds.y && point.x <= activeLayer.bounds.x + activeLayer.bounds.width && point.y <= activeLayer.bounds.y + activeLayer.bounds.height) {
            drag.current = { kind: 'layer', id: activeLayer.id, x: point.x, y: point.y, px: activeLayer.bounds.x, py: activeLayer.bounds.y };
            return;
        }
        if (insideFrame && (live.current.tool === 'eraser' || live.current.tool === 'brush') && activeLayer) {
            pushUndo();
            drag.current = { kind: 'paint', x: point.x, y: point.y, px: 0, py: 0, id: activeLayer.id };
            stampLayer(activeLayer, point);
            return;
        }
        if (!insideFrame || live.current.tool === 'move' || event.altKey || event.button === 1) {
            drag.current = { kind: 'pan', x: event.clientX, y: event.clientY, px: cameraRef.current.x, py: cameraRef.current.y };
            setPanning(true);
            setCursor(null);
            return;
        }
        if (live.current.tool === 'select') {
            drag.current = { kind: 'select', x: point.x, y: point.y, px: 0, py: 0 };
            setSelection(dragRect(point.x, point.y, point.x, point.y, ratioNumber(live.current.selectionRatio), live.current.natural.w, live.current.natural.h));
            return;
        }
        pushUndo();
        drag.current = { kind: 'paint', x: point.x, y: point.y, px: 0, py: 0 };
        stroke(point, point, true);
    };
    const onFrameMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        if ((tool === 'brush' || tool === 'eraser') && ((event.target as HTMLElement).closest('.tb-frame') || drag.current?.kind === 'paint') && drag.current?.kind !== 'pan') setCursor({ x: event.clientX, y: event.clientY });
        else setCursor(null);
        const current = drag.current;
        if (!current) return;
        if (current.kind === 'pan') {
            cameraRef.current = { ...cameraRef.current, x: current.px + event.clientX - current.x, y: current.py + event.clientY - current.y };
            setCamera(cameraRef.current);
            return;
        }
        const point = pointOf(event);
        if (current.kind === 'layer' && current.id) {
            const dx = point.x - current.x;
            const dy = point.y - current.y;
            setPatches((list) => list.map((layer) => layer.id === current.id ? { ...layer, bounds: { ...layer.bounds, x: current.px + dx, y: current.py + dy } } : layer));
            return;
        }
        if (current.kind === 'paint' && current.id) {
            const layer = patchesRef.current.find((item) => item.id === current.id);
            if (layer) stampLayer(layer, point);
            drag.current = { ...current, x: point.x, y: point.y };
            return;
        }
        if (current.kind === 'select') {
            const next = dragRect(current.x, current.y, point.x, point.y, ratioNumber(live.current.selectionRatio), live.current.natural.w, live.current.natural.h);
            live.current.selection = next;
            setSelection(next);
            return;
        }
        stroke({ x: current.x, y: current.y }, point);
        drag.current = { ...current, x: point.x, y: point.y };
    };
    const onFrameUp = () => {
        const drawn = live.current.selection;
        if (drag.current?.kind === 'select' && drawn && (drawn.width < 8 || drawn.height < 8)) {
            live.current.selection = null;
            setSelection(null);
        }
        drag.current = null;
        setPanning(false);
        setCursor(null);
    };

    const remember = (preview: string, source: string, label: string) => {
        const item = { id: crypto.randomUUID(), url: preview, source, label: label.slice(0, 24) || '图片' };
        setResults((list) => [item, ...list].slice(0, 40));
        setActiveId(item.id);
    };
    const openCanvas = (item: ResultItem) => {
        if (item.id === currentId) { setShowLayers(true); setTool('move'); return; }
        const leaving = patchesRef.current.map((layer) => ({ ...layer, bounds: { ...layer.bounds } }));
        setResults((list) => list.map((entry) => entry.id === currentId ? { ...entry, patches: leaving } : entry));
        replaceImage(item.url, item.source, true);
        setImageLabel(item.label);
        setPatches(item.patches || []);
        setSelectedLayerId(item.patches?.slice(-1)[0]?.id || 'base');
        setActiveId(item.id);
    };
    const addBlankCanvas = () => {
        const label = `画布 ${results.length + 1}`;
        const id = crypto.randomUUID();
        const leaving = patchesRef.current.map((layer) => ({ ...layer, bounds: { ...layer.bounds } }));
        setResults((list) => [...list.map((entry) => entry.id === currentId ? { ...entry, patches: leaving } : entry), { id, url: '', source: '', label }]);
        replaceImage('', '', true);
        setImageLabel(label);
        setActiveId(id);
    };
    const deleteRecord = (item: ResultItem) => {
        const snapshot: Snap = { ...capture(), recordChange: { item, index: results.indexOf(item), restore: true } };
        setPast(list => [...list.slice(-29), snapshot]);
        setFuture([]);
        const remaining = results.filter(entry => entry.id !== item.id);
        setResults(remaining);
        if (item.id === currentId) {
            const next = remaining[Math.min(results.indexOf(item), remaining.length - 1)];
            replaceImage(next?.url || '', next?.source || '', false);
            setImageLabel(next?.label || '');
            setPatches(next?.patches || []);
            setActiveId(next?.id || null);
        }
        setStatus('已删除改图记录，可按 Ctrl + Z 撤销');
    };
    const deleteHistoryRecord = (item: HistoryItem) => {
        setRemovedHistory({ item, index: history.indexOf(item) });
        setHistory(list => list.filter(entry => entry.id !== item.id));
        setStatus('已删除生成记录');
    };
    const restoreHistoryRecord = () => {
        if (!removedHistory) return;
        const { item, index } = removedHistory;
        untombstoneLiveHistoryItems([item]);
        setHistory(list => {
            if (list.some(entry => entry.id === item.id)) return list;
            const next = [...list];
            next.splice(Math.min(index, next.length), 0, item);
            return next;
        });
        setRemovedHistory(null);
        setStatus('已恢复生成记录');
    };
    const loadFile = (file: File) => {
        if (!file.type.startsWith('image/')) return;
        const url = URL.createObjectURL(file);
        replaceImage(url, url, true);
        const label = file.name || '上传图片';
        setImageLabel(label);
        setScreen('edit');
        remember(url, url, label);
        setStatus('');
    };
    const addRefs = (files: FileList | null) => {
        const images = Array.from(files || []).filter((file) => file.type.startsWith('image/'));
        if (!images.length) return;
        setRefs((current) => [...current, ...images.map((file) => URL.createObjectURL(file))].slice(0, EDIT_IMAGE_MAX_REFERENCES));
    };
    const useHistoryImage = async (item: HistoryItem) => {
        if (loadingHistory || item.status !== 'completed') return;
        setLoadingHistory(true);
        try {
            const media = await resolveHistoryItemForInputImageCanvas(item);
            if (!media) throw new Error('这张历史图片暂时无法读取');
            const source = String(media.settings._ossRemoteUrl || media.settings._blobUrl || media.content);
            if (!live.current.previewUrl) {
                const preview = await displayable(source);
                replaceImage(preview, source, true);
                setImageLabel(item.prompt || '历史图片');
                remember(preview, source, item.prompt || '历史图片');
            } else {
                const reference = await displayable(source);
                setRefs(current => current.includes(reference) ? current : [...current, reference].slice(0, EDIT_IMAGE_MAX_REFERENCES));
            }
            setShowHistory(false);
            setStatus('已载入历史图片');
        } catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
        finally { setLoadingHistory(false); }
    };
    const insertReference = (index: number) => {
        const input = promptRef.current;
        const start = input?.selectionStart ?? prompt.length;
        const end = input?.selectionEnd ?? start;
        const text = `@${index + 1} `;
        setPrompt(`${prompt.slice(0, start)}${text}${prompt.slice(end)}`.slice(0, 2000));
        requestAnimationFrame(() => { input?.focus(); input?.setSelectionRange(start + text.length, start + text.length); });
    };
    const removeReference = (index: number) => {
        setRefs(list => list.filter((_, i) => i !== index));
        setPrompt(text => text.replace(PROMPT_REFERENCE_TOKEN_REGEX, token => {
            const position = parsePromptReferenceTokenPosition(token, refs.map((_, index) => ({ mediaType: 'image', position1Based: index + 1 })));
            return position === index + 1 ? '' : position && position > index + 1 ? `@${position - 1}` : token;
        }));
    };

    const generate = async () => {
        if (busyRef.current) return;
        if (!live.current.previewUrl || !live.current.sourceUrl) { setStatus('先上传或从画布打开一张图片'); return; }
        if (!config) { setStatus('未找到可用的绘画模型，请先在设置里接入'); return; }
        busyRef.current = true;
        setBusy(true);
        setProgress(6);
        setStatus(count > 1 ? `生成中 1/${count}` : '生成中');
        const source = live.current.sourceUrl;
        const revision = imageRevision.current;
        const size = { ...live.current.natural };
        const referenceImages = [...refs];
        const promptText = prompt.trim();
        const promptForApi = expandPromptReferenceTags(promptText, referenceImages.map(() => ({ type: 'image' as const })));
        const region = !live.current.maskActive && live.current.selection && live.current.selection.width >= 8 && live.current.selection.height >= 8 && live.current.natural.w > 0
            ? { ...live.current.selection } : null;
        const generationRatio = region && (!ratio || ratio.toLowerCase() === 'auto')
            ? findNearestRatioLabel(region.width, region.height, ratioOptions) : ratio;
        const painted = !region && live.current.maskActive && paintRef.current ? maskPayload(paintRef.current, live.current.feather) : null;
        const settings: Record<string, unknown> = {
            selectedModel: config.id, model: config.id, ratio: generationRatio, resolution: resolution || '2K', useAsyncMode: true,
            genUseAliyunOss: isGlobalOssUploadEnabled(), platformGroup: thirdParty ? platformGroup : undefined,
        };
        if (isGptImage2OfficialSizeUiModel(config.id)) {
            settings.gptImage2AspectRatio = generationRatio;
            settings.gptImage2Resolution = resolution || '2K';
        }
        let historyId = '';
        if (region) setGeneratingBounds({ ...region });
        try {
            const fullSource = region ? await displayable(source) : source;
            // 选区来自屏幕预览；原图可能是尺寸更大的 OSS 图片。
            const original = region ? await defaultEditImageExecutionIO.dimensions(fullSource) : null;
            const originalWidth = original?.width || size.w;
            const originalHeight = original?.height || size.h;
            const fullRegion = region ? { ...region, x: region.x * originalWidth / size.w, y: region.y * originalHeight / size.h,
                width: region.width * originalWidth / size.w, height: region.height * originalHeight / size.h } : null;
            const viewBounds = region ? { x: region.x, y: region.y, width: region.width, height: region.height } : null;
            let lastPreview = '';
            let lastSource = '';
            let regionUndoPushed = false;
            for (let index = 0; index < count; index += 1) {
                historyId = crypto.randomUUID();
                const startedAt = Date.now();
                const label = promptText || (region ? '局部改图' : '改图结果');
                const pending: HistoryItem = { id: historyId, type: 'image', url: '', prompt: label,
                    time: new Date(startedAt).toLocaleTimeString(), timestamp: startedAt, startTime: startedAt,
                    status: 'generating', progress: 6, modelName: config.provider || config.modelName || config.id,
                    sourceNodeId: 'studio-toolbox', ratio: generationRatio };
                setHistory(list => [pending, ...(isGlobalOssUploadEnabled() ? list : list.slice(0, 99))]);
                const updateProgress = (value: number) => {
                    setProgress(Math.round(((index + value / 100) / count) * 100));
                    const id = pending.id;
                    setHistory(list => list.map(item => item.id === id ? { ...item, progress: value } : item));
                };
                setStatus(count > 1 ? `生成中 ${index + 1}/${count}` : '生成中');
                let resolved;
                if (fullRegion) {
                    const result = await executeEditImage({
                        source: fullSource, refs: referenceImages, prompt: promptForApi || '局部改图', config, ratio: generationRatio, resolution: resolution || '2K',
                        platformGroup: thirdParty ? platformGroup : undefined, settings, historyId, nodeId: 'studio-toolbox',
                        region: { selection: fullRegion, naturalWidth: originalWidth, naturalHeight: originalHeight, replaceTargetWithRefs: isEditImageRefReplaceIntent(promptForApi, referenceImages.length), exactSelection: true },
                    }, { ...defaultEditImageExecutionIO, run: runEditImage, resolveMedia: displayable,
                        // 先拼回原图，再按现有本地/OSS 策略保存最终结果。
                        resolveResult: async ({ apiUrl }) => ({ displayUrl: apiUrl, layerContent: apiUrl, historyExtras: {} }),
                    }, () => true, updateProgress);
                    if (!result) throw new Error('改图未返回图片');
                    if (!result.bounds) throw new Error('缺少选区位置，无法拼回原图');
                    const patchUrl = await displayable(result.resolved.layerContent);
                    const placed = { x: fullRegion.x, y: fullRegion.y, width: fullRegion.width, height: fullRegion.height };
                    const merged = await mergeEditImageLayersToContentRef(fullSource, originalWidth, originalHeight, 100,
                        [{ content: patchUrl, bounds: placed, opacity: 100, visible: true, fit: 'fill' }]);
                    resolved = await resolveEditImageResultForDownstream({ apiUrl: await displayable(merged.contentRef), taskId: historyId,
                        nodeId: 'studio-toolbox', fallbackWidth: merged.width, fallbackHeight: merged.height });
                    if (imageRevision.current === revision) {
                        if (!regionUndoPushed) { pushUndo(); regionUndoPushed = true; }
                        setPatches((list) => [...list, {
                            id: historyId, name: (promptText || '改图结果').slice(0, 24), content: patchUrl,
                            bounds: viewBounds || placed,
                            opacity: 100, visible: true,
                        }]);
                        setSelectedLayerId(historyId);
                        setShowLayers(true);
                    }
                } else {
                    const urls = await runEditImage(source, `${referenceGuide(referenceImages.length)}${promptForApi || (painted ? '只修改蒙版标出的区域' : '自然改图')}`, config, generationRatio, resolution || '2K', {
                        refImages: referenceImages,
                        markerMasks: painted ? [{ nodeId: `toolbox-mask-${Date.now()}`, mask: painted.mask, width: painted.width, height: painted.height }] : undefined,
                        platformGroup: thirdParty ? platformGroup : undefined,
                        genUseAliyunOss: isGlobalOssUploadEnabled(),
                        sourceSettings: settings,
                        onProgress: updateProgress,
                    });
                    const url = urls?.[0];
                    if (!url) throw new Error('改图完成但未返回图片地址');
                    const dimensions = await defaultEditImageExecutionIO.dimensions(url);
                    resolved = await resolveEditImageResultForDownstream({ apiUrl: url, taskId: historyId, nodeId: 'studio-toolbox', fallbackWidth: dimensions.width, fallbackHeight: dimensions.height });
                }
                lastPreview = await displayable(resolved.layerContent || resolved.displayUrl);
                lastSource = resolved.layerContent || resolved.displayUrl;
                const completed: HistoryItem = { ...pending, ...resolved.historyExtras, url: resolved.displayUrl,
                    status: 'completed', progress: 100, width: resolved.width, height: resolved.height, durationMs: Date.now() - startedAt };
                setHistory(list => list.map(item => item.id === pending.id ? completed : item));
                scheduleHistoryThumbnailSave(pending.id, resolved.displayUrl, setHistory);
            }
            if (imageRevision.current === revision && !fullRegion) {
                const nextLabel = promptText.slice(0, 24) || '改图结果';
                setResults((list) => list.map((item) => item.source === source || item.url === source ? { ...item, url: lastPreview, source: lastSource, label: nextLabel } : item));
                replaceImage(lastPreview, lastSource, true, false);
                setImageLabel(nextLabel);
            }
            setStatus('完成');
            setProgress(100);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            setStatus(message);
            setHistory(list => list.map(item => item.id === historyId && item.status === 'generating' ? { ...item, status: 'failed', errorMsg: message } : item));
        } finally {
            busyRef.current = false;
            setBusy(false);
            setGeneratingBounds(null);
        }
    };
    actions.current.generate = () => { void generate(); };

    const loadExportImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('导出图片读取失败'));
        image.src = src;
    });
    const paintDocument = async (fillBackground: boolean) => {
        const base = await loadExportImage(previewUrl);
        const width = base.naturalWidth || natural.w;
        const height = base.naturalHeight || natural.h;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建导出画布');
        const plates: { name: string; canvas: HTMLCanvasElement; opacity: number; visible: boolean }[] = [];
        const plate = () => {
            const layerCanvas = document.createElement('canvas');
            layerCanvas.width = width;
            layerCanvas.height = height;
            return layerCanvas;
        };
        if (baseVisible) {
            const layerCanvas = plate();
            const layerCtx = layerCanvas.getContext('2d');
            if (layerCtx) {
                layerCtx.globalAlpha = baseOpacity / 100;
                layerCtx.drawImage(base, 0, 0, width, height);
                if (baseMask) {
                    const maskImage = await loadExportImage(baseMask);
                    layerCtx.globalCompositeOperation = 'destination-in';
                    layerCtx.drawImage(maskImage, 0, 0, width, height);
                }
            }
            plates.push({ name: imageLabel || '原图', canvas: layerCanvas, opacity: baseOpacity / 100, visible: true });
            if (fillBackground) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height); }
            ctx.drawImage(layerCanvas, 0, 0);
        } else if (fillBackground) {
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, width, height);
        }
        for (const layer of patches) {
            const layerCanvas = plate();
            const layerCtx = layerCanvas.getContext('2d');
            if (layerCtx && layer.visible !== false) {
                const image = await loadExportImage(layer.content);
                layerCtx.globalAlpha = layer.opacity / 100;
                layerCtx.drawImage(image, layer.bounds.x, layer.bounds.y, layer.bounds.width, layer.bounds.height);
                if (layer.mask) {
                    const maskImage = await loadExportImage(layer.mask);
                    layerCtx.globalCompositeOperation = 'destination-in';
                    layerCtx.drawImage(maskImage, layer.bounds.x, layer.bounds.y, layer.bounds.width, layer.bounds.height);
                }
            }
            plates.push({ name: layer.name, canvas: layerCanvas, opacity: layer.opacity / 100, visible: layer.visible !== false });
            if (layer.visible !== false) ctx.drawImage(layerCanvas, 0, 0);
        }
        return { canvas, plates };
    };
    const saveBlob = (blob: Blob, filename: string) => {
        const href = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = href;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(href), 1500);
    };
    const download = async () => {
        if (!previewUrl) return;
        const label = format === 'psd' ? 'PSD（分层）' : format.toUpperCase();
        const pending = toastLoading(`正在导出 ${label}…`, 12);
        try {
            const { canvas, plates } = await paintDocument(format === 'jpg');
            const filename = `改图-${Date.now()}.${format === 'jpg' ? 'jpg' : format}`;
            const blob = format === 'psd'
                ? encodeLayeredPsd(canvas.width, canvas.height, plates.map((layer) => {
                    const data = layer.canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
                    if (!data) throw new Error('读取图层像素失败');
                    return { name: layer.name, pixels: data, opacity: layer.opacity, visible: layer.visible };
                }), canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data || (() => { throw new Error('读取合成像素失败'); })())
                : await new Promise<Blob>((resolve, reject) => canvas.toBlob((file) => file ? resolve(file) : reject(new Error('导出编码失败')), format === 'jpg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png', 0.92));
            let savedPath = '';
            try {
                const { saveToDisk } = await import('../../utils/nativeStore');
                savedPath = await saveToDisk(blob, filename);
            } catch {
                saveBlob(blob, filename);
            }
            removeToast(pending);
            const hint = savedPath
                ? `文件已保存到「${savedPath}」`
                : downloadFolderHint(localStorage.getItem('qiaodoumayi_download_directory'), navigator.userAgent);
            const message = `下载完成！已导出 ${label}\n${hint}`;
            toastCanvasNotice(message, { duration: 6000, noticeKey: 'download' });
            setStatus(message.replace('\n', ' · '));
        } catch (error) {
            removeToast(pending);
            const message = error instanceof Error ? error.message : '导出失败，请换一张本地图片后再试';
            toastCanvasNotice(message, { type: 'error', duration: 5000, noticeKey: 'download' });
            setStatus(message);
        }
    };
    const mergeLayers = async () => {
        if (!previewUrl || !patches.length) return;
        try {
            pushUndo();
            const { canvas } = await paintDocument(false);
            const url = canvas.toDataURL('image/png');
            setPreviewUrl(url);
            setSourceUrl(url);
            setPatches([]);
            setBaseMask('');
            setBaseOpacity(100);
            setBaseVisible(true);
            setSelectedLayerId('base');
            setStatus('已合并为当前画布');
        } catch (error) {
            setStatus(error instanceof Error ? error.message : '合并图层失败');
        }
    };

    const modeLabel = maskActive ? '红色区域会改，其余保持' : selection && selection.width >= 8 ? `选区 ${Math.round(selection.width)} × ${Math.round(selection.height)}` : '整图改图';
    return (
        <>
            <div className={screen === 'home' ? 'tb-home-slot' : 'tb-home-slot is-away'} aria-hidden={screen === 'home' ? undefined : true}>
                <ToolboxHome onOpen={setScreen} />
            </div>
            {screen === 'edit' && (
        <section className="studio-toolbox" aria-label={tUi("改图")} data-studio-workspace="toolbox" onDragOver={(event) => { event.preventDefault(); event.stopPropagation(); }} onDrop={(event) => { event.preventDefault(); event.stopPropagation(); const file = event.dataTransfer.files?.[0]; if (file) loadFile(file); }}>
            <div className="tb-body">
                <div className="tb-stage">
                    <header className="tb-stage-head">
                        <button type="button" className="tb-leave" title={tUi("返回工具")} aria-label={tUi("返回工具")} onClick={() => { setShowHistory(false); setScreen('home'); }}><ArrowLeft size={15} /></button>
                        <span className="tb-stage-title">{tUi("改图")}</span>
                        <div className="tb-edit-tabs" role="tablist" aria-label={tUi("改图历史")}>
                            {results.map((item) => <button key={item.id} type="button" role="tab" aria-selected={item.id === currentId} className={`tb-edit-tab${item.id === currentId ? ' is-active' : ''}`} title={item.label || tUi("未命名")} onClick={() => openCanvas(item)}>
                                <span>{item.label || tUi("未命名")}</span>
                                <span className="tb-edit-tab-close" role="button" aria-label={tUi("关闭 {0}", item.label || '未命名')} onClick={(event) => { event.stopPropagation(); deleteRecord(item); }}><X size={12} /></span>
                            </button>)}
                            <button type="button" className="tb-edit-tab-add" title={tUi("新建改图")} aria-label={tUi("新建改图")} onClick={addBlankCanvas}><Plus size={14} /></button>
                        </div>
                    </header>
                    <aside className="tb-rail" aria-label={tUi("图片切换")}>
                        <button type="button" className={`tb-rail-button${showHistory ? ' is-on' : ''}`} title={tUi("生成历史")} aria-label={tUi("生成历史")} aria-expanded={showHistory} aria-controls="tb-history-panel" onClick={() => setShowHistory((value) => !value)}><History size={17} /></button>
                        <button type="button" className={`tb-rail-button${showLayers ? ' is-on' : ''}`} title={tUi("图层")} aria-label={tUi("图层")} aria-expanded={showLayers} aria-controls="tb-layers" onClick={() => setShowLayers((value) => !value)}><Layers2 size={17} /></button>
                        <button type="button" className={`tb-rail-button${showImages ? ' is-on' : ''}`} title={tUi("图片列表")} aria-label={tUi("图片列表")} aria-expanded={showImages} aria-controls="tb-image-strip" onClick={() => setShowImages((value) => !value)}><Layers size={17} />{results.length > 0 ? <span className="tb-badge">{results.length}</span> : null}</button>
                        {showImages ? <div className="tb-image-strip" id="tb-image-strip">
                            <div className="tb-image-scroll">
                                {results.map((item, index) => <div className="tb-image-entry" key={item.id}>
                                    <button type="button" className={`tb-image-thumb${item.id === currentId ? ' is-current' : ''}`} title={`${index + 1} · ${item.label}`} aria-label={tUi("切换图片 {0}：{1}", index + 1, item.label)} aria-pressed={item.id === currentId} onClick={() => openCanvas(item)}>{item.url ? <img src={item.url} alt="" /> : <span>{tUi("空")}</span>}<span>{index + 1}</span></button>
                                    <button type="button" className="tb-image-delete" title={tUi("删除这条改图记录")} aria-label={tUi("删除改图记录 {0}：{1}", index + 1, item.label)} onClick={() => deleteRecord(item)}><X size={10} /></button>
                                </div>)}
                            </div>
                            <button type="button" className="tb-add-image" title={tUi("上传新图片")} aria-label={tUi("上传新图片")} onClick={() => fileRef.current?.click()}><Plus size={18} /></button>
                            <button type="button" className="tb-add-image" title={tUi("新建空白画布")} aria-label={tUi("空白画布")} onClick={addBlankCanvas}><SquareDashed size={14} /></button>
                            {currentId && <button type="button" className="tb-add-image tb-delete-current" title={tUi("删除当前改图记录")} aria-label={tUi("删除当前改图记录")} onClick={() => { const item = results.find(entry => entry.id === currentId); if (item) deleteRecord(item); }}><Trash2 size={14} /></button>}
                        </div> : null}
                    </aside>
                    {showLayers && previewUrl && !showHistory ? <aside className="tb-layers" id="tb-layers" aria-label={tUi("图层")}>
                        <div className="tb-layers-head"><strong>{tUi("图层")}</strong><button type="button" title={tUi("合并所有图层为当前画布")} aria-label={tUi("合并图层")} disabled={!patches.length} onClick={() => void mergeLayers()}><Layers2 size={14} /></button></div>
                        <button type="button" className="tb-layer-upload" onClick={() => layerUploadRef.current?.click()}>{tUi("+ 上传新图层")}</button>
                        {generatingBounds ? <div className="tb-layer-row is-busy">
                            <span />
                            <span className="tb-layer-mark" aria-hidden><Loader2 size={16} /></span>
                            <div><strong>{tUi("生成中")}</strong><small>{Math.round(generatingBounds.width)}×{Math.round(generatingBounds.height)}</small><small>X:{Math.round(generatingBounds.x)} Y:{Math.round(generatingBounds.y)}</small></div>
                            <span />
                        </div> : null}
                        {[...patches].reverse().map((layer) => <div className={`tb-layer-row is-region${selectedLayerId === layer.id ? ' is-on' : ''}${layer.visible === false ? ' is-hidden' : ''}`} key={layer.id} onClick={() => setSelectedLayerId(layer.id)}>
                            <button type="button" aria-label={layer.visible === false ? tUi("显示图层") : tUi("隐藏图层")} onClick={(event) => { event.stopPropagation(); setPatches((list) => list.map((item) => item.id === layer.id ? { ...item, visible: item.visible === false } : item)); }}>{layer.visible === false ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                            <img src={layer.content} alt="" style={layer.mask ? { WebkitMaskImage: `url(${layer.mask})`, maskImage: `url(${layer.mask})`, WebkitMaskSize: '100% 100%', maskSize: '100% 100%' } : undefined} />
                            <div><strong>{layer.name}</strong><small>{layer.mask ? tUi("已蒙版 · ") : ''}{Math.round(layer.bounds.width)}×{Math.round(layer.bounds.height)} · X:{Math.round(layer.bounds.x)} Y:{Math.round(layer.bounds.y)}</small>
                                <label><input aria-label={tUi("{0}透明度", layer.name)} type="range" min={0} max={100} value={layer.opacity} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onChange={(event) => { const value = Number(event.target.value); setPatches((list) => list.map((item) => item.id === layer.id ? { ...item, opacity: value } : item)); }} /><span>{layer.opacity}%</span></label>
                            </div>
                            <button type="button" aria-label={tUi("删除图层 {0}", layer.name)} title={tUi("删除图层")} onClick={(event) => { event.stopPropagation(); pushUndo(); maskCanvases.current.delete(layer.id); setPatches((list) => list.filter((item) => item.id !== layer.id)); if (selectedLayerId === layer.id) setSelectedLayerId('base'); }}><Trash2 size={14} /></button>
                        </div>)}
                        <div className={`tb-layer-row${selectedLayerId === 'base' ? ' is-on' : ''}${baseVisible ? '' : ' is-hidden'}`} onClick={() => setSelectedLayerId('base')}>
                            <button type="button" aria-label={baseVisible ? tUi("隐藏原图") : tUi("显示原图")} onClick={(event) => { event.stopPropagation(); setBaseVisible((value) => !value); }}>{baseVisible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
                            <img src={previewUrl} alt="" />
                            <div><strong>{imageLabel || tUi("原图")}</strong><small>{baseMask ? tUi("已蒙版 · ") : ''}{natural.w || 0}×{natural.h || 0} · X:0 Y:0</small>
                                <label><input aria-label={tUi("原图透明度")} type="range" min={0} max={100} value={baseOpacity} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onChange={(event) => setBaseOpacity(Number(event.target.value))} /><span>{baseOpacity}%</span></label>
                            </div>
                            <button type="button" aria-label={tUi("原图已锁定")} title={tUi("原图已锁定")} disabled><Lock size={14} /></button>
                        </div>
                    </aside> : null}
                    {showHistory ? <aside className="tb-history" id="tb-history-panel" aria-label={tUi("生成历史列表")}>
                        <div className="tb-history-head"><strong>{tUi("生成历史 ")}<small>{imageHistory.length}</small></strong><button type="button" aria-label={tUi("收起生成历史")} onClick={() => setShowHistory(false)}><X size={14} /></button></div>
                        <p className="tb-history-note">{tUi("与画布共用历史，点击")}{previewUrl ? tUi("添加为参考") : tUi("载入改图")}</p>
                        <div className="tb-history-list">
                            {imageHistory.length === 0 ? <p className="tb-empty-note">{tUi("完成的绘画作品会出现在这里。")}</p> : imageHistory.slice(0, historyLimit).map((item) => (
                                <div className="tb-history-entry" key={item.id}><button type="button" className="tb-history-use" aria-label={tUi("引用历史：{0}", item.prompt || '生成作品')} disabled={item.status !== 'completed' || loadingHistory || (!!previewUrl && refs.length >= EDIT_IMAGE_MAX_REFERENCES)} onClick={() => void useHistoryImage(item)}>
                                    {item.status === 'completed' ? <StudioGenerationMedia entry={{ id: item.id, createdAt: 0, mediaType: 'image', content: item.url, originalUrl: item.originalUrl || item.url, thumbnailUrl: item.thumbnailUrl || item.url, assetId: item._assetId, generatedImages: [] }} /> : <span className="tb-history-state">{item.status === 'generating' ? tUi("生成中 {0}%", Math.round(item.progress)) : tUi("生成失败")}</span>}
                                    <small>{item.prompt || tUi("生成作品")}</small>
                                </button><button type="button" className="tb-history-delete" title={tUi("删除共用生成历史中的记录")} aria-label={tUi("删除生成记录：{0}", item.prompt || '生成作品')} disabled={item.status === 'generating'} onClick={() => deleteHistoryRecord(item)}><Trash2 size={12} /></button></div>
                            ))}
                            {imageHistory.length > historyLimit && <button type="button" className="tb-history-more" onClick={() => setHistoryLimit(value => value + 80)}>{tUi("加载更多")}</button>}
                        </div>
                    </aside> : null}
                    <div ref={viewportRef} className={`tb-viewport${panning ? ' is-panning' : ''}`} onPointerDown={onFrameDown} onPointerMove={onFrameMove} onPointerUp={onFrameUp} onPointerCancel={onFrameUp} onLostPointerCapture={onFrameUp} onPointerLeave={() => setCursor(null)}>
                        {previewUrl ? (
                            <div className="tb-world" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
                                <div className={`tb-frame${tool === 'brush' || tool === 'eraser' ? ' is-paint' : ''}`} style={{ width: frameW, height: frameH, cursor: tool === 'move' ? 'grab' : tool === 'select' ? 'crosshair' : 'none' }}>
                                    <img src={previewUrl} alt={tUi("改图原图")} draggable={false} style={{ opacity: baseVisible ? baseOpacity / 100 : 0, WebkitMaskImage: baseMask ? `url(${baseMask})` : undefined, maskImage: baseMask ? `url(${baseMask})` : undefined, WebkitMaskSize: '100% 100%', maskSize: '100% 100%' }} onLoad={(event) => {
                                        const img = event.currentTarget;
                                        const w = img.naturalWidth;
                                        const h = img.naturalHeight;
                                        setNatural({ w, h });
                                        const canvas = paintRef.current;
                                        if (!canvas || !w || !h) return;
                                        const key = `${previewUrl}|${w}|${h}`;
                                        const mask = pendingMask.current;
                                        if (sizedFor.current === key && !mask) return;
                                        sizedFor.current = key;
                                        canvas.width = w;
                                        canvas.height = h;
                                        pendingMask.current = '';
                                        if (!mask) return;
                                        const ctx = canvas.getContext('2d');
                                        const paint = new Image();
                                        paint.onload = () => ctx?.drawImage(paint, 0, 0, w, h);
                                        paint.src = mask;
                                    }} />
                                    <canvas ref={paintRef} />
                                    {patches.map((layer) => layer.visible === false ? null : <img key={layer.id} className={`tb-patch${selectedLayerId === layer.id ? ' is-on' : ''}`} src={layer.content} alt="" style={{ left: `${layer.bounds.x / (natural.w || 1) * 100}%`, top: `${layer.bounds.y / (natural.h || 1) * 100}%`, width: `${layer.bounds.width / (natural.w || 1) * 100}%`, height: `${layer.bounds.height / (natural.h || 1) * 100}%`, opacity: layer.opacity / 100, WebkitMaskImage: layer.mask ? `url(${layer.mask})` : undefined, maskImage: layer.mask ? `url(${layer.mask})` : undefined, WebkitMaskSize: '100% 100%', maskSize: '100% 100%' }} />)}
                                    {generatingBounds ? <div className="tb-gen" style={{ left: `${generatingBounds.x / (natural.w || 1) * 100}%`, top: `${generatingBounds.y / (natural.h || 1) * 100}%`, width: `${generatingBounds.width / (natural.w || 1) * 100}%`, height: `${generatingBounds.height / (natural.h || 1) * 100}%` }}><Loader2 size={22} /></div> : null}
                                    {tool === 'select' && selection && selection.width >= 2 && !generatingBounds ? <div className="tb-sel" style={{ left: `${selection.x / (natural.w || 1) * 100}%`, top: `${selection.y / (natural.h || 1) * 100}%`, width: `${selection.width / (natural.w || 1) * 100}%`, height: `${selection.height / (natural.h || 1) * 100}%` }} /> : null}
                                </div>
                            </div>
                        ) : (
                            <button type="button" className="tb-upload" onClick={() => fileRef.current?.click()}>
                                <span className="tb-upload-mark"><Upload size={25} strokeWidth={1.5} /></span>
                                <strong>{tUi("上传图片开始改图")}</strong>
                                <small>{tUi("拖入图片，或 Ctrl + V 粘贴")}</small>
                                <span className="tb-upload-action"><Plus size={14} />{tUi("选择图片")}</span>
                            </button>
                        )}
                        {cursor && (tool === 'brush' || tool === 'eraser') ? <div className="tb-cursor" style={{ left: cursor.x, top: cursor.y, width: brushSize, height: brushSize }} /> : null}
                    </div>
                    {previewUrl ? <>
                        <button type="button" className="tb-zoom" aria-label={tUi("适应画布")} title={tUi("重置位置并适应画布")} onClick={resetView}><Maximize size={13} /><span>{Math.round(fit * zoom * 100)}%</span></button>
                        <div className="tb-pill tb-size">{natural.w || '—'} × {natural.h || '—'}{tUi(" · 显示 ")}{Math.round(frameW * zoom)} × {Math.round(frameH * zoom)}</div>
                        <div className="tb-pill tb-hint">{tUi(modeLabel)}</div>
                        <div className="tb-export">
                            <NodeParamDropdown scopeId="studio-toolbox" dropdownType="export-format" ariaLabel={tUi("导出格式")} value={format}
                                options={[{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WebP' }, { value: 'psd', label: 'PSD（分层）' }]}
                                isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={(value) => setFormat(value as typeof format)}
                                buttonVariant="bare" menuPlacement="below" minMenuWidth={132} menuClassName="sg-popup" />
                            <button type="button" aria-label={tUi("导出图片")} title={tUi("导出图片")} onClick={() => void download()}><Download size={15} /></button>
                        </div>
                        <button type="button" className="tb-close" aria-label={tUi("关闭图片")} title={tUi("关闭图片")} onClick={() => { replaceImage('', '', true); setImageLabel(''); }}><X size={15} /></button>
                    </> : null}
                    <div className="tb-toolbar" aria-label={tUi("改图工具")}>
                        <button type="button" title={tUi("撤销 Ctrl+Z")} aria-label={tUi("撤销")} disabled={!past.length || busy} onClick={() => actions.current.undo()}><Undo2 size={16} /></button>
                        <button type="button" title={tUi("重做 Ctrl+Shift+Z")} aria-label={tUi("重做")} disabled={!future.length || busy} onClick={() => actions.current.redo()}><Redo2 size={16} /></button>
                        <span className="tb-split" />
                        <button type="button" className={`tb-tool${tool === 'move' ? ' is-on' : ''}`} aria-pressed={tool === 'move'} title={tUi("移动视图 V")} aria-label={tUi("移动视图")} onClick={() => setTool('move')}><Move size={16} /></button>
                        <button type="button" className={`tb-tool${tool === 'select' ? ' is-on' : ''}`} aria-pressed={tool === 'select'} title={tUi("矩形选区 M")} aria-label={tUi("矩形选区")} onClick={() => setTool('select')}><SquareDashed size={16} /></button>
                        <button type="button" className={`tb-tool${tool === 'brush' ? ' is-on' : ''}`} aria-pressed={tool === 'brush'} title={tUi("画笔标出要改的区域 B")} aria-label={tUi("画笔")} onClick={() => setTool('brush')}><Paintbrush size={16} /></button>
                        <button type="button" className={`tb-tool${tool === 'eraser' ? ' is-on' : ''}`} aria-pressed={tool === 'eraser'} title={tUi("擦除选中图层 E")} aria-label={tUi("橡皮")} onClick={() => setTool('eraser')}><Eraser size={16} /></button>
                        <button type="button" title={tUi("应用到选区/图层蒙版")} aria-label={tUi("应用到选区蒙版")} onClick={applySelectionMask}><Blend size={16} /></button>
                        <button type="button" title={tUi("清除涂抹")} aria-label={tUi("清除涂抹")} disabled={!maskActive} onClick={() => actions.current.clearMask()}><Trash2 size={16} /></button>
                        <span className="tb-split" />
                        <label className="tb-range" title={tUi("笔刷大小")}>{tUi("大小 ")}<em>{brushSize}</em><input type="range" min={2} max={180} value={brushSize} onChange={(event) => setBrushSize(Number(event.target.value))} /></label>
                        <label className="tb-range" title={tUi("擦除/还原透明度")}>{tUi("透明度 ")}<em>{opacity}%</em><input type="range" min={10} max={100} value={opacity} onChange={(event) => setOpacity(Number(event.target.value))} /></label>
                        <label className="tb-range" title={tUi("蒙版羽化")}>{tUi("羽化 ")}<em>{feather}</em><input type="range" min={0} max={120} value={feather} onChange={(event) => setFeather(Number(event.target.value))} /></label>
                    </div>
                    {tool === 'select' ? <div className="tb-selection-ratio"><SquareDashed size={13} /><span>{tUi("选区比例")}</span>
                        {recommendedRatio && <button type="button" className="tb-ratio-recommendation" title={tUi("采用推荐的生成比例")} aria-label={tUi("采用推荐比例 {0}", recommendedRatio)} aria-pressed={ratio === recommendedRatio} onClick={() => setRatio(recommendedRatio)}>{tUi("推荐 ")}{recommendedRatio}</button>}
                        <NodeParamDropdown scopeId="studio-toolbox" dropdownType="selection-ratio" ariaLabel={tUi("选区比例")} value={selectionRatio}
                            options={SELECTION_RATIOS.map((value) => ({ value, label: value === 'free' ? '自由' : value }))}
                            isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={(value) => setSelectionRatio(value as (typeof SELECTION_RATIOS)[number])}
                            buttonVariant="bare" menuPlacement="above" minMenuWidth={128} maxMenuHeight={280} menuClassName="sg-popup" />
                    </div> : null}
                </div>
            </div>
            <div className="tb-dock">
                <div className="tb-composer"
                    onPasteCapture={event => { if (Array.from(event.clipboardData.files).some(file => file.type.startsWith('image/'))) { event.preventDefault(); event.stopPropagation(); addRefs(event.clipboardData.files); } }}
                    onDragOver={event => { event.preventDefault(); event.stopPropagation(); }}
                    onDrop={event => { event.preventDefault(); event.stopPropagation(); addRefs(event.dataTransfer.files); }}>
                    <div className="tb-composer-content">
                        <StudioReferenceDeck disabled={refs.length >= EDIT_IMAGE_MAX_REFERENCES} onAdd={() => refFileRef.current?.click()} items={[
                            ...(previewUrl ? [{ id: 'source', title: `${imageLabel || '当前图片'} · 待修改原图`, label: '原图', preview: <img src={previewUrl} alt={tUi("待修改原图")} />,
                                selectLabel: '查看待修改原图', onSelect: resetView, removeLabel: '移除当前图片', onRemove: () => { replaceImage('', '', true); setImageLabel(''); } }] : []),
                            ...refs.map((url, index) => ({ id: `ref-${index}`, title: tUi("参考图 {0}", index + 1), label: `@${index + 1}`, preview: <img src={url} alt={tUi("参考图 {0}", index + 1)} />,
                                selectLabel: `插入参考 ${index + 1}`, onSelect: () => insertReference(index), removeLabel: `移除参考图 ${index + 1}`, onRemove: () => removeReference(index) })),
                        ]} />
                        <textarea ref={promptRef} aria-label={tUi("改图描述")} maxLength={2000} rows={2} value={prompt} placeholder={tUi("描述你想修改的内容…")} onChange={(event) => setPrompt(event.target.value)} />
                    </div>
                    <div className="tb-composer-bar">
                        <div className="tb-composer-left">
                            <button type="button" className="tb-icon" title={tUi("添加参考图")} aria-label={tUi("添加参考图")} disabled={refs.length >= EDIT_IMAGE_MAX_REFERENCES} onClick={() => refFileRef.current?.click()}><Plus size={16} /></button>
                            <button type="button" className="tb-icon" title={tUi("从生成历史添加参考")} aria-label={tUi("参考素材库")} aria-expanded={showHistory} onClick={() => setShowHistory(value => !value)}><ImagePlus size={16} /></button>
                            {models.length ? <ChatModelDropdown scopeId="studio-toolbox" value={modelId} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={setModelId}
                                dropdownType="toolbox-model" logoKind="image" showChannelBar channelKind="gen" buttonVariant="bare" menuPlacement="above"
                                className="tb-model-picker" menuClassName="sg-popup sg-model-popup" menuMaxHeight={330} buttonTitle="选择生成模型" /> : <span className="tb-empty-note">{tUi("未接入绘画模型")}</span>}
                        </div>
                        <button type="button" className="tb-send" aria-label={tUi("生成")} disabled={busy || !previewUrl || !modelId} onClick={() => void generate()}><ArrowUp size={16} /></button>
                    </div>
                </div>
                <div className="tb-params">
                    <StudioGenerationParameters scopeId="studio-toolbox" isDark={isDark} draft={{ kind: 'image', ratio, resolution, count, duration: '' }} model={config}
                        options={{ ratios: ratioOptions, resolutions: resolutionOptions, durations: [] }} counts={[1, 2, 3, 4]}
                        activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onChange={(patch) => {
                            if (patch.ratio !== undefined) setRatio(patch.ratio);
                            if (patch.resolution !== undefined) setResolution(patch.resolution);
                            if (patch.count !== undefined) setCount(patch.count);
                        }} />
                    {thirdParty && config ? <PlatformGroupPicker platformGroup={platformGroup} modelId={config.id} modelConfigId={config.id} modelName={config.modelName || config.id} uiResolution={resolution} isDark={isDark} buttonVariant="bare" menuPlacement="above" menuClassName="sg-popup" onGroupChange={setPlatformGroup} /> : null}
                    <span className="tb-count">{prompt.length}/2000</span>
                </div>
                <div className="tb-footer"><p className="tb-status" role="status">{status || tUi("空白处拖动平移 · 滚轮缩放")}</p>{removedHistory && <button type="button" onClick={restoreHistoryRecord}>{tUi("撤销删除生成记录")}</button>}<span>{tUi("Ctrl + Enter 生成")}</span></div>
                {busy ? <div className="tb-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div> : null}
            </div>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) loadFile(file); event.target.value = ''; }} />
            <input ref={layerUploadRef} type="file" accept="image/*" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) addUploadedLayer(file); event.target.value = ''; }} />
            <input ref={refFileRef} type="file" accept="image/*" multiple hidden onChange={(event) => { addRefs(event.target.files); event.target.value = ''; }} />
        </section>
            )}
        </>
    );
}
