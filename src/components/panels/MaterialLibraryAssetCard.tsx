import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileAudio, FileVideo, MoreHorizontal, Play, Star, Wand2, Loader2, RefreshCw } from 'lucide-react';
import type { MaterialLibraryAsset } from '../../config/materialLibrary';
import { useMaterialLibraryMedia } from './useMaterialLibraryMedia';
import { toastError } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type Props = {
    asset: MaterialLibraryAsset;
    parentPath: string;
    isDark: boolean;
    highlight: boolean;
    favorited: boolean;
    renameRequestPath: string | null;
    onRenameRequestConsumed: () => void;
    getPreviewUrl: (asset: MaterialLibraryAsset) => Promise<string | null>;
    getPreviewFallbackUrl?: (assetPath: string) => string | null;
    onInvalidateAssetPreview?: (assetPath: string) => void;
    onRenameAsset: (assetPath: string, parentPath: string, nextName: string) => Promise<string>;
    onOpenAsset: (asset: MaterialLibraryAsset) => void;
    onToggleFavorite: (asset: MaterialLibraryAsset) => void;
    onApplyToCanvas?: (asset: MaterialLibraryAsset) => void | Promise<void>;
    onDownload: (asset: MaterialLibraryAsset) => void | Promise<void>;
    onOpenAssetMenu: (asset: MaterialLibraryAsset, parentPath: string, e: React.MouseEvent) => void;
    shouldLoadMedia?: boolean;
    scrollRootRef?: React.RefObject<HTMLElement | null>;
};

const attachMaterialDragGhost = (
    e: React.DragEvent,
    asset: MaterialLibraryAsset,
    parentPath: string,
    thumbUrl: string | null,
    isDark: boolean,
    removeGhost: () => void,
    ghostRef: React.MutableRefObject<HTMLDivElement | null>
) => {
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('application/x-material-library-asset', '1');
    const payload = JSON.stringify({
        type: 'material-library-asset',
        assetPath: asset.path,
        assetName: asset.name,
        parentPath,
    });
    e.dataTransfer.setData('application/json', payload);
    e.dataTransfer.setData('text/plain', payload);
    e.currentTarget.addEventListener('dragend', removeGhost, { once: true });

    const ghostW = 84;
    const ghostH = 84;
    const ghost = document.createElement('div');
    ghost.dataset.mtlDragGhost = '1';
    ghost.style.cssText = [
        'position:fixed',
        'left:-99999px',
        'top:0',
        `width:${ghostW}px`,
        `height:${ghostH}px`,
        'padding:6px',
        'box-sizing:border-box',
        isDark ? 'background:rgba(24,24,27,0.96)' : 'background:rgba(255,255,255,0.98)',
        'border-radius:14px',
        'box-shadow:0 14px 36px rgba(0,0,0,0.32)',
        'pointer-events:none',
        'z-index:2147483646',
    ].join(';');
    ghostRef.current = ghost;
    document.body.appendChild(ghost);

    const hotspotX = Math.floor(ghostW / 2);
    const hotspotY = Math.floor(ghostH / 2);
    const trySetDragImage = () => {
        try {
            e.dataTransfer.setDragImage(ghost, hotspotX, hotspotY);
        } catch {
            /* ignore */
        }
    };

    if (thumbUrl && (asset.kind === 'image' || asset.kind === 'video')) {
        const img = document.createElement('img');
        img.alt = '';
        img.draggable = false;
        img.src = thumbUrl;
        img.style.cssText = 'width:72px;height:72px;object-fit:cover;border-radius:10px;display:block;';
        ghost.appendChild(img);
        if (img.complete && img.naturalWidth > 0) {
            trySetDragImage();
            requestAnimationFrame(trySetDragImage);
        } else {
            img.onload = () => {
                trySetDragImage();
                requestAnimationFrame(trySetDragImage);
            };
            img.onerror = () => {
                ghost.textContent = asset.kind === 'video' ? '视频' : '图片';
                ghost.style.display = 'flex';
                ghost.style.alignItems = 'center';
                ghost.style.justifyContent = 'center';
                ghost.style.fontSize = '13px';
                ghost.style.color = isDark ? '#a1a1aa' : '#52525b';
                trySetDragImage();
            };
            trySetDragImage();
        }
        return;
    }

    ghost.style.display = 'flex';
    ghost.style.alignItems = 'center';
    ghost.style.justifyContent = 'center';
    ghost.style.fontSize = '11px';
    ghost.style.lineHeight = '1.25';
    ghost.style.textAlign = 'center';
    ghost.style.color = isDark ? '#e4e4e7' : '#27272a';
    ghost.style.padding = '8px';
    ghost.textContent = asset.name.length > 20 ? `${asset.name.slice(0, 18)}…` : asset.name;
    trySetDragImage();
    requestAnimationFrame(trySetDragImage);
};

