import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Maximize, Minimize, Play, Volume2, VolumeX } from 'lucide-react';

/** Only mounted in the open detail. Playback updates stay inside this player. */
export function InspirationVideo({ src, poster, title, onError }: { src: string; poster?: string; title: string; onError: () => void }) {
    const root = useRef<HTMLDivElement>(null);
    const video = useRef<HTMLVideoElement>(null);
    const progress = useRef<HTMLInputElement>(null);
    const wantsPlayback = useRef(false);
    const [playing, setPlaying] = useState(false);
    const [muted, setMuted] = useState(true);
    const [fullscreen, setFullscreen] = useState(false);
    const [ratio, setRatio] = useState(16 / 9);
    const [remaining, setRemaining] = useState(0);
    const pause = () => { wantsPlayback.current = false; video.current?.pause(); };
    const play = () => {
        const element = video.current;
        if (!element) return;
        wantsPlayback.current = true;
        void element.play().then(() => { if (!wantsPlayback.current) element.pause(); }).catch(() => {});
    };
    const paintTime = () => {
        const element = video.current;
        if (!element || !Number.isFinite(element.duration)) return;
        setRemaining(Math.max(0, Math.ceil(element.duration - element.currentTime)));
        if (progress.current) {
            progress.current.max = String(element.duration);
            progress.current.value = String(element.currentTime);
            progress.current.style.setProperty('--progress', `${element.duration ? element.currentTime / element.duration * 100 : 0}%`);
        }
    };
    useEffect(() => {
        const element = video.current;
        if (element && element.getAttribute('src') !== src) element.src = src;
        if (root.current?.matches(':hover')) play();
        const stop = () => { wantsPlayback.current = false; element?.pause(); };
        const visibility = () => { if (document.hidden) stop(); };
        const syncFullscreen = () => setFullscreen(document.fullscreenElement === root.current);
        const observer = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stop(); });
        if (root.current) observer.observe(root.current);
        document.addEventListener('visibilitychange', visibility);
        document.addEventListener('fullscreenchange', syncFullscreen);
        window.addEventListener('blur', stop);
        return () => {
            observer.disconnect();
            document.removeEventListener('visibilitychange', visibility);
            document.removeEventListener('fullscreenchange', syncFullscreen);
            window.removeEventListener('blur', stop);
            stop();
            element?.removeAttribute('src');
            element?.load();
        };
    }, [src]);
    return <div ref={root} className="inspiration-preview is-detail is-video inspiration-video" style={{ '--video-fit': ratio < 1.4 ? 'contain' : 'cover' } as CSSProperties}
        onPointerEnter={event => { if (event.pointerType !== 'touch') play(); }}
        onPointerMove={event => { if (event.pointerType !== 'touch' && video.current?.paused) play(); }}
        onPointerLeave={event => { if (event.pointerType !== 'touch') pause(); }}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) pause(); }}>
        <video ref={video} src={src} poster={poster} muted={muted} loop playsInline preload="metadata" referrerPolicy="no-referrer" aria-label={title}
            onLoadedMetadata={event => {
                const element = event.currentTarget;
                if (element.videoWidth && element.videoHeight) setRatio(element.videoWidth / element.videoHeight);
                if (!wantsPlayback.current && element.paused && element.duration && element.currentTime < 0.05) element.currentTime = Math.min(0.8, Math.max(0.12, element.duration * 0.12));
                paintTime();
            }}
            onCanPlay={() => { if (wantsPlayback.current) play(); }} onTimeUpdate={paintTime}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={pause} onError={event => { if (event.currentTarget.getAttribute('src')) onError(); }} />
        <button className="inspiration-video-toggle" aria-label={playing ? '暂停视频' : '播放视频'} onClick={event => { if (event.detail === 0) { video.current?.paused ? play() : pause(); return; } if (video.current?.paused) play(); }}>
            {!playing && <span><Play size={23} fill="currentColor" /></span>}
        </button>
        <div className="inspiration-video-controls">
            <span className="inspiration-video-clock" aria-label="剩余时长">{String(Math.floor(remaining / 60)).padStart(2, '0')}:{String(remaining % 60).padStart(2, '0')}</span>
            <button className="inspiration-video-fullscreen" aria-label={fullscreen ? '退出全屏' : '全屏观看'} onClick={() => void (fullscreen ? document.exitFullscreen() : root.current?.requestFullscreen())?.catch(() => {})}>{fullscreen ? <Minimize size={15} /> : <Maximize size={15} />}</button>
            <button aria-label={muted ? '取消静音' : '静音'} onClick={() => setMuted(value => !value)}>{muted ? <VolumeX size={15} /> : <Volume2 size={15} />}</button>
        </div>
        <input ref={progress} className="inspiration-video-progress" type="range" aria-label="视频播放进度" min={0} max={0} step={0.05} defaultValue={0}
            onChange={event => { if (video.current) { video.current.currentTime = Number(event.target.value); paintTime(); } }} />
    </div>;
}
