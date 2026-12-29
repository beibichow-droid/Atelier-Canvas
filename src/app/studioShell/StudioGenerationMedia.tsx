import { useEffect, useRef, useState } from 'react';
import { Video } from 'lucide-react';
import type { HistoryItem } from '../../types';
import { isSafeMediaElementSrc, type CompactGenResultEntry } from '../../utils/compactGenVersions';
import { isLikelyVideoDisplayUrl, isLocalVideoOriginalUrl, pickHistoryOssOriginalUrl, toHistoryOssBareOriginalUrl } from '../../utils/globalOssMaterial';
import { ensureLocalPreviewDisplayUrl, resolveLocalCachedDisplayUrlLease } from '../../utils/historyLocalAssetResolve';
import { pickSafeLegacyHistoryListThumbnail, pickStableHistoryListDisplayUrl } from '../../utils/historyListLoadPolicy';
import type { LightboxItem } from '../../components/UI/Lightbox';
import type { UploadLightboxMotion } from '../../components/nodes/inputImage/UploadFullscreenView';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const displayUrl = (value: string | undefined) => isSafeMediaElementSrc(value) ? value : '';

/** Poster / expired API links are not a video. Local file, then the hosted original, then any other playable URL. */
export function studioVideoPlaybackUrl(entry: Pick<CompactGenResultEntry, 'originalUrl' | 'content' | 'ossRemoteUrl'>, localOriginal = ''): string {
    for (const raw of [localOriginal, entry.ossRemoteUrl, entry.originalUrl, entry.content]) {
        const url = displayUrl(raw);
        if (!url) continue;
        const bare = toHistoryOssBareOriginalUrl(url) || url;
        if (isLikelyVideoDisplayUrl(bare)) return bare;
    }
    return '';
}

/** History rows keep the hosted original for the lightbox, and the list thumbnail beside it. */
export function studioHistoryImageEntry(item: HistoryItem): CompactGenResultEntry {
    const original = item.originalUrl || item._ossRemoteUrl || item.url;
    return {
        id: item.id, createdAt: item.timestamp || item.startTime || 0, mediaType: 'image',
        content: original, originalUrl: original, thumbnailUrl: item.thumbnailUrl || item.url,
        assetId: item._globalOssUrlOnly ? undefined : item._assetId,
        ossRemoteUrl: item._ossRemoteUrl, ossThumbnailUrl: item._ossThumbnailUrl,
        globalOssUrlOnly: item._globalOssUrlOnly, generatedImages: [],
    };
}

