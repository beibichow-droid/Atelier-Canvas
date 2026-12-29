import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FileAudio, FileVideo, Folder, FolderOpen, Image as ImageIcon, Play, Plus, X } from 'lucide-react';
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../../config/materialLibrary';
import { isMaterialLibraryDefaultFolder } from '../../config/materialLibrary';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type SidebarStateRoot = {
    expandedPaths?: string[];
    saveModalExpandedPaths?: string[];
    updatedAt?: string;
};
type SidebarState = { version: number; roots: Record<string, SidebarStateRoot>; updatedAt?: string };

type FolderTextPromptState =
    | null
    | { mode: 'create'; parentPath: string }
    | { mode: 'rename'; folderPath: string; initialName: string };

interface Props {
    isOpen: boolean;
    isDark: boolean;
    rootPath: string | null;
    tree: MaterialLibraryFolder | null;
    selectedFolderPath: string | null;
    onClose: () => void;
    onSelectFolder: (path: string) => void;
    onChooseRoot: () => Promise<boolean>;
    onCreateFolder: (parentPath: string, name: string) => Promise<string>;
    onRenameFolder: (folderPath: string, nextName: string) => Promise<string>;
    onDeleteFolder: (folderPath: string) => Promise<void>;
    onConfirm: (folderPath: string) => Promise<void>;
    getPreviewUrl?: (asset: MaterialLibraryAsset) => Promise<string | null>;
}

