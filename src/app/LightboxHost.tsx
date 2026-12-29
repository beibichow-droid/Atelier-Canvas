import { useEffect, useLayoutEffect, useState, type ComponentProps } from 'react';
import { lazyWithRetry } from './lazyWithRetry';
import { MountWhen } from './lazyDeferredUi';
import { resolveUploadLightboxMotion } from '../components/nodes/inputImage/UploadFullscreenView';
import { tUi, useUiLanguage } from '../i18n/uiLanguage';


let lightboxModule: Promise<typeof import('../components/UI/Lightbox')> | undefined;
const loadLightbox = () => lightboxModule ??= import('../components/UI/Lightbox').catch(error => {
    lightboxModule = undefined;
    throw error;
});
export function preloadLightbox() { void loadLightbox().catch(() => {}); }
const LazyLightbox = lazyWithRetry(loadLightbox);
function PendingLightbox({ item, motion, fastBackdrop, onClose, onShown }: {
    item: ComponentProps<typeof LazyLightbox>['item'];
    motion: ComponentProps<typeof LazyLightbox>['openingMotion'];
    fastBackdrop?: boolean;
    onClose: () => void;
    onShown: (shown: boolean) => void;
}) {
    useUiLanguage();
    useLayoutEffect(() => { onShown(true); }, [onShown]);
    useEffect(() => {
        const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
        window.addEventListener('keydown', close);
        return () => window.removeEventListener('keydown', close);
    }, [onClose]);
    const src = item?.type === 'image' ? motion?.src || (item.mjImages && item.mjImages.length > 1
        ? item.mjThumbnails?.[item.selectedMjImageIndex ?? 0] : item.thumbnailUrl || item._ossThumbnailUrl) : undefined;
    const fast = fastBackdrop || motion?.backdropBlur === false;
    return <div className={`sketch-lightbox sketch-lightbox-overlay${fast ? ' sketch-lightbox-overlay--fast' : ''} fixed inset-0 flex items-center justify-center`} onClick={onClose}>
        {src ? <img src={src} alt={tUi("正在加载原图")} draggable={false} onClick={event => event.stopPropagation()}
            style={motion?.sourceElement
                ? { position: 'fixed', ...motion.rect, objectFit: 'contain' }
                : { width: 'calc(100% - max(64px, 12%))', height: 'calc(100% - max(144px, 28%))', objectFit: 'contain' }} />
            : <span className="sketch-lightbox-loading" role="status">{tUi("正在加载…")}</span>}
    </div>;
}
export function LightboxHost(props: ComponentProps<typeof LazyLightbox>) {
    useUiLanguage();
    const [motion] = useState(() => props.openingMotion ?? (props.item?.type === 'image' || props.item?.type === 'video' ? resolveUploadLightboxMotion(props.item.id) : null));
    const [previewShown, setPreviewShown] = useState(false);
    return <MountWhen show fallback={<PendingLightbox item={props.item} motion={motion} fastBackdrop={props.fastBackdrop} onClose={props.onClose} onShown={setPreviewShown} />}>
        <LazyLightbox {...props} openingMotion={motion} skipOpeningAnimation={previewShown && props.item?.type === 'image' && !motion?.sourceElement} />
    </MountWhen>;
}
