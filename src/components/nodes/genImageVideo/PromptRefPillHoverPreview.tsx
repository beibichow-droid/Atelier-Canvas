import React, { useEffect, useMemo, useState } from 'react';
import { Music, Video } from 'lucide-react';
import type { ReferenceStripMediaType } from '../../../utils/connectedReferenceStripUtils';
import { isReferenceStripPosterImage } from '../../../utils/connectedReferenceStripUtils';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


const PREVIEW_MAX_PX = 72;

export type PromptRefPillHoverPreviewProps = {
    anchorRect: DOMRect;
    thumbSrc?: string;
    mediaType: ReferenceStripMediaType;
    isDark: boolean;
};

function computePreviewSize(naturalW: number, naturalH: number): { width: number; height: number } {
    if (!naturalW || !naturalH) {
        return { width: PREVIEW_MAX_PX, height: PREVIEW_MAX_PX };
    }
    const ratio = naturalW / naturalH;
    if (ratio >= 1) {
        return {
            width: PREVIEW_MAX_PX,
            height: Math.max(40, Math.round(PREVIEW_MAX_PX / ratio)),
        };
    }
    return {
        width: Math.max(40, Math.round(PREVIEW_MAX_PX * ratio)),
        height: PREVIEW_MAX_PX,
    };
}

export function PromptRefPillHoverPreview({
    anchorRect,
    thumbSrc,
    mediaType,
    isDark,
}: PromptRefPillHoverPreviewProps) {
    useUiLanguage();
    const safeThumbSrc =
        thumbSrc && isReferenceStripPosterImage(thumbSrc, mediaType) ? thumbSrc : undefined;
    const [dims, setDims] = useState<{ width: number; height: number } | null>(null);

    useEffect(() => {
        if (!safeThumbSrc || mediaType === 'audio') {
            setDims(null);
            return;
        }
        let cancelled = false;
        const img = new Image();
        img.onload = () => {
            if (cancelled) return;
            setDims(computePreviewSize(img.naturalWidth, img.naturalHeight));
        };
        img.onerror = () => {
            if (!cancelled) setDims({ width: PREVIEW_MAX_PX, height: Math.round(PREVIEW_MAX_PX * 0.56) });
        };
        img.src = safeThumbSrc;
        return () => {
            cancelled = true;
        };
    }, [safeThumbSrc, mediaType]);

    const previewSize = useMemo(() => {
        if (dims) return dims;
        if (mediaType === 'video') return { width: PREVIEW_MAX_PX, height: Math.round(PREVIEW_MAX_PX * 0.56) };
        if (mediaType === 'audio') return { width: 48, height: 48 };
        return { width: PREVIEW_MAX_PX, height: PREVIEW_MAX_PX };
    }, [dims, mediaType]);

    const left = anchorRect.left + anchorRect.width / 2;
    const top = anchorRect.top - 6;

    return (
        <div
            className="pointer-events-none fixed z-[200]"
            data-ref-pill-hover-preview
            style={{
                left,
                top,
                transform: 'translate(-50%, -100%)',
            }}
        >
            <div
                className={`overflow-hidden rounded-md border shadow-lg ${
                    isDark ? 'border-zinc-600/80 bg-[#1f1f1f]' : 'border-zinc-300 bg-white'
                }`}
                style={{ width: previewSize.width, height: previewSize.height }}
            >
                {safeThumbSrc && mediaType !== 'audio' ? (
                    <img
                        src={safeThumbSrc}
                        alt=""
                        className="h-full w-full object-cover"
                        draggable={false}
                    />
                ) : mediaType === 'video' ? (
                    <div
                        className={`flex h-full w-full items-center justify-center ${
                            isDark ? 'bg-[#1f1f1f] text-zinc-300' : 'bg-zinc-100 text-zinc-600'
                        }`}
                    >
                        <Video size={22} strokeWidth={1.5} />
                    </div>
                ) : mediaType === 'audio' ? (
                    <div
                        className={`flex h-full w-full items-center justify-center ${
                            isDark ? 'bg-[#1f1f1f] text-zinc-300' : 'bg-zinc-100 text-zinc-600'
                        }`}
                    >
                        <Music size={20} strokeWidth={1.5} />
                    </div>
                ) : (
                    <div
                        className={`flex h-full w-full items-center justify-center text-[11px] ${
                            isDark ? 'bg-zinc-800 text-zinc-400' : 'bg-zinc-100 text-zinc-500'
                        }`}
                    >
                        {tUi("参考图")}</div>
                )}
            </div>
        </div>
    );
}
