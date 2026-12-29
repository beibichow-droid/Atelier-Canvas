import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Folder, MoreVertical } from 'lucide-react';
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../../config/materialLibrary';
import { formatMaterialLibraryDisplayName } from '../../config/materialLibrary';
import { isMaterialLibraryFavoritesFolder, type MaterialBrowseAsset } from '../../app/materialLibrary/materialLibraryBrowse';
import { MaterialLibraryAssetCard } from './MaterialLibraryAssetCard';
import { layoutMaterialRows } from './batchManageLayout';
import { toastError } from '../../utils/toastStore';
import './MaterialLibraryCardLayout.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type { MaterialKindFilter } from '../../app/materialLibrary/materialLibraryBrowse';
export { folderHasListMatch } from '../../app/materialLibrary/materialLibraryBrowse';

const moreBtnClass = (isDark: boolean) =>
    `material-library-folder-more flex h-7 w-7 shrink-0 items-center justify-center rounded-lg opacity-0 transition-opacity pointer-events-none group-hover:pointer-events-auto group-hover:opacity-100 ${
        isDark ? 'text-white/40 hover:bg-white/10 hover:text-white' : 'text-zinc-400 hover:bg-zinc-200 hover:text-zinc-900'
    }`;

const MATERIAL_FOLDER_ROW_HEIGHT = 40;
const MATERIAL_LIST_OVERSCAN = 8;

type MaterialFolderListRowProps = {
    folder: MaterialLibraryFolder;
    favoritePaths: Set<string>;
    isDark: boolean;
    isSelected: boolean;
    folderRenameRequestPath: string | null;
    onFolderRenameRequestConsumed: () => void;
    onOpenFolder: (path: string) => void;
    onRenameFolder: (folderPath: string, nextName: string) => Promise<string>;
    onMoveAsset: (assetPath: string, targetParentPath: string, assetName: string) => Promise<string>;
    onOpenFolderMenu: (folder: MaterialLibraryFolder, e: React.MouseEvent) => void;
};

