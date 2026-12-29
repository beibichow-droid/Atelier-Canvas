import React, { useState, useEffect, useCallback, useRef, useLayoutEffect } from 'react';
import { Play, ChevronLeft, ChevronRight } from 'lucide-react';
import { ShotBreakdownInputChip } from './ChatInputAttachThumb';
import { isShotBreakdownChatChip } from '../../utils/shotBreakdownChat';
import { acceptChatListDisplayUrl, isChatMediaIoActive, isDerivedHistoryOssUrlForChatAsset, pickTrustedChatDisplayUrl, pickTrustedChatPublicUrl, recoverChatLocalThumbAfterError, resolveChatMediaListDisplayUrl } from '../../utils/chatLocalMedia';
import { isOssPublicHttpUrl } from '../../utils/globalOssMaterial';
import { resolveCompactUiThumbnailUrl, recoverCompactUiThumbnailImage } from '../../utils/ossThumbLodUrl';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useHorizontalWheelScroll } from '../../hooks/useHorizontalWheelScroll';

export interface ChatFile {
    _chipKind?: string;
    _canvasNodeId?: string;
    name: string;
    type: string;
    content?: string;
    url?: string;
    _assetId?: string;
    isImage?: boolean;
    isVideo?: boolean;
    isAudio?: boolean;
    fileExt?: string;
    preview?: string;
    _ossRemoteUrl?: string;
}

const CHAT_USER_MEDIA_THUMB_PX = 48;
const CHAT_USER_MEDIA_GAP_PX = 6;
const CHAT_USER_MEDIA_VISIBLE_COUNT = 5;
const CHAT_USER_MEDIA_VIEWPORT_PX =
    CHAT_USER_MEDIA_VISIBLE_COUNT * CHAT_USER_MEDIA_THUMB_PX +
    (CHAT_USER_MEDIA_VISIBLE_COUNT - 1) * CHAT_USER_MEDIA_GAP_PX;
