import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ChevronDown,
    ChevronLeft,
    Image as ImageIcon,
    Loader2,
    Pencil,
    Plus,
    RefreshCw,
    RotateCcw,
    Search,
    Trash2,
    Upload,
    X,
} from 'lucide-react';
import { formatMaterialLibraryDisplayName, type MaterialLibraryAsset } from '../../config/materialLibrary';
import type { AiRoleAssetType, AiRoleLibraryAssetRef, AiRoleLibraryItem } from '../../types';
import {
    AI_ROLE_LIBRARY_SYNCED_FROM_MATERIAL_EVENT,
    DEFAULT_CATEGORIES,
    getCategoryLeaves,
    getMainAsset,
    type AiRoleCategoryNode,
    type AiRoleFilterOptionGroup,
} from '../../hooks/useAiRoleLibrary';
import {
    clearAllMaterialPreviewCache,
    getMaterialPreviewCachedUrl,
    setMaterialPreviewCachedUrl,
} from '../../utils/aiRoleMaterialPreviewCache';
import './PoseReferenceSidebar.css';
import './AiRoleLibrary.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export { clearAllMaterialPreviewCache, invalidateMaterialPreviewCache } from '../../utils/aiRoleMaterialPreviewCache';

export const DETAIL_ATTRIBUTE_KEYS = [
    '大类',
    '时代',
    '性别',
    '年龄段',
    '物种',
    '体格',
    '身高',
    '肤色',
    '发长',
    '发色',
    '气质',
] as const;

export const TOP_FILTER_KEYS = ['性别', '年龄段', '物种', '体格', '身高', '发长', '气质'] as const;

export const ASSET_TYPE_OPTIONS: { key: AiRoleAssetType; label: string }[] = [
    { key: 'main', label: '主图' },
    { key: 'front', label: '正面' },
    { key: 'side', label: '侧面' },
    { key: 'back', label: '背面' },
    { key: 'expression', label: '表情' },
    { key: 'detail', label: '细节' },
    { key: 'other', label: '其他' },
];

/** 详情拼图：主图优先占左侧竖位，其余按类型顺序填入 */
const DETAIL_LAYOUT_TYPE_ORDER: Record<AiRoleAssetType, number> = {
    main: 0,
    front: 1,
    side: 2,
    back: 3,
    expression: 4,
    detail: 5,
    other: 6,
};

function sortAssetsForDetailBento(assets: AiRoleLibraryAssetRef[]): AiRoleLibraryAssetRef[] {
    return [...assets].sort(
        (a, b) =>
            (DETAIL_LAYOUT_TYPE_ORDER[a.roleAssetType] ?? 99) - (DETAIL_LAYOUT_TYPE_ORDER[b.roleAssetType] ?? 99)
    );
}

/** 根分类逻辑键（与历史 categoryPath / 树节点 name 一致）；界面展示用 ALL_CATEGORY_LABEL */
const ALL_CATEGORY_KEY = '全部角色';
const ALL_CATEGORY_LABEL = '全部资源';

function toDisplayCategoryName(name: string): string {
    return name === ALL_CATEGORY_KEY ? ALL_CATEGORY_LABEL : name;
}

function toDisplayCategoryPath(path: string[]): string {
    return path.map(toDisplayCategoryName).join('/');
}

type TextPromptState = {
    title: string;
    initialValue: string;
    onConfirm: (value: string) => void;
};

export function roleMatchesCategory(role: AiRoleLibraryItem, category: string): boolean {
    if (category === ALL_CATEGORY_KEY) return true;
    return role.categoryPath.includes(category);
}

