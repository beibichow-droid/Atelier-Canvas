import { useLayoutEffect, useRef } from 'react';

const HEIGHT_KEY = 'qiaodoumayi_studio_bot_composer_height';
const HEIGHT_PROPERTY = '--bot-composer-input-height';

export function StudioBotComposerResize() {
    const handle = useRef<HTMLDivElement>(null), cleanup = useRef<(() => void) | null>(null);
    const field = () => handle.current!.parentElement!.querySelector<HTMLElement>('.studio-bot-mention-input')!;
    const limits = () => ({ min: handle.current!.parentElement!.classList.contains('has-attachments') ? 90 : 30, max: Math.max(90, Math.min(420, window.innerHeight * .45)) });
    const paint = (height: number) => {
        const { min, max } = limits(), next = Math.round(Math.min(max, Math.max(min, height)));
        handle.current!.parentElement!.style.setProperty(HEIGHT_PROPERTY, `${next}px`);
        return next;
    };
    const save = (height: number) => { try { localStorage.setItem(HEIGHT_KEY, String(height)); } catch { /* Keep the current height. */ } };
    useLayoutEffect(() => {
        const parent = handle.current!.parentElement!;
        try { const height = Number(localStorage.getItem(HEIGHT_KEY)); if (Number.isFinite(height) && height >= 30 && height <= 420) parent.style.setProperty(HEIGHT_PROPERTY, `${height}px`); } catch { /* Keep automatic height. */ }
        const update = () => {
            const { min, max } = limits();
            handle.current?.setAttribute('aria-valuemin', String(min)); handle.current?.setAttribute('aria-valuemax', String(Math.round(max))); handle.current?.setAttribute('aria-valuenow', String(field().offsetHeight));
        };
        const observer = new ResizeObserver(update); observer.observe(field()); update();
        return () => { cleanup.current?.(); observer.disconnect(); };
    }, []);
    return <div ref={handle} className="studio-bot-composer-resize" role="separator" aria-label="调整 Bot 输入框高度" aria-orientation="horizontal" tabIndex={0} title="上下拖动调整输入框高度，双击恢复自动高度"
        onDoubleClick={() => { handle.current!.parentElement!.style.removeProperty(HEIGHT_PROPERTY); try { localStorage.removeItem(HEIGHT_KEY); } catch { /* Keep automatic height. */ } }}
        onKeyDown={event => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
            event.preventDefault(); event.stopPropagation(); save(paint(field().offsetHeight + (event.key === 'ArrowUp' ? 20 : -20)));
        }}
        onPointerDown={event => {
            if (event.button !== 0) return;
            event.preventDefault(); event.stopPropagation(); cleanup.current?.();
            const target = event.currentTarget, parent = target.parentElement!, pointerId = event.pointerId, startY = event.clientY, startHeight = field().offsetHeight, original = parent.style.getPropertyValue(HEIGHT_PROPERTY);
            let next = startHeight, frame = 0, finished = false;
            const flush = () => { frame = 0; next = paint(next); };
            const move = (e: PointerEvent) => { if (e.pointerId !== pointerId) return; next = startHeight + startY - e.clientY; if (!frame) frame = requestAnimationFrame(flush); };
            const finish = (cancelled = false) => {
                if (finished) return; finished = true;
                if (frame) cancelAnimationFrame(frame);
                if (cancelled) { if (original) parent.style.setProperty(HEIGHT_PROPERTY, original); else parent.style.removeProperty(HEIGHT_PROPERTY); }
                else if (target.isConnected) { flush(); save(next); }
                delete parent.dataset.resizing;
                if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
                window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); window.removeEventListener('blur', blur); window.removeEventListener('keydown', key, true);
                cleanup.current = null;
            };
            const end = (e: PointerEvent) => { if (e.pointerId === pointerId) { if (e.type === 'pointerup') move(e); finish(); } };
            const blur = () => finish();
            const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); finish(true); } };
            parent.dataset.resizing = 'true'; target.setPointerCapture(pointerId);
            window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end); window.addEventListener('blur', blur); window.addEventListener('keydown', key, true);
            cleanup.current = () => finish();
        }} />;
}
