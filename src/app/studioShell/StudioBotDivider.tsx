import { useLayoutEffect, useRef } from 'react';

export function StudioBotDivider({ side }: { side: 'left' | 'right' }) {
    const handle = useRef<HTMLDivElement>(null), cleanup = useRef<(() => void) | null>(null);
    const property = side === 'left' ? '--bot-roster-size' : '--bot-panel-size';
    const storageKey = `qiaodoumayi_studio_bot_${side}_width`;
    const pane = () => handle.current?.parentElement?.querySelector<HTMLElement>(side === 'left' ? '.studio-bot-roster' : '.studio-bot-settings, .studio-bot-tools');
    const bounds = () => {
        const parent = handle.current!.parentElement!, width = parent.clientWidth;
        const roster = parent.querySelector<HTMLElement>('.studio-bot-roster')!.offsetWidth;
        const conversation = parent.querySelector<HTMLElement>('.studio-bot-conversation');
        const right = width > 1000 && conversation ? width - roster - conversation.offsetWidth : 0;
        const min = side === 'left' ? 180 : parent.classList.contains('has-tools') ? 360 : 280;
        return { min, max: Math.max(min, side === 'left' ? Math.min(width > 1000 ? 420 : 340, width - 360 - right) : width - roster - (width > 1000 ? 360 : 0)) };
    };
    const paint = (width: number) => {
        const { min, max } = bounds(), next = Math.round(Math.min(max, Math.max(min, width)));
        handle.current!.parentElement!.style.setProperty(property, `${next}px`);
        return next;
    };
    const save = (width: number) => { try { localStorage.setItem(storageKey, String(width)); } catch { /* Width remains available for this page. */ } };
    useLayoutEffect(() => {
        const parent = handle.current!.parentElement!;
        try { const width = Number(localStorage.getItem(storageKey)); if (Number.isFinite(width) && width >= 180 && width <= 4000) parent.style.setProperty(property, `${width}px`); } catch { /* Use the default layout. */ }
        const update = () => {
            const { min, max } = bounds();
            handle.current?.setAttribute('aria-valuemin', String(min));
            handle.current?.setAttribute('aria-valuemax', String(max));
            handle.current?.setAttribute('aria-valuenow', String(pane()?.offsetWidth || min));
        };
        const observer = new ResizeObserver(update);
        observer.observe(parent); if (pane()) observer.observe(pane()!); update();
        return () => { cleanup.current?.(); observer.disconnect(); };
    }, [property, storageKey]);
    return <div ref={handle} className={`studio-bot-divider is-${side}`} role="separator" aria-orientation="vertical" aria-label={side === 'left' ? '调整 Bot 对话列表宽度' : '调整 Bot 右侧面板宽度'} tabIndex={0}
        onDoubleClick={() => { handle.current!.parentElement!.style.removeProperty(property); try { localStorage.removeItem(storageKey); } catch { /* Use the default layout. */ } }}
        onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const { min, max } = bounds(), delta = (event.key === 'ArrowRight' ? 16 : -16) * (side === 'left' ? 1 : -1);
            save(paint(event.key === 'Home' ? min : event.key === 'End' ? max : pane()!.offsetWidth + delta));
        }}
        onPointerDown={event => {
            if (event.button !== 0) return;
            event.preventDefault(); cleanup.current?.();
            const target = event.currentTarget, parent = target.parentElement!, pointerId = event.pointerId;
            const startX = event.clientX, startWidth = pane()!.offsetWidth;
            const original = parent.style.getPropertyValue(property);
            let next = startWidth, frame = 0, finished = false;
            const flush = () => { frame = 0; next = paint(next); };
            const move = (e: PointerEvent) => {
                if (e.pointerId !== pointerId) return;
                next = startWidth + (e.clientX - startX) * (side === 'left' ? 1 : -1);
                if (!frame) frame = requestAnimationFrame(flush);
            };
            const finish = (cancelled = false) => {
                if (finished) return; finished = true;
                if (frame) cancelAnimationFrame(frame);
                if (cancelled) { if (original) parent.style.setProperty(property, original); else parent.style.removeProperty(property); }
                else if (parent.isConnected && target.isConnected && pane()) { flush(); save(next); }
                delete parent.dataset.botResizing;
                if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
                window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); window.removeEventListener('blur', blur); window.removeEventListener('keydown', key, true);
                cleanup.current = null;
            };
            const end = (e: PointerEvent) => { if (e.pointerId === pointerId) { if (e.type === 'pointerup') move(e); finish(); } };
            const blur = () => finish();
            const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); finish(true); } };
            parent.dataset.botResizing = side; target.setPointerCapture(pointerId);
            window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end); window.addEventListener('blur', blur); window.addEventListener('keydown', key, true);
            cleanup.current = () => finish();
        }} />;
}