function roleMatchesSearch(role: AiRoleLibraryItem, q: string): boolean {
    if (!q.trim()) return true;
    const s = q.trim().toLowerCase();
    const hay = [
        role.name,
        role.description,
        role.demeanorPrompt,
        role.costumePrompt,
        ...role.tags,
        ...role.categoryPath,
        ...Object.values(role.attributes),
    ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
    return hay.includes(s);
}

function roleMatchesFilters(role: AiRoleLibraryItem, filters: Record<string, string[]>): boolean {
    for (const [key, vals] of Object.entries(filters)) {
        if (!vals?.length) continue;
        const hit =
            vals.some((v) => role.attributes[key] === v) || vals.some((v) => role.tags.includes(v));
        if (!hit) return false;
    }
    return true;
}

function pickRoleAsset(
    assets: AiRoleLibraryAssetRef[],
    types: AiRoleAssetType[],
    fallbackFirst = true
): AiRoleLibraryAssetRef | null {
    for (const type of types) {
        const hit = assets.find((asset) => asset.roleAssetType === type);
        if (hit) return hit;
    }
    return fallbackFirst ? assets[0] ?? null : null;
}

function flattenCategoryNames(nodes: AiRoleCategoryNode[]): Set<string> {
    const s = new Set<string>();
    const walk = (arr: AiRoleCategoryNode[]) => {
        for (const n of arr) {
            s.add(n.name);
            if (n.children?.length) walk(n.children);
        }
    };
    walk(nodes);
    return s;
}

const PreviewImage: React.FC<{
    cacheKey: string;
    load: () => Promise<string | null>;
    loadFallback?: () => Promise<string | null>;
    /** 递增后强制跳过缓存、从磁盘重新读预览（与刷新按钮联动） */
    reloadEpoch?: number;
    alt: string;
    className?: string;
    /** 进入滚动可视区后再加载（与生产历史 / 素材库列表一致） */
    lazyLoad?: boolean;
    scrollRootRef?: React.RefObject<HTMLElement | null>;
}> = ({
    cacheKey,
    load,
    loadFallback,
    reloadEpoch = 0,
    alt,
    className,
    lazyLoad = false,
    scrollRootRef,
}) => {
    useUiLanguage();
    const hostRef = useRef<HTMLDivElement>(null);
    const loadRef = useRef(load);
    const loadFallbackRef = useRef(loadFallback);
    loadRef.current = load;
    loadFallbackRef.current = loadFallback;

    const [url, setUrl] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [visible, setVisible] = useState(!lazyLoad);
    const usedFallbackRef = useRef(false);

    useEffect(() => {
        if (!lazyLoad) {
            setVisible(true);
            return;
        }
        setVisible(false);
        const target = hostRef.current;
        if (!target) return;

        const observer = new IntersectionObserver(
            (entries) => {
                setVisible(entries.some((entry) => entry.isIntersecting));
            },
            {
                root: scrollRootRef?.current ?? null,
                rootMargin: '80px 0px',
                threshold: 0.01,
            }
        );
        observer.observe(target);
        return () => observer.disconnect();
    }, [lazyLoad, scrollRootRef, cacheKey]);

    useEffect(() => {
        if (!visible) {
            setLoading(false);
            return;
        }

        let cancelled = false;
        usedFallbackRef.current = false;
        setLoading(true);
        setUrl(null);

        const run = async () => {
            const cached = getMaterialPreviewCachedUrl(cacheKey);
            if (cached) {
                if (!cancelled) {
                    setUrl(cached);
                    setLoading(false);
                }
                return;
            }
            try {
                let u = await loadRef.current();
                if (!u && loadFallbackRef.current) {
                    u = await loadFallbackRef.current();
                }
                if (cancelled) return;
                if (u) {
                    setMaterialPreviewCachedUrl(cacheKey, u);
                    setUrl(u);
                }
            } catch {
                if (!cancelled) setUrl(null);
            } finally {
                if (!cancelled) setLoading(false);
            }
        };
        void run();
        return () => {
            cancelled = true;
        };
    }, [cacheKey, reloadEpoch, visible]);

    const onImgError = useCallback(() => {
        const fbLoader = loadFallbackRef.current;
        if (usedFallbackRef.current || !fbLoader) return;
        void (async () => {
            try {
                const fb = await fbLoader();
                if (!fb || fb === url) return;
                usedFallbackRef.current = true;
                setMaterialPreviewCachedUrl(cacheKey, fb);
                setUrl(fb);
            } catch {
                /* ignore */
            }
        })();
    }, [cacheKey, url]);

    if (!visible || (loading && !url)) {
        return (
            <div ref={hostRef} className="flex h-full w-full items-center justify-center bg-zinc-800/90">
                <Loader2 className="h-5 w-5 shrink-0 animate-spin text-zinc-500" aria-hidden />
            </div>
        );
    }
    if (!url) {
        return <div ref={hostRef} className="h-full w-full bg-zinc-800/90" />;
    }
    return (
        <div ref={hostRef} className="h-full w-full overflow-hidden bg-zinc-950">
            <img src={url} alt={alt} className={className} onError={onImgError} />
        </div>
    );
};

export type AiRoleLibraryFullscreenProps = {
    isOpen: boolean;
    isDark: boolean;
    roles: AiRoleLibraryItem[];
    categories: AiRoleCategoryNode[];
    filterOptions: AiRoleFilterOptionGroup[];
    collapsedCategoryIds: string[];
    imageAssets: MaterialLibraryAsset[];
    loading: boolean;
    saving: boolean;
    error: string | null;
    onClose: () => void;
    /** 关闭资源库并回到素材库 */
    onBackToMaterialLibrary?: () => void;
    onRefresh: () => void | Promise<void>;
    onCreateFromImportedImages: () => Promise<void>;
    onCreateFromExistingAssets: (assets: MaterialLibraryAsset[]) => void;
    onUpdateRole: (id: string, patch: Partial<AiRoleLibraryItem>) => void | Promise<void>;
    onDeleteRole: (id: string) => void;
    onUpdateCategories: (next: AiRoleCategoryNode[]) => void;
    onUpdateFilterOptions: (next: AiRoleFilterOptionGroup[]) => void;
    onUpdateCollapsedCategoryIds: (next: string[]) => void;
    getAssetPreviewUrl: (ref: AiRoleLibraryAssetRef) => Promise<string | null>;
    getAssetPreviewFallbackUrl?: (ref: AiRoleLibraryAssetRef) => Promise<string | null>;
    /** 详情大图：本地原图 / OSS images/（列表网格仍用 getAssetPreviewUrl 缩略图） */
    getAssetOriginalPreviewUrl?: (ref: AiRoleLibraryAssetRef) => Promise<string | null>;
    getMaterialAssetPreviewUrl: (asset: MaterialLibraryAsset) => Promise<string | null>;
    getMaterialAssetPreviewFallbackUrl?: (asset: MaterialLibraryAsset) => Promise<string | null>;
    onApplyToCanvas: (role: AiRoleLibraryItem) => void | Promise<void>;
    onSaved?: () => void;
    renameCategoryById: (id: string, newName: string) => void;
    addCategoryChildById: (parentId: string, childName: string) => void;
    addCategoryEra: (eraName: string) => void;
    deleteCategoryById: (id: string) => void;
    renameFilterOptionValue: (key: string, oldVal: string, newVal: string) => void;
    removeFilterOptionValue: (key: string, value: string) => void;
    addFilterDimension: (key: string, initialValues?: string[]) => void;
};

export const AiRoleLibraryFullscreen: React.FC<AiRoleLibraryFullscreenProps> = ({
    isOpen,
    isDark,
    roles,
    categories,
    filterOptions,
    collapsedCategoryIds,
    imageAssets,
    loading,
    saving,
    error,
    onClose,
    onBackToMaterialLibrary,
    onRefresh,
    onCreateFromImportedImages,
    onCreateFromExistingAssets,
    onUpdateRole,
    onDeleteRole,
    onUpdateCategories,
    onUpdateFilterOptions,
    onUpdateCollapsedCategoryIds,
    getAssetPreviewUrl,
    getAssetPreviewFallbackUrl,
    getAssetOriginalPreviewUrl,
    getMaterialAssetPreviewUrl,
    getMaterialAssetPreviewFallbackUrl,
    onApplyToCanvas,
    onSaved,
    renameCategoryById,
    addCategoryChildById,
    addCategoryEra,
    deleteCategoryById,
    renameFilterOptionValue,
    removeFilterOptionValue,
    addFilterDimension,
}) => {
    useUiLanguage();
    const panelClass = isDark ? 'bg-[#111113] border-zinc-800' : 'bg-white border-zinc-200';
    const subtleText = 'text-zinc-500';
    const selectedChip = isDark ? 'bg-zinc-100 text-zinc-950' : 'bg-zinc-900 text-white';
    const idleChip = isDark
        ? 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
        : 'bg-zinc-200 text-zinc-600 hover:bg-zinc-300 hover:text-zinc-900';

    const [selectedCategory, setSelectedCategory] = useState(ALL_CATEGORY_KEY);
    const [filters, setFilters] = useState<Record<string, string[]>>({});
    const [search, setSearch] = useState('');
    const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
    const [draft, setDraft] = useState<AiRoleLibraryItem | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [pickerSel, setPickerSel] = useState<Set<string>>(new Set());
    const [activeFilterKey, setActiveFilterKey] = useState<string | null>(null);
    const [categorySelectOpen, setCategorySelectOpen] = useState(false);
    const [attributePickKey, setAttributePickKey] = useState<string | null>(null);
    const [textPrompt, setTextPrompt] = useState<TextPromptState | null>(null);
    const [textPromptValue, setTextPromptValue] = useState('');
    const textPromptInputRef = useRef<HTMLInputElement>(null);
    const [confirmDialog, setConfirmDialog] = useState<{
        title: string;
        message: string;
        onConfirm: () => void;
    } | null>(null);
    const [filterAddDraft, setFilterAddDraft] = useState<Record<string, string>>({});
    const filterPanelRef = useRef<HTMLDivElement>(null);
    /** 刷新后递增，驱动 PreviewImage 跳过失效 blob 缓存 */
    const [previewReloadEpoch, setPreviewReloadEpoch] = useState(0);
    const [uiRefreshing, setUiRefreshing] = useState(false);
    const dialogRef = useRef<HTMLDivElement>(null);
    const gridRef = useRef<HTMLDivElement>(null);

    const handleRefresh = useCallback(async () => {
        if (uiRefreshing) return;
        setUiRefreshing(true);
        try {
            clearAllMaterialPreviewCache();
            await onRefresh();
            setPreviewReloadEpoch((n) => n + 1);
        } finally {
            setUiRefreshing(false);
        }
    }, [onRefresh, uiRefreshing]);

    const selectedRole = useMemo(() => roles.find((r) => r.id === selectedRoleId) ?? null, [roles, selectedRoleId]);

    useEffect(() => {
        if (!selectedRole) {
            setDraft(null);
            return;
        }
        setDraft({ ...selectedRole });
    }, [selectedRole]);

    useEffect(() => {
        const onSynced = () => {
            clearAllMaterialPreviewCache();
            setPreviewReloadEpoch((n) => n + 1);
        };
        window.addEventListener(AI_ROLE_LIBRARY_SYNCED_FROM_MATERIAL_EVENT, onSynced);
        return () => window.removeEventListener(AI_ROLE_LIBRARY_SYNCED_FROM_MATERIAL_EVENT, onSynced);
    }, []);

    useEffect(() => {
        setCategorySelectOpen(false);
        setAttributePickKey(null);
    }, [selectedRoleId]);

    useEffect(() => {
        if (!textPrompt) return;
        setTextPromptValue(textPrompt.initialValue);
        const t = window.setTimeout(() => textPromptInputRef.current?.focus(), 0);
        return () => window.clearTimeout(t);
    }, [textPrompt]);

    useEffect(() => {
        if (!isOpen) return;
        const previous = document.activeElement as HTMLElement | null;
        const frame = requestAnimationFrame(() => dialogRef.current?.focus());
        return () => {
            cancelAnimationFrame(frame);
            if (previous?.isConnected) previous.focus({ preventScroll: true });
        };
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen || !(selectedRoleId || pickerOpen || confirmDialog || textPrompt)) return;
        const previous = document.activeElement as HTMLElement | null;
        const frame = requestAnimationFrame(() => {
            const layers = dialogRef.current?.querySelectorAll<HTMLElement>('[role="dialog"]');
            layers?.[layers.length - 1]?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
        });
        return () => {
            cancelAnimationFrame(frame);
            if (previous?.isConnected) previous.focus({ preventScroll: true });
        };
    }, [isOpen, selectedRoleId, pickerOpen, confirmDialog, textPrompt]);

    const categoryLeaves = useMemo(() => getCategoryLeaves(categories), [categories]);
    const categoryNames = useMemo(() => flattenCategoryNames(categories), [categories]);

    useEffect(() => {
        if (!categoryNames.has(selectedCategory)) setSelectedCategory(ALL_CATEGORY_KEY);
    }, [categoryNames, selectedCategory]);

    const filteredRoles = useMemo(
        () =>
            roles.filter(
                (r) =>
                    roleMatchesCategory(r, selectedCategory) &&
                    roleMatchesSearch(r, search) &&
                    roleMatchesFilters(r, filters)
            ),
        [roles, selectedCategory, search, filters]
    );

    const toggleCollapsed = (id: string) => {
        const next = collapsedCategoryIds.includes(id)
            ? collapsedCategoryIds.filter((x) => x !== id)
            : [...collapsedCategoryIds, id];
        onUpdateCollapsedCategoryIds(next);
    };

    const renderCategoryTree = (nodes: AiRoleCategoryNode[], depth = 0): React.ReactNode => {
        return nodes.map((node) => {
            const hasKids = !!node.children?.length;
            const open = !collapsedCategoryIds.includes(node.id);
            const sel = selectedCategory === node.name;
            const isAllRoot = node.id === 'all-roles' || node.name === ALL_CATEGORY_KEY;
            return (
                <div key={node.id} className="select-none">
                    <div
                        className={`ai-role-library-category group flex items-center gap-0.5 rounded-lg border border-transparent py-1 pl-1 pr-0.5 ${
                            sel
                                ? isDark
                                    ? 'bg-white/10 text-white'
                                    : 'bg-zinc-200 text-zinc-900'
                                : isDark
                                  ? 'text-white/55 hover:bg-white/[0.06] hover:text-white/80'
                                  : 'hover:bg-zinc-200'
                        }`}
                        style={{ marginLeft: depth * 10 }}
                    >
                        <button
                            type="button"
                            aria-current={sel ? 'page' : undefined}
                            title={toDisplayCategoryName(node.name)}
                            className="flex min-w-0 flex-1 items-center gap-1 rounded-lg px-1 py-0.5 text-left text-sm"
                            onClick={() => {
                                if (hasKids) toggleCollapsed(node.id);
                                setSelectedCategory(node.name);
                            }}
                        >
                            {hasKids ? (
                                <span className="w-4 shrink-0 text-[10px] text-zinc-500">{open ? '▾' : '▸'}</span>
                            ) : (
                                <span className="w-4 shrink-0" />
                            )}
                            <span className="truncate">{toDisplayCategoryName(node.name)}</span>
                        </button>
                        {!isAllRoot && (
                            <div
                                className={`relative z-10 flex shrink-0 items-center gap-0.5 pr-1 pointer-events-none opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 ${
                                    isDark ? 'text-zinc-400' : 'text-zinc-600'
                                }`}
                            >
                                <button
                                    type="button"
                                    title={tUi("添加子分类")}
                                    className="rounded p-1 hover:bg-zinc-700/80"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setTextPrompt({
                                            title: '子分类名称',
                                            initialValue: '',
                                            onConfirm: (value) => {
                                                const n = value.trim();
                                                if (n) addCategoryChildById(node.id, n);
                                            },
                                        });
                                    }}
                                >
                                    <Plus size={13} />
                                </button>
                                <button
                                    type="button"
                                    title={tUi("重命名")}
                                    className="rounded p-1 hover:bg-zinc-700/80"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setTextPrompt({
                                            title: '新名称',
                                            initialValue: node.name,
                                            onConfirm: (value) => {
                                                const n = value.trim();
                                                if (n) renameCategoryById(node.id, n);
                                            },
                                        });
                                    }}
                                >
                                    <Pencil size={13} />
                                </button>
                                <button
                                    type="button"
                                    title={tUi("删除此分类")}
                                    className="rounded p-1 text-red-400/90 hover:bg-red-950/50 hover:text-red-300"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        const sub = !!node.children?.length;
                                        setConfirmDialog({
                                            title: '删除分类',
                                            message: sub
                                                ? `确定删除「${node.name}」及其下所有子分类？使用其中任一路径的资源将归入『全部资源』列表展示。`
                                                : `确定删除「${node.name}」？使用该路径的资源将归入『全部资源』列表展示。`,
                                            onConfirm: () => deleteCategoryById(node.id),
                                        });
                                    }}
                                >
                                    <Trash2 size={13} />
                                </button>
                            </div>
                        )}
                    </div>
                    {hasKids && open && <div className="mt-0.5">{renderCategoryTree(node.children!, depth + 1)}</div>}
                </div>
            );
        });
    };

    const closeTopFilter = useCallback(() => setActiveFilterKey(null), []);

    const saveDraft = async () => {
        if (!draft) return;
        const curKey = draft.categoryPath.join('/');
        const isValidLeaf = categoryLeaves.some((p) => p.join('/') === curKey);
        const categoryPath = isValidLeaf ? draft.categoryPath : (categoryLeaves[0] ?? draft.categoryPath);
        try {
            await onUpdateRole(draft.id, {
                name: draft.name,
                categoryPath,
                tags: draft.tags,
                attributes: draft.attributes,
                description: draft.description,
                demeanorPrompt: draft.demeanorPrompt,
                costumePrompt: draft.costumePrompt,
                assets: draft.assets,
            });
            onSaved?.();
        } catch {
            /* 父级 onUpdateRole 已 toast */
        }
    };

    const handleHeaderClose = () => {
        if (selectedRoleId) {
            setSelectedRoleId(null);
            return;
        }
        onClose();
    };

    if (!isOpen) return null;

    const textPromptShell = isDark ? 'border-zinc-700 bg-[#141416] text-zinc-100' : 'border-zinc-200 bg-white text-zinc-900';

    return (
        <div className={`ai-role-library-overlay pose-wall-overlay ${isDark ? 'pose-wall-dark' : 'pose-wall-light'}`}
            onMouseDown={(event) => { if (event.target === event.currentTarget && !pickerOpen && !confirmDialog && !textPrompt) handleHeaderClose(); }}
            onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Escape') {
                    event.preventDefault();
                    if (textPrompt) setTextPrompt(null);
                    else if (confirmDialog) setConfirmDialog(null);
                    else if (pickerOpen) setPickerOpen(false);
                    else if (attributePickKey) setAttributePickKey(null);
                    else if (categorySelectOpen) setCategorySelectOpen(false);
                    else if (selectedRoleId) setSelectedRoleId(null);
                    else if (activeFilterKey) setActiveFilterKey(null);
                    else onClose();
                }
                if (event.key === 'Tab') {
                    const layers = dialogRef.current?.querySelectorAll<HTMLElement>('[role="dialog"]');
                    const scope = layers?.length ? layers[layers.length - 1] : dialogRef.current;
                    const elements = [...(scope?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? [])]
                        .filter(element => !element.closest('[inert]') && element.getClientRects().length);
                    const first = elements[0], last = elements[elements.length - 1];
                    if (event.shiftKey && (document.activeElement === first || document.activeElement === scope)) { event.preventDefault(); last?.focus(); }
                    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
                }
            }}>
        <div ref={dialogRef} className="pose-wall-dialog ai-role-library-dialog" role="dialog" aria-modal="true" aria-labelledby="ai-role-library-title" tabIndex={-1}>
            <div className="ai-role-library-content" {...(selectedRoleId || pickerOpen || confirmDialog || textPrompt ? { inert: '' } : {})}>
                    <header className="pose-wall-header ai-role-library-header">
                        <div className="ai-role-library-titlebar">
                            {onBackToMaterialLibrary && <button type="button" className="pose-wall-icon" title={tUi("返回")} aria-label={tUi("返回素材库")} onClick={onBackToMaterialLibrary}><ChevronLeft size={18} /></button>}
                            <div className="pose-wall-heading"><h2 id="ai-role-library-title">{tUi("资源库")}</h2></div>
                        </div>
                        <div className="ai-role-library-header-actions">
                            <button
                                type="button"
                                className="ai-role-library-action ai-role-library-action-primary"
                                onClick={() => void onCreateFromImportedImages().catch((e) => console.warn(e))}
                            >
                                <Upload size={14} />
                                {tUi("导入图片新建")}</button>
                            <button
                                type="button"
                                className="ai-role-library-action"
                                onClick={() => {
                                    setPickerOpen(true);
                                    setPickerSel(new Set());
                                }}
                            >
                                <Plus size={14} />{tUi(" 绑定已有素材")}</button>
                            <button
                                type="button"
                                className="pose-wall-icon"
                                title={tUi("重新加载素材与资源（清除预览缓存）")}
                                disabled={uiRefreshing || loading}
                                onClick={() => void handleRefresh()}
                            >
                                <RefreshCw size={18} className={uiRefreshing || loading ? 'animate-spin' : ''} />
                            </button>
                            <button
                                type="button"
                                className="pose-wall-icon"
                                onClick={handleHeaderClose}
                                aria-label={tUi("关闭资源库")}
                                title={tUi("关闭 · Esc")}
                            >
                                <X size={18} />
                            </button>
                        </div>
                    </header>

                    <div className="pose-wall-body">
                        <aside className="pose-wall-sidebar ai-role-library-sidebar">
                            <div className="mb-2 flex items-center justify-between px-1 text-sm font-medium">
                                <span className={isDark ? 'text-white/55' : ''}>{tUi("分类目录")}</span>
                                <div className="flex items-center gap-0.5">
                                    <button
                                        type="button"
                                        className="rounded p-1 hover:bg-zinc-800/50"
                                        title={tUi("添加一级分类（与「古代历史」同级）")}
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={() => {
                                            setTextPrompt({
                                                title: '新的一级分类名称',
                                                initialValue: '',
                                                onConfirm: (value) => {
                                                    const n = value.trim();
                                                    if (n) addCategoryEra(n);
                                                },
                                            });
                                        }}
                                    >
                                        <Plus size={14} />
                                    </button>
                                    <button
                                        type="button"
                                        className="rounded p-1 hover:bg-zinc-800/50"
                                        title={tUi("恢复默认分类树")}
                                        onClick={() => {
                                            if (window.confirm(tUi("恢复默认分类？将覆盖当前分类树（资源条目分类路径需自行检查）。"))) {
                                                onUpdateCategories(DEFAULT_CATEGORIES);
                                            }
                                        }}
                                    >
                                        <RotateCcw size={14} />
                                    </button>
                                </div>
                            </div>
                            <div className="pose-wall-folders pose-wall-scroll space-y-0.5 pr-1 custom-scrollbar">
                                {renderCategoryTree(categories)}
                            </div>
                        </aside>

                        <main className="pose-wall-main ai-role-library-main">
                            <div className="pose-wall-toolbar"><label className="pose-wall-search">
                                <Search size={16} className="shrink-0 opacity-50" />
                                <input
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder={tUi("搜索资源名称、标签或属性…")}
                                    aria-label={tUi("搜索资源")}
                                    className="min-w-0 flex-1 bg-transparent text-sm outline-none"
                                />
                            </label></div>
                            <div
                                className="ai-role-library-filters relative mb-4 flex flex-wrap gap-2"
                                ref={filterPanelRef}
                                onMouseLeave={() => closeTopFilter()}
                            >
                                {TOP_FILTER_KEYS.map((key) => {
                                    const group = filterOptions.find((g) => g.key === key);
                                    const vals = group?.values ?? [];
                                    const active = filters[key]?.length;
                                    return (
                                        <div key={key} className="relative">
                                            <button
                                                type="button"
                                                className={`ai-role-library-filter-button rounded-lg px-3 py-1 text-xs font-medium ${
                                                    activeFilterKey === key ? selectedChip : idleChip
                                                }`}
                                                aria-expanded={activeFilterKey === key}
                                                aria-pressed={Boolean(active)}
                                                onClick={() => setActiveFilterKey((k) => (k === key ? null : key))}
                                            >
                                                + {key}
                                                {active ? ` (${active})` : ''}
                                            </button>
                                            {activeFilterKey === key && (
                                                <div
                                                    className={`absolute left-0 top-full z-20 mt-1 min-w-[200px] rounded-xl border p-2 shadow-xl ${
                                                        isDark ? 'border-zinc-800 bg-[#202023]' : 'border-zinc-200 bg-white'
                                                    }`}
                                                >
                                                    {vals.map((v) => {
                                                        const checked = filters[key]?.includes(v) ?? false;
                                                        return (
                                                            <div
                                                                key={v}
                                                                className="group flex items-center gap-0.5 rounded-lg pr-1 hover:bg-zinc-800/60"
                                                            >
                                                                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-2 py-1.5 text-sm">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={checked}
                                                                        onChange={() => {
                                                                            setFilters((prev) => {
                                                                                const cur = new Set(prev[key] || []);
                                                                                if (cur.has(v)) cur.delete(v);
                                                                                else cur.add(v);
                                                                                return { ...prev, [key]: Array.from(cur) };
                                                                            });
                                                                        }}
                                                                    />
                                                                    <span className="truncate">{v}</span>
                                                                </label>
                                                                <button
                                                                    type="button"
                                                                    title={tUi("重命名选项")}
                                                                    className="shrink-0 rounded p-1 text-zinc-500 opacity-70 hover:bg-zinc-800 hover:text-zinc-200 group-hover:opacity-100"
                                                                    onMouseDown={(e) => e.preventDefault()}
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setTextPrompt({
                                                                            title: '修改选项名称',
                                                                            initialValue: v,
                                                                            onConfirm: (value) => {
                                                                                const n = value.trim();
                                                                                if (!n || n === v) return;
                                                                                renameFilterOptionValue(key, v, n);
                                                                                setFilters((prev) => ({
                                                                                    ...prev,
                                                                                    [key]: (prev[key] || []).map((x) =>
                                                                                        x === v ? n : x
                                                                                    ),
                                                                                }));
                                                                            },
                                                                        });
                                                                    }}
                                                                >
                                                                    <Pencil size={12} />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    title={tUi("删除此筛选项")}
                                                                    className="shrink-0 rounded p-1 text-red-400/80 opacity-70 hover:bg-red-950/40 hover:text-red-300 group-hover:opacity-100"
                                                                    onMouseDown={(e) => e.preventDefault()}
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        removeFilterOptionValue(key, v);
                                                                        setFilters((prev) => {
                                                                            const cur = (prev[key] || []).filter((x) => x !== v);
                                                                            const next = { ...prev };
                                                                            if (cur.length) next[key] = cur;
                                                                            else delete next[key];
                                                                            return next;
                                                                        });
                                                                    }}
                                                                >
                                                                    <Trash2 size={12} />
                                                                </button>
                                                            </div>
                                                        );
                                                    })}
                                                    <div className={`my-2 border-t ${isDark ? 'border-zinc-700' : 'border-zinc-200'}`} />
                                                    <div className="flex gap-2">
                                                        <input
                                                            value={filterAddDraft[key] || ''}
                                                            onChange={(e) =>
                                                                setFilterAddDraft((d) => ({ ...d, [key]: e.target.value }))
                                                            }
                                                            placeholder={tUi("添加{0}", key)}
                                                            className={`min-w-0 flex-1 rounded-lg border px-2 py-1 text-xs ${
                                                                isDark ? 'border-zinc-700 bg-zinc-900' : 'border-zinc-300 bg-zinc-50'
                                                            }`}
                                                        />
                                                        <button
                                                            type="button"
                                                            className={`shrink-0 rounded-lg px-2 py-1 text-xs ${selectedChip}`}
                                                            onClick={() => {
                                                                const t = (filterAddDraft[key] || '').trim();
                                                                if (!t) return;
                                                                const next = filterOptions.map((g) =>
                                                                    g.key === key ? { ...g, values: [...new Set([...g.values, t])] } : g
                                                                );
                                                                if (!filterOptions.some((g) => g.key === key)) {
                                                                    next.push({ key, values: [t] });
                                                                }
                                                                onUpdateFilterOptions(next);
                                                                setFilterAddDraft((d) => ({ ...d, [key]: '' }));
                                                            }}
                                                        >
                                                            {tUi("添加")}</button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                                <button
                                    type="button"
                                    className={`ai-role-library-filter-button rounded-lg px-3 py-1 text-xs font-medium ${idleChip}`}
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => {
                                        setTextPrompt({
                                            title: '新筛选维度名称（将出现在详情属性中）',
                                            initialValue: '',
                                            onConfirm: (value) => {
                                                const k = value.trim();
                                                if (k) addFilterDimension(k, []);
                                            },
                                        });
                                    }}
                                >
                                    {tUi("+ 维度")}</button>
                            </div>

                            {error && <div className="mb-2 text-sm text-red-400">{error}</div>}
                            {loading ? (
                                <div className="flex flex-1 items-center justify-center gap-2 text-zinc-500">
                                    <Loader2 className="animate-spin" size={20} />
                                    {tUi("加载中…")}</div>
                            ) : (
                                <div ref={gridRef} className="ai-role-library-grid pose-wall-scroll custom-scrollbar">
                                    {filteredRoles.map((role) => {
                                        const main = getMainAsset(role);
                                        return (
                                            <div key={role.id} className="group/item min-w-0">
                                                <div
                                                    role="button"
                                                    tabIndex={0}
                                                    onClick={() => setSelectedRoleId(role.id)}
                                                    onKeyDown={(e) => {
                                                        if (e.target !== e.currentTarget) return;
                                                        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedRoleId(role.id); }
                                                    }}
                                                    aria-label={tUi("查看资源 {0}", role.name)}
                                                    className={`relative isolate aspect-[3/4] w-full cursor-pointer overflow-hidden rounded-lg border text-left ${
                                                        isDark
                                                            ? 'border-white/[0.08] bg-white/[0.04] hover:border-white/25'
                                                            : 'border-zinc-200 bg-zinc-100 hover:border-zinc-400'
                                                    }`}
                                                >
                                                    {main ? (
                                                        <PreviewImage
                                                            cacheKey={main.path}
                                                            reloadEpoch={previewReloadEpoch}
                                                            load={() => getAssetPreviewUrl(main)}
                                                            loadFallback={
                                                                getAssetPreviewFallbackUrl
                                                                    ? () => getAssetPreviewFallbackUrl(main)
                                                                    : undefined
                                                            }
                                                            alt={role.name}
                                                            className="h-full w-full object-cover"
                                                            lazyLoad
                                                            scrollRootRef={gridRef}
                                                        />
                                                    ) : (
                                                        <div className="flex h-full flex-col items-center justify-center gap-1 text-white/15">
                                                            <span className="text-xl">◼</span>
                                                            <ImageIcon size={18} />
                                                        </div>
                                                    )}
                                                    <div
                                                        className="pointer-events-none absolute inset-x-0 bottom-0 truncate px-2 py-1.5 text-left text-xs text-white/85"
                                                        title={role.name}
                                                        style={{ background: 'linear-gradient(transparent, rgba(0,0,0,0.55))' }}
                                                    >
                                                        {role.name}
                                                    </div>
                                                    <div className="absolute left-2 top-2 z-[2] flex items-center gap-0.5 rounded-[10px] bg-black/50 px-0.5 py-0.5 opacity-0 pointer-events-none transition-opacity duration-300 group-hover/item:opacity-100 group-hover/item:pointer-events-auto">
                                                        <button
                                                            type="button"
                                                            title={tUi("添加到画布")}
                                                            className="flex h-6 w-6 items-center justify-center rounded-md text-white/85 hover:text-white"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                void onApplyToCanvas(role);
                                                            }}
                                                        >
                                                            <Plus size={13} />
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className={`mt-1.5 truncate px-0.5 text-[11px] ${subtleText}`}>
                                                    {toDisplayCategoryPath(role.categoryPath)}
                                                </div>
                                            </div>
                                        );
                                    })}
                                    {!filteredRoles.length && <div className="pose-wall-empty ai-role-library-empty"><ImageIcon size={36} /><h3>{roles.length ? tUi("没有匹配的资源") : tUi("将素材整理到资源库")}</h3><p>{roles.length ? tUi("试试其他分类、筛选条件或搜索词。") : tUi("导入图片或绑定已有素材，开始整理资源。")}</p></div>}
                                </div>
                            )}
                            <footer className="pose-wall-footer"><span>{filteredRoles.length}{tUi(" 项资源")}</span><span>{tUi("点击查看详情 · 添加到画布")}</span></footer>
                        </main>
                    </div>
            </div>

                    {selectedRoleId && draft && (
                <DetailView
                    isDark={isDark}
                    panelClass={panelClass}
                    subtleText={subtleText}
                    selectedChip={selectedChip}
                    draft={draft}
                    setDraft={setDraft}
                    categoryLeaves={categoryLeaves}
                    categorySelectOpen={categorySelectOpen}
                    setCategorySelectOpen={setCategorySelectOpen}
                    attributePickKey={attributePickKey}
                    setAttributePickKey={setAttributePickKey}
                    filterOptions={filterOptions}
                    getAssetPreviewUrl={getAssetPreviewUrl}
                    getAssetPreviewFallbackUrl={getAssetPreviewFallbackUrl}
                    getAssetOriginalPreviewUrl={getAssetOriginalPreviewUrl}
                    neighborIds={{
                        prev: filteredRoles[filteredRoles.findIndex((role) => role.id === draft.id) - 1]?.id ?? null,
                        next: filteredRoles[filteredRoles.findIndex((role) => role.id === draft.id) + 1]?.id ?? null,
                    }}
                    onSelectRole={setSelectedRoleId}
                    onBack={() => setSelectedRoleId(null)}
                    onHeaderClose={handleHeaderClose}
                    onSave={() => {
                        void saveDraft();
                    }}
                    onApply={() => void onApplyToCanvas(draft)}
                    onDelete={() => {
                        onDeleteRole(draft.id);
                        setSelectedRoleId(null);
                    }}
                    saving={saving}
                    previewReloadEpoch={previewReloadEpoch}
                />
                    )}
                    {pickerOpen && (
                        <PickerModal
                            isDark={isDark}
                            panelClass={panelClass}
                            imageAssets={imageAssets}
                            previewReloadEpoch={previewReloadEpoch}
                            pickerSel={pickerSel}
                            setPickerSel={setPickerSel}
                            getMaterialAssetPreviewUrl={getMaterialAssetPreviewUrl}
                            getMaterialAssetPreviewFallbackUrl={getMaterialAssetPreviewFallbackUrl}
                            onClose={() => setPickerOpen(false)}
                            onConfirm={() => {
                                const picked = imageAssets.filter((a) => pickerSel.has(a.path));
                                onCreateFromExistingAssets(picked);
                                setPickerOpen(false);
                                setPickerSel(new Set());
                            }}
                        />
                    )}
        {confirmDialog && (
            <div
                className="absolute inset-0 z-[112] flex items-center justify-center bg-black/60 p-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="ai-role-confirm-title"
                onMouseDown={(e) => {
                    if (e.target === e.currentTarget) setConfirmDialog(null);
                }}
            >
                <div
                    className={`w-full max-w-md rounded-2xl border p-5 shadow-xl ${textPromptShell}`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <h2 id="ai-role-confirm-title" className="text-base font-semibold">
                        {confirmDialog.title}
                    </h2>
                    <p className={`mt-2 text-sm leading-relaxed ${subtleText}`}>{confirmDialog.message}</p>
                    <div className="mt-5 flex justify-end gap-2">
                        <button
                            type="button"
                            className={`rounded-xl px-3 py-1.5 text-sm ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'}`}
                            onClick={() => setConfirmDialog(null)}
                        >
                            {tUi("取消")}</button>
                        <button
                            type="button"
                            className="rounded-xl bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-500"
                            onClick={() => {
                                confirmDialog.onConfirm();
                                setConfirmDialog(null);
                            }}
                        >
                            {tUi("删除")}</button>
                    </div>
                </div>
            </div>
        )}
        {textPrompt && (
            <div
                className="absolute inset-0 z-[110] flex items-center justify-center bg-black/60 p-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="ai-role-text-prompt-title"
                onMouseDown={(e) => {
                    if (e.target === e.currentTarget) setTextPrompt(null);
                }}
            >
                <div
                    className={`w-full max-w-sm rounded-2xl border p-4 shadow-xl ${textPromptShell}`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <h2 id="ai-role-text-prompt-title" className="text-sm font-semibold">
                        {textPrompt.title}
                    </h2>
                    <input
                        ref={textPromptInputRef}
                        type="text"
                        value={textPromptValue}
                        onChange={(e) => setTextPromptValue(e.target.value)}
                        className={`mt-3 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-zinc-500/40 ${
                            isDark ? 'border-zinc-600 bg-zinc-900' : 'border-zinc-300 bg-zinc-50'
                        }`}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                textPrompt.onConfirm(textPromptValue);
                                setTextPrompt(null);
                            }
                        }}
                    />
                    <div className="mt-4 flex justify-end gap-2">
                        <button
                            type="button"
                            className={`rounded-xl px-3 py-1.5 text-sm ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'}`}
                            onClick={() => setTextPrompt(null)}
                        >
                            {tUi("取消")}</button>
                        <button
                            type="button"
                            className={`rounded-xl px-3 py-1.5 text-sm font-medium ${selectedChip}`}
                            onClick={() => {
                                textPrompt.onConfirm(textPromptValue);
                                setTextPrompt(null);
                            }}
                        >
                            {tUi("确定")}</button>
                    </div>
                </div>
            </div>
        )}
        </div>
        </div>
    );
};

