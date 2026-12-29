/**
 * 画布轻量媒体壳 — div + img/video，平移期保持可见缩略图（不闪黑壳）
 */
import React, { useEffect, useState } from 'react';
import { Palette, Video, Eye, Image as ImageIcon, Upload } from 'lucide-react';
import { UPLOAD_SIZE_LIMIT_LABELS } from '../../utils/uploadFileMetadata';
import { getCanvasImageLoadingProps } from '../../utils/canvasImageDecodePriority';
import { getNodeMediaFillClass, getViewportMediaShellClass } from '../../utils/viewportMediaShell';
import { isCanvasVideoThumbUrl } from '../../utils/canvasNodeThumbUrl';
import {
    acceptCanvasLightShellDisplayUrl,
    isCanvasLightShellVideoFileUrl,
} from '../../utils/canvasDisplayLoadPolicy';
import { contentStore } from '../../utils/contentStore';
import {
    handleOssThumbLodMediaError,
    isDecodedOssVariantReady,
    useOssCanvasThumbLodUrl,
} from '../../utils/useOssCanvasThumbLodUrl';
import { stripOssImageProcessParams } from '../../utils/ossThumbLodUrl';
import { useDenseMediaColorProxy, useDenseMediaMicroThumb } from '../../utils/useDenseMediaColorProxy';
import { useDecodedDisplaySrc, isHeavyDataUrl } from '../../utils/displayImageDecode';
import { useCanvasMediaReveal } from '../../utils/canvasMediaReveal';
import { CanvasLazyImage } from './CanvasLazyImage';
import { CanvasThumbHandoff } from './CanvasThumbHandoff';
import { canvasThumbSnapshotKey } from '../../utils/canvasThumbSnapshot';
import {
    matteTransparentImageUrl,
    peekMattedTransparentImageUrl,
} from '../../utils/matteTransparentImage';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const emptyShellClass = (isDark: boolean) =>
    `relative flex h-full w-full min-h-[88px] flex-col items-center justify-center rounded-2xl border pointer-events-none ${getViewportMediaShellClass(isDark)}`;

