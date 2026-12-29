import { useEffect, useState } from 'react';
import './thumbnailHoverPreview.css';

/** Shared hover intent and exit lifetime; each preview keeps its own media and layout. */
export function useThumbnailHoverPreview<T>(target: T | null) {
    const [preview, setPreview] = useState<T | null>(null);
    const [isOpen, setIsOpen] = useState(false);

    useEffect(() => {
        setIsOpen(false);
        if (!target) return;
        const timer = window.setTimeout(() => {
            setPreview(target);
            setIsOpen(true);
        }, 200);
        const dismiss = () => {
            window.clearTimeout(timer);
            setIsOpen(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') dismiss();
        };
        window.addEventListener('scroll', dismiss, true);
        window.addEventListener('wheel', dismiss, true);
        window.addEventListener('pointerdown', dismiss, true);
        window.addEventListener('dragstart', dismiss, true);
        window.addEventListener('resize', dismiss);
        window.addEventListener('blur', dismiss);
        window.addEventListener('keydown', onKeyDown, true);
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('scroll', dismiss, true);
            window.removeEventListener('wheel', dismiss, true);
            window.removeEventListener('pointerdown', dismiss, true);
            window.removeEventListener('dragstart', dismiss, true);
            window.removeEventListener('resize', dismiss);
            window.removeEventListener('blur', dismiss);
            window.removeEventListener('keydown', onKeyDown, true);
        };
    }, [target]);

    useEffect(() => {
        if (isOpen || !preview) return;
        const timer = window.setTimeout(() => setPreview(null), 100);
        return () => window.clearTimeout(timer);
    }, [isOpen, preview]);

    return { preview, isOpen };
}