const PickerModal: React.FC<{
    isDark: boolean;
    panelClass: string;
    imageAssets: MaterialLibraryAsset[];
    previewReloadEpoch: number;
    pickerSel: Set<string>;
    setPickerSel: React.Dispatch<React.SetStateAction<Set<string>>>;
    getMaterialAssetPreviewUrl: (a: MaterialLibraryAsset) => Promise<string | null>;
    getMaterialAssetPreviewFallbackUrl?: (a: MaterialLibraryAsset) => Promise<string | null>;
    onClose: () => void;
    onConfirm: () => void;
}> = ({
    isDark,
    panelClass,
    imageAssets,
    previewReloadEpoch,
    pickerSel,
    setPickerSel,
    getMaterialAssetPreviewUrl,
    getMaterialAssetPreviewFallbackUrl,
    onClose,
    onConfirm,
}) => {
    useUiLanguage();
    const scrollRef = useRef<HTMLDivElement>(null);
    return (
    <div className="absolute inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="ai-role-picker-title">
        <div className={`flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl border ${panelClass}`}>
            <div className="flex items-start justify-between gap-4 border-b p-4">
                <div>
                    <h2 id="ai-role-picker-title" className="text-lg font-semibold">{tUi("绑定已有素材图片")}</h2>
                    <p className="mt-1 text-sm text-zinc-500">{tUi("从素材库选择图片，可多选（共 ")}{imageAssets.length}{tUi(" 张）")}</p>
                </div>
                <button type="button" className="rounded-lg p-2 hover:bg-zinc-800/60" aria-label={tUi("关闭绑定素材")} onClick={onClose}>
                    <X size={18} />
                </button>
            </div>
            <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-4 custom-scrollbar">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {imageAssets.map((a) => (
                        <PickerTile
                            key={a.path}
                            selected={pickerSel.has(a.path)}
                            onToggle={() =>
                                setPickerSel((prev) => {
                                    const n = new Set(prev);
                                    if (n.has(a.path)) n.delete(a.path);
                                    else n.add(a.path);
                                    return n;
                                })
                            }
                            label={formatMaterialLibraryDisplayName(a.name)}
                        >
                            <PreviewImage
                                cacheKey={`pick-m-${a.path}`}
                                reloadEpoch={previewReloadEpoch}
                                load={() => getMaterialAssetPreviewUrl(a)}
                                loadFallback={
                                    getMaterialAssetPreviewFallbackUrl
                                        ? () => getMaterialAssetPreviewFallbackUrl(a)
                                        : undefined
                                }
                                alt={a.name}
                                className="h-full w-full object-cover"
                                lazyLoad
                                scrollRootRef={scrollRef}
                            />
                        </PickerTile>
                    ))}
                </div>
            </div>
            <div className="flex items-center justify-between border-t p-4">
                <span className="text-sm text-zinc-500">{tUi("已选择 ")}{pickerSel.size}{tUi(" 张")}</span>
                <button
                    type="button"
                    className={`rounded-xl px-6 py-2 text-sm font-medium ${isDark ? 'bg-zinc-200 text-zinc-900' : 'bg-zinc-900 text-white'}`}
                    onClick={onConfirm}
                >
                    {tUi("创建资源")}</button>
            </div>
        </div>
    </div>
    );
};