export const MaterialLibraryAssetCard: React.FC<Props> = memo(function MaterialLibraryAssetCard({
    asset,
    parentPath,
    isDark,
    highlight,
    favorited,
    renameRequestPath,
    onRenameRequestConsumed,
    getPreviewUrl,
    getPreviewFallbackUrl,
    onInvalidateAssetPreview,
    onRenameAsset,
    onOpenAsset,
    onToggleFavorite,
    onApplyToCanvas,
    onDownload,
    onOpenAssetMenu,
    shouldLoadMedia = true,
    scrollRootRef,
}) {
    useUiLanguage();
    const cardRef = useRef<HTMLDivElement>(null);
    const dragGhostRef = useRef<HTMLDivElement | null>(null);
    const [isIntersecting, setIsIntersecting] = useState(false);
    const [editing, setEditing] = useState(false);
    const [editingName, setEditingName] = useState(asset.name.replace(/\.[^/.]+$/, ''));
    const [applying, setApplying] = useState(false);
    const canLoadThumb = shouldLoadMedia && isIntersecting;
    const media = useMaterialLibraryMedia(asset, canLoadThumb && asset.kind !== 'audio', getPreviewUrl, getPreviewFallbackUrl, onInvalidateAssetPreview);
    const thumbUrl = media.url;
    const editingRef = useRef(false);
    const actionRef = useRef(false);
    const [downloading, setDownloading] = useState(false);

    useEffect(() => {
        if (!shouldLoadMedia) {
            setIsIntersecting(false);
            return;
        }
        const target = cardRef.current;
        if (!target) return;
        const observer = new IntersectionObserver(
            (entries) => setIsIntersecting(entries.some((entry) => entry.isIntersecting)),
            { root: scrollRootRef?.current ?? null, rootMargin: '80px 0px', threshold: 0.01 }
        );
        observer.observe(target);
        return () => observer.disconnect();
    }, [shouldLoadMedia, scrollRootRef, asset.path]);

    const removeDragGhost = useCallback(() => {
        dragGhostRef.current?.remove();
        dragGhostRef.current = null;
    }, []);

    useEffect(() => removeDragGhost, [removeDragGhost]);

    useEffect(() => {
        if (renameRequestPath !== asset.path) return;
        editingRef.current = true;
        setEditing(true);
        onRenameRequestConsumed();
    }, [asset.path, onRenameRequestConsumed, renameRequestPath]);

    useEffect(() => {
        if (!editing) setEditingName(asset.name.replace(/\.[^/.]+$/, ''));
    }, [asset.name, editing]);

    const commitRename = async () => {
        if (!editingRef.current) return;
        editingRef.current = false;
        const nextName = editingName.trim();
        setEditing(false);
        if (!nextName) return;
        const hasExt = /\.[^./\\]+$/.test(nextName);
        const ext = asset.name.match(/(\.[^./\\]+)$/)?.[1] || '';
        const finalName = hasExt ? nextName : `${nextName}${ext}`;
        if (finalName === asset.name) return;
        try { await onRenameAsset(asset.path, parentPath, finalName); }
        catch (error) { toastError(error instanceof Error ? error.message : '重命名失败'); }
    };

    const canApply = Boolean(onApplyToCanvas) && (asset.kind === 'image' || asset.kind === 'video' || asset.kind === 'audio');

    return (
        <div
            ref={cardRef}
            role="group"
            aria-label={asset.name}
            data-material-asset-path={asset.path}
            data-highlighted={highlight || undefined}
            draggable={!editing}
            onDragStart={(e) => attachMaterialDragGhost(e, asset, parentPath, thumbUrl, isDark, removeDragGhost, dragGhostRef)}
            onDragEnd={removeDragGhost}
            onContextMenu={(e) => onOpenAssetMenu(asset, parentPath, e)}
            className="material-library-card group/item min-w-0"
        >
            <div
                className={`material-library-card-thumbnail relative isolate overflow-hidden rounded-xl border transition-colors duration-200 ${
                    highlight
                        ? isDark
                            ? 'border-white/40 bg-white/[0.08]'
                            : 'border-zinc-500 bg-zinc-200'
                        : isDark
                          ? 'border-white/[0.08] bg-white/[0.04] hover:border-white/25'
                          : 'border-zinc-200 bg-zinc-100 hover:border-zinc-400'
                }`}
            >
            {asset.kind === 'video' && thumbUrl ? (
                <>
                    <video
                        src={thumbUrl}
                        className="material-library-card-media h-full w-full object-contain"
                        muted
                        playsInline
                        preload="metadata"
                        draggable={false}
                        onLoadedData={media.onLoad}
                        onError={media.onError}
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25" aria-hidden>
                        <Play size={18} className="text-white drop-shadow" fill="currentColor" />
                    </div>
                </>
            ) : asset.kind === 'image' && thumbUrl ? (
                <img
                    src={thumbUrl}
                    alt=""
                    className="material-library-card-media h-full w-full object-contain"
                    loading="lazy"
                    draggable={false}
                    onLoad={media.onLoad}
                    onError={media.onError}
                />
            ) : (
                <div className="flex h-full w-full items-center justify-center">
                    {asset.kind === 'audio' ? (
                        <FileAudio size={28} className={isDark ? 'text-white/35' : 'text-zinc-400'} />
                    ) : asset.kind === 'video' ? (
                        <FileVideo size={28} className={isDark ? 'text-white/35' : 'text-zinc-400'} />
                    ) : (
                        <span className={isDark ? 'text-white/25' : 'text-zinc-300'}>◼</span>
                    )}
                </div>
            )}

            <button type="button" className="absolute inset-0 rounded-xl" aria-label={tUi("预览 {0}", asset.name)} onClick={() => onOpenAsset(asset)} />
            {canLoadThumb && (asset.kind === 'image' || asset.kind === 'video') && media.state === 'loading' && (
                <div role="status" aria-label={tUi("正在加载缩略图")} className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/10">
                    <Loader2 size={18} className="animate-spin text-zinc-400" />
                </div>
            )}
            {media.state === 'error' && (
                <button type="button" title={tUi("重新加载缩略图")} onClick={media.retry}
                    className="absolute inset-x-1 bottom-2 flex items-center justify-center gap-1 rounded-lg bg-black/60 py-1 text-[10px] text-white">
                    <RefreshCw size={11} />{tUi(" 加载失败，重试")}</button>
            )}
            {favorited && <Star size={12} fill="currentColor" className="pointer-events-none absolute bottom-2 right-2 text-[#FBBC05] drop-shadow" />}
            </div>
            <div
                className="material-library-actions absolute left-1 top-1 z-[2] flex items-center rounded-[10px] bg-black/60 p-0.5"
                onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
            >
                <button
                    type="button"
                    title={favorited ? tUi("取消收藏") : tUi("收藏")}
                    aria-label={favorited ? tUi("取消收藏") : tUi("收藏")}
                    aria-pressed={favorited}
                    className={`flex h-6 w-6 items-center justify-center rounded-md ${favorited ? 'text-[#FBBC05]' : 'text-white/85 hover:text-white'}`}
                    onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(asset);
                    }}
                >
                    <Star size={13} fill={favorited ? 'currentColor' : 'none'} />
                </button>
                {canApply && (
                    <button
                        type="button"
                        title={tUi("应用到画布")}
                        disabled={applying}
                        aria-label={tUi("应用到画布")}
                        aria-busy={applying}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-white/85 hover:text-white disabled:opacity-60"
                        onClick={async (e) => {
                            e.stopPropagation();
                            if (!onApplyToCanvas || actionRef.current) return;
                            actionRef.current = true;
                            setApplying(true);
                            try { await onApplyToCanvas(asset); }
                            catch (error) { toastError(error instanceof Error ? error.message : '应用失败'); }
                            finally { actionRef.current = false; setApplying(false); }
                        }}
                    >
                        {applying ? <Loader2 size={13} className="animate-spin" /> : <Wand2 size={13} />}
                    </button>
                )}
                <button
                    type="button"
                    title={tUi("下载")}
                    aria-label={tUi("下载")}
                    disabled={downloading}
                    aria-busy={downloading}
                    className="flex h-6 w-6 items-center justify-center rounded-md text-white/85 hover:text-white"
                    onClick={async (e) => {
                        e.stopPropagation();
                        if (actionRef.current) return;
                        actionRef.current = true;
                        setDownloading(true);
                        try { await onDownload(asset); }
                        catch (error) { toastError(error instanceof Error ? error.message : '下载失败'); }
                        finally { actionRef.current = false; setDownloading(false); }
                    }}
                >
                    {downloading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                </button>
            <button
                type="button"
                title={tUi("更多")}
                aria-label={tUi("更多")}
                className="flex h-6 w-5 items-center justify-center rounded-md text-white/85 hover:text-white"
                onClick={(e) => {
                    e.stopPropagation();
                    onOpenAssetMenu(asset, parentPath, e);
                }}
            >
                <MoreHorizontal size={13} />
            </button>
            </div>
            <div className="material-library-card-caption min-w-0 px-0.5">
                {editing ? (
                    <input
                        autoFocus
                        aria-label={tUi("素材名称")}
                        onFocus={(e) => e.currentTarget.select()}
                        value={editingName}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setEditingName(e.target.value)}
                        onBlur={() => void commitRename()}
                        onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') void commitRename();
                            if (e.key === 'Escape') { editingRef.current = false; setEditing(false); }
                        }}
                        className={`w-full rounded px-1 text-[11px] outline-none ${
                            isDark ? 'bg-white/10 text-white' : 'bg-zinc-200 text-zinc-900'
                        }`}
                    />
                ) : (
                    <div title={asset.name} onDoubleClick={() => { editingRef.current = true; setEditing(true); }} className={`truncate text-[11px] ${isDark ? 'text-white/55' : 'text-zinc-500'}`}>
                        {asset.name}
                    </div>
                )}
                <span className="material-library-card-kind">{tUi({ image: '图片', video: '视频', audio: '音频', file: '文件' }[asset.kind])}</span>
            </div>
        </div>
    );
});
