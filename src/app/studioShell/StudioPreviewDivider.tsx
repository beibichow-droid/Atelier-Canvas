import { useEffect, useRef } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioPreviewDivider() {
    useUiLanguage();
    const cleanup = useRef<(() => void) | null>(null);
    useEffect(() => () => cleanup.current?.(), []);

    return <div
        className="studio-preview-divider"
        role="separator"
        aria-label={tUi("调整对话与文件预览宽度")}
        aria-orientation="vertical"
        tabIndex={0}
        onDoubleClick={(event) => event.currentTarget.parentElement?.style.removeProperty('--studio-preview-width')}
        onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            const parent = event.currentTarget.parentElement!;
            const pane = parent.querySelector<HTMLElement>('.is-inline')!;
            parent.style.setProperty('--studio-preview-width', `${pane.offsetWidth + (event.key === 'ArrowLeft' ? 24 : -24)}px`);
        }}
        onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            cleanup.current?.();
            const handle = event.currentTarget;
            const parent = handle.parentElement!;
            const pointerId = event.pointerId;
            handle.setPointerCapture?.(pointerId);
            const paint = (clientX: number) => {
                const bounds = parent.getBoundingClientRect();
                const min = Math.min(280, bounds.width * 0.45);
                const max = Math.max(min, bounds.width - Math.min(360, bounds.width * 0.5));
                parent.style.setProperty('--studio-preview-width', `${Math.min(max, Math.max(min, bounds.right - clientX))}px`);
            };
            const move = (e: PointerEvent) => {
                if (e.pointerId !== pointerId) return;
                e.preventDefault();
                paint(e.clientX);
            };
            const finish = (clientX?: number) => {
                if (clientX != null) paint(clientX);
                delete parent.dataset.previewResizing;
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', end);
                window.removeEventListener('pointercancel', end);
                window.removeEventListener('blur', onBlur);
                cleanup.current = null;
            };
            const end = (e: PointerEvent) => {
                if (e.pointerId !== pointerId) return;
                finish(e.type === 'pointerup' ? e.clientX : undefined);
            };
            const onBlur = () => finish();
            parent.dataset.previewResizing = 'true';
            paint(event.clientX);
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', end);
            window.addEventListener('pointercancel', end);
            window.addEventListener('blur', onBlur);
            cleanup.current = () => finish();
        }}
    />;
}
