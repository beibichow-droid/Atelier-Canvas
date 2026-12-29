import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ChevronDown, Download, FolderOpen, Loader2, Send } from 'lucide-react';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import type { HistoryItem } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { ensureCacheRootReadyForWrite, localCacheManager } from '../../hooks/useCacheDirectory';
import { persistHistoryToStorage } from '../../utils/historyPersistence';
import { goStudioCanvas } from '../../app/studioShell/studioShellStore';
import { SimpleVideoPlayer } from '../../components/UI/SimpleVideoPlayer';
import {
    formatDuration, formatSize, mediaDownloadCancel, mediaDownloadCreate, mediaDownloadDesktop, mediaDownloadHealth, mediaDownloadParse,
    storeMediaDownload, type MediaDownloadHealth, type MediaFile, type MediaFormat, type MediaProbe,
} from './mediaDownload';
import './mediaDownload.css';

const textOf = (error: unknown) => error instanceof Error ? error.message : String(error || '请求失败');

function QualityPicker({ value, formats, disabled, onChange }: { value: string; formats: MediaFormat[]; disabled: boolean; onChange: (id: string) => void }) {
    const [open, setOpen] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);
    const selected = formats.find(item => item.id === value) || formats[0];
    const labelOf = (item?: MediaFormat) => item?.quality || item?.label || item?.id || '';

    useLayoutEffect(() => {
        if (!open) return;
        const place = () => {
            const rect = buttonRef.current?.getBoundingClientRect();
            if (rect) setBox({ top: rect.bottom + 6, left: rect.left, width: Math.max(rect.width, 160) });
        };
        place();
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        return () => {
            window.removeEventListener('resize', place);
            window.removeEventListener('scroll', place, true);
        };
    }, [open, formats.length]);

    useEffect(() => {
        if (!open) return;
        const onDoc = (event: MouseEvent) => {
            const target = event.target as Node;
            if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        };
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', onDoc);
        window.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onDoc);
            window.removeEventListener('keydown', onKey);
        };
    }, [open]);

    return <div className="md-quality">
        <button ref={buttonRef} type="button" className="md-quality-button" aria-label={tUi('画质')} aria-expanded={open} aria-haspopup="listbox" disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => setOpen(current => !current)}>
            <span>{labelOf(selected)}</span>
            <ChevronDown size={14} className={open ? 'is-open' : ''} />
        </button>
        {open && box ? createPortal(<div ref={menuRef} className="md-quality-menu" role="listbox" aria-label={tUi('画质')} style={{ top: box.top, left: box.left, width: box.width }}>
            {formats.map(item => <button key={item.id} type="button" role="option" aria-selected={item.id === selected?.id} onClick={() => { onChange(item.id); setOpen(false); }}>{labelOf(item)}</button>)}
        </div>, document.body) : null}
    </div>;
}