const PickerTile: React.FC<{
    selected: boolean;
    onToggle: () => void;
    label: string;
    children: React.ReactNode;
}> = ({ selected, onToggle, label, children }) => { useUiLanguage(); return ((
    <button
        type="button"
        onClick={onToggle}
        className={`overflow-hidden rounded-xl border-2 text-left transition-colors ${
            selected ? 'border-white ring-2 ring-white/30' : 'border-zinc-700 hover:border-zinc-500'
        }`}
    >
        <div className="aspect-square bg-zinc-950">{children}</div>
        <div className="truncate px-2 py-1 text-center text-[11px] text-zinc-400">{label}</div>
    </button>
)); };

const RoleDetailAssetTile: React.FC<{
    asset: AiRoleLibraryAssetRef | null;
    isDark: boolean;
    isFocus: boolean;
    onPick: () => void;
    getAssetPreviewUrl: (ref: AiRoleLibraryAssetRef) => Promise<string | null>;
    getAssetPreviewFallbackUrl?: (ref: AiRoleLibraryAssetRef) => Promise<string | null>;
    getAssetOriginalPreviewUrl?: (ref: AiRoleLibraryAssetRef) => Promise<string | null>;
    previewReloadEpoch: number;
    previewCacheKeyPrefix?: string;
    buttonClassName: string;
    mediaClassName: string;
    imageClassName: string;
    gridStyle?: React.CSSProperties;
    overlayLabel?: string;
    empty?: boolean;
}> = ({
    asset,
    isDark,
    isFocus,
    onPick,
    getAssetPreviewUrl,
    getAssetPreviewFallbackUrl,
    previewReloadEpoch,
    previewCacheKeyPrefix = 'dcell',
    buttonClassName,
    mediaClassName,
    imageClassName,
    gridStyle,
    overlayLabel,
    empty,
}) => {
    useUiLanguage();
    const typeLabel =
        overlayLabel || (asset ? ASSET_TYPE_OPTIONS.find((o) => o.key === asset.roleAssetType)?.label || '其他' : '');
    const ring = isFocus
        ? isDark
            ? 'border-white/35 ring-2 ring-white/20'
            : 'border-zinc-500 ring-2 ring-zinc-500/40'
        : isDark
          ? 'border-white/[0.08] hover:border-white/20'
          : 'border-zinc-200 hover:border-zinc-400';
    return (
        <button
            type="button"
            style={gridStyle}
            disabled={!asset}
            className={`relative shrink-0 overflow-hidden rounded-xl border bg-white/[0.04] text-left outline-none ${ring} ${buttonClassName}`}
            onClick={onPick}
        >
            {asset && !empty ? (
                <div className={`${mediaClassName}`}>
                    <PreviewImage
                        cacheKey={`${previewCacheKeyPrefix}-${asset.path}`}
                        reloadEpoch={previewReloadEpoch}
                        load={() => getAssetPreviewUrl(asset)}
                        loadFallback={
                            getAssetPreviewFallbackUrl ? () => getAssetPreviewFallbackUrl(asset) : undefined
                        }
                        alt=""
                        className={`h-full w-full ${imageClassName}`}
                    />
                </div>
            ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-white/15">
                    <span className="text-xl">◼</span>
                    {typeLabel ? <span className="text-xs">{tUi(typeLabel)}</span> : null}
                </div>
            )}
            {typeLabel && asset && !empty && (
                <span
                    className="pointer-events-none absolute inset-x-0 bottom-0 px-2 py-1 text-right text-xs text-white/55"
                    style={{ background: 'linear-gradient(transparent, rgba(0,0,0,0.55))' }}
                >
                    {tUi(typeLabel)}
                </span>
            )}
        </button>
    );
};

