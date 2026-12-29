import React, { useLayoutEffect, useRef } from 'react';
import { useCanvasGenerationDecorationVisibility, getGenerationDecorationVideoResumeTime,
    type GenerationDecorationVideoResume } from '../../utils/canvasGenerationDecorationVisibility';
import { getGenerationVisualElapsedSeconds } from '../../utils/canvasNodeGeneratingVisual';
import { registerGenerationDecorationVideo } from '../../utils/canvasGenerationDecorationPlayback';

export interface QiaodoumayiGenerationOverlayProps {
    /** 用于接上已走过的 CSS 时间，轻壳/完整壳切换时不从头播。 */
    seed?: string;
    /** 当前节点已有图/视频时，作 1.9× 模糊底（对齐 qiaodomayi Ru）。 */
    src?: string;
    mediaType?: 'image' | 'video';
    /** 兼容现有的平滑进度 DOM 写入；视觉动画本身由 CSS 循环驱动。 */
    progressFillRef?: React.RefObject<HTMLDivElement | null>;
    progressThinBarRef?: React.RefObject<HTMLDivElement | null>;
    className?: string;
}

function inferMediaType(src: string, mediaType?: 'image' | 'video'): 'image' | 'video' {
    if (mediaType === 'video' || mediaType === 'image') return mediaType;
    return /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(src) ? 'video' : 'image';
}

/** 只拥有装饰播放器，退出时释放解码资源，不回收共享素材 URL。 */
function GenerationDecorationVideo({ src, resume }: {
    src: string; resume: React.MutableRefObject<GenerationDecorationVideoResume | null>;
}) {
    const ref = useRef<HTMLVideoElement>(null);
    useLayoutEffect(() => {
        const video = ref.current;
        if (!video) return;
        // StrictMode 会重放清理与挂载，恢复清理阶段移除的地址。
        if (!video.getAttribute('src')) video.src = src;
        const unregister = registerGenerationDecorationVideo(video);
        return () => {
            unregister();
            // 短时间跨界时新播放器可能尚未载入，不能用它的零位置覆盖上次进度。
            if (video.readyState >= 1 || resume.current?.source !== src) {
                resume.current = { source: src, time: video.currentTime || 0, pausedAt: Date.now() };
            }
            video.pause();
            video.removeAttribute('src');
            video.load();
        };
    }, [src, resume]);
    return <video ref={ref} src={src} className="qiaodoumayi-generation-media-blur" autoPlay muted loop playsInline
        onLoadedMetadata={event => {
            const video = event.currentTarget;
            const time = getGenerationDecorationVideoResumeTime(resume.current, src, video.duration);
            if (time !== null) {
                try { video.currentTime = time; } catch { /* 元数据尚不可寻址时沿用播放器默认位置。 */ }
            }
        }} />;
}

/**
 * qiaodomayi 节点生产动画（vendor-pkg-canvas Ru）：
 * 点阵星海 + 横向扫光 + 柔光带 + 底部圆形入场 burst + dither。
 * 仅在生成任务期间挂载，不使用计时 state。
 */
export const QiaodoumayiGenerationOverlay: React.FC<QiaodoumayiGenerationOverlayProps> = React.memo(({
    seed = 'qiaodoumayi-generation',
    src,
    mediaType,
    progressFillRef,
    progressThinBarRef,
    className = '',
}) => {
    const decoration = useCanvasGenerationDecorationVisibility();
    const videoResume = useRef<GenerationDecorationVideoResume | null>(null);
    const elapsedSec = getGenerationVisualElapsedSeconds(seed);
    const mediaSrc = typeof src === 'string' ? src.trim() : '';
    const hasOwnMedia = mediaSrc.length > 0;
    const hasMedia = hasOwnMedia || className.includes('qiaodoumayi-generation-overlay--poster');
    const resolvedType = hasOwnMedia ? inferMediaType(mediaSrc, mediaType) : 'image';

    return (
        <div
            ref={decoration.ref}
            data-generation-decoration-active={decoration.visible ? 'true' : 'false'}
            className={`qiaodoumayi-generation-overlay absolute inset-0 overflow-hidden pointer-events-none isolate ${className}`}
            style={{
                ['--qiaodoumayi-gen-elapsed' as string]: `${elapsedSec}s`,
                clipPath: 'inset(0 round 16px)',
            }}
            aria-hidden
        >
            {decoration.visible ? <>
            {!hasMedia ? <div className="qiaodoumayi-generation-empty" /> : null}
            {hasOwnMedia && resolvedType === 'video' ? (
                <GenerationDecorationVideo key={seed} src={mediaSrc} resume={videoResume} />
            ) : null}
            {hasOwnMedia && resolvedType === 'image' ? (
                <img src={mediaSrc} className="qiaodoumayi-generation-media-blur" alt="" draggable={false} />
            ) : null}
            <div
                className={
                    hasMedia
                        ? 'qiaodoumayi-generation-shadow-layer'
                        : 'qiaodoumayi-generation-shadow-layer-empty'
                }
            />
            <div className="qiaodoumayi-generation-motion">
                <div className="qiaodoumayi-generation-grid-stars" />
                <div className="qiaodoumayi-generation-grid-sweep" />
                <div className="qiaodoumayi-generation-sweep-glow" />
                <div className="qiaodoumayi-generation-burst" />
                <div className="qiaodoumayi-generation-dither" />
            </div>
            </> : null}
            <div ref={progressFillRef as React.Ref<HTMLDivElement>} className="qiaodoumayi-generation-progress-probe" />
            <div ref={progressThinBarRef as React.Ref<HTMLDivElement>} className="qiaodoumayi-generation-progress-probe" />
        </div>
    );
});