const CHAT_USER_MEDIA_SCROLL_STEP_PX = CHAT_USER_MEDIA_THUMB_PX + CHAT_USER_MEDIA_GAP_PX;
export function ChatUserMediaItem({
    file,
    index,
    isDark,
    onOpenLightbox,
}: {
    file: ChatFile;
    index: number;
    isDark: boolean;
    onOpenLightbox?: (file: ChatFile, displaySrc: string) => void;
}) {
    useUiLanguage();
    const fileName = file.name || 'unnamed';
    if (isShotBreakdownChatChip(file)) {
        return (
            <div className="sketch-chat-user-media-item group/file flex shrink-0 items-center overflow-visible">
                <ShotBreakdownInputChip isDark={isDark} />
            </div>
        );
    }
    const fileExt = file.fileExt || (file.name ? file.name.split('.').pop()?.toLowerCase() : '') || '文件';
    const isImage = file.isImage || file.type?.startsWith('image/');
    const isVideo = file.isVideo || file.type?.startsWith('video/');
    // 有 _assetId：优先本地稳态 preview；仅信任真实图床公网链，拒绝 Generation History 推演假链
    const directSrc = (() => {
        const display = pickTrustedChatDisplayUrl(file);
        if (display) return display;
        const trusted = pickTrustedChatPublicUrl(file);
        if (trusted) return trusted;
        if (file._assetId) {
            // 全局 OSS 模式：附件落盘时已同步上传，preview 就是 OSS 公网 URL
            const preview = String(file.preview || '').trim();
            if (preview && isOssPublicHttpUrl(preview)) return preview;
            return '';
        }
        const raw = file.url || file.content || '';
        if (isDerivedHistoryOssUrlForChatAsset(raw, file._assetId)) return '';
        return acceptChatListDisplayUrl(raw) || '';
    })();
    const [assetSrc, setAssetSrc] = useState('');
    const [failedSrc, setFailedSrc] = useState('');
    const visibleDirect = directSrc && directSrc !== failedSrc ? directSrc : '';
    const visibleAsset = assetSrc && assetSrc !== failedSrc ? assetSrc : '';
    const src = visibleAsset || visibleDirect;
    const compactImageSrc = resolveCompactUiThumbnailUrl(src);

    useEffect(() => {
        let cancelled = false;
        setAssetSrc('');
        setFailedSrc('');
        const assetId = file._assetId;
        if (directSrc || !assetId) return;
        if (!isChatMediaIoActive()) return;
        const isVideo = Boolean(file.isVideo || file.type?.startsWith('video/'));
        let attempt = 0;
        let retryTimer: number | undefined;
        const tryResolve = () => {
            void resolveChatMediaListDisplayUrl(assetId, {
                allowVideoPlayableFallback: isVideo,
            }).then((url) => {
                if (cancelled) return;
                if (url) {
                    setAssetSrc(url);
                } else if (attempt === 0) {
                    // 本地缓存可能尚未恢复（ensureRestored 竞态），延迟重试一次
                    attempt += 1;
                    retryTimer = window.setTimeout(tryResolve, 400);
                }
            });
        };
        tryResolve();
        return () => {
            cancelled = true;
            // 附件删除或切换后，不再执行为旧媒体安排的缓存读取。
            window.clearTimeout(retryTimer);
        };
    }, [directSrc, file._assetId, file.isVideo, file.type]);

    const openLightbox = useCallback(() => {
        if (!src || !onOpenLightbox) return;
        onOpenLightbox(file, src);
    }, [file, onOpenLightbox, src]);

    /** 稳态 poster（preview WebP）用 img；仅无封面时才挂 video metadata */
    const videoUsesPosterImage =
        Boolean(isVideo && src) &&
        !/\.(mp4|webm|mov|m4v)(\?|$)/i.test(src) &&
        (/\/thumbnails\//i.test(src) ||
            /preview_/i.test(src) ||
            /\.(webp|jpe?g|png|gif)(\?|$)/i.test(src) ||
            src.startsWith('data:image'));

    return (
        <div className="sketch-chat-user-media-item group/file">
            {isImage && src ? (
                <img
                    src={compactImageSrc}
                    alt={fileName}
                    role={onOpenLightbox ? 'button' : undefined}
                    tabIndex={onOpenLightbox ? 0 : undefined}
                    aria-label={onOpenLightbox ? tUi("查看图片 {0}", fileName) : undefined}
                    className="sketch-chat-user-media-thumb"
                    loading="lazy"
                    decoding="async"
                    onKeyDown={(event) => {
                        if (!onOpenLightbox || !['Enter', ' '].includes(event.key)) return;
                        event.preventDefault();
                        event.stopPropagation();
                        openLightbox();
                    }}
                    onError={(event) => {
                        if (recoverCompactUiThumbnailImage(event.currentTarget)) return;
                        const failed = event.currentTarget.currentSrc || event.currentTarget.src;
                        const assetId = file._assetId;
                        setFailedSrc(failed);
                        if (!assetId) return;
                        void recoverChatLocalThumbAfterError(assetId, failed).then((url) => {
                            if (url) setAssetSrc(url);
                        });
                    }}
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        openLightbox();
                    }}
                    onDoubleClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        openLightbox();
                    }}
                />
            ) : isVideo && src ? (
                <button
                    type="button"
                    className="sketch-chat-user-media-thumb sketch-chat-user-media-thumb--video"
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        openLightbox();
                    }}
                    onDoubleClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        openLightbox();
                    }}
                >
                    {videoUsesPosterImage ? (
                        <img
                            src={compactImageSrc}
                            alt={fileName}
                            className="h-full w-full object-cover"
                            loading="lazy"
                            decoding="async"
                            onError={(event) => {
                                if (recoverCompactUiThumbnailImage(event.currentTarget)) return;
                                const failed = event.currentTarget.currentSrc || event.currentTarget.src;
                                const assetId = file._assetId;
                                setFailedSrc(failed);
                                if (!assetId) return;
                                void recoverChatLocalThumbAfterError(assetId, failed, {
                                    allowVideoOriginal: true,
                                }).then((url) => {
                                    if (url) setAssetSrc(url);
                                });
                            }}
                        />
                    ) : (
                        <video src={src} className="h-full w-full object-cover" muted playsInline preload="metadata" />
                    )}
                    <span className="sketch-chat-user-media-play" aria-hidden>
                        <Play size={10} fill="currentColor" />
                    </span>
                </button>
            ) : (
                <div
                    className={`sketch-chat-user-media-thumb sketch-chat-user-media-thumb--file flex items-center justify-center text-[9px] ${
                        isDark ? 'bg-zinc-700 text-zinc-200' : 'bg-zinc-200 text-zinc-700'
                    }`}
                    title={fileName}
                >
                    {fileExt}
                </div>
            )}
            <div className="absolute top-0.5 left-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-[8px] font-bold text-white shadow">
                {index + 1}
            </div>
        </div>
    );
}

