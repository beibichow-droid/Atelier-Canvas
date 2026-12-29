import { useEffect, type RefObject } from 'react';

// Mouse wheels ease between notches; small touchpad deltas keep their native feel.
export function useCreatorSmoothScroll(ref: RefObject<HTMLElement | null>, axis: 'x' | 'y', resetKey = '') {
    useEffect(() => {
        const container = ref.current;
        if (!container) return;
        const position = axis === 'x' ? 'scrollLeft' : 'scrollTop';
        const extent = () => axis === 'x' ? container.clientWidth : container.clientHeight;
        const limit = () => Math.max(0, (axis === 'x' ? container.scrollWidth : container.scrollHeight) - extent());
        let frame = 0, target = 0, previous = 0;
        const stop = () => { cancelAnimationFrame(frame); frame = 0; };
        const step = (now: number) => {
            target = Math.max(0, Math.min(target, limit()));
            const current = container[position];
            const remaining = target - current;
            const elapsed = previous ? Math.min(32, now - previous) : 16;
            previous = now;
            if (Math.abs(remaining) <= 1) { container[position] = target; frame = 0; return; }
            // Scroll positions can round to whole pixels, including on high-refresh displays.
            container[position] = current + Math.sign(remaining) * Math.max(1, Math.abs(remaining) * (1 - Math.exp(-elapsed / 45)));
            frame = requestAnimationFrame(step);
        };
        const wheel = (event: WheelEvent) => {
            if (event.defaultPrevented || event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) { stop(); return; }
            const max = limit();
            if (!max) return;
            // Nested native fields and scroll areas own their wheel input.
            if (axis === 'y') {
                for (let child = event.target instanceof Element ? event.target : null; child && child !== container; child = child.parentElement) {
                    if (/auto|scroll/.test(getComputedStyle(child).overflowY) && child.scrollHeight > child.clientHeight) { stop(); return; }
                }
            }
            const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? extent() : 1);
            const current = container[position];
            if (axis === 'y' && ((delta < 0 && current <= 0) || (delta > 0 && current >= max))) { stop(); return; }
            if (Math.abs(delta) < 40 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
                stop();
                if (axis === 'x') { event.preventDefault(); event.stopPropagation(); container[position] = current + delta; }
                return;
            }
            event.preventDefault(); event.stopPropagation();
            target = Math.max(0, Math.min(max, (frame ? target : current) + delta));
            if (!frame) { previous = 0; frame = requestAnimationFrame(step); }
        };
        container.addEventListener('wheel', wheel, { passive: false });
        container.addEventListener('pointerdown', stop);
        container.addEventListener('keydown', stop);
        return () => { stop(); container.removeEventListener('wheel', wheel); container.removeEventListener('pointerdown', stop); container.removeEventListener('keydown', stop); };
    }, [ref, axis, resetKey]);
}