const DetailView: React.FC<{
    isDark: boolean;
    panelClass: string;
    subtleText: string;
    selectedChip: string;
    draft: AiRoleLibraryItem;
    setDraft: React.Dispatch<React.SetStateAction<AiRoleLibraryItem | null>>;
    categoryLeaves: string[][];
    categorySelectOpen: boolean;
    setCategorySelectOpen: (v: boolean) => void;
    attributePickKey: string | null;
    setAttributePickKey: (k: string | null) => void;
    filterOptions: AiRoleFilterOptionGroup[];
    getAssetPreviewUrl: (ref: AiRoleLibraryAssetRef) => Promise<string | null>;
    getAssetPreviewFallbackUrl?: (ref: AiRoleLibraryAssetRef) => Promise<string | null>;
    getAssetOriginalPreviewUrl?: (ref: AiRoleLibraryAssetRef) => Promise<string | null>;
    neighborIds: { prev: string | null; next: string | null };
    onSelectRole: (id: string) => void;
    onBack: () => void;
    onHeaderClose: () => void;
    onSave: () => void;
    onApply: () => void;
    onDelete: () => void;
    saving: boolean;
    previewReloadEpoch: number;
}> = ({
    isDark,
    panelClass,
    subtleText,
    selectedChip,
    draft,
    setDraft,
    categoryLeaves,
    categorySelectOpen,
    setCategorySelectOpen,
    attributePickKey,
    setAttributePickKey,
    filterOptions,
    getAssetPreviewUrl,
    getAssetPreviewFallbackUrl,
    getAssetOriginalPreviewUrl,
    neighborIds,
    onSelectRole,
    onBack,
    onHeaderClose,
    onSave,
    onApply,
    onDelete,
    saving,
    previewReloadEpoch,
}) => {
    useUiLanguage();
    const [focusedAssetId, setFocusedAssetId] = useState<string | null>(() => {
        const m = getMainAsset(draft) || draft.assets[0];
        return m?.id ?? draft.assets[0]?.id ?? null;
    });
    const assetIdKey = draft.assets.map((a) => a.id).join('|');
    useEffect(() => {
        if (!draft.assets.length) {
            setFocusedAssetId(null);
            return;
        }
        setFocusedAssetId((prev) => {
            if (prev && draft.assets.some((a) => a.id === prev)) return prev;
            const m = getMainAsset(draft) || draft.assets[0];
            return m?.id ?? draft.assets[0]?.id ?? null;
        });
    }, [draft.id, assetIdKey]);

    const focused =
        draft.assets.find((a) => a.id === focusedAssetId) || getMainAsset(draft) || draft.assets[0] || null;
    const layoutAssets = useMemo(() => sortAssetsForDetailBento(draft.assets), [draft.assets]);
    const categoryLabel = toDisplayCategoryPath(draft.categoryPath);
    const resolveDetailPreview = getAssetOriginalPreviewUrl ?? getAssetPreviewUrl;
    const detailTileProps = {
        isDark,
        getAssetPreviewUrl: resolveDetailPreview,
        getAssetPreviewFallbackUrl,
        previewReloadEpoch,
        previewCacheKeyPrefix: 'dorig' as const,
    };

    const hoverRow = isDark ? 'hover:bg-zinc-800/50' : 'hover:bg-zinc-100';
    const iconBtnHover = isDark ? 'hover:bg-white/10' : 'hover:bg-zinc-200';

    const pickAsset = (a: AiRoleLibraryAssetRef) => {
        setFocusedAssetId(a.id);
        setCategorySelectOpen(false);
        setAttributePickKey(null);
    };

    const closeup = pickRoleAsset(draft.assets, ['main', 'detail']);
    const expression = pickRoleAsset(draft.assets, ['expression'], false);
    const threeViewParts = (['front', 'side', 'back'] as const)
        .map((type) => draft.assets.find((asset) => asset.roleAssetType === type))
        .filter((asset): asset is AiRoleLibraryAssetRef => Boolean(asset));
    const threeView = threeViewParts.length >= 2 ? null : pickRoleAsset(draft.assets, ['other'], false);
    const featuredIds = new Set(
        [closeup?.id, expression?.id, threeView?.id, ...threeViewParts.map((asset) => asset.id)].filter(Boolean)
    );
    const extraAssets = layoutAssets.filter((asset) => !featuredIds.has(asset.id));
    const navBtn = (enabled: boolean) =>
        enabled
            ? `size-8 rounded-lg ${isDark ? 'text-white/50 hover:bg-white/10 hover:text-white/85' : 'text-zinc-500 hover:bg-zinc-200'}`
            : `size-8 rounded-lg cursor-default ${isDark ? 'text-white/15' : 'text-zinc-300'}`;
    const sectionTitle = isDark ? 'text-white/80' : 'text-zinc-800';
    const attrLabel = isDark ? 'text-white/45' : 'text-zinc-500';
    const attrValue = isDark ? 'text-white/85' : 'text-zinc-800';
    const identityColor = isDark ? 'text-white/55 placeholder:text-white/25' : 'text-zinc-600 placeholder:text-zinc-400';

    const identityText = draft.description || [draft.demeanorPrompt, draft.costumePrompt].filter(Boolean).join(' ');

    return (
        <div
            className="absolute inset-0 z-[30] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[10px]"
            role="dialog"
            aria-modal="true"
            aria-label={tUi("资源详情")}
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) onBack();
            }}
        >
            <div
                className={`flex max-h-full w-full max-w-[980px] flex-col overflow-hidden rounded-2xl border shadow-2xl ${
                    isDark ? 'border-white/[0.08] bg-[#161618] text-white' : 'border-zinc-200 bg-white text-zinc-900'
                }`}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <header className="flex shrink-0 items-center gap-3 px-5 pt-4">
                    <div className="min-w-0 flex-1">
                        <input
                            value={draft.name}
                            onChange={(e) => setDraft((d) => (d ? { ...d, name: e.target.value } : d))}
                            className={`w-full bg-transparent text-[17px] font-semibold tracking-[-0.4px] outline-none ${
                                isDark ? 'text-white/90' : 'text-zinc-900'
                            }`}
                        />
                        <div className="relative mt-0.5">
                            <button
                                type="button"
                                className={`max-w-full truncate text-left text-xs ${subtleText}`}
                                onClick={() => {
                                    setCategorySelectOpen(!categorySelectOpen);
                                    setAttributePickKey(null);
                                }}
                            >
                                {categoryLabel || tUi("选择分类")}
                            </button>
                            {categorySelectOpen && (
                                <div
                                    className={`absolute left-0 top-full z-20 mt-1 max-h-64 min-w-[220px] overflow-y-auto rounded-xl border p-1 ${
                                        isDark ? 'border-white/10 bg-[#101012]' : 'border-zinc-200 bg-white'
                                    }`}
                                >
                                    {categoryLeaves.map((path) => {
                                        const label = path.join('/');
                                        const sel = draft.categoryPath.join('/') === label;
                                        return (
                                            <button
                                                key={label}
                                                type="button"
                                                className={`block w-full truncate rounded-lg px-3 py-2 text-left text-sm ${
                                                    sel ? selectedChip : hoverRow
                                                }`}
                                                onClick={() => {
                                                    setDraft((d) => (d ? { ...d, categoryPath: [...path] } : d));
                                                    setCategorySelectOpen(false);
                                                }}
                                            >
                                                {toDisplayCategoryPath(path)}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                    <button type="button" disabled={!neighborIds.prev} className={navBtn(Boolean(neighborIds.prev))} onClick={() => neighborIds.prev && onSelectRole(neighborIds.prev)} aria-label={tUi("上一个")}>‹</button>
                    <button type="button" disabled={!neighborIds.next} className={navBtn(Boolean(neighborIds.next))} onClick={() => neighborIds.next && onSelectRole(neighborIds.next)} aria-label={tUi("下一个")}>›</button>
                    <button type="button" className={`flex size-8 items-center justify-center rounded-lg ${iconBtnHover}`} onClick={onHeaderClose} aria-label={tUi("关闭")}>
                        <X size={16} />
                    </button>
                </header>

                <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto px-5 py-4 md:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]">
                    <div className="grid grid-cols-2 gap-3 content-start">
                        <RoleDetailAssetTile
                            asset={closeup}
                            isFocus={closeup ? focused?.id === closeup.id : false}
                            onPick={() => closeup && pickAsset(closeup)}
                            {...detailTileProps}
                            buttonClassName="aspect-[3/4] w-full"
                            mediaClassName="absolute inset-0"
                            imageClassName="object-cover"
                            overlayLabel="肖像特写"
                            empty={!closeup}
                        />
                        <RoleDetailAssetTile
                            asset={expression}
                            isFocus={expression ? focused?.id === expression.id : false}
                            onPick={() => expression && pickAsset(expression)}
                            {...detailTileProps}
                            buttonClassName="aspect-[3/4] w-full"
                            mediaClassName="absolute inset-0"
                            imageClassName="object-cover"
                            overlayLabel="表情九宫格"
                            empty={!expression}
                        />
                        {threeViewParts.length >= 2 ? (
                            <div className="relative col-span-2 overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.04]">
                                <div className="grid aspect-[16/6] grid-cols-3">
                                    {threeViewParts.map((asset) => (
                                        <button key={asset.id} type="button" className="relative overflow-hidden" onClick={() => pickAsset(asset)}>
                                            <PreviewImage
                                                cacheKey={`dorig-${asset.path}`}
                                                reloadEpoch={previewReloadEpoch}
                                                load={() => resolveDetailPreview(asset)}
                                                loadFallback={getAssetPreviewFallbackUrl ? () => getAssetPreviewFallbackUrl(asset) : undefined}
                                                alt=""
                                                className="h-full w-full object-cover"
                                            />
                                        </button>
                                    ))}
                                </div>
                                <span className="pointer-events-none absolute inset-x-0 bottom-0 px-2 py-1 text-right text-xs text-white/55" style={{ background: 'linear-gradient(transparent, rgba(0,0,0,0.55))' }}>
                                    {tUi("三视图")}</span>
                            </div>
                        ) : (
                            <RoleDetailAssetTile
                                asset={threeView}
                                isFocus={Boolean(threeView && focused?.id === threeView.id)}
                                onPick={() => threeView && pickAsset(threeView)}
                                {...detailTileProps}
                                buttonClassName="col-span-2 aspect-[16/6] w-full"
                                mediaClassName="absolute inset-0"
                                imageClassName="object-contain"
                                overlayLabel="三视图"
                                empty={!threeView}
                            />
                        )}
                        {extraAssets.length > 0 && extraAssets.map((asset) => (
                            <RoleDetailAssetTile
                                key={asset.id}
                                asset={asset}
                                isFocus={focused?.id === asset.id}
                                onPick={() => pickAsset(asset)}
                                {...detailTileProps}
                                buttonClassName="aspect-square w-full"
                                mediaClassName="absolute inset-0"
                                imageClassName="object-cover"
                            />
                        ))}
                    </div>

                    <div className="flex min-h-0 flex-col">
                        <div className={`mb-3 text-sm font-medium ${sectionTitle}`}>{tUi("角色属性")}</div>
                        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13px]">
                            <div className="relative col-span-2 flex items-baseline gap-3">
                                <dt className={`w-14 shrink-0 ${attrLabel}`}>{tUi("分类")}</dt>
                                <dd className={`min-w-0 truncate ${attrValue}`}>{categoryLabel || '—'}</dd>
                            </div>
                            {DETAIL_ATTRIBUTE_KEYS.map((key) => {
                                const group = filterOptions.find((g) => g.key === key);
                                const val = draft.attributes[key] || '';
                                return (
                                    <div key={key} className="relative flex items-baseline gap-3">
                                        <dt className={`w-14 shrink-0 ${attrLabel}`}>{key}</dt>
                                        <dd className="min-w-0 flex-1">
                                            {group && group.values.length ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        className={`max-w-full truncate text-left ${attrValue} hover:opacity-80`}
                                                        onClick={() => {
                                                            setAttributePickKey(attributePickKey === key ? null : key);
                                                            setCategorySelectOpen(false);
                                                        }}
                                                    >
                                                        {val || '—'}
                                                    </button>
                                                    {attributePickKey === key && (
                                                        <div className={`absolute left-0 right-0 top-full z-20 mt-1 max-h-40 overflow-y-auto rounded-xl border py-1 ${isDark ? 'border-white/10 bg-[#101012]' : 'border-zinc-200 bg-white'}`}>
                                                            {group.values.map((v) => (
                                                                <button
                                                                    key={v}
                                                                    type="button"
                                                                    className={`block w-full px-3 py-1.5 text-left text-sm ${hoverRow}`}
                                                                    onClick={() => {
                                                                        setDraft((d) => (d ? { ...d, attributes: { ...d.attributes, [key]: v } } : d));
                                                                        setAttributePickKey(null);
                                                                    }}
                                                                >
                                                                    {v}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    )}
                                                </>
                                            ) : (
                                                <input
                                                    value={val}
                                                    placeholder="—"
                                                    onChange={(e) =>
                                                        setDraft((d) => (d ? { ...d, attributes: { ...d.attributes, [key]: e.target.value } } : d))
                                                    }
                                                    className={`w-full bg-transparent outline-none placeholder:opacity-40 ${attrValue}`}
                                                />
                                            )}
                                        </dd>
                                    </div>
                                );
                            })}
                        </dl>
                        <div className={`mt-4 text-sm font-medium ${sectionTitle}`}>{tUi("识别特征")}</div>
                        <textarea
                            value={identityText}
                            onChange={(e) => setDraft((d) => (d ? { ...d, description: e.target.value } : d))}
                            rows={5}
                            placeholder={tUi("外貌、神态、着装等识别特征")}
                            className={`mt-1 w-full resize-none bg-transparent text-[13px] leading-6 outline-none ${identityColor}`}
                        />
                        <div className="mt-auto flex items-center justify-end gap-2 pt-5">
                            <button type="button" className="rounded-full p-2 text-red-400/80 hover:bg-red-500/10" onClick={onDelete} aria-label={tUi("删除")}>
                                <Trash2 size={15} />
                            </button>
                            <button type="button" disabled={saving} className={`rounded-full px-3 py-1.5 text-xs ${isDark ? 'text-white/45 hover:text-white/80' : 'text-zinc-500'}`} onClick={onSave}>
                                {tUi("保存")}</button>
                            <button
                                type="button"
                                className="h-10 min-w-[168px] rounded-full bg-[#2a2a2c] px-8 text-sm font-medium text-white hover:bg-[#333]"
                                onClick={onApply}
                            >
                                {tUi("应用到画布")}</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
