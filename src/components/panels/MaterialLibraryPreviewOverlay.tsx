import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileAudio, Image as ImageIcon, Loader2, Star, X } from 'lucide-react';
import type { MaterialLibraryAsset } from '../../config/materialLibrary';
import { readMaterialImageNaturalDimensions } from '../../utils/materialLibraryDisplayPreview';
import { formatMaterialDuration } from '../../app/materialLibrary/materialLibraryBrowse';
import { useMaterialLibraryMedia } from './useMaterialLibraryMedia';
import { toastError } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type Props = {
    asset: MaterialLibraryAsset;
    isDark: boolean;
    getPreviewUrl: (asset: MaterialLibraryAsset) => Promise<string | null>;
    getPreviewFallbackUrl?: (assetPath: string) => string | null;
    onInvalidateAssetPreview?: (assetPath: string) => void;
    onClose: () => void;
    onApplyToCanvas?: (asset: MaterialLibraryAsset) => void | Promise<void>;
    onPrevious?: () => void;
    onNext?: () => void;
    position?: string;
    favorited?: boolean;
    onToggleFavorite?: (asset: MaterialLibraryAsset) => void;
    onDownload?: (asset: MaterialLibraryAsset) => void | Promise<void>;
};

export const MaterialLibraryPreviewOverlay: React.FC<Props> = ({
    asset, isDark, getPreviewUrl, getPreviewFallbackUrl, onInvalidateAssetPreview,
    onClose, onApplyToCanvas, onPrevious, onNext, position, favorited, onToggleFavorite, onDownload,
}) => {
    useUiLanguage();
    const media = useMaterialLibraryMedia(asset, true, getPreviewUrl, getPreviewFallbackUrl, onInvalidateAssetPreview);
    const [dimensions, setDimensions] = useState<{ w: number; h: number } | null>(null);
    const [durationSec, setDurationSec] = useState<number | null>(null);
    const [busy, setBusy] = useState<'apply' | 'download' | null>(null);
    const busyRef = useRef(false);
    const panelRef = useRef<HTMLDivElement>(null);
    const closeRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        const previousFocus = document.activeElement;
        closeRef.current?.focus();
        return () => { if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true }); };
    }, []);
    useEffect(() => {
        let cancelled = false;
        setDimensions(null);
        setDurationSec(null);
        if (asset.kind === 'image') void readMaterialImageNaturalDimensions(asset).then((value) => {
            if (!cancelled && value) setDimensions(value);
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [asset.path, asset.kind]);
    const perform = async (kind: 'apply' | 'download', action?: (asset: MaterialLibraryAsset) => void | Promise<void>) => {
        if (!action || busyRef.current) return;
        busyRef.current = true;
        setBusy(kind);
        try { await action(asset); }
        catch (error) { toastError(error instanceof Error ? error.message : '操作失败，请重试'); }
        finally { busyRef.current = false; setBusy(null); }
    };
    const canApply = Boolean(onApplyToCanvas) && asset.kind !== 'file';
    return (
        <div ref={panelRef} role="dialog" aria-modal="true" aria-label={'素材预览：' + asset.name}
            className={'absolute inset-x-2 bottom-12 top-12 z-50 flex flex-col overflow-hidden rounded-2xl border shadow-xl ' +
                (isDark ? 'border-white/10 bg-[#1a1a1a] text-zinc-100' : 'border-zinc-200 bg-white text-zinc-900')}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') { e.preventDefault(); onClose(); }
                if (e.key === 'ArrowLeft' && (e.target as HTMLElement).tagName !== 'VIDEO' && (e.target as HTMLElement).tagName !== 'AUDIO') { e.preventDefault(); onPrevious?.(); }
                if (e.key === 'ArrowRight' && (e.target as HTMLElement).tagName !== 'VIDEO' && (e.target as HTMLElement).tagName !== 'AUDIO') { e.preventDefault(); onNext?.(); }
                if (e.key === 'Tab') {
                    const elements = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), audio[controls], video[controls]') ?? []);
                    const first = elements[0], last = elements[elements.length - 1];
                    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
                    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
                }
            }}>
            <div className="flex h-11 shrink-0 items-center justify-between px-3">
                <span className="text-xs opacity-60">{tUi("素材预览")}</span>
                <div className="flex items-center gap-2">
                    <button type="button" title={tUi("上一个素材")} aria-label={tUi("上一个素材")} disabled={!onPrevious} onClick={onPrevious} className="rounded-full p-1 disabled:opacity-20"><ChevronLeft size={16} /></button>
                    <span className="text-[11px] tabular-nums opacity-60">{position}</span>
                    <button type="button" title={tUi("下一个素材")} aria-label={tUi("下一个素材")} disabled={!onNext} onClick={onNext} className="rounded-full p-1 disabled:opacity-20"><ChevronRight size={16} /></button>
                    <button ref={closeRef} type="button" aria-label={tUi("关闭预览")} className="ml-1 rounded-full p-1.5 hover:bg-zinc-500/20" onClick={onClose}><X size={15} /></button>
                </div>
            </div>
            <div className={'relative flex min-h-0 flex-1 items-center justify-center ' + (isDark ? 'bg-black/30' : 'bg-zinc-100')}>
                {media.url && asset.kind === 'image' && <img key={media.url} src={media.url} alt={asset.name} className="h-full w-full object-contain" onLoad={(e) => {
                    media.onLoad();
                    const img = e.currentTarget;
                    setDimensions((value) => value ?? { w: img.naturalWidth, h: img.naturalHeight });
                }} onError={media.onError} />}
                {media.url && asset.kind === 'video' && <video key={media.url} src={media.url} className="h-full w-full object-contain" controls playsInline preload="metadata"
                    onLoadedMetadata={(e) => { media.onLoad(); setDimensions({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight }); setDurationSec(e.currentTarget.duration); }} onError={media.onError} />}
                {asset.kind === 'audio' && <div className="flex w-full flex-col items-center gap-6 px-4">
                    <FileAudio size={52} className="opacity-30" />
                    {media.url && <audio key={media.url} src={media.url} controls preload="metadata" className="w-full" onLoadedMetadata={(e) => { media.onLoad(); setDurationSec(e.currentTarget.duration); }} onError={media.onError} />}
                </div>}
                {asset.kind === 'file' && <div className="text-center text-xs opacity-60"><ImageIcon className="mx-auto mb-3" size={40} />{tUi("此文件暂不支持预览，可下载后查看")}</div>}
                {asset.kind !== 'file' && media.state === 'loading' && <div role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center"><Loader2 size={24} className="animate-spin text-zinc-400" /><span className="sr-only">{tUi("加载预览中")}</span></div>}
                {media.state === 'error' && <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-xs">
                    <span className="opacity-60">{tUi("暂时无法读取素材")}</span><button type="button" className="rounded-full border border-zinc-500/30 px-4 py-1.5" onClick={media.retry}>{tUi("重新加载")}</button>
                </div>}
            </div>
            <div className="shrink-0 space-y-3 p-3">
                <div className="flex items-center gap-2">
                    <div title={asset.name} className="min-w-0 flex-1 truncate text-sm font-semibold">{asset.name}</div>
                    {onToggleFavorite && <button type="button" title={favorited ? tUi("取消收藏") : tUi("收藏")} aria-label={favorited ? tUi("取消收藏") : tUi("收藏")} aria-pressed={favorited} className="rounded-full p-1.5 hover:bg-zinc-500/20" onClick={() => onToggleFavorite(asset)}><Star size={16} fill={favorited ? 'currentColor' : 'none'} className={favorited ? 'text-[#FBBC05]' : 'opacity-60'} /></button>}
                    {onDownload && <button type="button" aria-label={tUi("下载素材")} title={tUi("下载素材")} disabled={Boolean(busy)} aria-busy={busy === 'download'} className="rounded-full p-1.5 hover:bg-zinc-500/20 disabled:cursor-wait" onClick={() => void perform('download', onDownload)}>{busy === 'download' ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}</button>}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] opacity-50">
                    {asset.kind !== 'audio' && asset.kind !== 'file' && <span>{dimensions ? dimensions.w + ' × ' + dimensions.h : tUi("分辨率未知")}</span>}
                    {(asset.kind === 'video' || asset.kind === 'audio') && <span>{tUi("时长 ")}{formatMaterialDuration(durationSec)}</span>}
                    {asset.size != null && <span>{(asset.size / 1024 / 1024).toFixed(2)} MB</span>}
                </div>
                {canApply && <button type="button" disabled={Boolean(busy)} aria-busy={busy === 'apply'} className="flex h-9 w-full items-center justify-center rounded-full bg-[#ededed] text-xs font-semibold text-zinc-900 transition-colors hover:bg-white active:bg-zinc-300 disabled:cursor-wait disabled:opacity-60" onClick={() => void perform('apply', onApplyToCanvas)}>
                    {busy === 'apply' ? <><Loader2 size={14} className="mr-1.5 animate-spin" />{tUi("正在应用")}</> : tUi("应用到画布")}
                </button>}
            </div>
        </div>
    );
};
