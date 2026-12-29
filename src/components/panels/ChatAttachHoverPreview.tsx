import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Play } from 'lucide-react';
import { recoverCompactUiThumbnailImage } from '../../utils/ossThumbLodUrl';
import { useThumbnailHoverPreview } from '../UI/useThumbnailHoverPreview';

const PREVIEW_MAX_PX = 120;

export type ChatAttachHoverPreviewData = {
    rect: DOMRect;
    previewSrc: string;
    fileName: string;
    isVideo?: boolean;
};

function computePreviewSize(naturalW: number, naturalH: number): { width: number; height: number } {
    if (!naturalW || !naturalH) {
        return { width: PREVIEW_MAX_PX, height: PREVIEW_MAX_PX };
    }
    const ratio = naturalW / naturalH;
    if (ratio >= 1) {
        return {
            width: PREVIEW_MAX_PX,
            height: Math.max(56, Math.round(PREVIEW_MAX_PX / ratio)),
        };
    }
    return {
        width: Math.max(56, Math.round(PREVIEW_MAX_PX * ratio)),
        height: PREVIEW_MAX_PX,
    };
}

export function ChatAttachHoverPreview({
    preview: target,
    isDark,
}: { preview: ChatAttachHoverPreviewData | null; isDark: boolean }) {
    const { preview, isOpen } = useThumbnailHoverPreview(target);
    const previewSrc = preview?.previewSrc || '';
    const isVideo = preview?.isVideo || false;
    const [dims, setDims] = useState<{ width: number; height: number } | null>(null);

    useEffect(() => {
        if (!previewSrc || isVideo) {
            setDims(isVideo ? { width: PREVIEW_MAX_PX, height: Math.round(PREVIEW_MAX_PX * 0.56) } : null);
            return;
        }
        let cancelled = false;
        const img = new Image();
        img.onload = () => {
            if (cancelled) return;
            setDims(computePreviewSize(img.naturalWidth, img.naturalHeight));
        };
        img.onerror = () => {
            if (!cancelled) setDims({ width: PREVIEW_MAX_PX, height: PREVIEW_MAX_PX });
        };
        img.src = previewSrc;
        return () => {
            cancelled = true;
        };
    }, [previewSrc, isVideo]);

    const previewSize = useMemo(() => {
        if (dims) return dims;
        if (isVideo) return { width: PREVIEW_MAX_PX, height: Math.round(PREVIEW_MAX_PX * 0.56) };
        return { width: PREVIEW_MAX_PX, height: PREVIEW_MAX_PX };
    }, [dims, isVideo]);

    if (!preview) return null;
    const { rect: anchorRect, fileName } = preview;
    const left = anchorRect.left + anchorRect.width / 2;
    const top = anchorRect.top - 8;

    return createPortal(
        <div
            className="thumbnail-hover-preview pointer-events-none fixed z-[200]"
            data-chat-attach-hover-preview
            data-state={isOpen ? 'open' : 'closed'}
            style={{
                left,
                top,
                transform: 'translate(-50%, -100%)',
            }}
        >
            <div
                className={`thumbnail-hover-preview-card overflow-hidden rounded-lg border ${
                    isDark ? 'border-zinc-600/80 bg-zinc-900' : 'border-zinc-300 bg-white'
                }`}
                style={{ transformOrigin: `50% calc(100% + ${8 + anchorRect.height / 2}px)` }}
            >
                <div
                    className="relative overflow-hidden"
                    style={{ width: previewSize.width, height: previewSize.height }}
                >
                    {isVideo ? (
                        <>
                            <video
                                src={previewSrc}
                                className="h-full w-full object-cover"
                                muted
                                playsInline
                                preload="metadata"
                            />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                                <Play size={20} className="text-white" fill="currentColor" />
                            </div>
                        </>
                    ) : (
                        <img
                            src={previewSrc}
                            alt=""
                            className="h-full w-full object-cover"
                            draggable={false}
                            onError={(event) => {
                                recoverCompactUiThumbnailImage(event.currentTarget);
                            }}
                        />
                    )}
                </div>
                <div
                    className={`truncate px-2 py-1 text-[10px] leading-tight ${
                        isDark ? 'bg-zinc-800/95 text-zinc-300' : 'bg-zinc-50 text-zinc-600'
                    }`}
                    style={{ maxWidth: previewSize.width }}
                    title={fileName}
                >
                    {fileName}
                </div>
            </div>
        </div>,
        document.body,
    );
}
