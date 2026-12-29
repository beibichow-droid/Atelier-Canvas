import React, { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
    AlertCircle,
    Cloud,
    Download,
    Image as ImageIcon,
    FolderOpen,
    FolderPlus,
    LayoutGrid,
    RectangleHorizontal,
    RectangleVertical,
    List,
    Plus,
    RefreshCw,
    Search,
    Settings,
    Upload,
    X,
} from 'lucide-react';
import { createPortal } from 'react-dom';
import { toastError, toastSuccess } from '../../utils/toastStore';
import './MaterialLibrary.css';
import './PoseReferenceSidebar.css';
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../../config/materialLibrary';
import { openPhotoCraft } from '../../features/photocraft/session';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { useMaterialOssBackup } from '../../hooks/useMaterialOssBackup';
import {
    MATERIAL_APPLY_ALL_CONFIRM_THRESHOLD,
    collectMaterialBrowseView,
    dispatchMaterialLibraryBrowseEffects,
    downloadMaterialLibraryAsset,
    getMaterialSearchTerms,
    initialMaterialLibraryBrowseState,
    materialLibraryBrowseReducer,
    remapFavoritePaths,
    type MaterialKindFilter,
} from '../../app/materialLibrary/materialLibraryBrowse';
import { MaterialLibraryPreviewOverlay } from './MaterialLibraryPreviewOverlay';
import { MaterialLibraryVirtualList } from './MaterialLibraryVirtualList';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type SidebarStateRoot = {
    expandedPaths?: string[];
    saveModalExpandedPaths?: string[];
    favoritePaths?: string[];
    drillPath?: string | null;
    updatedAt?: string;
};

type SidebarState = {
    version: number;
    roots: Record<string, SidebarStateRoot>;
    updatedAt?: string;
};

type MenuState = { folder: MaterialLibraryFolder; x: number; y: number } | null;
type AssetMenuState = { asset: MaterialLibraryAsset; parentPath: string; x: number; y: number } | null;

interface Props {
    open?: boolean;
    loading?: boolean;
    error?: string | null;
    isDark: boolean;
    rootPath: string | null;
    tree: MaterialLibraryFolder | null;
    selectedFolderPath: string | null;
    allFolders: MaterialLibraryFolder[];
    onClose: () => void;
    onSelectFolder: (path: string) => void;
    onChooseRoot: () => Promise<boolean>;
    onRefresh: () => Promise<void>;
    onCreateFolder: (parentPath: string, name: string) => Promise<string>;
    onRenameFolder: (folderPath: string, nextName: string) => Promise<string>;
    onMoveFolder: (folderPath: string, targetParentPath: string) => Promise<string | null>;
    onDuplicateFolder: (folderPath: string) => Promise<string | null>;
    onDeleteFolder: (folderPath: string) => Promise<void>;
    onRenameAsset: (assetPath: string, parentPath: string, nextName: string) => Promise<string>;
    onMoveAsset: (assetPath: string, targetParentPath: string, assetName: string) => Promise<string>;
    onDuplicateAsset: (assetPath: string, parentPath: string, assetName: string) => Promise<string>;
    onDeleteAsset: (assetPath: string, parentPath: string) => Promise<void>;
    getPreviewUrl: (asset: MaterialLibraryAsset) => Promise<string | null>;
    getPreviewFallbackUrl?: (assetPath: string) => string | null;
    onInvalidateAssetPreview?: (assetPath: string) => void;
    onImportFiles?: (folderPath: string) => Promise<number>;
    onInsertAsset?: (asset: MaterialLibraryAsset) => void | Promise<void>;
    onInsertAssets?: (assets: MaterialLibraryAsset[]) => void | Promise<void>;
    onOpenAiRoleLibrary?: () => void;
    onOpenEagleLibrary?: () => void;
}

function MaterialLibraryMenu({ x, y, isDark, busy, children, onClose }: {
    x: number; y: number; isDark: boolean; busy: boolean; children: React.ReactNode; onClose: () => void;
}) {
    useUiLanguage();
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const fit = () => {
            const element = ref.current;
            if (!element) return;
            element.style.left = `${Math.max(8, Math.min(x, window.innerWidth - element.offsetWidth - 8))}px`;
            element.style.top = `${Math.max(8, Math.min(y, window.innerHeight - element.offsetHeight - 8))}px`;
        };
        fit();
        const observer = new ResizeObserver(fit);
        if (ref.current) observer.observe(ref.current);
        window.addEventListener('resize', fit);
        return () => { observer.disconnect(); window.removeEventListener('resize', fit); };
    }, [x, y]);
    useEffect(() => {
        const previous = document.activeElement;
        ref.current?.querySelector('button')?.focus();
        return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true }); };
    }, []);
    return createPortal(<div ref={ref} role="dialog" aria-label={tUi("素材库操作")} aria-busy={busy}
        className={`material-library-sidebar fixed z-[100000] w-48 max-h-[calc(100vh-16px)] overflow-y-auto rounded-xl border p-1 shadow-xl ${isDark ? 'border-zinc-700 bg-zinc-900 text-zinc-200' : 'border-zinc-200 bg-white text-zinc-800'}`}
        style={{ left: x, top: y }} onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') { e.preventDefault(); onClose(); }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
                const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                buttons[(index + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
            }
        }}>
        <fieldset disabled={busy} className="min-w-0 disabled:cursor-wait disabled:opacity-50">{children}</fieldset>
    </div>, document.body);
}

