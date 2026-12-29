import React, { useState, useEffect } from 'react';
import { X, LayoutGrid, Loader2, Play, FileText, Paperclip } from 'lucide-react';
import { isShotBreakdownChatChip } from '../../utils/shotBreakdownChat';
import { acceptChatListDisplayUrl, isInlineChatDataUrl, isChatMediaIoActive, recoverChatLocalThumbAfterError, resolveChatMediaListDisplayUrl } from '../../utils/chatLocalMedia';
import { resolveCompactUiThumbnailUrl, recoverCompactUiThumbnailImage } from '../../utils/ossThumbLodUrl';
import { subscribeIsChatOpen } from '../../utils/chatPanelOpenStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type ChatInputFile = File & {
    displayName?: string;
    content?: string;
    url?: string;
    _assetId?: string;
    isImage?: boolean;
    isVideo?: boolean;
    isText?: boolean;
    preview?: string;
    fileExt?: string;
    _ephemeralPreview?: boolean;
    _pendingToken?: string;
    _pendingEncode?: boolean;
    _chipKind?: string;
};

export function ShotBreakdownInputChip({
    isDark,
    onRemove,
}: {
    isDark: boolean;
    onRemove?: () => void;
}) {
    useUiLanguage();
    return (
        <div
            className={`relative inline-flex shrink-0 items-center gap-1.5 overflow-visible rounded-md border px-2 py-1 ${
                isDark
                    ? 'border-white/20 bg-[#2c2c2c] text-sky-300'
                    : 'border-zinc-300 bg-zinc-100 text-sky-700'
            }`}
            title={tUi("逐帧拉片元数据")}
        >
            {onRemove ? (
                <button
                    type="button"
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onRemove();
                    }}
                    className={`absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full opacity-70 hover:opacity-100 ${
                        isDark ? 'bg-zinc-700 text-zinc-300 hover:text-red-400' : 'bg-white text-zinc-500 hover:text-red-500'
                    }`}
                    title={tUi("移除附件")}
                    aria-label={tUi("移除附件")}
                >
                    <X size={8} strokeWidth={2.5} />
                </button>
            ) : null}
            <LayoutGrid size={12} className={isDark ? 'text-zinc-200' : 'text-zinc-600'} aria-hidden />
            <span className="whitespace-nowrap text-[11px] font-medium leading-none">{tUi("逐帧拉片")}</span>
        </div>
    );
}