const SaveAssetRow: React.FC<{
    asset: MaterialLibraryAsset;
    depth: number;
    isDark: boolean;
    getPreviewUrl: (asset: MaterialLibraryAsset) => Promise<string | null>;
}> = ({ asset, depth, isDark, getPreviewUrl }) => {
    useUiLanguage();
    const [thumbUrl, setThumbUrl] = useState<string | null>(null);

    useEffect(() => {
        if (asset.kind !== 'image' && asset.kind !== 'video') return;
        let cancelled = false;
        void getPreviewUrl(asset).then((url) => {
            if (!cancelled) setThumbUrl(url);
        });
        return () => {
            cancelled = true;
        };
    }, [asset, getPreviewUrl]);

    return (
        <div
            className={`flex items-center gap-2 px-2 py-1 rounded-lg ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}
            style={{ paddingLeft: `${16 + depth * 16}px` }}
        >
            <div className={`relative h-7 w-7 shrink-0 overflow-hidden rounded ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`}>
                {asset.kind === 'video' && thumbUrl ? (
                    <>
                        <video src={thumbUrl} className="h-full w-full object-cover" muted playsInline preload="metadata" />
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
                            <Play size={10} className="text-white drop-shadow" fill="currentColor" />
                        </div>
                    </>
                ) : asset.kind === 'image' && thumbUrl ? (
                    <img src={thumbUrl} alt="" className="h-full w-full object-cover" />
                ) : asset.kind === 'audio' ? (
                    <div className="flex h-full w-full items-center justify-center">
                        <FileAudio size={14} className={isDark ? 'text-zinc-400' : 'text-zinc-500'} />
                    </div>
                ) : asset.kind === 'video' ? (
                    <div className="flex h-full w-full items-center justify-center">
                        <FileVideo size={14} className={isDark ? 'text-zinc-400' : 'text-zinc-500'} />
                    </div>
                ) : (
                    <div className="flex h-full w-full items-center justify-center">
                        <ImageIcon size={14} className={isDark ? 'text-zinc-400' : 'text-zinc-500'} />
                    </div>
                )}
            </div>
            <span className="min-w-0 flex-1 truncate text-xs">{asset.name}</span>
        </div>
    );
};

export const SaveToMaterialLibraryModal: React.FC<Props> = ({
    isOpen,
    isDark,
    rootPath,
    tree,
    selectedFolderPath,
    onClose,
    onSelectFolder,
    onChooseRoot,
    onCreateFolder,
    onRenameFolder,
    onDeleteFolder,
    onConfirm,
    getPreviewUrl,
}) => {
    useUiLanguage();
    const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());
    const [folderTextPrompt, setFolderTextPrompt] = useState<FolderTextPromptState>(null);
    const [folderNameDraft, setFolderNameDraft] = useState('');
    const folderNameInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!isOpen || !rootPath) return;
        const run = async () => {
            const raw = (await localCacheManager.loadMaterialLibrarySidebarState()) as SidebarState | null;
            const saved = raw?.roots?.[rootPath]?.saveModalExpandedPaths;
            if (Array.isArray(saved) && saved.length > 0) {
                setExpandedPaths(new Set(saved));
                return;
            }
            const defaults = new Set<string>();
            for (const child of tree?.children || []) {
                if (isMaterialLibraryDefaultFolder(child.name)) defaults.add(child.path);
            }
            setExpandedPaths(defaults);
        };
        void run();
    }, [isOpen, rootPath, tree?.path, tree?.children]);

    useEffect(() => {
        if (!isOpen || !rootPath) return;
        const id = window.setTimeout(async () => {
            const raw = ((await localCacheManager.loadMaterialLibrarySidebarState()) as SidebarState | null) || {
                version: 1,
                roots: {},
            };
            const prev = raw.roots[rootPath] || {};
            raw.roots[rootPath] = {
                ...prev,
                saveModalExpandedPaths: Array.from(expandedPaths),
                updatedAt: new Date().toISOString(),
            };
            raw.updatedAt = new Date().toISOString();
            await localCacheManager.saveMaterialLibrarySidebarState(raw);
        }, 250);
        return () => window.clearTimeout(id);
    }, [expandedPaths, isOpen, rootPath]);

    useEffect(() => {
        if (!folderTextPrompt) return;
        setFolderNameDraft(folderTextPrompt.mode === 'rename' ? folderTextPrompt.initialName : '我的文件夹');
        const id = requestAnimationFrame(() => folderNameInputRef.current?.focus());
        return () => cancelAnimationFrame(id);
    }, [folderTextPrompt]);

    const confirmFolderTextPrompt = useCallback(async () => {
        if (!folderTextPrompt) return;
        const name = folderNameDraft.trim();
        if (!name) {
            setFolderTextPrompt(null);
            return;
        }
        if (folderTextPrompt.mode === 'create') {
            await onCreateFolder(folderTextPrompt.parentPath, name);
        } else if (name !== folderTextPrompt.initialName) {
            await onRenameFolder(folderTextPrompt.folderPath, name);
        }
        setFolderTextPrompt(null);
    }, [folderNameDraft, folderTextPrompt, onCreateFolder, onRenameFolder]);

    if (!isOpen) return null;

    const toggleExpanded = (path: string) => {
        setExpandedPaths((prev) => {
            const next = new Set(prev);
            if (next.has(path)) next.delete(path);
            else next.add(path);
            return next;
        });
    };

    const renderFolder = (folder: MaterialLibraryFolder, depth: number) => {
        const expanded = expandedPaths.has(folder.path);
        const selected = selectedFolderPath === folder.path;
        return (
            <div key={folder.path}>
                <div
                    className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-lg cursor-pointer ${selected ? (isDark ? 'bg-zinc-700/80 text-zinc-100' : 'bg-zinc-300/80 text-zinc-900') : (isDark ? 'text-zinc-300 hover:bg-zinc-800/70' : 'text-zinc-700 hover:bg-zinc-200/60')}`}
                    style={{ paddingLeft: `${8 + depth * 16}px` }}
                    onClick={() => onSelectFolder(folder.path)}
                >
                    <button
                        className={`shrink-0 p-0.5 rounded ${isDark ? 'hover:bg-zinc-700' : 'hover:bg-zinc-200'}`}
                        onClick={(e) => {
                            e.stopPropagation();
                            toggleExpanded(folder.path);
                        }}
                    >
                        {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    </button>
                    {expanded ? <FolderOpen size={14} /> : <Folder size={14} />}
                    <span className="text-xs truncate flex-1">{folder.name}</span>
                    <button
                        type="button"
                        title={tUi("在此文件夹下新建")}
                        className={`opacity-0 group-hover:opacity-100 shrink-0 rounded px-1 py-0.5 text-[10px] ${isDark ? 'hover:bg-zinc-700 text-zinc-300' : 'hover:bg-zinc-300 text-zinc-600'}`}
                        onClick={(e) => {
                            e.stopPropagation();
                            setExpandedPaths((prev) => new Set(prev).add(folder.path));
                            setFolderTextPrompt({ mode: 'create', parentPath: folder.path });
                        }}
                    >
                        {tUi("+新建")}</button>
                    <button
                        type="button"
                        title={tUi("重命名")}
                        className={`opacity-0 group-hover:opacity-100 shrink-0 rounded px-1 py-0.5 text-[10px] ${isDark ? 'hover:bg-zinc-700 text-zinc-300' : 'hover:bg-zinc-300 text-zinc-600'}`}
                        onClick={(e) => {
                            e.stopPropagation();
                            setFolderTextPrompt({ mode: 'rename', folderPath: folder.path, initialName: folder.name });
                        }}
                    >
                        {tUi("改名")}</button>
                    <button
                        type="button"
                        className={`opacity-0 group-hover:opacity-100 text-[10px] px-1.5 py-0.5 rounded ${isDark ? 'hover:bg-zinc-700 text-zinc-400' : 'hover:bg-zinc-300 text-zinc-500'}`}
                        onClick={async (e) => {
                            e.stopPropagation();
                            await onDeleteFolder(folder.path);
                        }}
                    >
                        {tUi("删")}</button>
                </div>
                {expanded && folder.assets.length === 0 && (
                    <div className={`text-xs px-2 py-1.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`} style={{ paddingLeft: `${30 + depth * 16}px` }}>
                        {tUi("该文件夹暂无素材")}</div>
                )}
                {expanded &&
                    folder.assets.map((asset) =>
                        getPreviewUrl ? (
                            <SaveAssetRow key={asset.path} asset={asset} depth={depth} isDark={isDark} getPreviewUrl={getPreviewUrl} />
                        ) : (
                            <div
                                key={asset.path}
                                className={`truncate text-xs px-2 py-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}
                                style={{ paddingLeft: `${24 + depth * 16}px` }}
                            >
                                {asset.name}
                            </div>
                        )
                    )}
                {expanded && folder.children.map((c) => renderFolder(c, depth + 1))}
            </div>
        );
    };

    const folderPromptTitle =
        folderTextPrompt?.mode === 'create' ? '新建文件夹' : folderTextPrompt?.mode === 'rename' ? '重命名文件夹' : '';

    return (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/20 backdrop-blur-[1px]">
            <div className={`w-[400px] max-w-[92vw] max-h-[86vh] rounded-3xl border overflow-hidden ${isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-100' : 'bg-[#f5f5f7] border-zinc-200 text-zinc-900'}`}>
                <div className={`h-12 px-4 flex items-center gap-2 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                    <FolderOpen size={16} className={isDark ? 'text-zinc-400' : 'text-zinc-500'} />
                    <span className="flex-1 text-lg font-semibold leading-none tracking-tight">{tUi("保存到素材库")}</span>
                    <button
                        type="button"
                        className={`text-sm px-2 py-1 rounded-lg ${isDark ? 'hover:bg-zinc-800 text-zinc-200' : 'hover:bg-zinc-200 text-zinc-700'}`}
                        onClick={() => {
                            if (!tree?.path) {
                                void onChooseRoot();
                                return;
                            }
                            setFolderTextPrompt({ mode: 'create', parentPath: selectedFolderPath || tree.path });
                        }}
                    >
                        {tUi("+ 新建文件夹")}</button>
                    <button className={`h-8 w-8 rounded-lg flex items-center justify-center ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-zinc-200'}`} onClick={onClose}>
                        <X size={16} />
                    </button>
                </div>
                {!rootPath && (
                    <div className="p-4">
                        <button className={`w-full text-xs px-3 py-2 rounded-lg border ${isDark ? 'border-zinc-700 hover:bg-zinc-800' : 'border-zinc-300 hover:bg-zinc-100'}`} onClick={() => void onChooseRoot()}>
                            {tUi("选择素材库根目录")}</button>
                    </div>
                )}
                <div className="p-4 h-[490px] overflow-y-auto overflow-x-hidden rh-scroll-minimal">
                    {tree ? renderFolder(tree, 0) : <div className={`text-xs ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("暂无素材库目录")}</div>}
                </div>
                <div className={`h-20 px-5 flex items-center justify-end gap-2 border-t ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                    <button className={`h-10 px-5 text-xl rounded-2xl ${isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100' : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-700'}`} onClick={onClose}>{tUi("取消")}</button>
                    <button
                        className={`h-10 px-5 text-xl rounded-2xl ${isDark ? 'bg-white text-zinc-900 hover:bg-zinc-200' : 'bg-zinc-900 text-white hover:bg-black'}`}
                        onClick={() => selectedFolderPath && void onConfirm(selectedFolderPath)}
                    >
                        {tUi("保存")}</button>
                </div>
            </div>

            {folderTextPrompt && (
                <div
                    className="fixed inset-0 z-[100002] flex items-center justify-center bg-black/50 p-4"
                    role="presentation"
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget) setFolderTextPrompt(null);
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        className={`w-full max-w-sm rounded-2xl border p-4 shadow-2xl ${isDark ? 'border-zinc-600 bg-[#141416] text-zinc-100' : 'border-zinc-200 bg-white text-zinc-900'}`}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <div className="mb-3 text-sm font-semibold">{tUi(folderPromptTitle)}</div>
                        <input
                            ref={folderNameInputRef}
                            value={folderNameDraft}
                            onChange={(e) => setFolderNameDraft(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') void confirmFolderTextPrompt();
                                if (e.key === 'Escape') setFolderTextPrompt(null);
                            }}
                            className={`mb-4 w-full rounded-xl border px-3 py-2 text-sm outline-none ${isDark ? 'border-zinc-600 bg-zinc-900 text-zinc-100' : 'border-zinc-300 bg-zinc-50 text-zinc-900'}`}
                            placeholder={tUi("文件夹名称")}
                        />
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                className={`rounded-xl px-4 py-2 text-sm ${isDark ? 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700' : 'bg-zinc-200 text-zinc-800 hover:bg-zinc-300'}`}
                                onClick={() => setFolderTextPrompt(null)}
                            >
                                {tUi("取消")}</button>
                            <button
                                type="button"
                                className={`rounded-xl px-4 py-2 text-sm font-medium ${isDark ? 'bg-white text-zinc-900 hover:bg-zinc-200' : 'bg-zinc-900 text-white hover:bg-black'}`}
                                onClick={() => void confirmFolderTextPrompt()}
                            >
                                {tUi("确定")}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default SaveToMaterialLibraryModal;
