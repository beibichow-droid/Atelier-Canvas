import { useEffect, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Image as ImageIcon, Music, Video } from 'lucide-react';
import { formatPromptReferencePillDisplayLabel, type PromptReferenceDisplayItem } from '../../utils/referenceStripAtTag';
import { isReferenceStripPosterImage } from '../../utils/connectedReferenceStripUtils';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useThumbnailHoverPreview } from '../../components/UI/useThumbnailHoverPreview';


/** Keep hover updates outside the contentEditable's render cycle. */
export function StudioPromptReferencePreview({ editorRef, references }: {
    editorRef: RefObject<HTMLDivElement>;
    references: PromptReferenceDisplayItem[];
}) {
    useUiLanguage();
    const [target, setPreview] = useState<{ item: PromptReferenceDisplayItem; rect: DOMRect } | null>(null);
    const { preview, isOpen } = useThumbnailHoverPreview(target);
    useEffect(() => {
        const editor = editorRef.current;
        if (!editor) return;
        let hovered: Element | null = null;
        const hide = () => { hovered = null; setPreview(null); };
        const show = (event: PointerEvent) => {
            const pill = event.target instanceof Element ? event.target.closest('[data-prompt-ref]') : null;
            if (!pill || pill === hovered) return;
            const item = references.find(ref => ref.position1Based === Number(pill.getAttribute('data-ref-position')));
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
        hide();
        editor.addEventListener('pointerover', show);
        editor.addEventListener('pointerout', leave);
        editor.addEventListener('pointerdown', hide);
        editor.addEventListener('keydown', hide);
        window.addEventListener('scroll', hide, true);
        window.addEventListener('resize', hide);
        window.addEventListener('blur', hide);
        return () => {
            editor.removeEventListener('pointerover', show);
            editor.removeEventListener('pointerout', leave);
            editor.removeEventListener('pointerdown', hide);
            editor.removeEventListener('keydown', hide);
            window.removeEventListener('scroll', hide, true);
            window.removeEventListener('resize', hide);
            window.removeEventListener('blur', hide);
        };
    }, [editorRef, references]);
    if (!preview) return null;
    const { item, rect } = preview;
    const name = formatPromptReferencePillDisplayLabel(
        item.mediaType || 'image',
        item.position1Based,
        item.displayLabel || item.nodeName,
        references,
    );
    const label = `@${name}`;
    const Icon = item.mediaType === 'video' ? Video : item.mediaType === 'audio' ? Music : ImageIcon;
    const thumb = item.thumbSrc && isReferenceStripPosterImage(item.thumbSrc, item.mediaType) ? item.thumbSrc : '';
    return createPortal(
        <div
            className="thumbnail-hover-preview pointer-events-none fixed z-[10420]"
            data-studio-prompt-reference-preview
            data-state={isOpen ? 'open' : 'closed'}
            role="tooltip"
            aria-label={tUi("参考素材：{0}", label)}
            style={{ left: rect.left + rect.width / 2, top: rect.top - 8, transform: 'translate(-50%, -100%)' }}
        >
            <div className="thumbnail-hover-preview-card relative h-[100px] overflow-hidden rounded-[12px] bg-black"
                style={{ transformOrigin: `50% calc(100% + ${8 + rect.height / 2}px)` }}>
                {thumb ? (
                    <img
                        src={thumb}
                        alt={name}
                        className="block h-[100px] w-auto object-cover"
                        onError={(event) => { event.currentTarget.hidden = true; }}
                    />
                ) : (
                    <div className="flex h-[100px] w-[100px] items-center justify-center text-white/45">
                        <Icon size={28} aria-hidden />
                    </div>
                )}
                <div className="absolute inset-x-0 bottom-0 flex h-[40px] items-end justify-center bg-gradient-to-t from-black/60 to-transparent px-2 pb-[6px]">
                    <span className="truncate text-[12px] font-medium leading-[20px] text-white/[0.88]">{label}</span>
                </div>
            </div>
        </div>,
        document.body,
    );
}