const MaterialFolderListRow: React.FC<MaterialFolderListRowProps> = ({
    folder,
    favoritePaths,
    isDark,
    isSelected,
    folderRenameRequestPath,
    onFolderRenameRequestConsumed,
    onOpenFolder,
    onRenameFolder,
    onMoveAsset,
    onOpenFolderMenu,
}) => {
    useUiLanguage();
    const [editing, setEditing] = useState(false);
    const editingRef = useRef(false);
    const [editingName, setEditingName] = useState(folder.name);
    const [dragAssetOver, setDragAssetOver] = useState(false);
    const folderDndRef = useRef<HTMLDivElement>(null);
    const itemCount = isMaterialLibraryFavoritesFolder(folder.name)
        ? new Set([...folder.assets.map((asset) => asset.path), ...favoritePaths]).size + folder.children.length
        : folder.assets.length + folder.children.length;

    useEffect(() => {
        if (folderRenameRequestPath !== folder.path) return;
        editingRef.current = true;
        setEditing(true);
        onFolderRenameRequestConsumed();
    }, [folder.path, folderRenameRequestPath, onFolderRenameRequestConsumed]);

    useEffect(() => {
        if (!editing) setEditingName(folder.name);
    }, [folder.name, editing]);

    const commitRename = async () => {
        if (!editingRef.current) return;
        editingRef.current = false;
        const next = editingName.trim();
        setEditing(false);
        if (!next || next === folder.name) return;
        try { await onRenameFolder(folder.path, next); }
        catch (error) { toastError(error instanceof Error ? error.message : '重命名失败'); }
    };

    const hasMaterialLibraryDrag = (e: React.DragEvent) => {
        try {
            return Array.from(e.dataTransfer.types).includes('application/x-material-library-asset');
        } catch {
            return false;
        }
    };

    return (
        <div
            ref={folderDndRef}
            className={`h-10 rounded-xl ${
                dragAssetOver ? (isDark ? 'bg-emerald-950/40 ring-1 ring-emerald-600/50' : 'bg-emerald-50 ring-1 ring-emerald-400/70') : ''
            }`}
            onDragEnter={(e) => {
                if (!hasMaterialLibraryDrag(e)) return;
                e.preventDefault();
                e.stopPropagation();
                setDragAssetOver(true);
            }}
            onDragLeave={(e) => {
                const rel = e.relatedTarget as Node | null;
                if (rel && folderDndRef.current?.contains(rel)) return;
                setDragAssetOver(false);
            }}
            onDragOver={(e) => {
                if (!hasMaterialLibraryDrag(e)) return;
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'move';
            }}
            onDrop={async (e) => {
                setDragAssetOver(false);
                e.preventDefault();
                e.stopPropagation();
                const text = e.dataTransfer.getData('application/json');
                if (!text) return;
                try {
                    const data = JSON.parse(text);
                    if (data?.type !== 'material-library-asset' || typeof data.assetPath !== 'string' || typeof data.assetName !== 'string') return;
                    if (data.parentPath === folder.path) return;
                    await onMoveAsset(data.assetPath, folder.path, data.assetName);
                } catch (error) {
                    toastError(error instanceof Error ? error.message : '移动素材失败');
                }
            }}
        >
            <div
                className={`material-library-folder group flex h-full items-center gap-2 rounded-xl px-2.5 transition-colors ${
                    isSelected
                        ? isDark
                            ? 'bg-white/10 text-white'
                            : 'bg-zinc-300 text-zinc-900'
                        : isDark
                          ? 'text-white/80 hover:bg-white/[0.06]'
                          : 'text-zinc-700 hover:bg-zinc-200'
                }`}
                onContextMenu={(e) => onOpenFolderMenu(folder, e)}
                onClick={(e) => { if (!(e.target as Element).closest('button, input')) onOpenFolder(folder.path); }}
            >
                <Folder size={15} className={isDark ? 'text-white/45' : 'text-zinc-500'} />
                {editing ? (
                    <input
                        autoFocus
                        aria-label={tUi("文件夹名称")}
                        onFocus={(e) => e.currentTarget.select()}
                        value={editingName}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setEditingName(e.target.value)}
                        onBlur={() => void commitRename()}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitRename();
                            e.stopPropagation();
                            if (e.key === 'Escape') { editingRef.current = false; setEditing(false); }
                        }}
                        className={`min-w-0 flex-1 rounded border px-1 text-xs outline-none ${
                            isDark ? 'border-white/10 bg-black/40 text-white' : 'border-zinc-300 bg-white text-zinc-900'
                        }`}
                    />
                ) : (
                    <button type="button" title={folder.name} onClick={() => onOpenFolder(folder.path)} className="h-full min-w-0 flex-1 truncate text-left text-[13px]">{formatMaterialLibraryDisplayName(folder.name, 12)}</button>
                )}
                <span className={`text-[11px] ${isDark ? 'text-white/30' : 'text-zinc-400'}`}>{itemCount}</span>
                <button type="button" aria-label={tUi("{0}的更多操作", folder.name)} onClick={(e) => onOpenFolderMenu(folder, e)} className={moreBtnClass(isDark)}>
                    <MoreVertical size={15} />
                </button>
            </div>
        </div>
    );
};

type MaterialCreateFolderListRowProps = {
    isDark: boolean;
    creatingName: string;
    setCreatingName: (v: string) => void;
    onCommitCreateFolder: () => void | Promise<void>;
    onCancelCreateFolder: () => void;
    onFocus?: () => void;
    onBlur?: () => void;
};