export default function MediaDownloadWorkspace({ host, setHistory, onBack, onSendToCanvas }: {
    host: HTMLElement | null;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    onBack: () => void;
    onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage();
    const desktop = mediaDownloadDesktop();
    const [health, setHealth] = useState<MediaDownloadHealth | null>(null);
    const [raw, setRaw] = useState('');
    const [probe, setProbe] = useState<MediaProbe | null>(null);
    const [formatId, setFormatId] = useState('');
    const [file, setFile] = useState<MediaFile | null>(null);
    const [saved, setSaved] = useState<HistoryItem | null>(null);
    const [preview, setPreview] = useState('');
    const [poster, setPoster] = useState('');
    const [frame, setFrame] = useState<{ w: number; h: number } | null>(null);
    const [busy, setBusy] = useState<'parse' | 'download' | 'send' | ''>('');
    const [status, setStatus] = useState('');
    const [error, setError] = useState('');
    const requestId = useRef('');
    const alive = useRef(true);
    const previewRef = useRef<HTMLVideoElement>(null);
    const frameRef = useRef<HTMLDivElement>(null);
    const playPreview = () => { void previewRef.current?.play().catch(() => undefined); };

    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            if (requestId.current) void mediaDownloadCancel(requestId.current);
        };
    }, []);

    useEffect(() => {
        if (!host || !desktop) return;
        let current = true;
        void mediaDownloadHealth().then(value => { if (current) setHealth(value); }).catch(reason => { if (current) setHealth({ ready: false, message: textOf(reason), version: null, ffmpeg: false }); });
        const events = listen<{ requestId: string; message: string }>('media-download-progress', event => {
            if (event.payload.requestId === requestId.current && alive.current) setStatus(event.payload.message);
        }).catch(() => () => undefined);
        const refresh = () => { void mediaDownloadHealth().then(value => { if (current) setHealth(value); }).catch(() => undefined); };
        window.addEventListener('focus', refresh);
        return () => { current = false; window.removeEventListener('focus', refresh); void events.then(unlisten => unlisten()); };
    }, [host, desktop]);

    const selected = probe?.formats.find(item => item.id === formatId) || probe?.formats[0];
    const ready = !!health?.ready;

    const refreshHealth = async () => {
        const value = await mediaDownloadHealth();
        if (alive.current) setHealth(value);
        return value;
    };
    const parse = async () => {
        if (busy || !raw.trim()) return;
        const id = crypto.randomUUID();
        requestId.current = id;
        setBusy('parse'); setError(''); setStatus('正在解析视频…'); setProbe(null); setFile(null); setSaved(null); setPreview(''); setPoster(''); setFrame(null);
        try {
            const service = health?.ready ? health : await refreshHealth();
            if (!alive.current || requestId.current !== id) return;
            if (!service.ready) throw new Error(service.message || '视频下载服务未就绪：未检测到 yt-dlp');
            const next = await mediaDownloadParse(raw, id);
            if (!alive.current || requestId.current !== id) return;
            setProbe(next);
            setFormatId(next.formats[0]?.id || '');
            setPoster(next.thumbnail || '');
            setStatus('确认片名后即可下载。');
        } catch (reason) {
            if (alive.current && requestId.current === id) { setError(textOf(reason)); setStatus(''); }
        } finally {
            if (alive.current && requestId.current === id) setBusy('');
        }
    };

    const download = async () => {
        if (busy || !probe) return;
        const id = crypto.randomUUID();
        requestId.current = id;
        setBusy('download'); setError(''); setStatus('正在下载和整理，请保持页面打开，可能需要数分钟。'); setFile(null); setSaved(null); setPreview(''); setFrame(null);
        try {
            await ensureCacheRootReadyForWrite();
            const cacheRoot = localCacheManager.getDirectoryPathTauri()?.trim();
            if (!cacheRoot) throw new Error('请先在设置中选择本地缓存目录');
            const next = await mediaDownloadCreate(probe.url || raw, formatId, cacheRoot, id);
            if (!alive.current || requestId.current !== id) return;
            const item = await storeMediaDownload(next);
            if (!alive.current || requestId.current !== id) return;
            setFile(next);
            setSaved(item);
            setPreview(item.url);
            setPoster(item.videoPosterUrl || poster);
            setHistory(previous => [item, ...previous.filter(existing => existing.id !== item.id)]);
            await persistHistoryToStorage([item], { force: true });
            setStatus('已保存到本地缓存，可以发送到画布。');
        } catch (reason) {
            if (alive.current && requestId.current === id) { setError(textOf(reason)); setStatus('未完成下载，请检查错误信息。'); }
        } finally {
            if (alive.current && requestId.current === id) setBusy('');
        }
    };

    const cancel = () => { if (requestId.current) void mediaDownloadCancel(requestId.current); };
    const send = async () => {
        if (busy || !saved || !onSendToCanvas) return;
        setBusy('send'); setError('');
        try {
            await onSendToCanvas([saved]);
            goStudioCanvas();
        } catch (reason) {
            if (alive.current) setError(textOf(reason));
        } finally {
            if (alive.current) setBusy('');
        }
    };
    const reveal = () => {
        if (!file?.absolutePath) return;
        void invoke('open_folder_in_explorer', { path: file.absolutePath }).catch(reason => setError(textOf(reason)));
    };

    if (!host) return null;
    const meta = probe ? `${formatDuration(probe.duration)} · ${probe.host}${selected?.filesize ? ` · ${formatSize(selected.filesize)}` : ''}` : '';
    const video = !!(preview && file && file.mediaType !== 'audio' && file.mediaType !== 'image');
    const ratio = frame && frame.h > 0 ? frame.w / frame.h : file?.width && file?.height ? file.width / file.height : 16 / 9;
    return createPortal(<section className="md-workspace" aria-label={tUi('媒体下载工作区')}>
        <header className="md-header">
            <button type="button" className="md-button" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={16} /></button>
            <div><h1>{tUi('媒体下载')}</h1><p>{tUi('粘贴公开链接，解析画质，下载后送到画布。')}</p></div>
        </header>
        <div className="md-body">
            <form className="md-form" onSubmit={event => { event.preventDefault(); void parse(); }}>
                <label className="md-row" htmlFor="media-download-url"><strong>{tUi('链接')}</strong></label>
                <textarea id="media-download-url" value={raw} disabled={!!busy} placeholder={tUi('粘贴视频或图片链接，也可以粘贴整段分享文案。')} onChange={event => setRaw(event.target.value)} />
                <div className="md-actions">
                    <button type="submit" className="md-button md-primary" disabled={!!busy || !raw.trim()}>{busy === 'parse' ? <Loader2 size={15} className="md-spin" /> : null}{tUi(busy === 'parse' ? '解析中…' : '解析')}</button>
                    {busy === 'parse' || busy === 'download' ? <button type="button" className="md-button" onClick={cancel}>{tUi('取消')}</button> : null}
                </div>
                {health && !ready && !error && <p className="md-error" role="status">{health.message}</p>}
                {probe && <div>
                    <h2 className="md-title">{probe.title}</h2>
                    <p className="md-meta">{meta}</p>
                    {probe.formats.length > 0 && <div className="md-row"><span>{tUi('画质')}</span>
                        <QualityPicker value={formatId} formats={probe.formats} disabled={!!busy} onChange={setFormatId} />
                    </div>}
                    <button type="button" className="md-button md-primary" disabled={!!busy} onClick={() => void download()}>{busy === 'download' ? <Loader2 size={15} className="md-spin" /> : <Download size={15} />}{tUi(busy === 'download' ? '正在处理…' : file ? '重新下载' : '下载')}</button>
                </div>}
                <p className="md-note">{tUi('仅处理你有权下载的公开内容。不登录、不去水印、不下载私密或付费内容。单文件 200 MB，时长 30 分钟。')}</p>
                {status && <p className="md-status-line" role="status">{status}</p>}
                {error && <p className="md-error" role="alert">{error}</p>}
            </form>
            <div className="md-preview">
                <div className={`md-stage${video ? ' is-video' : ''}`}>
                    {preview && file?.mediaType === 'audio' ? <audio src={preview} controls /> : video ? <div ref={frameRef} className="md-video-frame" style={{ '--md-ar': String(ratio) } as CSSProperties} onPointerEnter={event => { if (event.pointerType !== 'touch') playPreview(); }} onPointerLeave={event => { if (event.pointerType !== 'touch') previewRef.current?.pause(); }}><SimpleVideoPlayer ref={previewRef} src={preview} poster={poster || undefined} videoClassName="!object-contain" defaultMuted={false} defaultControlsVisible loop preload="metadata" onCanPlay={() => { if (frameRef.current?.matches(':hover')) playPreview(); }} onLoadedMetadata={(event) => { const media = event.currentTarget; if (media.videoWidth > 0 && media.videoHeight > 0) setFrame({ w: media.videoWidth, h: media.videoHeight }); }} /></div> : (preview || poster) ? <img src={preview || poster} alt={probe?.title || tUi('媒体下载')} /> : <div className="md-empty"><h2>{tUi('媒体下载')}</h2><p>{desktop ? tUi('解析完成后在这里预览，再发送到画布。') : tUi('媒体下载需要桌面版，并在本机安装 yt-dlp')}</p></div>}
                </div>
                <footer className="md-foot">
                    <button type="button" className="md-button" disabled={!file} onClick={reveal}><FolderOpen size={15} />{tUi('打开所在位置')}</button>
                    <button type="button" className="md-button md-primary" disabled={!saved || !!busy || !onSendToCanvas} onClick={() => void send()}><Send size={15} />{tUi('发送到画布')}</button>
                </footer>
            </div>
        </div>
    </section>, host);
}
