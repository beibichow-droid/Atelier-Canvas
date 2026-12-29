import { useEffect, useRef, useState } from 'react';
import { File, FolderOpen, Loader2, Music, Plus, X } from 'lucide-react';
import type { PoseReferenceItem } from '../../config/poseReferenceLibrary';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

export function EagleFilePreview({ item, getContentUrl, getPreviewUrl, onReveal, onClose, onInsert }: {
    item: PoseReferenceItem;
    getContentUrl?: (item: PoseReferenceItem) => Promise<string | null>;
    getPreviewUrl?: (item: PoseReferenceItem) => Promise<string | null>;
    onReveal?: (item: PoseReferenceItem) => Promise<void>;
    onClose: () => void;
    onInsert: () => void;
}) {
    useUiLanguage();
    const dialog = useRef<HTMLDivElement>(null);
    const [url, setUrl] = useState('');
    const [thumbnail, setThumbnail] = useState('');
    const [loading, setLoading] = useState(item.kind !== 'file');
    const [error, setError] = useState('');
    useEffect(() => {
        let cancelled = false;
        const previous = document.activeElement as HTMLElement | null;
        dialog.current?.querySelector<HTMLButtonElement>('button')?.focus();
        void getPreviewUrl?.(item).then(value => { if (!cancelled) setThumbnail(value || ''); }).catch(() => {});
        if (item.kind !== 'file') {
            void Promise.resolve(getContentUrl?.(item)).then(value => {
                if (cancelled) return;
                if (value) setUrl(value); else setError(tUi('无法读取原文件'));
            }).catch(() => { if (!cancelled) setError(tUi('无法读取原文件')); })
                .finally(() => { if (!cancelled) setLoading(false); });
        }
        return () => { cancelled = true; previous?.isConnected && previous.focus(); };
    }, [item, getContentUrl, getPreviewUrl]);
    const reveal = async () => { try { await onReveal?.(item); } catch { setError(tUi('打开文件夹失败')); } };
    return <div className="pose-wall-file-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
        <div ref={dialog} className="pose-wall-file-preview" role="dialog" aria-modal="true" aria-label={tUi('素材预览')} onKeyDown={event => {
            if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
            if (event.key !== 'Tab') return;
            const controls = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), video, audio') || [])];
            if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls[controls.length - 1]?.focus(); }
            else if (!event.shiftKey && document.activeElement === controls[controls.length - 1]) { event.preventDefault(); controls[0]?.focus(); }
        }}>
            <header><strong title={item.title}>{item.title}</strong><button className="pose-wall-icon" aria-label={tUi('关闭素材预览')} onClick={onClose}><X size={20} /></button></header>
            <div className="pose-wall-file-content">
                {loading ? <Loader2 className="animate-spin" size={28} /> : error ? <p role="alert">{error}</p> : item.kind === 'video' && url ? <video controls playsInline preload="metadata" src={url} poster={thumbnail || undefined} onError={() => setError(tUi('当前视频编码无法播放，请打开原文件'))} /> : item.kind === 'audio' && url ? <><Music size={52} /><audio controls preload="metadata" src={url} onError={() => setError(tUi('当前音频编码无法播放，请打开原文件'))} /></> : thumbnail ? <img src={thumbnail} alt={item.title} /> : <File size={52} />}
            </div>
            <div className="pose-wall-file-details">
                <span>{item.ext?.toUpperCase() || tUi('文件')}{item.size != null ? ` · ${(item.size / 1024 / 1024).toFixed(2)} MB` : ''}{item.width && item.height ? ` · ${item.width} × ${item.height}` : ''}</span>
                {!!item.tags?.length && <p>{item.tags.join(' · ')}</p>}
                {item.annotation && <p>{item.annotation}</p>}
                {item.kind === 'file' && <p>{tUi('此格式显示 Eagle 缩略图，可打开所在文件夹查看原文件。')}</p>}
            </div>
            <footer>{onReveal && <button onClick={() => void reveal()}><FolderOpen size={15} />{tUi('打开所在文件夹')}</button>}{item.kind !== 'file' && <button onClick={onInsert}><Plus size={15} />{tUi('插入画布')}</button>}</footer>
        </div>
    </div>;
}
