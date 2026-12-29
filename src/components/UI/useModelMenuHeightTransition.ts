import { useLayoutEffect, type RefObject } from 'react';

/** Keep the menu's natural sizing and scrolling; animate only the change between layouts. */
export function useModelMenuHeightTransition(channelRef: RefObject<HTMLDivElement | null>) {
    useLayoutEffect(() => {
        const menu = channelRef.current?.closest<HTMLElement>('.node-dropdown-menu, .harness-picker');
        if (!menu) return;
        let previousHeight: number | null = null;
        let animation: Animation | null = null;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        const update = () => {
            const from = animation ? menu.getBoundingClientRect().height : previousHeight;
            const height = menu.style.getPropertyValue('height');
            const priority = menu.style.getPropertyPriority('height');
            // Read the new natural layout without cancelling an unchanged running transition.
            if (animation) menu.style.setProperty('height', 'auto', 'important');
            const to = menu.getBoundingClientRect().height;
            if (animation) {
                if (height) menu.style.setProperty('height', height, priority);
                else menu.style.removeProperty('height');
                if (previousHeight != null && Math.abs(previousHeight - to) < 1) return;
            }
            animation?.cancel();
            animation = null;
            previousHeight = to;
            if (from == null || Math.abs(from - to) < 1 || reducedMotion.matches) return;
            animation = menu.animate([{ height: `${from}px` }, { height: `${to}px` }], {
                duration: 200,
                easing: 'cubic-bezier(.2,.8,.2,1)',
            });
            animation.id = 'model-menu-height';
            animation.onfinish = () => { animation = null; };
        };
        const resizeObserver = new ResizeObserver(() => {
            if (!animation) update();
        });
        const mutationObserver = new MutationObserver(update);
        resizeObserver.observe(menu);
        mutationObserver.observe(menu, { childList: true, subtree: true, characterData: true });
        return () => {
            resizeObserver.disconnect();
            mutationObserver.disconnect();
            animation?.cancel();
        };
    }, [channelRef]);
}
