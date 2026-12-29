import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Image, Loader2, Play, Video } from 'lucide-react';
import type { InspirationCase, InspirationSource } from './inspirationLibrary';
import { InspirationVideo } from './InspirationVideo';
import { availableInspirationImage, claimInspirationCover, forgetInspirationMediaFailure, inspirationImageUrl, inspirationPlaybackUrl, isInspirationMediaFailed, markInspirationMediaFailed } from './inspirationMedia';
import { leaderPlaybackUrl } from './leaderSource';
import { canResolveYouMindVideo, resolveYouMindCaseVideo } from './youmindSource';

function stillFrame(images: string[]) {
    return images.find(url => /\.(?:png|jpe?g|webp|image)(?:\?|$)/i.test(url)) || '';
}
function showCoverFrame(element: HTMLVideoElement) {
    if (!element.duration || element.currentTime >= 0.05) return;
    element.currentTime = Math.min(0.8, Math.max(0.12, element.duration * 0.12));
}

/** Grid video bytes: hover playback, or a visible card that has no still. Off-screen cards keep src empty. */
function CardVideo({ src, play, overStill, onError }: { src: string; play: boolean; overStill: boolean; onError: () => void }) {
    const video = useRef<HTMLVideoElement>(null);
    const release = useRef<() => void>(() => {});
    const frameRequest = useRef<{ kind: 'vfc' | 'raf'; id: number } | null>(null);
    const [live, setLive] = useState(play || overStill);
    const [painted, setPainted] = useState(false);
    const settle = () => { release.current(); release.current = () => {}; };
    const cancelFrame = () => {
        const pending = frameRequest.current;
        if (!pending) return;
        frameRequest.current = null;
        const element = video.current as (HTMLVideoElement & { cancelVideoFrameCallback?: (id: number) => void }) | null;
        if (pending.kind === 'vfc') element?.cancelVideoFrameCallback?.(pending.id);
        else window.cancelAnimationFrame(pending.id);
    };
    const revealWhenFrameReady = (element: HTMLVideoElement) => {
        cancelFrame();
        if (!overStill) { setPainted(true); return; }
        const videoWithVfc = element as HTMLVideoElement & {
            requestVideoFrameCallback?: (callback: () => void) => number;
        };
        if (typeof videoWithVfc.requestVideoFrameCallback === 'function') {
            frameRequest.current = { kind: 'vfc', id: videoWithVfc.requestVideoFrameCallback(() => { frameRequest.current = null; setPainted(true); }) };
            return;
        }
        const raf = window.requestAnimationFrame(() => {
            frameRequest.current = { kind: 'raf', id: window.requestAnimationFrame(() => { frameRequest.current = null; setPainted(true); }) };
        });
        frameRequest.current = { kind: 'raf', id: raf };
    };
    useEffect(() => { setPainted(false); }, [src]);
    useEffect(() => () => cancelFrame(), []);
    useEffect(() => {
        if (play || overStill) { settle(); setLive(true); return; }
        let cancelled = false;
        let timer = 0;
        void claimInspirationCover().then(done => {
            if (cancelled) { done(); return; }
            release.current = done;
            setLive(true);
            timer = window.setTimeout(() => { done(); if (release.current === done) release.current = () => {}; }, 6000);
        });
        return () => { cancelled = true; window.clearTimeout(timer); settle(); };
    }, [play, overStill]);
    useEffect(() => {
        const element = video.current;
        if (!element || !live) return;
        element.src = src;
        return () => { cancelFrame(); element.pause(); element.removeAttribute('src'); element.load(); };
    }, [src, live]);
    useEffect(() => {
        const element = video.current;
        if (!element || !live) return;
        if (play) void element.play().catch(() => {});
        else { cancelFrame(); element.pause(); }
    }, [play, live]);
    const visible = painted && (play || !overStill);
    return <video ref={video} className={visible ? 'is-visible' : undefined} muted loop playsInline preload={play || overStill ? 'auto' : 'metadata'} referrerPolicy="no-referrer"
        onLoadedMetadata={event => {
            if (play || overStill) return;
            const element = event.currentTarget;
            if (!element.duration || element.currentTime >= 0.05) { settle(); return; }
            showCoverFrame(element);
        }}
        onLoadedData={event => {
            if (!overStill && !play) setPainted(true);
            else if (play && event.currentTarget.readyState >= 2) void event.currentTarget.play().catch(() => {});
        }}
        onPlaying={event => { if (play || !overStill) revealWhenFrameReady(event.currentTarget); }}
        onSeeked={event => { if (!play && !overStill) { event.currentTarget.pause(); settle(); setPainted(true); } }}
        onError={event => { if (!event.currentTarget.getAttribute('src')) return; cancelFrame(); settle(); onError(); }} />;
}