const MaterialCreateFolderListRow: React.FC<MaterialCreateFolderListRowProps> = ({
    isDark,
    creatingName,
    setCreatingName,
    onCommitCreateFolder,
    onCancelCreateFolder,
    onFocus,
    onBlur,
}) => { useUiLanguage(); return ((
    <div className="flex h-10 items-center gap-2 px-2.5">
        <Folder size={15} className={isDark ? 'text-white/35' : 'text-zinc-400'} />
        <input
            autoFocus
            value={creatingName}
            onChange={(e) => setCreatingName(e.target.value)}
            onFocus={onFocus}
            onBlur={onBlur ?? (() => void onCommitCreateFolder())}
            onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') void onCommitCreateFolder();
                if (e.key === 'Escape') onCancelCreateFolder();
            }}
            placeholder={tUi("新文件夹名称")}
            className={`min-w-0 flex-1 rounded border px-1 text-xs outline-none ${
                isDark ? 'border-white/10 bg-black/40 text-white' : 'border-zinc-300 bg-white text-zinc-900'
            }`}
        />
    </div>
)); };

export type MaterialLibraryVirtualListProps = {
    viewKey?: string;
    layoutMode?: 'grid' | 'landscape' | 'portrait' | 'list';
    thumbSize?: number;
    folders: MaterialLibraryFolder[];
    assets: MaterialBrowseAsset[];
    isDark: boolean;
    mediaLoadEnabled?: boolean;
    showCreateFolder: boolean;
    creatingName: string;
    setCreatingName: (v: string) => void;
    onCommitCreateFolder: () => void | Promise<void>;
    onCancelCreateFolder: () => void;
    onRootCreateFocus?: () => void;
    onRootCreateBlur?: () => void;
    selectedFolderPath: string | null;
    folderRenameRequestPath: string | null;
    onFolderRenameRequestConsumed: () => void;
    renameRequestPath: string | null;
    onRenameRequestConsumed: () => void;
    assetHighlightPath: string | null;
    favoritePaths: Set<string>;
    onOpenFolder: (path: string) => void;
    onRenameFolder: (folderPath: string, nextName: string) => Promise<string>;
    onMoveAsset: (assetPath: string, targetParentPath: string, assetName: string) => Promise<string>;
    onOpenFolderMenu: (folder: MaterialLibraryFolder, e: React.MouseEvent) => void;
    getPreviewUrl: (asset: MaterialLibraryAsset) => Promise<string | null>;
    getPreviewFallbackUrl?: (assetPath: string) => string | null;
    onInvalidateAssetPreview?: (assetPath: string) => void;
    onRenameAsset: (assetPath: string, parentPath: string, nextName: string) => Promise<string>;
    onOpenAsset: (asset: MaterialLibraryAsset) => void;
    onToggleFavorite: (asset: MaterialLibraryAsset) => void;
    onApplyToCanvas?: (asset: MaterialLibraryAsset) => void | Promise<void>;
    onDownloadAsset: (asset: MaterialLibraryAsset) => void | Promise<void>;
    onOpenAssetMenu: (asset: MaterialLibraryAsset, parentPath: string, e: React.MouseEvent) => void;
    emptyState?: React.ReactNode;
};

const renderFolderRow = (
    folder: MaterialLibraryFolder,
    props: Pick<
        MaterialLibraryVirtualListProps,
        | 'isDark'
        | 'favoritePaths'
        | 'selectedFolderPath'
        | 'folderRenameRequestPath'
        | 'onFolderRenameRequestConsumed'
        | 'onOpenFolder'
        | 'onRenameFolder'
        | 'onMoveAsset'
        | 'onOpenFolderMenu'
    >
) => (
    <MaterialFolderListRow
        folder={folder}
        favoritePaths={props.favoritePaths}
        isDark={props.isDark}
        isSelected={folder.path === props.selectedFolderPath}
        folderRenameRequestPath={props.folderRenameRequestPath}
        onFolderRenameRequestConsumed={props.onFolderRenameRequestConsumed}
        onOpenFolder={props.onOpenFolder}
        onRenameFolder={props.onRenameFolder}
        onMoveAsset={props.onMoveAsset}
        onOpenFolderMenu={props.onOpenFolderMenu}
    />
);