/** History rows keep the real file on the item id and the hosted original beside the poster. */
export function studioHistoryVideoEntry(item: HistoryItem): CompactGenResultEntry {
    const hosted = studioVideoPlaybackUrl({
        ossRemoteUrl: pickHistoryOssOriginalUrl(item) || item._ossRemoteUrl || '',
        originalUrl: item.originalUrl || '', content: item.url || '',
    });
    return {
        id: item.id, createdAt: item.timestamp || item.startTime || 0, mediaType: 'video',
        content: hosted, originalUrl: hosted,
        thumbnailUrl: item.thumbnailUrl || item.videoPosterUrl || '', videoPosterUrl: item.videoPosterUrl,
        assetId: item._globalOssUrlOnly ? undefined : item._assetId || item.id,
        ossRemoteUrl: hosted || undefined, ossThumbnailUrl: item._ossThumbnailUrl,
        globalOssUrlOnly: item._globalOssUrlOnly, generatedImages: [],
    };
}
function formatStopwatch(seconds: number) {
    const total = Math.max(0, Math.floor(seconds));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function StudioGenerationVideoPreview({ src, poster, suspended }: { src: string; poster: string; suspended: boolean }) {
    useUiLanguage();
    const cover = useRef<HTMLDivElement>(null);
    const video = useRef<HTMLVideoElement>(null);
    const [playing, setPlaying] = useState(false);
    const active = playing && !suspended;
    const [progress, setProgress] = useState(0);
    const [clock, setClock] = useState('0:00 / 0:00');
    useEffect(() => {
        const node = video.current;
        if (!active || !node) return;
        node.muted = true;
        if (node.getAttribute('src') !== src) node.src = src;
        const paint = () => {
            const duration = Number.isFinite(node.duration) ? node.duration : 0;
            const time = Number.isFinite(node.currentTime) ? node.currentTime : 0;
            setProgress(duration > 0 ? Math.min(100, (time / duration) * 100) : 0);
            setClock(`${formatStopwatch(time)} / ${duration > 0 ? formatStopwatch(duration) : '0:00'}`);
        };
        const start = () => { void node.play().then(paint).catch(() => {}); };
        node.addEventListener('timeupdate', paint);
        node.addEventListener('loadedmetadata', paint);
        if (node.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) start();
        else node.addEventListener('canplay', start);
        return () => {
            node.removeEventListener('canplay', start);
            node.removeEventListener('timeupdate', paint);
            node.removeEventListener('loadedmetadata', paint);
            node.pause();
            node.removeAttribute('src');
            node.load();
            setProgress(0);
            setClock('0:00 / 0:00');
        };
    }, [active, src]);
    useEffect(() => {
        if (!active) return;
        const stop = () => setPlaying(false);
        const visibility = () => { if (document.hidden) stop(); };
        const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stop(); });
        if (cover.current) observer?.observe(cover.current);
        document.addEventListener('visibilitychange', visibility);
        window.addEventListener('blur', stop);
        return () => { observer?.disconnect(); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('blur', stop); };
    }, [active]);
    useEffect(() => { if (suspended) setPlaying(false); }, [suspended]);
    return <div ref={cover} className={`sg-video-cover${active ? ' is-playing' : ''}`} data-studio-play-url={src} onMouseEnter={() => { if (src && !suspended) setPlaying(true); }} onMouseLeave={() => setPlaying(false)}>
        {poster ? <img src={poster} alt={tUi("视频封面")} loading="lazy" /> : <Video size={36} />}
        {active && src ? <video ref={video} src={src} poster={poster || undefined} muted autoPlay loop playsInline preload="auto" onError={() => setPlaying(false)} /> : null}
        {active ? <div className="sg-video-progress" aria-hidden><span><i style={{ width: `${progress}%` }} /></span><b>{clock}</b></div> : <span className="sg-video-play">{tUi("播放视频")}</span>}
    </div>;
}

/** Preview-only surfaces never decode the original, even if an old row calls it a thumbnail. */
export function studioImageThumbnailUrl(entry: CompactGenResultEntry, local = ''): string {
    const safe = (url: string | undefined) => url === entry.originalUrl || url === entry.content
        ? url?.startsWith('data:') ? undefined : pickSafeLegacyHistoryListThumbnail(url) : url;
    return pickStableHistoryListDisplayUrl(local, safe(entry.ossThumbnailUrl), safe(entry.thumbnailUrl), entry.content.startsWith('data:') ? undefined : pickSafeLegacyHistoryListThumbnail(entry.content)) || '';
}

function StudioImageThumbnail({ entry }: { entry: CompactGenResultEntry }) {
    useUiLanguage();
    const [local, setLocal] = useState('');
    useEffect(() => {
        setLocal('');
        const controller = new AbortController();
        void (async () => {
            for (const id of [...new Set([entry.assetId, entry.id].filter((id): id is string => Boolean(id)))]) {
                const url = await ensureLocalPreviewDisplayUrl(id, { maxDim: 512, allowVideoOriginal: false, signal: controller.signal }).catch(() => null);
                if (controller.signal.aborted) return;
                if (url) { setLocal(url); return; }
            }
        })();
        return () => controller.abort();
    }, [entry.assetId, entry.id, entry.thumbnailUrl, entry.ossThumbnailUrl]);
    const src = studioImageThumbnailUrl(entry, local);
    return src ? <img src={src} alt={tUi('生成的作品')} loading="lazy" decoding="async" />
        : <span className="sg-media-unavailable">{tUi('正在准备缩略图…')}</span>;
}

export function StudioGenerationMedia({ thumbnailOnly = false, ...props }: { entry: CompactGenResultEntry; large?: boolean; suspended?: boolean; thumbnailOnly?: boolean }) {
    return thumbnailOnly && props.entry.mediaType === 'image' ? <StudioImageThumbnail entry={props.entry} /> : <StudioGenerationMediaContent {...props} />;
}