export function ChatUserMediaStrip({
    files,
    isDark,
    onOpenLightbox,
}: {
    files: ChatFile[];
    isDark: boolean;
    onOpenLightbox?: (file: ChatFile, displaySrc: string) => void;
}) {
    useUiLanguage();
    const scrollRef = useRef<HTMLDivElement>(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);

    const syncScrollButtons = useCallback(() => {
        const el = scrollRef.current;
        if (!el) {
            setCanScrollLeft(false);
            setCanScrollRight(false);
            return;
        }
        setCanScrollLeft(el.scrollLeft > 2);
        setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
    }, []);

    const mediaFiles = files.filter((file) => !isShotBreakdownChatChip(file));
    useHorizontalWheelScroll(scrollRef, mediaFiles.length > 0);

    useLayoutEffect(() => {
        syncScrollButtons();
    }, [mediaFiles, syncScrollButtons]);

    const scrollMedia = useCallback(
        (direction: -1 | 1) => {
            const el = scrollRef.current;
            if (!el) return;
            el.scrollBy({ left: direction * CHAT_USER_MEDIA_SCROLL_STEP_PX, behavior: 'smooth' });
        },
        [],
    );

    if (!mediaFiles.length) return null;

    const showNav = mediaFiles.length > CHAT_USER_MEDIA_VISIBLE_COUNT;
    const viewportWidth = Math.min(
        CHAT_USER_MEDIA_VIEWPORT_PX,
        mediaFiles.length * CHAT_USER_MEDIA_THUMB_PX + Math.max(0, mediaFiles.length - 1) * CHAT_USER_MEDIA_GAP_PX,
    );

    return (
        <div
            className="sketch-chat-user-media-carousel"
            style={{ width: viewportWidth, maxWidth: '100%' }}
        >
            {showNav && canScrollLeft ? (
                <button
                    type="button"
                    className={`sketch-chat-user-media-nav sketch-chat-user-media-nav--prev ${
                        isDark ? 'sketch-chat-user-media-nav-dark' : ''
                    }`}
                    onClick={() => scrollMedia(-1)}
                    title={tUi("向左查看")}
                    aria-label={tUi("向左查看素材")}
                >
                    <ChevronLeft size={14} />
                </button>
            ) : null}
            <div
                ref={scrollRef}
                className="sketch-chat-user-media-viewport rh-scroll-minimal"
                onScroll={syncScrollButtons}
            >
                <div className="sketch-chat-user-media-track">
                    {mediaFiles.map((file, idx) => (
                        <ChatUserMediaItem
                            key={`${file.name || 'unnamed'}-${file._assetId || file.url || idx}`}
                            file={file}
                            index={idx}
                            isDark={isDark}
                            onOpenLightbox={onOpenLightbox}
                        />
                    ))}
                </div>
            </div>
            {showNav && canScrollRight ? (
                <button
                    type="button"
                    className={`sketch-chat-user-media-nav sketch-chat-user-media-nav--next ${
                        isDark ? 'sketch-chat-user-media-nav-dark' : ''
                    }`}
                    onClick={() => scrollMedia(1)}
                    title={tUi("向右查看")}
                    aria-label={tUi("向右查看素材")}
                >
                    <ChevronRight size={14} />
                </button>
            ) : null}
        </div>
    );
}
