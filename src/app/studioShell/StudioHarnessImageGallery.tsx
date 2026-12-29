import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Images } from 'lucide-react';
import { layoutMaterialWaterfall } from '../../components/panels/batchManageLayout';
import type { CompactGenResultEntry } from '../../utils/compactGenVersions';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { LightboxHost, preloadLightbox } from '../LightboxHost';
import { StudioGenerationMedia, studioMediaPreview } from './StudioGenerationMedia';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useHorizontalWheelScroll } from '../../hooks/useHorizontalWheelScroll';


export type HarnessGalleryLayout = 'waterfall' | 'grid' | 'list';
export type HarnessGalleryImage = {
    entry: CompactGenResultEntry;
    title?: string;
    prompt?: string;
    aspectRatio: number;
};

/** Cards mounted before the observer reports, so the first screen paints without waiting. */
const GALLERY_INITIAL_MOUNTED = 24;
/** Media within this distance of the viewport stays mounted; farther cards keep their box and release their media. */
const GALLERY_MOUNT_MARGIN = '800px 0px';

export function StudioHarnessImageGallery({ images, loaded, layout = 'waterfall', thumbSize = 160, compact = false }: { images: HarnessGalleryImage[]; loaded: boolean; layout?: HarnessGalleryLayout; thumbSize?: number; compact?: boolean }) {
    useUiLanguage();
    const grid = useRef<HTMLDivElement>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const [near, setNear] = useState<ReadonlySet<string> | null>(null);
    const [width, setWidth] = useState(0);
    const [ratios, setRatios] = useState<Record<string, number>>({});
    const hasImages = images.length > 0;
    useHorizontalWheelScroll(scroller, compact && hasImages);
    useEffect(() => {
        const element = grid.current;
        if (!element || compact || layout !== 'waterfall') return;
        setWidth(element.clientWidth);
        const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
        observer.observe(element);
        return () => observer.disconnect();
    }, [hasImages, compact, layout]);
    const waterfall = useMemo(() => !compact && layout === 'waterfall' && width > 0
        ? layoutMaterialWaterfall(images.map(image => ({ type: 'image', width: ratios[image.entry.id] || image.aspectRatio, height: 1 })), width, { columnWidth: thumbSize })
        : null, [images, width, ratios, layout, thumbSize, compact]);
    const imageIds = useMemo(() => images.map(image => image.entry.id).join('|'), [images]);
    useEffect(() => {
        const root = scroller.current, cards = grid.current;
        if (!root || !cards || typeof IntersectionObserver === 'undefined') return;
        // One observer for the whole gallery; each card's media (and its local file lease) lives only near the viewport.
        const observer = new IntersectionObserver(entries => setNear(previous => {
            const next = new Set(previous ?? []);
            let changed = !previous;
            for (const entry of entries) {
                const id = (entry.target as HTMLElement).dataset.imageId;
                if (!id || entry.isIntersecting === next.has(id)) continue;
                if (entry.isIntersecting) next.add(id); else next.delete(id);
                changed = true;
            }
            return changed ? next : previous;
        }), { root, rootMargin: compact ? '0px 400px' : GALLERY_MOUNT_MARGIN });
        cards.querySelectorAll('.harness-image-gallery-card').forEach(card => observer.observe(card));
        return () => observer.disconnect();
    }, [imageIds, hasImages, compact]);
    const [preview, setPreview] = useState<ReturnType<typeof studioMediaPreview> & { id: string } | null>(null);
    const index = preview ? images.findIndex(image => image.entry.id === preview.id) : -1;
    const open = useCallback((at: number, animate = false) => {
        const image = images[at];
        const button = grid.current?.querySelectorAll<HTMLButtonElement>('.harness-image-gallery-card')[at];
        if (!image || !button) return;
        const next = studioMediaPreview(image.entry, button, { title: image.title, prompt: image.prompt });
        setPreview({ ...next, id: image.entry.id, motion: animate ? next.motion : null });
    }, [images]);
    const navigate = useCallback((delta: number) => { if (index >= 0 && images.length > 1) open((index + delta + images.length) % images.length); }, [index, images.length, open]);
    const close = () => {
        setPreview(null);
        grid.current?.querySelectorAll<HTMLButtonElement>('.harness-image-gallery-card')[index]?.focus({ preventScroll: true });
    };
    useEffect(() => { if (preview && index < 0) setPreview(null); }, [preview, index]);
    useEffect(() => {
        if (!preview) return;
        const keydown = (event: KeyboardEvent) => {
            if (event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement)?.closest('input, textarea, [contenteditable="true"]')) return;
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault(); event.stopPropagation();
            navigate(event.key === 'ArrowLeft' ? -1 : 1);
        };
        window.addEventListener('keydown', keydown);
        return () => window.removeEventListener('keydown', keydown);
    }, [preview, navigate]);
    return <>
        {images.length ? <div className={`harness-image-gallery${compact ? ' is-compact-strip' : ''}`} ref={scroller} aria-label={tUi("本会话生成图片")}><div className={`harness-image-gallery-grid is-${compact ? 'strip' : layout}`} ref={grid} style={{ '--harness-image-thumb-size': `${thumbSize}px`, height: waterfall?.height } as CSSProperties}
            onLoadCapture={event => {
                const image = event.target;
                if (!(image instanceof HTMLImageElement) || !image.naturalWidth || !image.naturalHeight) return;
                const id = image.closest('button')?.dataset.imageId;
                const ratio = image.naturalWidth / image.naturalHeight;
                if (id) setRatios(previous => previous[id] === ratio ? previous : { ...previous, [id]: ratio });
            }}>
            {images.map((image, at) => {
                const mounted = near ? near.has(image.entry.id) : at < GALLERY_INITIAL_MOUNTED;
                // Unmounted cards keep the image's box so the layout and scroll height do not jump.
                const aspectRatio = String(ratios[image.entry.id] || image.aspectRatio);
                const box: CSSProperties | undefined = waterfall ? { position: 'absolute' as const, ...waterfall.tiles[at] }
                    : image.entry.mediaType === 'video' ? { aspectRatio, '--harness-video-ratio': aspectRatio } as CSSProperties
                        : mounted ? undefined : { aspectRatio };
                return <button type="button" className="harness-image-thumbnail harness-image-gallery-card" data-media-type={image.entry.mediaType} data-image-id={image.entry.id} key={image.entry.id}
                    style={box} aria-label={tUi(image.entry.mediaType === 'video' ? "查看生成视频 {0}" : "查看生成图片 {0}", at + 1)} title={image.title || tUi("生成图片")}
                    onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={() => open(at, true)}>
                    {mounted && <StudioGenerationMedia entry={image.entry} suspended={!!preview} />}
                </button>;
            })}
        </div></div> : <div className="harness-image-empty"><Images size={26} strokeWidth={1.4} /><p>{loaded ? tUi("本会话还没有生成图片") : tUi("正在读取图片")}</p><span>{tUi("生成完成的图片会集中在这里。")}</span></div>}
        {preview && index >= 0 && createPortal(<>
            <LightboxHost key={preview.id} item={preview.item} openingMotion={preview.motion} quickOpen fastBackdrop showPromptCopy={false} fitBottomExtra={images.length > 1 ? 56 : 0} onClose={close}
                toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />
            {images.length > 1 && <nav className="sketch-lightbox harness-image-gallery-navigation is-fast" aria-label={tUi("浏览本会话图片")}>
                <div className="sketch-lightbox-pill">
                    <button type="button" className="sketch-lightbox-icon-btn" aria-label={tUi("上一张图片")} title={tUi("上一张（←）")} onClick={() => navigate(-1)}><ChevronLeft size={17} /></button>
                    <span className="harness-image-gallery-position" role="status" aria-live="polite">{index + 1} <span>/ {images.length}</span></span>
                    <button type="button" className="sketch-lightbox-icon-btn" aria-label={tUi("下一张图片")} title={tUi("下一张（→）")} onClick={() => navigate(1)}><ChevronRight size={17} /></button>
                </div>
            </nav>}
        </>, document.body)}
    </>;
}