function StudioGenerationMediaContent({ entry, large = false, suspended = false }: { entry: CompactGenResultEntry; large?: boolean; suspended?: boolean }) {
    useUiLanguage();
    const [local, setLocal] = useState<{ original: string; display: string } | null>(null);
    useEffect(() => {
        setLocal(null);
        const ids = [...new Set((entry.mediaType === 'video' ? [entry.assetId, entry.id] : [entry.assetId]).filter((id): id is string => Boolean(id)))];
        if (!ids.length) return;
        let active = true;
        let release: (() => void) | undefined;
        void (async () => {
            for (const id of ids) {
                const lease = await resolveLocalCachedDisplayUrlLease(id, { allowOriginalAsDisplay: true }).catch(() => null);
                if (!active) { lease?.release(); return; }
                if (!lease) continue;
                const leased = toHistoryOssBareOriginalUrl(lease.originalUrl) || lease.originalUrl;
                if (entry.mediaType === 'video' && !isLikelyVideoDisplayUrl(leased)) { lease.release(); continue; }
                release = lease.release;
                if (!active) { release(); return; }
                setLocal({ original: lease.originalUrl, display: lease.displayUrl });
                return;
            }
        })();
        return () => { active = false; release?.(); };
    }, [entry.assetId, entry.id, entry.mediaType]);
    const original = displayUrl(local?.original || entry.originalUrl || entry.content);
    const thumb = displayUrl(local?.display || entry.thumbnailUrl || entry.ossThumbnailUrl || entry.content);
    if (entry.mediaType === 'video') {
        const playback = studioVideoPlaybackUrl(entry, local?.original || '');
        const poster = displayUrl(entry.videoPosterUrl || '') || displayUrl(entry.ossThumbnailUrl) || (thumb && thumb !== playback ? thumb : '');
        return large && playback
            ? <video data-studio-play-url={playback} src={playback} poster={poster || undefined} autoPlay muted controls playsInline preload="auto" />
            : <StudioGenerationVideoPreview src={playback} poster={poster} suspended={suspended} />;
    }
    return (large ? original : thumb) ? <img src={(large ? original : thumb) || original} alt={tUi("生成的作品")} loading="lazy" decoding="async" /> : <span className="sg-media-unavailable">{tUi("预览暂不可用，请检查素材存储位置")}</span>;
}

/** Both workspaces open the same lightbox, preserving local asset and OSS resolution. */
export function studioMediaPreview(entry: CompactGenResultEntry, button: HTMLButtonElement, meta: { title?: string; prompt?: string }): { item: LightboxItem; motion: UploadLightboxMotion | null } {
    const media = button.querySelector('img') || button.querySelector('video');
    const rect = (media || button).getBoundingClientRect();
    const src = media instanceof HTMLImageElement ? media.currentSrc || media.src
        : media instanceof HTMLVideoElement ? media.poster : displayUrl(entry.videoPosterUrl || entry.thumbnailUrl || '');
    const naturalAspect = media instanceof HTMLImageElement && media.naturalWidth > 0 && media.naturalHeight > 0
        ? media.naturalWidth / media.naturalHeight
        : typeof HTMLVideoElement !== 'undefined' && media instanceof HTMLVideoElement && media.videoWidth > 0 && media.videoHeight > 0
            ? media.videoWidth / media.videoHeight
            : undefined;
    const played = button.querySelector('[data-studio-play-url]')?.getAttribute('data-studio-play-url') || '';
    const playback = entry.mediaType === 'video' ? studioVideoPlaybackUrl(entry, played) : '';
    const url = entry.mediaType === 'video' ? playback : (entry.originalUrl || entry.content);
    return {
        item: {
            id: `studio-${entry.id}`, type: entry.mediaType,
            url, originalUrl: playback || entry.originalUrl,
            thumbnailUrl: entry.mediaType === 'image' ? src || entry.thumbnailUrl : entry.thumbnailUrl, videoPosterUrl: entry.videoPosterUrl,
            _assetId: entry.assetId || (entry.mediaType === 'video' ? entry.id : undefined),
            _ossRemoteUrl: entry.ossRemoteUrl,
            _ossThumbnailUrl: entry.ossThumbnailUrl,
            _globalOssUrlOnly: playback && isLocalVideoOriginalUrl(playback) ? false : entry.globalOssUrlOnly,
            ...meta, status: 'completed',
        },
        motion: src && rect.width > 0 && rect.height > 0 ? {
            nodeId: `studio-${entry.id}`, src,
            rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
            backdropBlur: false,
            sourceElement: typeof HTMLElement !== 'undefined' && media instanceof HTMLElement ? media : button,
            ...(naturalAspect ? { naturalAspect } : undefined),
        } : null,
    };
}