function ChatMediaAttachThumb({
    file,
    isDark,
    onRemove,
    onHover,
    onLeave,
    onSelect,
}: {
    file: ChatInputFile;
    isDark: boolean;
    onRemove: () => void;
    onHover: (rect: DOMRect, previewSrc: string, fileName: string, isVideo: boolean) => void;
    onLeave: () => void;
    onSelect?: () => void;
}) {
    useUiLanguage();
    const isImage = file.isImage || file.type?.startsWith('image/');
    const isVideo = file.isVideo || file.type?.startsWith('video/');
    const isText = file.isText || file.type?.startsWith('text/');
    const fileName = file.displayName || file.name || 'unnamed';
    // 点 X 卸载缩略图时 mouseLeave 经常不触发，悬停大图又是 portal，必须在移除前主动关掉。
    const dismissHover = () => {
        onLeave();
    };
    const handleRemovePointerDown = (e: React.PointerEvent) => {
        e.stopPropagation();
        dismissHover();
    };
    const handleRemoveClick = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        dismissHover();
        onRemove();
    };
    // Composer 乐观预览：允许短暂 blob:（仅输入区，落盘后换成稳态路径）
    const ephemeralPreview =
        file._ephemeralPreview && file.preview?.startsWith('blob:') ? file.preview : '';
    const seededPreview =
        ephemeralPreview ||
        acceptChatListDisplayUrl(
            (file.preview && !isInlineChatDataUrl(file.preview) ? file.preview : '') ||
                (file.url && !isInlineChatDataUrl(file.url) ? file.url : ''),
        ) ||
        '';
    const [resolvedPreview, setResolvedPreview] = useState(seededPreview);
    const [failedPreview, setFailedPreview] = useState('');
    const previewSrc = [resolvedPreview, seededPreview].find((url) => url && url !== failedPreview) || '';
    const compactPreviewSrc = resolveCompactUiThumbnailUrl(previewSrc);
    const isPendingEncode = Boolean(file._pendingEncode) && !previewSrc && (isImage || isVideo);

    useEffect(() => {
        setFailedPreview('');
        setResolvedPreview(seededPreview);
        if (seededPreview || !file._assetId) return;
        let cancelled = false;
        const assetId = file._assetId;
        const allowVideo = Boolean(file.isVideo || file.type?.startsWith('video/'));

        const tryResolve = () => {
            if (cancelled || !isChatMediaIoActive()) return;
            void resolveChatMediaListDisplayUrl(assetId, {
                allowVideoPlayableFallback: allowVideo,
            }).then((url) => {
                if (!cancelled && url) setResolvedPreview(url);
            });
        };

        tryResolve();
        // 右键「发送到对话」可能先写入 _assetId、后开侧栏：侧栏打开后再补 resolve
        const unsub = subscribeIsChatOpen(() => {
            tryResolve();
        });
        return () => {
            cancelled = true;
            unsub();
        };
    }, [seededPreview, file._assetId, file.isVideo, file.type]);

    const hasPreview = Boolean(previewSrc) && (isImage || isVideo);

    // 大图 Ctrl+V / 拖入：转码前先灰色转圈占位，落盘后换成缩略图
    if (isPendingEncode) {
        return (
            <div className="sketch-chat-attach-thumb-wrap group">
                <button
                    type="button"
                    onPointerDown={handleRemovePointerDown}
                    onClick={handleRemoveClick}
                    className={`sketch-chat-attach-thumb-remove ${isDark ? 'sketch-chat-attach-thumb-remove-dark' : ''}`}
                    title={tUi("移除附件")}
                    aria-label={tUi("移除附件")}
                >
                    <X size={12} strokeWidth={2} />
                </button>
                <div
                    className={`sketch-chat-attach-thumb sketch-chat-attach-thumb--pending ${
                        isDark ? 'sketch-chat-attach-thumb--pending-dark' : ''
                    }`}
                    aria-busy="true"
                    aria-label={tUi("图片处理中")}
                >
                    <svg className={`sketch-chat-attach-ring${typeof (file as { _uploadProgress?: number })._uploadProgress === 'number' ? '' : ' is-indeterminate'}`} viewBox="0 0 36 36" aria-hidden><circle className="sketch-chat-attach-ring-track" cx="18" cy="18" r="15" fill="none" strokeWidth="3" /><circle className="sketch-chat-attach-ring-bar" cx="18" cy="18" r="15" fill="none" strokeWidth="3" strokeLinecap="round" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - Math.min(100, Math.max(0, (file as { _uploadProgress?: number })._uploadProgress ?? 28))} /></svg>
                </div>
            </div>
        );
    }

    if (hasPreview) {
        return (
            <div
                className={`sketch-chat-attach-thumb-wrap group${onSelect ? ' cursor-pointer' : ''}`}
                onClick={onSelect ? (event) => {
                    if ((event.target as HTMLElement).closest('button')) return;
                    onSelect();
                } : undefined}
                onMouseEnter={(e) => {
                    if (!previewSrc) return;
                    onHover(e.currentTarget.getBoundingClientRect(), compactPreviewSrc, fileName, Boolean(isVideo));
                }}
                onMouseLeave={onLeave}
            >
                <button
                    type="button"
                    onPointerDown={handleRemovePointerDown}
                    onClick={handleRemoveClick}
                    className={`sketch-chat-attach-thumb-remove ${isDark ? 'sketch-chat-attach-thumb-remove-dark' : ''}`}
                    title={tUi("移除附件")}
                    aria-label={tUi("移除附件")}
                >
                    <X size={12} strokeWidth={2} />
                </button>
                <div className="sketch-chat-attach-thumb">
                    {isImage ||
                    (isVideo &&
                        previewSrc &&
                        !/\.(mp4|webm|mov|m4v)(\?|$)/i.test(previewSrc) &&
                        (/\/thumbnails\//i.test(previewSrc) ||
                            /preview_/i.test(previewSrc) ||
                            /\.(webp|jpe?g|png|gif)(\?|$)/i.test(previewSrc) ||
                            previewSrc.startsWith('data:image'))) ? (
                        <img
                            src={compactPreviewSrc}
                            alt=""
                            loading={file._ephemeralPreview || file._pendingToken ? 'eager' : 'lazy'}
                            decoding="async"
                            draggable={false}
                            onError={(event) => {
                                if (recoverCompactUiThumbnailImage(event.currentTarget)) return;
                                const failed = event.currentTarget.currentSrc || event.currentTarget.src;
                                setFailedPreview(failed);
                                const assetId = file._assetId;
                                if (!assetId) return;
                                void recoverChatLocalThumbAfterError(assetId, failed, {
                                    allowVideoOriginal: Boolean(isVideo),
                                }).then((url) => {
                                    if (url) setResolvedPreview(url);
                                });
                            }}
                        />
                    ) : isVideo ? (
                        <>
                            <video src={previewSrc} muted preload="metadata" />
                            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
                                <Play size={14} className="text-white" />
                            </div>
                        </>
                    ) : null}
                </div>
            </div>
        );
    }

    return (
        <div
            className={`relative flex items-center gap-1 rounded border px-1.5 py-1 text-[10px] ${
                isDark ? 'border-zinc-700 bg-zinc-800' : 'border-zinc-300 bg-zinc-200'
            }`}
            title={isText ? `${fileName}\n${(file.content || '').substring(0, 100)}...` : fileName}
        >
            {isText ? (
                <>
                    <FileText size={11} className={isDark ? 'text-blue-400' : 'text-blue-600'} />
                    <span
                        className={`max-w-[72px] truncate font-medium ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}
                    >
                        {fileName}
                    </span>
                </>
            ) : (
                <>
                    <Paperclip size={10} className={isDark ? 'text-zinc-300' : 'text-zinc-700'} />
                    <span className={`max-w-[72px] truncate ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                        {fileName}
                    </span>
                </>
            )}
            <button
                type="button"
                onPointerDown={handleRemovePointerDown}
                onClick={handleRemoveClick}
                className={`ml-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full opacity-60 transition-opacity hover:opacity-100 ${
                    isDark ? 'text-zinc-400 hover:text-red-400' : 'text-zinc-500 hover:text-red-500'
                }`}
                title={tUi("移除附件")}
                aria-label={tUi("移除附件")}
            >
                <X size={8} strokeWidth={2.5} />
            </button>
        </div>
    );
}

/** 类型分流不持有媒体 Hook，切换标记与媒体附件时保持 Hook 顺序并释放旧订阅。 */
export function ChatInputAttachThumb(props: Parameters<typeof ChatMediaAttachThumb>[0]) {
    useUiLanguage();
    if (isShotBreakdownChatChip(props.file)) {
        return <ShotBreakdownInputChip isDark={props.isDark} onRemove={props.onRemove} />;
    }
    return <ChatMediaAttachThumb {...props} />;
}