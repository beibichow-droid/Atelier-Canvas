import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Loader2, Music2, Play, X } from 'lucide-react';
import { loadStorageMediaPreview, loadStorageMediaSource, storageMediaKind } from '../../utils/storageCloudPreview';
import type { StorageEntry, StorageScan } from '../../utils/storageManagement';
import { storageManagementError } from './storageManagementError';
import { SimpleVideoPlayer } from '../UI/SimpleVideoPlayer';
import { StorageDownloadButton } from './StorageDownloadButton';
import { formatBytesForStorage } from './useStorageSettings';

export function StorageMediaPreview({ entry, cover, scan, active = true }: { entry: StorageEntry; cover: StorageEntry | null; scan: StorageScan; active?: boolean }) {
    const kind = storageMediaKind(entry.path);
    const button = useRef<HTMLButtonElement>(null);
    const dialog = useRef<HTMLDialogElement>(null);
    const [thumbnail, setThumbnail] = useState('');
    const [source, setSource] = useState('');
    const [error, setError] = useState('');
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [metadata, setMetadata] = useState<{ width: number; height: number; duration?: number } | null>(null);
    const name = entry.path.split('/').pop() || entry.path;

    useEffect(() => {
        const target = cover || (kind === 'video' ? entry : null);
        if (!active || !target || !button.current) return;
        let disposed = false;
        let request: AbortController | null = null;
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(item => item.isIntersecting)) { request?.abort(); request = null; return; }
            if (request) return;
            const abort = new AbortController(); request = abort;
            void loadStorageMediaPreview(scan, target, storageMediaKind(target.path) === 'video', abort.signal)
                .catch(failure => { if (!abort.signal.aborted && kind === 'video' && target !== entry) return loadStorageMediaPreview(scan, entry, true, abort.signal); throw failure; })
                .then(url => { if (!disposed && !abort.signal.aborted) { setThumbnail(url); observer.disconnect(); } }).catch(() => {})
                .finally(() => { if (request === abort) request = null; });
        }, { root: button.current.closest('.studio-storage-body') || button.current.closest('.storage-file-list'), rootMargin: '64px' });
        observer.observe(button.current);
        return () => { disposed = true; request?.abort(); observer.disconnect(); };
    }, [scan, cover, entry, kind, active]);

    useEffect(() => { if (!active) setOpen(false); }, [active]);

    useLayoutEffect(() => {
        const modal = dialog.current;
        if (!open || !modal) return;
        const owner = button.current?.closest('.studio-materials-library') || document.documentElement;
        const updateBounds = () => {
            const bounds = owner === document.documentElement ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight } : owner.getBoundingClientRect();
            const left = Math.max(0, bounds.left), top = Math.max(0, bounds.top);
            const right = Math.min(innerWidth, bounds.right), bottom = Math.min(innerHeight, bounds.bottom);
            modal.style.setProperty('--storage-preview-x', `${(left + right) / 2}px`);
            modal.style.setProperty('--storage-preview-y', `${(top + bottom) / 2}px`);
            modal.style.setProperty('--storage-preview-width', `${Math.max(0, right - left - 32)}px`);
            modal.style.setProperty('--storage-preview-height', `${Math.max(0, bottom - top - 32)}px`);
            modal.classList.toggle('is-stacked', right - left <= 900);
        };
        updateBounds();
        modal.showModal();
        const observer = new ResizeObserver(updateBounds);
        observer.observe(owner);
        window.addEventListener('resize', updateBounds);
        return () => { observer.disconnect(); window.removeEventListener('resize', updateBounds); modal.close(); };
    }, [open]);

    useEffect(() => {
        if (!open) return;
        let disposed = false;
        void loadStorageMediaSource(scan, entry).then(url => { if (!disposed) setSource(url); })
            .catch(failure => { if (!disposed) { setError(storageManagementError(failure)); setLoading(false); } });
        return () => { disposed = true; };
    }, [open, scan, entry]);

    if (!kind) return null;
    const Icon = kind === 'video' ? Play : kind === 'audio' ? Music2 : ImageIcon;
    const kindLabel = kind === 'image' ? '图片' : kind === 'video' ? '视频' : '音频';
    const dimensions = metadata?.width && metadata.height ? `${metadata.width} × ${metadata.height}` : '';
    const duration = metadata?.duration;
    return <>
        <button type="button" ref={button} className="storage-media-thumb" aria-label={`预览${name}`} title="预览媒体" onClick={() => { setSource(''); setMetadata(null); setError(''); setLoading(true); setOpen(true); }}>
            {thumbnail ? <img src={thumbnail} alt="" decoding="async" onError={() => setThumbnail('')} /> : <Icon size={19} />}
            <span className="storage-media-kind">{kindLabel}</span>
            {kind === 'video' && thumbnail && <Play className="storage-media-play" size={15} />}
        </button>
        {open && <dialog ref={dialog} className="storage-media-dialog" aria-label={`媒体预览：${name}`} onClose={() => setOpen(false)} onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }} onClick={event => event.stopPropagation()}>
            <header><div className="storage-media-heading"><strong>素材详情</strong><small>{[kindLabel, dimensions, name.split('.').pop()?.toUpperCase()].filter(Boolean).join(' · ')}</small></div><button type="button" className="storage-button" aria-label="关闭媒体预览" onClick={() => setOpen(false)}><X size={16} /></button></header>
            <div className="storage-media-detail">
                <div className="storage-media-content">
                    {loading && thumbnail && !source && <img src={thumbnail} alt="" />}
                    {loading && <span className="storage-media-loading" role="status"><Loader2 size={18} className="animate-spin" />正在加载预览…</span>}
                    {error && <p role="alert">{error}</p>}
                    {source && !error && (kind === 'image' ? <img src={source} alt={name} onLoad={event => { setMetadata({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }); setLoading(false); }} onError={() => { setError('图片预览失败，请检查文件格式及读取权限。'); setLoading(false); }} /> : kind === 'video' ? <SimpleVideoPlayer src={source} poster={thumbnail || undefined} className="storage-detail-video" defaultControlsVisible defaultMuted={false} keyboardActive selected releaseOnUnmount onLoadedData={() => setLoading(false)} onLoadedMetadata={event => { const video = event.currentTarget; setMetadata({ width: video.videoWidth, height: video.videoHeight, duration: video.duration }); }} onError={() => { setError('视频预览失败，请检查文件格式及读取权限。'); setLoading(false); }} /> : <audio src={source} controls preload="metadata" onLoadedMetadata={event => { setMetadata({ width: 0, height: 0, duration: event.currentTarget.duration }); setLoading(false); }} onError={() => { setError('音频预览失败，请检查文件格式及读取权限。'); setLoading(false); }} />)}
                </div>
                <aside className="storage-media-info" aria-label="文件信息">
                    <h4>基本信息</h4>
                    <dl>
                        <div><dt>文件名</dt><dd>{name}</dd></div>
                        <div><dt>类型</dt><dd>{kindLabel}</dd></div>
                        <div><dt>大小</dt><dd>{formatBytesForStorage(entry.size)}</dd></div>
                        <div><dt>更新时间</dt><dd>{entry.modified > 0 ? new Date(entry.modified).toLocaleString('zh-CN') : '未知'}</dd></div>
                        {dimensions && <div><dt>尺寸</dt><dd>{dimensions}</dd></div>}
                        {duration != null && Number.isFinite(duration) && <div><dt>时长</dt><dd>{Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, '0')}</dd></div>}
                        <div><dt>位置</dt><dd>{scan.area === 'cloud' ? scan.providerName : '此设备'}</dd></div>
                    </dl>
                    <h4>文件路径</h4><p className="storage-media-path">{entry.path}</p>
                    <p className="storage-media-reference">{entry.reason || '已核对未发现引用，可清理。删除前将再次复查。'}</p>
                    <StorageDownloadButton scan={scan} entry={entry} />
                </aside>
            </div>
        </dialog>}
    </>;
}
