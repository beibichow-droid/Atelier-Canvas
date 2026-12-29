import { useEffect, type RefObject } from 'react';

export function useHorizontalWheelScroll(ref: RefObject<HTMLElement | null>, enabled = true) {
    useEffect(() => {
        const element = ref.current;
        if (!enabled || !element) return;
        const wheel = (event: WheelEvent) => {
            if (event.ctrlKey || event.metaKey || element.scrollWidth <= element.clientWidth + 1) return;
            const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1;
            const next = Math.max(0, Math.min(element.scrollWidth - element.clientWidth, element.scrollLeft + delta * unit));
            if (Math.abs(next - element.scrollLeft) < .5) return;
            event.preventDefault(); event.stopPropagation();
            element.scrollLeft = next;
        };
        element.addEventListener('wheel', wheel, { passive: false });
        return () => element.removeEventListener('wheel', wheel);
    }, [ref, enabled]);
}
