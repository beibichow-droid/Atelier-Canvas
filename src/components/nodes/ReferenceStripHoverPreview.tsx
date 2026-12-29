/**
 * 参考条缩略图悬停预览：高 100px、宽随图。
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { Music, Play } from 'lucide-react';
import {
    recoverCompactUiThumbnailImage,
    resolveCompactUiThumbnailUrl,
} from '../../utils/ossThumbLodUrl';
import type { ReferenceStripMediaType } from '../../utils/connectedReferenceStripUtils';
import { useThumbnailHoverPreview } from '../UI/useThumbnailHoverPreview';

export type ReferenceStripHoverPreviewData = {
    rect: DOMRect;
    src: string;
    mediaType: ReferenceStripMediaType;
    title?: string;
};

export function referenceStripHoverPreviewLabel(
    mediaType: ReferenceStripMediaType,
    title?: string,
): string {
    const name = String(title || '').trim();
    if (name) return `@${name}`;
    if (mediaType === 'video') return '@视频';
    if (mediaType === 'audio') return '@音频';
    return '@图片';
}

/** 优先用槽内已渲染的 <img> 源，保证预览与条上是同一张缩略图。 */
export function pickReferenceStripHoverPreviewSrc(host: HTMLElement, fallback: string): string {
    const img = host.querySelector('img');
    const fromDom = String(img?.currentSrc || img?.src || '').trim();
    const raw =
        fromDom && fromDom !== window.location.href ? fromDom : String(fallback || '').trim();
    return resolveCompactUiThumbnailUrl(raw);
}

export function ReferenceStripHoverPreview({
    preview: target,
}: { preview: ReferenceStripHoverPreviewData | null }) {
    const { preview, isOpen } = useThumbnailHoverPreview(target);
    if (!preview || typeof document === 'undefined') return null;
    const { rect: anchorRect, src: previewSrc, mediaType, title } = preview;
    const isVideo = mediaType === 'video';
    const isAudio = mediaType === 'audio';
    const thumbSrc = resolveCompactUiThumbnailUrl(previewSrc);
    const label = referenceStripHoverPreviewLabel(mediaType, title);

    return createPortal(
        <div
            className="thumbnail-hover-preview pointer-events-none fixed z-[10420]"
            data-reference-strip-hover-preview
            data-state={isOpen ? 'open' : 'closed'}
            role="tooltip"
            aria-label={label}
            style={{
                left: anchorRect.left + anchorRect.width / 2,
                top: anchorRect.top - 8,
                transform: 'translate(-50%, -100%)',
            }}
        >
            <div
                className="thumbnail-hover-preview-card relative h-[100px] overflow-hidden rounded-[12px] bg-black"
                style={{ transformOrigin: `50% calc(100% + ${8 + anchorRect.height / 2}px)` }}
            >
                {isAudio ? (
                    <div className="flex h-[100px] w-[100px] items-center justify-center bg-[#1a1a1a]">
                        <Music size={28} className="text-zinc-300" />
                    </div>
                ) : (
                    <img
                        src={thumbSrc}
                        alt=""
                        className="block h-[100px] w-auto object-cover"
                        draggable={false}
                        onError={(event) => {
                            recoverCompactUiThumbnailImage(event.currentTarget);
                        }}
                    />
                )}
                {isVideo ? (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                        <Play size={18} className="text-white" fill="currentColor" />
                    </div>
                ) : null}
            </div>
        </div>,
        document.body,
    );
}