function renderEmptyState(
    nodeType: string,
    isDark: boolean,
    mediaType?: string,
    emptyHint?: string,
): React.ReactNode {
    const mutedText = isDark ? 'text-zinc-500' : 'text-zinc-400';
    const iconCls = isDark ? 'text-zinc-600' : 'text-zinc-400';

    if (emptyHint) {
        return (
            <div
                className={`${emptyShellClass(isDark)} gap-2 px-3 text-center text-xs ${mutedText}`}
                aria-hidden
            >
                <ImageIcon size={22} className={`${iconCls} opacity-70`} strokeWidth={1.5} />
                <span>{emptyHint}</span>
            </div>
        );
    }

    switch (nodeType) {
        case 'gen-image':
            return (
                <div className={emptyShellClass(isDark)} aria-hidden>
                    <Palette size={44} strokeWidth={1.75} className={isDark ? 'text-[#8f8e87]' : 'text-[#83827d]'} />
                </div>
            );
        case 'gen-video':
            return (
                <div className={emptyShellClass(isDark)} aria-hidden>
                    <Video size={44} className={iconCls} />
                </div>
            );
        case 'topaz-upscale':
            return (
                <div
                    className={`${emptyShellClass(isDark)} gap-2 px-3 text-center text-xs ${mutedText}`}
                    aria-hidden
                >
                    {mediaType === 'video' ? (
                        <Video size={22} className={`${iconCls} opacity-70`} />
                    ) : (
                        <ImageIcon size={22} className={`${iconCls} opacity-70`} />
                    )}
                    <span>{tUi("配置并生成")}</span>
                </div>
            );
        case 'jimeng-super-resolution':
            return (
                <div
                    className={`${emptyShellClass(isDark)} gap-2 px-3 text-center text-xs ${mutedText}`}
                    aria-hidden
                >
                    <ImageIcon size={22} className={`${iconCls} opacity-70`} />
                    <span>{tUi("配置并生成")}</span>
                </div>
            );
        case 'fal-rembg':
            return (
                <div
                    className={`${emptyShellClass(isDark)} gap-2 px-3 text-center text-xs ${mutedText}`}
                    aria-hidden
                >
                    <ImageIcon size={22} className={`${iconCls} opacity-70`} />
                    <span>{tUi("配置并生成")}</span>
                </div>
            );
        case 'virtual-try-on':
            return (
                <div
                    className={`${emptyShellClass(isDark)} gap-2 px-3 text-center text-xs ${mutedText}`}
                    aria-hidden
                >
                    <ImageIcon size={22} className={`${iconCls} opacity-70`} />
                    <span>{tUi("配置参数生成商品合图图片")}</span>
                </div>
            );
        case 'motion-control':
            return (
                <div
                    className={`${emptyShellClass(isDark)} gap-2 px-3 text-center text-xs ${mutedText}`}
                    aria-hidden
                >
                    <Video size={22} className={`${iconCls} opacity-70`} />
                    <span>{tUi("配置参数生成动作迁移视频")}</span>
                </div>
            );
        case 'video-relight':
            return (
                <div
                    className={`${emptyShellClass(isDark)} gap-2 px-3 text-center text-xs ${mutedText}`}
                    aria-hidden
                >
                    <Video size={22} className={`${iconCls} opacity-70`} />
                    <span>{tUi("配置参数生成光照重置视频")}</span>
                </div>
            );
        case 'preview':
            return (
                <div
                    className={`${emptyShellClass(isDark)} gap-3 px-4 text-center text-[11px] ${mutedText}`}
                    aria-hidden
                >
                    <Eye size={24} className="opacity-50" />
                    <span>{tUi("连接 AI 绘图 / AI 视频 / 可灵动作迁移 节点")}</span>
                    <span>{tUi("或从历史记录发送到此处进行预览")}</span>
                </div>
            );
        case 'input-image':
            if (mediaType === 'video') {
                return (
                    <div className={emptyShellClass(isDark)} aria-hidden>
                        <Video size={44} className={iconCls} />
                    </div>
                );
            }
            if (mediaType === 'audio') {
                return (
                    <div
                        className={`${emptyShellClass(isDark)} gap-2 px-4 text-center text-[10px] ${mutedText}`}
                        aria-hidden
                    >
                        <span className="rounded border border-zinc-500/50 px-2 py-0.5 text-[9px] uppercase tracking-wide">
                            Audio
                        </span>
                        <span>{tUi("音频加载中…")}</span>
                    </div>
                );
            }
            return (
                <div
                    className={`${emptyShellClass(isDark)} gap-2 px-4 text-center ${mutedText}`}
                    aria-hidden
                >
                    <span
                        className={
                            isDark
                                ? 'flex items-center gap-2 rounded-lg border border-zinc-500 bg-transparent px-4 py-2 text-sm font-medium text-zinc-100'
                                : 'flex items-center gap-2 rounded-lg bg-black px-4 py-2 text-sm font-medium text-white'
                        }
                    >
                        <Upload size={16} strokeWidth={2} />
                        {tUi("上传")}</span>
                    <span className="text-[10px]">
                        {tUi("或拖放文件到此处")}<br />
                        {tUi("或 Ctrl+V 粘贴")}</span>
                    <span className={`text-[9px] ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>
                        {tUi("支持图片、视频、音频")}</span>
                    <span className={`text-[9px] ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>
                        {tUi("图片 ")}{UPLOAD_SIZE_LIMIT_LABELS.image}{tUi(" · 视频 ")}{UPLOAD_SIZE_LIMIT_LABELS.video}{tUi(" · 音频 ")}{UPLOAD_SIZE_LIMIT_LABELS.audio}
                    </span>
                </div>
            );
        default:
            return <div className={emptyShellClass(isDark)} aria-hidden />;
    }
}

export interface CanvasMediaThumbShellProps {
    src: string;
    isDark: boolean;
    nodeType: string;
    /** 选中单节点时保底 512px（有阿里云 OSS 原图且屏幕像素 > 512 时可升至 1024px WebP）。 */
    preferCrisp?: boolean;
    /** 选中单节点高清增强用的 OSS 原图 URL。 */
    originalUrl?: string;
    /** 所属节点 id：媒体加载失败时可用于按节点重建展示 URI */
    nodeId?: string;
    /** 节点世界尺寸：用于按实际屏幕像素选择 OSS 缩略图档。 */
    worldWidth?: number;
    worldHeight?: number;
    /** input-image 须区分视频（走 video 标签）与图片空态 */
    mediaType?: string;
    /** 扩图/擦除结果窗等：覆盖默认上传空态 */
    emptyHint?: string;
    /** 视频 metadata 就绪时回传像素尺寸（轻壳智适应包边） */
    onIntrinsicMediaDimensions?: (width: number, height: number) => void;
    /** 已在完整节点成功显示过的媒体可直接命中浏览器缓存，无需再次 lazy 等待。 */
    preferEager?: boolean;
    onMediaLoad?: (image: HTMLImageElement) => void;
    /** 本地缓存 Blob 缩略图失效时重建，或 HTTPS 封面 404 时触发后台自愈 */
    onMediaError?: (failedSrc?: string) => void;
    /** 任务仍在跑：冻结基准图，等回传揭开 */
    generating?: boolean;
    /** qiaodomayi loadingOverlayActive：遮罩还在时内容保持 blur(14px) */
    loadingOverlayActive?: boolean;
    onRevealStart?: () => void;
    /** 选中上传静图：把 PNG 透明像素铺成节点色，避免提层后合成成纯黑 */
    matteColor?: string;
}

export function CanvasMediaThumbShell({
    src,
    isDark,
    nodeType,
    nodeId,
    worldWidth,
    worldHeight,
    preferCrisp,
    originalUrl,
    mediaType,
    emptyHint,
    onIntrinsicMediaDimensions,
    preferEager = false,
    onMediaLoad,
    onMediaError,
    generating = false,
    loadingOverlayActive,
    onRevealStart,
    matteColor,
}: CanvasMediaThumbShellProps) {
    useUiLanguage();
    const rawTrimmed = String(src || '').trim();
    // 本地 / OSS 均过滤死 blob；HTTPS 缩略图在 OSS 下原样放行
    const baseTrimmed = acceptCanvasLightShellDisplayUrl(rawTrimmed);
    /** hooks 须在 early return 之前：无 src 时 lod 为空串 */
    const lodSrc = useOssCanvasThumbLodUrl(baseTrimmed, { worldWidth, worldHeight, preferCrisp, originalUrl });
    const useColorProxy = useDenseMediaColorProxy();
    const useMicroThumb = useDenseMediaMicroThumb();
    const [fallbackSrc, setFallbackSrc] = useState<string | null>(null);
    const [failedVideoPosterSrc, setFailedVideoPosterSrc] = useState('');
    useEffect(() => {
        setFallbackSrc(null);
    }, [lodSrc]);
    useEffect(() => {
        setFailedVideoPosterSrc('');
    }, [baseTrimmed]);
    const isVideoPosterShell =
        mediaType === 'video' || nodeType === 'gen-video' || nodeType === 'video-input';
    // 重 dataURL（大图）：先经 Worker 解码成 ≤1600px 展示图，避免 <img> 主线程解析 base64 + 全尺寸解码
    const heavyDataUrl = isHeavyDataUrl(baseTrimmed);
    const { data: decodedSrc, failed: decodedFailed } = useDecodedDisplaySrc(
        heavyDataUrl ? baseTrimmed : '',
    );
    const displaySrc = fallbackSrc || decodedSrc || lodSrc;
    const matteFill = String(matteColor || '').trim();
    const peekedMatte = matteFill && displaySrc
        ? peekMattedTransparentImageUrl(displaySrc, matteFill)
        : null;
    const [matted, setMatted] = useState<{ key: string; url: string | null } | null>(null);
    const matteKey = `${displaySrc}\n${matteFill}`;
    useEffect(() => {
        if (!matteFill || !displaySrc || peekedMatte !== undefined) return;
        let cancelled = false;
        void matteTransparentImageUrl(displaySrc, matteFill).then((url) => {
            if (!cancelled) setMatted({ key: matteKey, url });
        });
        return () => {
            cancelled = true;
        };
    }, [displaySrc, matteFill, matteKey, peekedMatte]);
    const mattedSrc =
        peekedMatte !== undefined
            ? peekedMatte
            : matted?.key === matteKey
              ? matted.url
              : null;
    const paintedSrc = mattedSrc || displaySrc;
    const reveal = useCanvasMediaReveal(paintedSrc, generating, nodeId, {
        loadingOverlayActive: loadingOverlayActive ?? generating,
        onNewImageReady: onRevealStart,
    });

    if (!baseTrimmed || contentStore.isContentRef(baseTrimmed)) {
        if (generating || loadingOverlayActive) {
            return (
                <div
                    className={`relative h-full w-full min-h-0 overflow-hidden rounded-2xl ${getViewportMediaShellClass(isDark)}`}
                    data-gen-empty-shell=""
                    aria-hidden
                />
            );
        }
        return renderEmptyState(nodeType, isDark, mediaType, emptyHint);
    }

    // 大 dataURL 解码中：先显示轻量占位，避免主线程解析 + 解码尖峰；解码失败则回退原图
    if (heavyDataUrl && !decodedSrc && !decodedFailed && !fallbackSrc) {
        const loadingShellClass = `relative h-full w-full min-h-0 overflow-hidden rounded-2xl flex items-center justify-center ${getViewportMediaShellClass(isDark)}`;
        return (
            <div className={loadingShellClass} aria-hidden>
                <div
                    className={
                        isDark
                            ? 'h-5 w-5 rounded-full border-2 border-zinc-600 border-t-zinc-300 animate-spin'
                            : 'h-5 w-5 rounded-full border-2 border-zinc-300 border-t-zinc-500 animate-spin'
                    }
                />
            </div>
        );
    }

    const mediaFillClass = nodeType === 'input-image' ? getNodeMediaFillClass(isDark) : '';
    const shellClass = `relative h-full w-full min-h-0 overflow-hidden rounded-2xl pointer-events-none ${mediaFillClass}`;
    /** 远景空态：同尺寸同圆角，但不铺节点底色 */
    const emptyShellNoFillClass = 'relative h-full w-full min-h-0 overflow-hidden rounded-2xl pointer-events-none';
    const pngFillAttr = nodeType === 'input-image' ? '' : undefined;
    const handoffKey = canvasThumbSnapshotKey(baseTrimmed, worldWidth ?? 260, worldHeight ?? 200, nodeType, isDark);
    const handoff = !generating && !loadingOverlayActive
        ? <CanvasThumbHandoff key={handoffKey} snapshotKey={handoffKey} /> : null;

    if (mediaType === 'audio') {
        return renderEmptyState(nodeType, isDark, mediaType, emptyHint);
    }

    /**
 * 轻壳只挂海报/缩略图，不挂 <video>。
 * 本地缓存本就拒绝 mp4；OSS 若误传入视频文件 URL，退回 Video 空态，避免 preload 触盘解码。
     */
    if (
        isCanvasLightShellVideoFileUrl(baseTrimmed) ||
        isCanvasVideoThumbUrl(baseTrimmed, nodeType, mediaType) ||
        (isVideoPosterShell && failedVideoPosterSrc && failedVideoPosterSrc === displaySrc)
    ) {
        return renderEmptyState(
            nodeType,
            isDark,
            mediaType === 'video' || nodeType === 'gen-video' || nodeType === 'video-input'
                ? 'video'
                : mediaType,
            emptyHint,
        );
    }

    /**
     * 同屏偏密：64px 微缩略图（双线性缩放，不切 pixelated）— 仍看得出内容，合成远轻于 128/256。
     * 远距 stub 概览：无微档时退回实色块。
     * 注意：微缩略图与常规轻壳共享同一 DOM 结构与 <CanvasLazyImage> 实例，
     * 防止缩放跨越 75%/80% 边界时同帧卸载重建全屏 <img>。
     */
    const isMicroThumbMode = useColorProxy && useMicroThumb && Boolean(paintedSrc);
    if (useColorProxy && !isMicroThumbMode) {
        // 无图源时只留虚线描边，不铺实色砖；有图但未开微档时仍沿用原色块
        return (
            <div
                className={`${paintedSrc ? shellClass : emptyShellNoFillClass} border ${
                    paintedSrc
                        ? getViewportMediaShellClass(isDark)
                        : isDark
                          ? 'border-dashed border-white/10'
                          : 'border-dashed border-black/15'
                }`}
                aria-hidden
                data-dense-media-color-proxy=""
                data-input-image-png-fill={pngFillAttr}
            />
        );
    }

    const mediaObjectClass = isMicroThumbMode
        ? 'object-cover'
        : mediaType === '3d'
            ? 'object-contain'
            : nodeType === 'input-image' || reveal.generatingShell || reveal.underlaySrc
            ? 'object-cover'
            : 'object-contain';

    return (
        <div
            className={shellClass}
            data-input-image-png-fill={pngFillAttr}
            data-dense-media-micro-thumb={isMicroThumbMode ? '' : undefined}
            data-canvas-media-clip={isMicroThumbMode ? undefined : ''}
            aria-hidden={isMicroThumbMode ? true : undefined}
        >
            <div className="canvas-media-reveal-clip absolute inset-0">
            {!isMicroThumbMode && reveal.underlaySrc ? (
                <img
                    src={reveal.underlaySrc}
                    alt=""
                    aria-hidden
                    draggable={false}
                    className={`canvas-media-reveal-underlay absolute inset-0 h-full w-full ${mediaObjectClass} pointer-events-none`}
                    style={{ filter: 'blur(14px)', transform: 'scale(1.1)' }}
                />
            ) : null}
            <div
                className={`canvas-media-reveal-content absolute inset-0 h-full w-full${
                    !isMicroThumbMode && reveal.generatingShell ? ' is-generating-shell' : ''
                }${!isMicroThumbMode && reveal.replacing ? ' is-replacing' : ''}${
                    !isMicroThumbMode && reveal.phase === 'revealing' ? ' is-revealing' : ''
                }`}
                style={isMicroThumbMode ? undefined : reveal.style}
            >
                <CanvasLazyImage
                    src={paintedSrc}
                    alt=""
                    {...getCanvasImageLoadingProps(preferEager)}
                    draggable={false}
                    className={`h-full w-full ${mediaObjectClass}`}
                    onLoad={
                        isMicroThumbMode
                            ? undefined
                            : (image) => {
                                  reveal.markReady(image.currentSrc || image.src || displaySrc);
                                  const sameDirect =
                                      image.src === paintedSrc ||
                                      image.currentSrc === paintedSrc ||
                                      image.src === new URL(paintedSrc, document.baseURI).href;
                                  if (sameDirect) onMediaLoad?.(image);
                              }
                    }
                    skipDualBuffer={isDecodedOssVariantReady(paintedSrc)}
                    onError={() => {
                        if (handleOssThumbLodMediaError(displaySrc, setFallbackSrc, baseTrimmed)) return;
                        if (isVideoPosterShell) {
                            setFailedVideoPosterSrc(displaySrc);
                        }
                        onMediaError?.(displaySrc);
                    }}
                    data-oss-thumb-base={stripOssImageProcessParams(baseTrimmed) || baseTrimmed}
                />
            </div>
            </div>
            {handoff}
        </div>
    );
}