export const MaterialLibraryVirtualList: React.FC<MaterialLibraryVirtualListProps> = memo(
    function MaterialLibraryVirtualList(props) {
    useUiLanguage();
        const {
            folders,
            assets,
            isDark,
            layoutMode = 'grid',
            thumbSize = 144,
            mediaLoadEnabled = true,
            showCreateFolder,
            creatingName,
            setCreatingName,
            onCommitCreateFolder,
            onCancelCreateFolder,
            onRootCreateFocus,
            onRootCreateBlur,
            renameRequestPath,
            onRenameRequestConsumed,
            assetHighlightPath,
            favoritePaths,
            getPreviewUrl,
            getPreviewFallbackUrl,
            onInvalidateAssetPreview,
            onRenameAsset,
            onOpenAsset,
            onToggleFavorite,
            onApplyToCanvas,
            onDownloadAsset,
            onOpenAssetMenu,
            emptyState,
        } = props;

        const containerRef = useRef<HTMLDivElement>(null);
        const [scrollTop, setScrollTop] = useState(0);
        const [viewport, setViewport] = useState({ width: 320, height: 400 });
        const [pendingFocusPath, setPendingFocusPath] = useState<string | null>(null);
        const scrollTopRef = useRef(0);
        const rafRef = useRef<number | null>(null);
        const folderOnly = assets.length === 0;
        const mediaRatios = useRef(new Map<string, number>());
        const dimensionsFrame = useRef<number | null>(null);
        const [dimensionsVersion, setDimensionsVersion] = useState(0);
        const recordMediaSize = useCallback((event: React.SyntheticEvent<HTMLDivElement>) => {
            const media = event.target;
            const width = media instanceof HTMLImageElement ? media.naturalWidth : media instanceof HTMLVideoElement ? media.videoWidth : 0;
            const height = media instanceof HTMLImageElement ? media.naturalHeight : media instanceof HTMLVideoElement ? media.videoHeight : 0;
            if (!width || !height) return;
            const path = (media as HTMLElement).closest<HTMLElement>('[data-material-asset-path]')?.dataset.materialAssetPath;
            const ratio = width / height;
            if (!path || mediaRatios.current.get(path) === ratio) return;
            mediaRatios.current.set(path, ratio);
            if (layoutMode !== 'grid' || dimensionsFrame.current !== null) return;
            // Only already-visible thumbnails report dimensions; batch their layout updates once per frame.
            dimensionsFrame.current = requestAnimationFrame(() => {
                dimensionsFrame.current = null;
                setDimensionsVersion(version => version + 1);
            });
        }, [layoutMode]);

        useEffect(() => {
            if (containerRef.current) containerRef.current.scrollTop = 0;
            scrollTopRef.current = 0;
            setScrollTop(0);
        }, [props.viewKey, layoutMode]);

        useEffect(() => {
            const container = containerRef.current;
            if (!container) return;
            const updateSize = () => setViewport((previous) => {
                const width = container.clientWidth;
                const height = container.clientHeight;
                return previous.width === width && previous.height === height ? previous : { width, height };
            });
            updateSize();
            const resizeObserver = new ResizeObserver(updateSize);
            resizeObserver.observe(container);
            return () => resizeObserver.disconnect();
        }, []);

        const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
            const newScrollTop = e.currentTarget.scrollTop;
            scrollTopRef.current = newScrollTop;
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
            rafRef.current = requestAnimationFrame(() => {
                setScrollTop(scrollTopRef.current);
                rafRef.current = null;
            });
        }, []);

        useEffect(
            () => () => {
                if (rafRef.current) cancelAnimationFrame(rafRef.current);
                if (dimensionsFrame.current !== null) cancelAnimationFrame(dimensionsFrame.current);
            },
            []
        );

        const folderRows = useMemo(() => {
            const rows: Array<{ key: string; folder?: MaterialLibraryFolder; create?: boolean }> = [];
            if (showCreateFolder) rows.push({ key: 'c:new', create: true });
            for (const folder of folders) rows.push({ key: `f:${folder.path}`, folder });
            return rows;
        }, [folders, showCreateFolder]);

        const contentWidth = Math.max(1, viewport.width - 20);
        const assetOffset = folderRows.length * MATERIAL_FOLDER_ROW_HEIGHT + (folderRows.length && !folderOnly ? 8 : 0);
        const assetLayout = useMemo(() => {
            if (layoutMode === 'grid') {
                return layoutMaterialRows(assets.map(({ asset }) => ({
                    type: asset.kind === 'video' ? 'video' as const : 'image' as const,
                    width: mediaRatios.current.get(asset.path), height: 1,
                })), contentWidth, thumbSize);
            }
            const cols = layoutMode === 'list' ? 1 : Math.max(1, Math.floor((contentWidth + 8) / (thumbSize + 8)));
            const width = (contentWidth - (cols - 1) * 8) / cols;
            const height = layoutMode === 'list' ? Math.max(80, thumbSize / 2 + 12) : width / (layoutMode === 'landscape' ? 1.6 : .75) + 32;
            return {
                cols,
                height: Math.max(0, Math.ceil(assets.length / cols) * (height + 8) - 8),
                tiles: assets.map((_, index) => ({ left: (index % cols) * (width + 8), top: Math.floor(index / cols) * (height + 8), width, height })),
            };
        }, [assets, contentWidth, layoutMode, thumbSize, dimensionsVersion]);
        const totalHeight = assetOffset + assetLayout.height;
        const firstFolder = Math.max(0, Math.floor(scrollTop / MATERIAL_FOLDER_ROW_HEIGHT) - MATERIAL_LIST_OVERSCAN);
        const lastFolder = Math.min(folderRows.length, Math.ceil((scrollTop + viewport.height) / MATERIAL_FOLDER_ROW_HEIGHT) + MATERIAL_LIST_OVERSCAN);
        const visibleAssets = assetLayout.tiles.flatMap((tile, index) => tile.top + tile.height + assetOffset >= scrollTop - 300 && tile.top + assetOffset <= scrollTop + viewport.height + 300 ? [index] : []);

        const revealRow = useCallback((top: number, height: number) => {
            const container = containerRef.current;
            if (!container) return;
            if (top < container.scrollTop || height > container.clientHeight) container.scrollTop = top;
            else if (top + height > container.scrollTop + container.clientHeight) container.scrollTop = top + height - container.clientHeight;
            scrollTopRef.current = container.scrollTop;
            setScrollTop(container.scrollTop);
        }, []);

        useEffect(() => {
            const path = renameRequestPath || assetHighlightPath;
            const index = path ? assets.findIndex(({ asset }) => asset.path === path) : -1;
            const tile = assetLayout.tiles[index];
            if (tile) revealRow(assetOffset + tile.top, tile.height);
            // Thumbnail dimensions settling must not pull a user back to a previously highlighted asset.
        }, [renameRequestPath, assetHighlightPath, assets, assetOffset, contentWidth, layoutMode, thumbSize, revealRow]);

        useEffect(() => {
            const index = props.folderRenameRequestPath
                ? folderRows.findIndex((row) => row.folder?.path === props.folderRenameRequestPath) : -1;
            if (index >= 0) revealRow(index * MATERIAL_FOLDER_ROW_HEIGHT, MATERIAL_FOLDER_ROW_HEIGHT);
            else if (showCreateFolder) revealRow(0, MATERIAL_FOLDER_ROW_HEIGHT);
        }, [props.folderRenameRequestPath, showCreateFolder, folderRows, revealRow]);

        useEffect(() => {
            if (!pendingFocusPath) return;
            const card = Array.from(containerRef.current?.querySelectorAll<HTMLElement>('[data-material-asset-path]') ?? [])
                .find((element) => element.dataset.materialAssetPath === pendingFocusPath);
            const button = card?.querySelector<HTMLButtonElement>('button[aria-label^="预览 "]');
            if (button) { button.focus({ preventScroll: true }); setPendingFocusPath(null); }
        }, [pendingFocusPath, scrollTop, assetLayout]);

        const navigateCards = (event: React.KeyboardEvent<HTMLDivElement>) => {
            const target = event.target as HTMLElement;
            if (!target.matches('button[aria-label^="预览 "]') || event.altKey || event.ctrlKey || event.metaKey) return;
            const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -assetLayout.cols, ArrowDown: assetLayout.cols };
            const offset = offsets[event.key];
            if (offset == null) return;
            const path = target.closest<HTMLElement>('[data-material-asset-path]')?.dataset.materialAssetPath;
            const index = assets.findIndex(({ asset }) => asset.path === path);
            if (index < 0) return;
            const next = Math.max(0, Math.min(assets.length - 1, index + offset));
            event.preventDefault();
            const tile = assetLayout.tiles[next];
            revealRow(assetOffset + tile.top, tile.height);
            setPendingFocusPath(assets[next].asset.path);
        };

        return (
            <div ref={containerRef} className="material-library-scroll material-library-virtual-list min-h-0 flex-1 overflow-y-auto px-2.5 py-2" data-layout={layoutMode} onScroll={handleScroll} onKeyDown={navigateCards} onLoadCapture={recordMediaSize} onLoadedMetadataCapture={recordMediaSize}>
                <div className="relative" style={{ height: totalHeight }}>
                    {folderRows.slice(firstFolder, lastFolder).map((row, index) => (
                        <div key={row.key} className="absolute left-0 right-0" style={{ top: (firstFolder + index) * MATERIAL_FOLDER_ROW_HEIGHT, height: MATERIAL_FOLDER_ROW_HEIGHT }}>
                            {row.create ? (
                                <MaterialCreateFolderListRow
                                    isDark={isDark}
                                    creatingName={creatingName}
                                    setCreatingName={setCreatingName}
                                    onCommitCreateFolder={onCommitCreateFolder}
                                    onCancelCreateFolder={onCancelCreateFolder}
                                    onFocus={onRootCreateFocus}
                                    onBlur={onRootCreateBlur}
                                />
                            ) : row.folder ? renderFolderRow(row.folder, props) : null}
                        </div>
                    ))}
                    {visibleAssets.map((index) => {
                        const { asset, parentPath } = assets[index];
                        const tile = assetLayout.tiles[index];
                        return <div key={asset.path} className="material-library-asset-tile" style={{ ...tile, top: assetOffset + tile.top }}>
                            <MaterialLibraryAssetCard
                                key={asset.path}
                                asset={asset}
                                parentPath={parentPath}
                                isDark={isDark}
                                highlight={assetHighlightPath === asset.path}
                                favorited={favoritePaths.has(asset.path)}
                                renameRequestPath={renameRequestPath}
                                onRenameRequestConsumed={onRenameRequestConsumed}
                                getPreviewUrl={getPreviewUrl}
                                getPreviewFallbackUrl={getPreviewFallbackUrl}
                                onInvalidateAssetPreview={onInvalidateAssetPreview}
                                onRenameAsset={onRenameAsset}
                                onOpenAsset={onOpenAsset}
                                onToggleFavorite={onToggleFavorite}
                                onApplyToCanvas={onApplyToCanvas}
                                onDownload={onDownloadAsset}
                                onOpenAssetMenu={onOpenAssetMenu}
                                shouldLoadMedia={mediaLoadEnabled}
                                scrollRootRef={containerRef}
                            />
                        </div>;
                    })}
                </div>
                {folderOnly && folderRows.length === 0 && emptyState}
            </div>
        );
    }
);

MaterialLibraryVirtualList.displayName = 'MaterialLibraryVirtualList';
