import { useEffect, useRef } from 'react';
import { isCanvasViewInteracting } from '../../utils/canvasDragState';

/**
 * 画布悬停预览：静音循环，不挂进度条，也不在每帧刷 React 状态。
 * 卸载时拆掉 src，合成层随元素一起走。
 */
export function CanvasHoverVideo({
    src,
    poster,
    clipStart,
    clipEnd,
    playing,
}: {
    src: string;
    poster?: string;
    clipStart?: number;
    clipEnd?: number;
    playing: boolean;
}) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const clip = clipStart != null || clipEnd != null;

    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        const sync = () => {
            if (playing && !isCanvasViewInteracting()) void video.play().catch(() => {});
            else video.pause();
        };
        sync();
        video.addEventListener('canplay', sync);
        return () => video.removeEventListener('canplay', sync);
    }, [playing, src]);

    useEffect(() => {
        const video = videoRef.current;
        return () => {
            if (!video) return;
            try {
                video.pause();
                video.removeAttribute('src');
                video.load();
            } catch {
                /* ignore */
            }
        };
    }, [src]);

    return (
        <video
            ref={videoRef}
            src={src}
            poster={poster || undefined}
            className="pointer-events-none absolute inset-0 z-[2] h-full w-full rounded-2xl object-contain"
            muted
            playsInline
            autoPlay={playing}
            loop={!clip}
            preload="metadata"
            disablePictureInPicture
            onLoadedMetadata={
                clipStart != null
                    ? (event) => {
                          event.currentTarget.currentTime = clipStart;
                      }
                    : undefined
            }
            onTimeUpdate={
                clipEnd != null
                    ? (event) => {
                          const video = event.currentTarget;
                          if (video.currentTime >= clipEnd - 0.04) {
                              video.currentTime = clipStart ?? 0;
                          }
                      }
                    : undefined
            }
        />
    );
}