export const MaterialLibrarySidebar: React.FC<Props> = ({
    open = true,
    loading = false,
    error,
    isDark,
    rootPath,
    tree,
    selectedFolderPath,
    allFolders,
    onClose,
    onSelectFolder,
    onChooseRoot,
    onRefresh,
    onCreateFolder,
    onRenameFolder,
    onMoveFolder,
    onDuplicateFolder,
    onDeleteFolder,
    onRenameAsset,
    onMoveAsset,
    onDuplicateAsset,
    onDeleteAsset,
    getPreviewUrl,
    getPreviewFallbackUrl,
    onInvalidateAssetPreview,
    onImportFiles,
    onInsertAsset,
    onInsertAssets,
    onOpenAiRoleLibrary,
    onOpenEagleLibrary,
}) => {
    useUiLanguage();
    const [browse, dispatchBrowse] = useReducer(materialLibraryBrowseReducer, undefined, initialMaterialLibraryBrowseState);
    const [favoritePaths, setFavoritePaths] = useState<Set<string>>(new Set());
    const [search, setSearch] = useState('');
    const deferredSearch = useDeferredValue(search);
    const [layoutMode, setLayoutMode] = useState<'grid' | 'landscape' | 'portrait' | 'list'>('grid');
    const [thumbSize, setThumbSize] = useState(144);
    const [dragging, setDragging] = useState(false);
    const dragFrame = useRef<number | null>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const [kindFilter, setKindFilter] = useState<MaterialKindFilter>('all');
    const [menu, setMenu] = useState<MenuState>(null);
    const [moveMode, setMoveMode] = useState(false);
    const [assetMenu, setAssetMenu] = useState<AssetMenuState>(null);
    const [assetMoveMode, setAssetMoveMode] = useState(false);
    const [renameRequestPath, setRenameRequestPath] = useState<string | null>(null);
    const [folderRenameRequestPath, setFolderRenameRequestPath] = useState<string | null>(null);
    const [creatingParentPath, setCreatingParentPath] = useState<string | null>(null);
    const [addMenuOpen, setAddMenuOpen] = useState(false);
    const [operationBusy, setOperationBusy] = useState(false);
    const operationRef = useRef(false);
    const [revealedAssetPath, setRevealedAssetPath] = useState<string | null>(null);
    const [showOssSettings, setShowOssSettings] = useState(false);
    const {
        settings: materialOssSettings,
        updateSettings: updateMaterialOssSettings,
        ossBusy: materialOssBusy,
        ossProgress: materialOssProgress,
        ossAvailable: materialOssAvailable,
        uploadToCloud: uploadMaterialToCloud,
        downloadFromCloud: downloadFromCloud,
    } = useMaterialOssBackup();

    useEffect(() => {
        const handleMaterialRestored = () => {
            void onRefresh();
        };
        window.addEventListener('qiaodoumayi-material-restored', handleMaterialRestored);
        return () => {
            window.removeEventListener('qiaodoumayi-material-restored', handleMaterialRestored);
        };
    }, [onRefresh]);

    const [creatingName, setCreatingName] = useState('我的文件夹');
    const creatingCommitRef = useRef(false);
    const sidebarRootRef = useRef<HTMLDivElement>(null);
    const persistReadyRef = useRef(false);

    const runOperation = useCallback(async <T,>(message: string, operation: () => Promise<T>): Promise<T | undefined> => {
        if (operationRef.current) return undefined;
        operationRef.current = true;
        setOperationBusy(true);
        try {
            const result = await operation();
            if (message && result !== null) toastSuccess(message);
            return result;
        } catch (error) {
            toastError(error instanceof Error ? error.message : '操作失败，请重试');
            return undefined;
        } finally {
            operationRef.current = false;
            setOperationBusy(false);
        }
    }, []);

    const runBrowse = useCallback(
        (action: Parameters<typeof dispatchBrowse>[0]) => {
            setSearch('');
            setAddMenuOpen(false);
            setRevealedAssetPath(null);
            dispatchBrowse(action);
            dispatchMaterialLibraryBrowseEffects(action, {
                selectFolder: (path) => onSelectFolder(path ?? tree?.path ?? rootPath ?? ''),
            });
        },
        [onSelectFolder, rootPath, tree?.path]
    );

    useEffect(() => {
        if (open) return;
        const root = sidebarRootRef.current;
        if (!root) return;
        const active = document.activeElement;
        if (active instanceof HTMLElement && root.contains(active)) active.blur();
    }, [open]);

    const handleClose = useCallback(() => {
        dispatchBrowse({ type: 'closePreview' });
        setMenu(null);
        setAssetMenu(null);
        setMoveMode(false);
        setAssetMoveMode(false);
        setAddMenuOpen(false);
        creatingCommitRef.current = true;
        setCreatingParentPath(null);
        onClose();
    }, [onClose]);

    useEffect(() => {
        if (!open) return;
        const previousFocus = document.activeElement;
        searchRef.current?.focus({ preventScroll: true });
        const finishDrag = () => {
            if (dragFrame.current != null) cancelAnimationFrame(dragFrame.current);
            setDragging(false);
        };
        window.addEventListener('drop', finishDrag, true);
        window.addEventListener('dragend', finishDrag, true);
        return () => {
            if (dragFrame.current != null) cancelAnimationFrame(dragFrame.current);
            window.removeEventListener('drop', finishDrag, true);
            window.removeEventListener('dragend', finishDrag, true);
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
        };
    }, [open]);

    useEffect(() => {
        if (open) return;
        dispatchBrowse({ type: 'closePreview' });
        setMenu(null);
        setAssetMenu(null);
        setMoveMode(false);
        setAssetMoveMode(false);
    }, [open]);

    useEffect(() => {
        if (!rootPath) return;
        persistReadyRef.current = false;
        let cancelled = false;
        const loadState = async () => {
            const raw = (await localCacheManager.loadMaterialLibrarySidebarState()) as SidebarState | null;
            if (cancelled) return;
            const saved = raw?.roots?.[rootPath];
            setFavoritePaths(new Set(saved?.favoritePaths || []));
            if (saved?.drillPath) {
                dispatchBrowse({ type: 'goToPath', path: saved.drillPath });
                onSelectFolder(saved.drillPath);
            } else {
                dispatchBrowse({ type: 'backToFolders' });
            }
            persistReadyRef.current = true;
        };
        void loadState().catch(() => { if (!cancelled) persistReadyRef.current = true; });
        return () => { cancelled = true; };
    }, [onSelectFolder, rootPath]);

    useEffect(() => {
        if (!rootPath || !persistReadyRef.current) return;
        const id = window.setTimeout(async () => {
            const raw = ((await localCacheManager.loadMaterialLibrarySidebarState()) as SidebarState | null) || {
                version: 1,
                roots: {},
            };
            const prevRoot = raw.roots[rootPath] || {};
            raw.roots[rootPath] = {
                ...prevRoot,
                favoritePaths: Array.from(favoritePaths),
                drillPath: browse.drillPath,
                updatedAt: new Date().toISOString(),
            };
            raw.updatedAt = new Date().toISOString();
            await localCacheManager.saveMaterialLibrarySidebarState(raw);
        }, 250);
        return () => window.clearTimeout(id);
    }, [browse.drillPath, favoritePaths, rootPath]);

    useEffect(() => {
        const close = () => {
            setMenu(null);
            setAssetMenu(null);
            setMoveMode(false);
            setAssetMoveMode(false);
            setAddMenuOpen(false);
        };
        window.addEventListener('mousedown', close);
        return () => window.removeEventListener('mousedown', close);
    }, []);

    const searchTerms = useMemo(() => getMaterialSearchTerms(deferredSearch), [deferredSearch]);
    const browseView = useMemo(() => {
        if (!tree) return null;
        return collectMaterialBrowseView({
            tree,
            drillPath: browse.drillPath,
            searchTerms,
            kindFilter,
            favoritePaths,
        });
    }, [browse.drillPath, favoritePaths, kindFilter, searchTerms, tree]);

    const libraryRootPathForCreate = useMemo(() => (rootPath ? tree?.path ?? rootPath : null), [rootPath, tree?.path]);
    const createParentPath = browseView?.isDrillDown ? browseView.currentFolder.path : libraryRootPathForCreate;
    const creatingAtCurrentView = Boolean(creatingParentPath && createParentPath && creatingParentPath === createParentPath);
    const showSiblingFolders = browseView?.isDrillDown && !browseView.isSearching && browseView.folders.length === 0;
    const navigationFolders = (showSiblingFolders ? browseView.parentFolder?.children : browseView?.folders) ?? [];
    const navigationFolder = showSiblingFolders ? browseView.parentFolder : browseView?.currentFolder;

    const startCreateFolder = (parentPath: string) => {
        setAddMenuOpen(false);
        if (parentPath !== createParentPath) runBrowse({ type: 'goToPath', path: parentPath });
        creatingCommitRef.current = false;
        setCreatingParentPath(parentPath);
        setCreatingName('我的文件夹');
    };

    const commitCreateFolder = async () => {
        if (!creatingParentPath || creatingCommitRef.current) return;
        creatingCommitRef.current = true;
        const created = await runOperation('已新建文件夹', () => onCreateFolder(creatingParentPath, creatingName.trim() || '我的文件夹'));
        if (created) {
            setCreatingParentPath(null);
            setCreatingName('我的文件夹');
        } else creatingCommitRef.current = false;
    };

    const openMenu = useCallback((folder: MaterialLibraryFolder, e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setMoveMode(false);
        setMenu({ folder, x: e.clientX, y: e.clientY });
    }, []);

    const openAssetMenu = useCallback((asset: MaterialLibraryAsset, parentPath: string, e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setAssetMoveMode(false);
        setAssetMenu({ asset, parentPath, x: e.clientX, y: e.clientY });
    }, []);

    const menuFolderIsTopLevel = Boolean(menu && tree?.children.some((c) => c.path === menu.folder.path));
    const targetFolders = menu
        ? allFolders.filter((folder) => {
              if (folder.path === menu.folder.path) return false;
              if (folder.path.startsWith(`${menu.folder.path}\\`) || folder.path.startsWith(`${menu.folder.path}/`)) return false;
              return true;
          })
        : [];
    const assetTargetFolders = assetMenu ? allFolders.filter((folder) => folder.path !== assetMenu.parentPath) : [];

    const toggleFavorite = useCallback((asset: MaterialLibraryAsset) => {
        setFavoritePaths((prev) => {
            const next = new Set(prev);
            if (next.has(asset.path)) next.delete(asset.path);
            else next.add(asset.path);
            return next;
        });
    }, []);

    const handleRenameAsset = useCallback(
        async (assetPath: string, parentPath: string, nextName: string) => {
            const renamed = await runOperation('已重命名素材', () => onRenameAsset(assetPath, parentPath, nextName));
            if (!renamed) return assetPath;
            setFavoritePaths((prev) => remapFavoritePaths(prev, assetPath, renamed));
            setRevealedAssetPath(renamed);
            return renamed;
        },
        [onRenameAsset, runOperation]
    );

    const handleMoveAsset = useCallback(
        async (assetPath: string, targetParentPath: string, assetName: string) => {
            const moved = await runOperation('已移动素材', () => onMoveAsset(assetPath, targetParentPath, assetName));
            if (!moved) return assetPath;
            setFavoritePaths((prev) => remapFavoritePaths(prev, assetPath, moved));
            runBrowse({ type: 'goToPath', path: targetParentPath });
            setRevealedAssetPath(moved);
            return moved;
        },
        [onMoveAsset, runOperation, runBrowse]
    );

    const handleDeleteAsset = useCallback(
        async (assetPath: string, parentPath: string) => {
            if (!window.confirm(tUi("将从磁盘永久删除该素材，是否继续？"))) return;
            await runOperation('已删除素材', async () => {
                await onDeleteAsset(assetPath, parentPath);
                setFavoritePaths((prev) => remapFavoritePaths(prev, assetPath, null));
                if (browse.previewAsset?.path === assetPath) dispatchBrowse({ type: 'closePreview' });
            });
        },
        [browse.previewAsset?.path, onDeleteAsset, runOperation]
    );

    const handleDownloadAsset = useCallback(
        async (asset: MaterialLibraryAsset) => {
            await runOperation('', async () => {
                if (!await downloadMaterialLibraryAsset(asset, getPreviewUrl)) throw new Error('无法读取素材，请重新加载后重试');
            });
        },
        [getPreviewUrl, runOperation]
    );

    const insertableAssets = useMemo(
        () =>
            (browseView?.assets ?? [])
                .map((item) => item.asset)
                .filter((asset) => asset.kind === 'image' || asset.kind === 'video' || asset.kind === 'audio'),
        [browseView]
    );

    const handleApplyAll = useCallback(async () => {
        if (insertableAssets.length === 0 || operationRef.current) return;
        if (insertableAssets.length > MATERIAL_APPLY_ALL_CONFIRM_THRESHOLD) {
            const ok = window.confirm(tUi("将该文件夹内全部 {0} 个素材应用到画布，是否继续？", insertableAssets.length));
            if (!ok) return;
        }
        await runOperation('', async () => {
            if (onInsertAssets) await onInsertAssets(insertableAssets);
            else for (const asset of insertableAssets) await onInsertAsset?.(asset);
        });
    }, [insertableAssets, onInsertAsset, onInsertAssets, runOperation]);

    const insertAsset = useCallback((asset: MaterialLibraryAsset) => runOperation('', async () => {
        if (onInsertAsset) await onInsertAsset(asset);
        else await onInsertAssets?.([asset]);
    }), [onInsertAsset, onInsertAssets, runOperation]);
    const applyAsset = onInsertAsset || onInsertAssets ? insertAsset : undefined;

    const renameFolder = useCallback(async (path: string, name: string) => {
        const renamed = await runOperation('已重命名文件夹', () => onRenameFolder(path, name));
        if (!renamed) return path;
        setFavoritePaths((prev) => remapFavoritePaths(prev, path, renamed, true));
        return renamed;
    }, [onRenameFolder, runOperation]);
    const importFiles = async (path: string) => {
        setAddMenuOpen(false);
        const count = await runOperation('', () => onImportFiles!(path));
        if (count) { toastSuccess(`已导入 ${count} 个素材`); runBrowse({ type: 'goToPath', path }); }
    };
    const previewIndex = browseView?.assets.findIndex(({ asset }) => asset.path === browse.previewAsset?.path) ?? -1;
    const previewNeighbor = (offset: number) => {
        const item = browseView?.assets[previewIndex + offset];
        if (item) dispatchBrowse({ type: 'selectAsset', asset: item.asset });
    };

    const openFolder = useCallback((path: string) => runBrowse({ type: 'openFolder', path }), [runBrowse]);
    const openAsset = useCallback((asset: MaterialLibraryAsset) => dispatchBrowse({ type: 'selectAsset', asset }), []);
    const consumeFolderRename = useCallback(() => setFolderRenameRequestPath(null), []);
    const consumeAssetRename = useCallback(() => setRenameRequestPath(null), []);
    const listProps = {
        isDark, favoritePaths, selectedFolderPath, folderRenameRequestPath, renameRequestPath,
        creatingName, setCreatingName, getPreviewUrl, getPreviewFallbackUrl, onInvalidateAssetPreview,
        onCommitCreateFolder: commitCreateFolder,
        onCancelCreateFolder: () => { creatingCommitRef.current = true; setCreatingParentPath(null); },
        onFolderRenameRequestConsumed: consumeFolderRename,
        onRenameRequestConsumed: consumeAssetRename,
        onOpenFolder: openFolder, onRenameFolder: renameFolder, onMoveAsset: handleMoveAsset,
        onOpenFolderMenu: openMenu, onRenameAsset: handleRenameAsset, onOpenAsset: openAsset,
        onToggleFavorite: toggleFavorite, onApplyToCanvas: applyAsset,
        onDownloadAsset: handleDownloadAsset, onOpenAssetMenu: openAssetMenu,
    };

    if (!open) return null;

    return (
        <div className={`material-library-overlay material-library-sidebar pose-wall-overlay ${isDark ? 'pose-wall-dark' : 'pose-wall-light'}${dragging ? ' is-dragging' : ''}`}
            onMouseDown={(event) => { if (event.target === event.currentTarget) handleClose(); }}
            onDragStart={(event) => {
                if (!(event.target as HTMLElement).closest('[data-material-asset-path]')) return;
                dragFrame.current = requestAnimationFrame(() => setDragging(true));
            }}
            onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Escape') {
                    event.preventDefault();
                    if (addMenuOpen) setAddMenuOpen(false);
                    else if (showOssSettings) setShowOssSettings(false);
                    else if (search) setSearch('');
                    else handleClose();
                }
                if (event.key === 'Tab' && !browse.previewAsset && !menu && !assetMenu) {
                    const elements = [...(sidebarRootRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? [])].filter(element => element.getClientRects().length);
                    const first = elements[0], last = elements[elements.length - 1];
                    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
                    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
                }
            }}>
            <div ref={sidebarRootRef} className="pose-wall-dialog material-library-dialog" role="dialog" aria-modal="true" aria-label={tUi("素材库")}>
                <div {...(browse.previewAsset ? { inert: '' } : {})} className="material-library-dialog-body">
                    <header className="pose-wall-header material-library-header">
                        <div className="pose-wall-heading"><div><h2>{tUi("素材库")}</h2><p>{tUi("整理图片、视频与音频，随时应用到画布")}</p></div></div>
                        <div className="material-library-header-actions">
                            <div className="material-library-add-menu">
                                <button type="button" className="pose-wall-icon" title={tUi("添加素材或文件夹")} aria-label={tUi("添加素材或文件夹")} aria-expanded={addMenuOpen}
                                    onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
                                    onClick={() => { if (!createParentPath) void onChooseRoot(); else setAddMenuOpen(value => !value); }}><Plus size={18} /></button>
                                {addMenuOpen && createParentPath && <div className="material-library-add-options" onMouseDown={event => event.stopPropagation()}>
                                    {onImportFiles && <button type="button" disabled={operationBusy} onClick={() => void importFiles(createParentPath)}><Upload size={14} />{tUi("导入素材")}</button>}
                                    <button type="button" disabled={operationBusy} onClick={() => startCreateFolder(createParentPath)}><FolderPlus size={14} />{tUi("新建文件夹")}</button>
                                </div>}
                            </div>
                            <button type="button" className="pose-wall-icon" title={tUi("从本机重新扫描")} aria-label={tUi("从本机重新扫描")} disabled={loading || operationBusy} aria-busy={loading}
                                onClick={() => { if (!rootPath) void onChooseRoot(); else void runOperation('', onRefresh); }}><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /></button>
                            <button type="button" className="pose-wall-icon" title={tUi("素材库云端备份设置")} aria-label={tUi("素材库云端备份设置")} aria-pressed={showOssSettings} onClick={() => setShowOssSettings(!showOssSettings)}><Settings size={16} /></button>
                            <button type="button" className="pose-wall-icon" aria-label={tUi("关闭素材库")} title={tUi("关闭 · Esc")} onClick={handleClose}><X size={19} /></button>
                        </div>
                    </header>
                {showOssSettings && (
                    <div className={`material-library-backup px-4 py-3 border text-xs space-y-3 ${
                        isDark ? 'border-white/[0.06] bg-white/[0.03] text-zinc-300' : 'border-zinc-200 bg-zinc-50 text-zinc-700'
                    }`}>
                        <label className="flex items-center gap-2 cursor-pointer font-medium">
                            <input
                                type="checkbox"
                                checked={materialOssSettings.enabled}
                                onChange={(e) => updateMaterialOssSettings({ enabled: e.target.checked })}
                                className="rounded accent-zinc-500"
                            />
                            <Cloud size={14} className="text-zinc-400" />
                            {tUi("启用素材库 OSS 备份")}</label>
                        {!materialOssAvailable && materialOssSettings.enabled && (
                            <div className={`flex items-start gap-1.5 p-2 rounded text-[10px] ${
                                isDark ? 'bg-amber-950/20 text-amber-400' : 'bg-amber-50 text-amber-800'
                            }`}>
                                <AlertCircle size={12} className="shrink-0 mt-0.5" />
                                <p>{tUi("仅限 Tauri 桌面端且须选择素材库。请先在「设置 → 画布功能 → 图床」中配置好阿里云 OSS 凭证。")}</p>
                            </div>
                        )}
                        {materialOssSettings.enabled && materialOssAvailable && (
                            <div className="pt-1 flex gap-2">
                                <button
                                    type="button"
                                    disabled={materialOssBusy}
                                    onClick={async () => {
                                        try {
                                            await uploadMaterialToCloud(rootPath ?? undefined);
                                        } catch (err) {
                                            alert(tUi("备份失败：{0}", (err instanceof Error ? err.message : String(err))));
                                        }
                                    }}
                                    className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded text-xs font-medium bg-zinc-200 text-zinc-900 hover:bg-white disabled:opacity-50"
                                >
                                    <Upload size={13} />
                                    {tUi("备份到云端")}</button>
                                <button
                                    type="button"
                                    disabled={materialOssBusy}
                                    onClick={async () => {
                                        try {
                                            await downloadFromCloud(rootPath ?? undefined);
                                        } catch (err) {
                                            alert(tUi("恢复失败：{0}", (err instanceof Error ? err.message : String(err))));
                                        }
                                    }}
                                    className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded text-xs font-medium border ${
                                        isDark
                                            ? 'bg-zinc-800 border-zinc-700 text-zinc-200 hover:bg-zinc-700 disabled:opacity-50'
                                            : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-50 disabled:opacity-50'
                                    }`}
                                >
                                    <Download size={13} />
                                    {tUi("从云端恢复")}</button>
                            </div>
                        )}
                        {materialOssBusy && materialOssProgress.percent > 0 && (
                            <div className="space-y-1">
                                <div className="flex justify-between items-center">
                                    <span className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                        {materialOssProgress.message || (materialOssProgress.kind === 'upload' ? tUi("正在备份") : tUi("正在恢复"))}...
                                    </span>
                                    <span className={`text-[10px] font-mono ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                        {materialOssProgress.percent}%
                                    </span>
                                </div>
                                <div className={`h-1 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`}>
                                    <div className="h-full rounded-full bg-zinc-400 transition-all duration-300" style={{ width: `${materialOssProgress.percent}%` }} />
                                </div>
                            </div>
                        )}
                    </div>
                )}

                    <div className="pose-wall-body">
                        <aside className="pose-wall-sidebar material-library-navigation" aria-label={tUi("素材目录")}>
                            <button type="button" className="pose-wall-nav-item" aria-current={!browseView?.isDrillDown ? 'page' : undefined} onClick={() => runBrowse({ type: 'backToFolders' })}><FolderOpen size={16} /><span>{tUi("全部文件夹")}</span></button>
                            <div className="material-library-folder-heading">
                                <span title={navigationFolder?.path}>{navigationFolder && navigationFolder.path !== tree?.path ? navigationFolder.name : tUi("文件夹")}</span>
                                <button type="button" className="pose-wall-icon" title={tUi("新建文件夹")} aria-label={tUi("新建文件夹")} disabled={!createParentPath || operationBusy} onClick={() => createParentPath && startCreateFolder(createParentPath)}><FolderPlus size={15} /></button>
                            </div>
                            {tree && browseView ? <MaterialLibraryVirtualList {...listProps}
                                viewKey={`folders|${rootPath}|${browse.drillPath}|${deferredSearch}|${kindFilter}`}
                                folders={navigationFolders} assets={[]} mediaLoadEnabled={false}
                                showCreateFolder={creatingAtCurrentView} assetHighlightPath={null}
                                emptyState={<p className="pose-wall-directory-empty">{rootPath ? tUi("此目录没有子文件夹") : tUi("选择目录，开始整理素材。")}</p>}
                            /> : <div className="pose-wall-folders"><p className="pose-wall-directory-empty">{tUi("选择素材库目录，浏览和管理你的素材。")}</p></div>}
                            <div className="material-library-root" title={rootPath || undefined}><FolderOpen size={13} /><span>{rootPath || tUi("未选择目录")}</span></div>
                            {(onOpenAiRoleLibrary || onOpenEagleLibrary) && <div className="material-library-links">
                                {onOpenAiRoleLibrary && <button type="button" className="pose-wall-add material-library-resource" title={tUi("资源库")} onClick={() => { handleClose(); onOpenAiRoleLibrary(); }}><ImageIcon size={15} />{tUi("资源库")}</button>}
                                {onOpenEagleLibrary && <button type="button" className="pose-wall-add" title={tUi("Eagle 素材库")} aria-label={tUi("Eagle 素材库")} onClick={() => { handleClose(); onOpenEagleLibrary(); }}><FolderOpen size={15} />Eagle</button>}
                            </div>}
                            <button type="button" className="pose-wall-add" disabled={operationBusy} onClick={() => void onChooseRoot()}><FolderOpen size={15} />{rootPath ? tUi("更换目录") : tUi("选择素材库根目录")}</button>
                        </aside>
                        <main className="pose-wall-main material-library-content" aria-busy={loading || search !== deferredSearch}>
                            <div className="pose-wall-toolbar">
                                <label className="pose-wall-search"><Search size={16} /><input ref={searchRef} value={search} onChange={event => setSearch(event.target.value)} placeholder={tUi("搜索全部素材")} aria-label={tUi("搜索素材")} />{search && <button type="button" aria-label={tUi("清空搜索")} title={tUi("清空搜索")} onClick={() => setSearch('')}><X size={14} /></button>}</label>
                                <div className="pose-wall-view-tools">
                                    <div className="pose-wall-layout-switch" role="group" aria-label={tUi("浏览方式")}>
                                        <button type="button" className="pose-wall-icon" aria-label={tUi("自适应浏览")} title={tUi("自适应浏览 · 原图比例")} aria-pressed={layoutMode === 'grid'} onClick={() => setLayoutMode('grid')}><LayoutGrid size={15} /></button>
                                        <button type="button" className="pose-wall-icon" aria-label={tUi("横向浏览")} title={tUi("横向浏览")} aria-pressed={layoutMode === 'landscape'} onClick={() => setLayoutMode('landscape')}><RectangleHorizontal size={16} /></button>
                                        <button type="button" className="pose-wall-icon" aria-label={tUi("竖向浏览")} title={tUi("竖向浏览")} aria-pressed={layoutMode === 'portrait'} onClick={() => setLayoutMode('portrait')}><RectangleVertical size={16} /></button>
                                        <button type="button" className="pose-wall-icon" aria-label={tUi("列表浏览")} title={tUi("列表浏览")} aria-pressed={layoutMode === 'list'} onClick={() => setLayoutMode('list')}><List size={16} /></button>
                                    </div>
                                    <label className="pose-wall-size" title={tUi("缩略图大小")}><ImageIcon size={14} /><input aria-label={tUi("缩略图大小")} type="range" min={80} max={240} step={8} value={thumbSize} onChange={event => setThumbSize(Number(event.target.value))} /><span>{thumbSize}</span></label>
                                </div>
                            </div>
                            <div className="material-library-filter-row">
                                <div className="material-library-kinds" role="group" aria-label={tUi("素材类型")}>
                                    {([{ id: 'all', label: '全部' }, { id: 'image', label: '图片' }, { id: 'video', label: '视频' }, { id: 'audio', label: '音频' }] as const).map(({ id, label }) => <button key={id} type="button" aria-pressed={kindFilter === id} onClick={() => { setKindFilter(id); dispatchBrowse({ type: 'closePreview' }); }}>{label}</button>)}
                                </div>
                                {browseView?.isDrillDown && !searchTerms.length && insertableAssets.length > 0 && (onInsertAsset || onInsertAssets) && <button type="button" className="material-library-apply-all" onClick={() => void handleApplyAll()} disabled={operationBusy} aria-busy={operationBusy}>{operationBusy ? tUi("处理中…") : tUi("全部应用")}</button>}
                            </div>
                            <nav className="pose-wall-location material-library-breadcrumb" aria-label={tUi("当前位置")}><FolderOpen size={14} />
                                <button type="button" onClick={() => runBrowse({ type: 'backToFolders' })}>{tUi("素材库")}</button>
                                {browseView?.crumbs.map(crumb => <React.Fragment key={crumb.path}><span>/</span><button type="button" title={crumb.path} onClick={() => runBrowse({ type: 'goToPath', path: crumb.path })}>{crumb.name}</button></React.Fragment>)}
                                {searchTerms.length > 0 && <span>{tUi("/ 搜索结果")}</span>}
                                <small>{browseView?.assets.length ?? 0}{tUi(" 项")}</small>
                            </nav>
                            {error && <div role="alert" className="pose-wall-error material-library-error"><AlertCircle size={14} /><span>{error}</span><button disabled={loading} onClick={() => void runOperation('', onRefresh)}>{tUi("重试")}</button></div>}
                            {loading && !tree ? <div role="status" className="pose-wall-empty"><RefreshCw size={28} className="animate-spin" /><p>{tUi("正在加载素材库…")}</p></div> : tree && browseView ? <MaterialLibraryVirtualList {...listProps}
                                viewKey={[rootPath, browse.drillPath, deferredSearch, kindFilter].join('|')}
                                folders={[]} assets={browseView.assets} layoutMode={layoutMode} thumbSize={thumbSize} mediaLoadEnabled={open}
                                showCreateFolder={false} assetHighlightPath={browse.previewAsset?.path ?? assetMenu?.asset.path ?? revealedAssetPath}
                                emptyState={<div className="pose-wall-empty">
                                    {browseView.isSearching ? <Search size={40} /> : <ImageIcon size={42} />}
                                    <h3>{browseView.isSearching ? tUi("没有找到匹配的素材") : kindFilter !== 'all' ? tUi("当前类型下没有素材") : browseView.folders.length ? tUi("选择文件夹，开始浏览素材") : tUi("这里还没有素材")}</h3>
                                    <p>{browseView.isSearching || kindFilter !== 'all' ? tUi("换个关键词，或查看全部类型。") : tUi("支持图片、视频与音频，点击预览或拖入画布。")}</p>
                                    {browseView.isSearching || kindFilter !== 'all' ? <button type="button" onClick={() => { setSearch(''); setKindFilter('all'); }}>{tUi("清除筛选")}</button> : onImportFiles && createParentPath ? <button type="button" disabled={operationBusy} onClick={() => void importFiles(createParentPath)}>{tUi("导入素材")}</button> : null}
                                </div>}
                            /> : <div className="pose-wall-empty material-library-no-root"><ImageIcon size={42} /><h3>{tUi("将素材整理到你的创作库")}</h3><p>{tUi("选择目录后，在这里浏览图片、视频与音频。")}</p><button type="button" onClick={() => void onChooseRoot()}>{tUi("选择素材库目录")}</button></div>}
                            <footer className="pose-wall-footer"><span>{browseView?.assets.length ?? 0}{tUi(" 项素材")}</span><span>{tUi("点击预览 · 拖入画布 · 右键管理")}</span></footer>
                        </main>
                    </div>
                </div>

            {open && browse.previewAsset && (
                <MaterialLibraryPreviewOverlay
                    key={browse.previewAsset.path}
                    asset={browse.previewAsset}
                    position={previewIndex >= 0 ? String(previewIndex + 1) + ' / ' + browseView?.assets.length : undefined}
                    onPrevious={previewIndex > 0 ? () => previewNeighbor(-1) : undefined}
                    onNext={previewIndex >= 0 && previewIndex < (browseView?.assets.length ?? 0) - 1 ? () => previewNeighbor(1) : undefined}
                    favorited={favoritePaths.has(browse.previewAsset.path)}
                    onToggleFavorite={toggleFavorite}
                    onDownload={handleDownloadAsset}
                    isDark={isDark}
                    getPreviewUrl={getPreviewUrl}
                    getPreviewFallbackUrl={getPreviewFallbackUrl}
                    onInvalidateAssetPreview={onInvalidateAssetPreview}
                    onClose={() => dispatchBrowse({ type: 'closePreview' })}
                    onApplyToCanvas={applyAsset}
                />
            )}

            {open && menu && (
                <MaterialLibraryMenu x={menu.x} y={menu.y} isDark={isDark} busy={operationBusy} onClose={() => setMenu(null)}>
                    {!moveMode ? (
                        <>
                            {onImportFiles && (
                                <button
                                    type="button"
                                    className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800"
                                    onClick={() => {
                                        void (async () => {
                                            await importFiles(menu.folder.path);
                                            setMenu(null);
                                        })();
                                    }}
                                >
                                    {tUi("导入文件…")}</button>
                            )}
                            <button type="button" className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800" onClick={() => { startCreateFolder(menu.folder.path); setMenu(null); }}>{tUi("新建文件夹")}</button>
                            <button
                                type="button"
                                className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800"
                                onClick={() => {
                                    setFolderRenameRequestPath(menu.folder.path);
                                    setMenu(null);
                                }}
                            >
                                {tUi("重命名")}</button>
                            <button type="button" className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800" onClick={() => setMoveMode(true)}>{tUi("移动到...")}</button>
                            {!menuFolderIsTopLevel && (
                                <button
                                    type="button"
                                    className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800"
                                    onClick={async () => {
                                        await runOperation('已创建文件夹副本', () => onDuplicateFolder(menu.folder.path));
                                        setMenu(null);
                                    }}
                                >
                                    {tUi("创建副本")}</button>
                            )}
                            <button type="button" className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800" onClick={async () => { if (!window.confirm(tUi("将永久删除「{0}」及其中所有文件，是否继续？", menu.folder.name))) return;
                                await runOperation('已删除文件夹', async () => { await onDeleteFolder(menu.folder.path); setFavoritePaths((prev) => remapFavoritePaths(prev, menu.folder.path, null, true)); }); setMenu(null); }}>{tUi("删除")}</button>
                        </>
                    ) : (
                        <>
                            <button type="button" className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800" onClick={() => setMoveMode(false)}>{tUi("返回")}</button>
                            {targetFolders.length === 0 && <p className="p-3 text-xs opacity-50">{tUi("没有可移动到的文件夹")}</p>}
                            {targetFolders.map((folder) => (
                                <button
                                    key={folder.path}
                                    type="button"
                                    onClick={async () => {
                                        const moved = await runOperation('已移动文件夹', () => onMoveFolder(menu.folder.path, folder.path));
                                        if (moved) { setFavoritePaths((prev) => remapFavoritePaths(prev, menu.folder.path, moved, true)); runBrowse({ type: 'goToPath', path: folder.path }); }
                                        setMenu(null);
                                    }}
                                    title={folder.path}
                                    className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800"
                                >
                                    {folder.name}
                                </button>
                            ))}
                        </>
                    )}
                </MaterialLibraryMenu>
            )}

            {open && assetMenu && (
                <MaterialLibraryMenu x={assetMenu.x} y={assetMenu.y} isDark={isDark} busy={operationBusy} onClose={() => setAssetMenu(null)}>
                    {assetMenu.asset.kind === 'image' && <button type="button" onClick={() => { openPhotoCraft({ library: assetMenu.asset }); setAssetMenu(null); onClose(); }}><ImageIcon size={14} />{tUi('在 PS 中编辑')}</button>}
                    {!assetMoveMode ? (
                        <>
                            {applyAsset &&
                                (assetMenu.asset.kind === 'image' ||
                                    assetMenu.asset.kind === 'video' ||
                                    assetMenu.asset.kind === 'audio') && (
                                    <button
                                        type="button"
                                        className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800"
                                        onClick={() => {
                                            void Promise.resolve(applyAsset(assetMenu.asset));
                                            setAssetMenu(null);
                                        }}
                                    >
                                        {tUi("应用到画布")}</button>
                                )}
                            <button
                                type="button"
                                className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800"
                                onClick={() => {
                                    toggleFavorite(assetMenu.asset);
                                    setAssetMenu(null);
                                }}
                            >
                                {favoritePaths.has(assetMenu.asset.path) ? tUi("取消收藏") : tUi("收藏")}
                            </button>
                            <button
                                type="button"
                                className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800"
                                onClick={() => {
                                    void handleDownloadAsset(assetMenu.asset);
                                    setAssetMenu(null);
                                }}
                            >
                                {tUi("下载")}</button>
                            <button
                                type="button"
                                className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800"
                                onClick={() => {
                                    setRenameRequestPath(assetMenu.asset.path);
                                    setAssetMenu(null);
                                }}
                            >
                                {tUi("重命名")}</button>
                            <button type="button" className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800" onClick={() => setAssetMoveMode(true)}>{tUi("移动到...")}</button>
                            <button
                                type="button"
                                className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800"
                                onClick={async () => {
                                    const copied = await runOperation('已创建素材副本', () => onDuplicateAsset(assetMenu.asset.path, assetMenu.parentPath, assetMenu.asset.name));
                                    if (copied) setRevealedAssetPath(copied);
                                    setAssetMenu(null);
                                }}
                            >
                                {tUi("创建副本")}</button>
                            <button
                                type="button"
                                className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800"
                                onClick={async () => {
                                    await handleDeleteAsset(assetMenu.asset.path, assetMenu.parentPath);
                                    setAssetMenu(null);
                                }}
                            >
                                {tUi("删除")}</button>
                        </>
                    ) : (
                        <>
                            <button type="button" className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800" onClick={() => setAssetMoveMode(false)}>{tUi("返回")}</button>
                            {assetTargetFolders.length === 0 && <p className="p-3 text-xs opacity-50">{tUi("没有可移动到的文件夹")}</p>}
                            {assetTargetFolders.map((folder) => (
                                <button
                                    key={folder.path}
                                    type="button"
                                    onClick={async () => {
                                        await handleMoveAsset(assetMenu.asset.path, folder.path, assetMenu.asset.name);
                                        setAssetMenu(null);
                                    }}
                                    title={folder.path}
                                    className="w-full text-left text-xs rounded-lg px-2 py-1.5 hover:bg-zinc-200/40 dark:hover:bg-zinc-800"
                                >
                                    {folder.name}
                                </button>
                            ))}
                        </>
                    )}
                </MaterialLibraryMenu>
            )}
            </div>
        </div>
    );
};

export default MaterialLibrarySidebar;
