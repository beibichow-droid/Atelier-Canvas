import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Image as ImageIcon, Music, Video } from 'lucide-react';
import { isReferenceStripPosterImage } from '../../../utils/connectedReferenceStripUtils';
import {
    OSS_THUMB_LOD_FULL_EDGE,
    recoverCompactUiThumbnailImage,
    resolveCompactUiThumbnailUrl,
} from '../../../utils/ossThumbLodUrl';
import {
    formatPromptReferencePillDisplayLabel,
    type PromptReferenceDisplayItem,
} from '../../../utils/referenceStripAtTag';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { useThumbnailHoverPreview } from '../../UI/useThumbnailHoverPreview';


type HoverPreview = {
    item: PromptReferenceDisplayItem;
    rect: DOMRect;
};

/**
 * 悬停提示词里的 @ 芯片时，在芯片上方弹出参考图（高 100px）。
 */
export function PromptReferenceHoverPreview({
    editorRef,
    references,
    suspended,
}: {
    editorRef: { current: HTMLDivElement | null };
    references: PromptReferenceDisplayItem[];
    suspended?: boolean;
}) {
    useUiLanguage();
    const [target, setPreview] = useState<HoverPreview | null>(null);
    const { preview, isOpen } = useThumbnailHoverPreview(suspended ? null : target);

    useEffect(() => {
        const editor = editorRef.current;
        if (!editor || suspended || editor.closest('.studio-generation')) {
            setPreview(null);
            return;
        }
        let hovered: Element | null = null;
        const hide = () => {
            hovered = null;
            setPreview(null);
        };
        const show = (event: PointerEvent) => {
            const pill = event.target instanceof Element ? event.target.closest('[data-prompt-ref]') : null;
            if (!pill || !editor.contains(pill)) return;
            if (pill === hovered) return;
            const item = references.find(
                (ref) => ref.position1Based === Number(pill.getAttribute('data-ref-position')),
            );
            if (!item) return;
            hovered = pill;
            const rect = pill.getBoundingClientRect();
            setPreview({
                item,
                rect,
            });
        };
        const leave = (event: PointerEvent) => {
            if (!(event.relatedTarget instanceof Node) || !hovered?.contains(event.relatedTarget)) hide();
        };
        editor.addEventListener('pointerover', show);
        editor.addEventListener('pointerout', leave);
        editor.addEventListener('pointerdown', hide);
        editor.addEventListener('scroll', hide);
        editor.addEventListener('keydown', hide);
        window.addEventListener('scroll', hide, true);
        window.addEventListener('resize', hide);
        window.addEventListener('blur', hide);
        return () => {
            editor.removeEventListener('pointerover', show);
            editor.removeEventListener('pointerout', leave);
            editor.removeEventListener('pointerdown', hide);
            editor.removeEventListener('scroll', hide);
            editor.removeEventListener('keydown', hide);
            window.removeEventListener('scroll', hide, true);
            window.removeEventListener('resize', hide);
            window.removeEventListener('blur', hide);
        };
    }, [editorRef, references, suspended]);

    if (!preview) return null;
    const { item, rect } = preview;
    const name = formatPromptReferencePillDisplayLabel(
        item.mediaType || 'image',
        item.position1Based,
        item.displayLabel || item.nodeName,
        references,
    );
    const label = `@${name}`;
    const thumb =
        item.thumbSrc && isReferenceStripPosterImage(item.thumbSrc, item.mediaType)
            ? resolveCompactUiThumbnailUrl(item.thumbSrc, OSS_THUMB_LOD_FULL_EDGE)
            : '';
    const Icon = item.mediaType === 'video' ? Video : item.mediaType === 'audio' ? Music : ImageIcon;

    return createPortal(
        <div
            role="tooltip"
            aria-label={tUi("参考素材：{0}", label)}
            className="thumbnail-hover-preview pointer-events-none fixed z-[10420]"
            data-prompt-reference-hover-preview
            data-state={isOpen ? 'open' : 'closed'}
            style={{ left: rect.left + rect.width / 2, top: rect.top - 8, transform: 'translate(-50%, -100%)' }}
        >
            <div className="thumbnail-hover-preview-card relative h-[100px] overflow-hidden rounded-[12px] bg-black"
                style={{ transformOrigin: `50% calc(100% + ${8 + rect.height / 2}px)` }}>
                {thumb ? (
                    <img
                        src={thumb}
                        alt=""
                        draggable={false}
                        className="block h-[100px] w-auto object-cover"
                        onError={(event) => {
                            const img = event.currentTarget;
                            if (recoverCompactUiThumbnailImage(img)) {
                                img.onerror = () => {
                                    img.hidden = true;
                                };
                                return;
                            }
                            img.hidden = true;
                        }}
                    />
                ) : (
                    <div className="flex h-[100px] w-[100px] items-center justify-center text-white/45">
                        <Icon size={28} aria-hidden />
                    </div>
                )}
            </div>
        </div>,
        document.body,
    );
}