export function InspirationPreview({ item, source, detail = false, onOpenOriginal, onUnavailable }: { item: InspirationCase; source: InspirationSource; detail?: boolean; onOpenOriginal?: () => void; onUnavailable?: (id: string) => void }) {
    const root = useRef<HTMLDivElement>(null);
    const hoverTimer = useRef(0);
    const unmountTimer = useRef(0);
    const [shown, setShown] = useState(detail);
    const [hover, setHover] = useState(false);
    const [videoMounted, setVideoMounted] = useState(false);
    const [failed, setFailed] = useState(() => availableInspirationImage(item.images) < 0 && !item.video);
    const playback = inspirationPlaybackUrl(leaderPlaybackUrl(item.video));
    const [videoFailed, setVideoFailed] = useState(() => isInspirationMediaFailed(playback));
    const [videoUrl, setVideoUrl] = useState(playback);
    const [resolving, setResolving] = useState(false);
    const [retry, setRetry] = useState(0);
    const [index, setIndex] = useState(() => availableInspirationImage(item.images));
    const isVideo = source.kind === 'video';
    const canResolve = isVideo && canResolveYouMindVideo(item, source);
    useEffect(() => {
        if (detail) return;
        const node = root.current;
        if (!node || typeof IntersectionObserver === 'undefined') { setShown(true); return; }
        const observer = new IntersectionObserver(([entry]) => {
            setShown(entry.isIntersecting);
            if (!entry.isIntersecting) {
                window.clearTimeout(hoverTimer.current);
                window.clearTimeout(unmountTimer.current);
                setHover(false);
                setVideoMounted(false);
            }
        }, { root: node.closest('.inspiration-scroll'), threshold: 0 });
        observer.observe(node);
        return () => { observer.disconnect(); window.clearTimeout(hoverTimer.current); window.clearTimeout(unmountTimer.current); };
    }, [detail]);
    useEffect(() => {
        if (!detail || !isVideo || !canResolve || (item.video && !isInspirationMediaFailed(item.video) && !retry)) return;
        const controller = new AbortController();
        setResolving(true);
        void resolveYouMindCaseVideo(item, source, controller.signal, retry > 0 || isInspirationMediaFailed(item.video)).then(url => {
            if (controller.signal.aborted) return;
            setVideoUrl(url); setVideoFailed(!url);
        }).catch(() => { if (!controller.signal.aborted) setVideoFailed(true); })
            .finally(() => { if (!controller.signal.aborted) setResolving(false); });
        return () => controller.abort();
    }, [detail, isVideo, canResolve, item, source, retry]);
    useEffect(() => { if (failed && !detail && item.images.length > 0) onUnavailable?.(item.id); }, [failed, detail, item.id, item.images.length, onUnavailable]);
    const still = item.images[index] || '';
    const imageUrl = inspirationImageUrl(still);
    const poster = stillFrame(item.images);
    const previous = availableInspirationImage(item.images, index - 1, -1);
    const next = availableInspirationImage(item.images, index + 1);
    const hasStill = !failed && !!still;
    const cardVideo = !detail && shown && !failed && !videoFailed && !!videoUrl && (videoMounted || !hasStill);
    const dropImage = () => {
        markInspirationMediaFailed(still);
        const fallback = availableInspirationImage(item.images);
        if (fallback >= 0) setIndex(fallback);
        else if (detail || !videoUrl || videoFailed) setFailed(true);
        else setIndex(-1);
    };
    const dropVideo = () => {
        markInspirationMediaFailed(videoUrl || item.video);
        setVideoFailed(true);
        if (availableInspirationImage(item.images) < 0) setFailed(true);
    };
    const point = (event: ReactPointerEvent<HTMLDivElement>, nextHover: boolean) => {
        if (detail || event.pointerType === 'touch') return;
        window.clearTimeout(hoverTimer.current);
        window.clearTimeout(unmountTimer.current);
        if (nextHover) {
            if (videoMounted) { setHover(true); return; }
            hoverTimer.current = window.setTimeout(() => { setHover(true); setVideoMounted(true); }, hasStill ? 160 : 0);
        } else {
            setHover(false);
            if (videoMounted) unmountTimer.current = window.setTimeout(() => setVideoMounted(false), 260);
        }
    };
    if (detail && isVideo && videoUrl && !videoFailed && !resolving) return <InspirationVideo src={videoUrl} poster={poster || undefined} title={item.title} onError={dropVideo} />;
    return <div ref={root} className={`inspiration-preview${detail ? ` is-detail${isVideo ? ' is-video' : ''}` : ''}`}
        onPointerEnter={event => point(event, true)} onPointerLeave={event => point(event, false)}>
        {!failed && shown && (hasStill || cardVideo) ? <>
            {detail && !isVideo && hasStill && <img className="inspiration-preview-backdrop" src={imageUrl} alt="" aria-hidden="true" decoding="async" referrerPolicy="no-referrer" />}
            <div className={detail && !isVideo ? 'inspiration-preview-focus' : 'inspiration-preview-image'}>
                {hasStill && <img src={imageUrl} alt={item.title} decoding="async" referrerPolicy="no-referrer" onError={dropImage} />}
                {cardVideo && <CardVideo src={videoUrl} play={hover} overStill={hasStill} onError={dropVideo} />}
            </div>
        </> : shown && <div className="inspiration-preview-empty">{isVideo ? <Video size={26} /> : <BookOpen size={26} />}<span>{failed ? '预览暂不可用' : isVideo ? '视频案例' : '文字案例'}</span><small>{source.model}</small></div>}
        {detail && isVideo && (videoUrl || !item.images[index]) && <button className="inspiration-play" disabled={resolving} aria-label={videoUrl ? videoFailed ? '重试播放视频' : '播放视频' : '前往来源观看视频'} onClick={() => {
            if (canResolve) { setRetry(value => value + 1); return; }
            if (videoUrl) { forgetInspirationMediaFailure(videoUrl); forgetInspirationMediaFailure(item.video); setVideoFailed(false); return; }
            onOpenOriginal?.();
        }}>
            <span>{resolving ? <Loader2 size={23} className="is-spinning" /> : <Play size={23} fill="currentColor" />}</span>
            <small>{resolving ? '正在加载视频…' : videoUrl ? videoFailed ? '暂时无法播放，点击重试' : '点击播放' : '前往来源观看'}</small>
        </button>}
        {!detail && <><span className="inspiration-media-kind">{isVideo ? <Video size={12} /> : <Image size={12} />}{source.model}</span>{isVideo && <span className="inspiration-card-play"><Play size={16} fill="currentColor" /></span>}</>}
        {detail && !isVideo && !failed && item.images.length > 1 && <div className="inspiration-image-nav"><button aria-label="上一张预览" disabled={previous < 0} onClick={() => { setIndex(previous); setFailed(false); }}><ChevronLeft size={16} /></button><span>{index + 1} / {item.images.length}</span><button aria-label="下一张预览" disabled={next < 0} onClick={() => { setIndex(next); setFailed(false); }}><ChevronRight size={16} /></button></div>}
    </div>;
}
