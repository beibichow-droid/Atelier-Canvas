export type StudioTreeDrop = { id: string; placement: 'before' | 'after' } | { id: string; placement: 'inside' };

// Sampled damped spring (stiffness 420, damping 31), matching quiet-md's row motion.
// CSS/WAAPI interpolates it; there is no JavaScript physics loop after release.
const SPRING = 'linear(0, .0743, .2371, .4243, .5991, .744, .8539, .9308, .9802, 1.0086, 1.0223, 1.0264, 1.025, 1.0209, 1.016, 1.0113, 1.0073, 1.0043, 1.0021, 1.0007, 1)';

/** Share the long-press gesture between project folders and canvas rows. */
export function startStudioTreeDrag(
    row: HTMLElement,
    press: { clientX: number; clientY: number; pointerId: number; pointerType?: string },
    onDrop: (drop: StudioTreeDrop) => void,
): () => void {
    const list = row.closest<HTMLElement>('.studio-project-list, .studio-pinned-items, .studio-projects-grid')!;
    const scrollHost = row.closest<HTMLElement>('.studio-sidebar-content, .studio-page--projects') || list;
    const grid = list.classList.contains('studio-projects-grid') && !list.classList.contains('is-list');
    let active = false;
    let finished = false;
    let x = press.clientX;
    let y = press.clientY;
    let frame = 0;
    let target: HTMLElement | null = null;
    let drop: StudioTreeDrop | null = null;
    let slots: { element: HTMLElement; rect: DOMRect; transform: string }[] = [];
    let scrollBounds: DOMRect;
    let sortBounds: { left: number; right: number; top: number; bottom: number };
    let lastTime = 0;
    const cursor = document.body.style.cursor;
    const transform = row.style.transform;
    const startScroll = scrollHost.scrollTop;
    let slotScroll = startScroll;
    const clearTarget = () => {
        target?.classList.remove('is-drop-before', 'is-drop-after', 'is-drop-inside');
        target = null;
        drop = null;
    };
    const preview = (nextTarget: HTMLElement | null, nextDrop: StudioTreeDrop | null) => {
        if (target === nextTarget && drop?.placement === nextDrop?.placement && drop?.id === nextDrop?.id) return;
        clearTarget();
        target = nextTarget;
        drop = nextDrop;
        if (target && drop) target.classList.add(`is-drop-${drop.placement}`);
        const from = slots.findIndex(slot => slot.element === row);
        const to = slots.findIndex(slot => slot.element === target);
        const order = slots.map((_, index) => index);
        if (from >= 0 && to >= 0 && drop && drop.placement !== 'inside') {
            order.splice(from, 1);
            order.splice(order.indexOf(to) + (drop.placement === 'after' ? 1 : 0), 0, from);
        }
        let top = slots[0]?.rect.top ?? 0;
        order.forEach((index, position) => {
            const slot = slots[index];
            if (slot.element !== row) {
                const dx = grid ? slots[position].rect.left - slot.rect.left : 0;
                const dy = grid ? slots[position].rect.top - slot.rect.top : top - slot.rect.top;
                slot.element.style.transform = dx || dy ? `translate3d(${dx}px, ${dy}px, 0)` : slot.transform;
            }
            const gap = slots.length < 2 ? 0 : index < slots.length - 1 ? slots[index + 1].rect.top - slot.rect.bottom : slot.rect.top - slots[index - 1].rect.bottom;
            top += slot.rect.height + gap;
        });
    };
    const hitTest = () => {
        if (x < scrollBounds.left || x > scrollBounds.right || y < scrollBounds.top || y > scrollBounds.bottom) {
            preview(null, null); return;
        }
        const underPointer = document.elementFromPoint(x, y);
        if (row.dataset.treeDragGroup?.startsWith('canvas:')) {
            const folder = underPointer?.closest<HTMLElement>('[data-canvas-drop-project]');
            const projectId = folder?.dataset.canvasDropProject;
            if (folder && projectId !== undefined && (list.contains(folder) || folder.closest('.studio-page--projects') === scrollHost) && row.dataset.treeDragGroup !== `canvas:${projectId}`) {
                preview(folder, { id: projectId, placement: 'inside' });
                return;
            }
        }
        // Hit the original slots, not the animated rows: the insertion point cannot
        // oscillate when a neighbour moves out from underneath the pointer.
        const scrollY = scrollHost.scrollTop - slotScroll;
        const slot = slots.find(({ rect }) => x >= rect.left && x <= rect.right && y + scrollY >= rect.top && y + scrollY <= rect.bottom);
        // Gutters are part of the sorting surface. Keep the current gap rather
        // than folding every displaced card back and immediately opening it again.
        if (!slot && grid && drop && drop.placement !== 'inside' && x >= sortBounds.left && x <= sortBounds.right && y + scrollY >= sortBounds.top && y + scrollY <= sortBounds.bottom) return;
        if (!slot || slot.element === row) { preview(null, null); return; }
        const midpoint = grid ? slot.rect.left + slot.rect.width / 2 : slot.rect.top + slot.rect.height / 2;
        const position = grid ? x : y + scrollY;
        if (target === slot.element && drop?.placement !== 'inside' && Math.abs(position - midpoint) < 8) return;
        const before = position < midpoint;
        preview(slot.element, { id: slot.element.dataset.treeDragId!, placement: before ? 'before' : 'after' });
    };
    const render = (time: number) => {
        frame = 0;
        const rect = scrollBounds;
        const dt = lastTime ? Math.min(time - lastTime, 32) : 1000 / 60;
        lastTime = time;
        let scrolled = false;
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
            const delta = y < rect.top + 28 ? -0.36 * dt : y > rect.bottom - 28 ? 0.36 * dt : 0;
            const previous = scrollHost.scrollTop;
            if (delta) scrollHost.scrollTop += delta;
            scrolled = scrollHost.scrollTop !== previous;
        }
        hitTest();
        row.style.transform = `translate3d(${grid ? x - press.clientX : 0}px, ${y - press.clientY + scrollHost.scrollTop - startScroll}px, 0)`;
        if (scrolled) schedule();
    };
    const schedule = () => { if (active && !finished && !frame) frame = requestAnimationFrame(render); };
    const releaseClickBlock = () => {
        window.removeEventListener('click', swallowClick, { capture: true });
        window.removeEventListener('pointerdown', releaseClickBlock, { capture: true });
        window.removeEventListener('pointerup', afterRelease);
    };
    const afterRelease = (event?: PointerEvent) => {
        if (!event || event.pointerId === press.pointerId) window.setTimeout(releaseClickBlock, 0);
    };
    const swallowClick = (event: MouseEvent) => { event.preventDefault(); event.stopImmediatePropagation(); releaseClickBlock(); };
    const preventNativeDrag = (event: Event) => event.preventDefault();
    const activate = () => {
        if (active || finished) return;
        window.clearTimeout(timer);
        active = true;
        row.getAnimations?.().forEach(animation => animation.cancel());
        scrollBounds = scrollHost.getBoundingClientRect();
        slotScroll = scrollHost.scrollTop;
        slots = Array.from(list.querySelectorAll<HTMLElement>('[data-tree-drag-id]'))
            .filter(element => element.dataset.treeDragGroup === row.dataset.treeDragGroup)
            .map(element => ({ element, rect: element.getBoundingClientRect(), transform: element.style.transform }));
        sortBounds = {
            left: Math.min(...slots.map(slot => slot.rect.left)), right: Math.max(...slots.map(slot => slot.rect.right)),
            top: Math.min(...slots.map(slot => slot.rect.top)), bottom: Math.max(...slots.map(slot => slot.rect.bottom)),
        };
        list.classList.add('is-tree-sorting');
        // Keep mouse delivery when crossing a row's buttons or leaving the sidebar.
        try { row.setPointerCapture(press.pointerId); } catch { /* Synthetic events have no active pointer. */ }
        row.classList.add('is-dragging');
        document.body.dataset.studioTreeDragging = 'true';
        document.body.style.cursor = 'grabbing';
        window.addEventListener('click', swallowClick, { capture: true });
        window.addEventListener('pointerdown', releaseClickBlock, { capture: true });
        window.addEventListener('pointerup', afterRelease);
        schedule();
    };
    const timer = window.setTimeout(activate, 420);
    let settleFrame = 0;
    let resetPending = false;
    const resetVisuals = () => {
        if (!resetPending) return;
        resetPending = false;
        list.classList.remove('is-tree-sorting');
        slots.forEach(slot => { slot.element.style.transform = slot.transform; });
        row.classList.remove('is-dragging');
        row.style.transform = transform;
    };
    const finish = (save = false) => {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        cancelAnimationFrame(frame);
        const result = drop;
        const landing = active ? row.getBoundingClientRect() : null;
        const reducedMotion = !row.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const destination = save && result?.placement === 'inside' ? target : null;
        if (grid && landing && destination && !reducedMotion) {
            const end = (destination.querySelector('.studio-library-folder-preview') || destination).getBoundingClientRect();
            const ghost = document.createElement('div');
            ghost.className = 'studio-page--projects studio-drag-arrival';
            ghost.setAttribute('aria-hidden', 'true');
            ghost.inert = true;
            Object.assign(ghost.style, { position: 'fixed', left: `${landing.left}px`, top: `${landing.top}px`, width: `${landing.width}px`, height: `${landing.height}px`, pointerEvents: 'none', zIndex: '10000', transformOrigin: 'top left', background: 'transparent' });
            const theme = getComputedStyle(scrollHost);
            for (const name of ['--studio-content-surface', '--studio-content-text-1', '--studio-content-text-3', '--studio-content-border-strong', '--studio-content-scheme']) ghost.style.setProperty(name, theme.getPropertyValue(name));
            const copy = row.cloneNode(true) as HTMLElement;
            copy.classList.remove('is-dragging');
            copy.removeAttribute('data-tree-drag-id');
            Object.assign(copy.style, { transform: 'none', width: '100%', height: '100%' });
            ghost.appendChild(copy);
            document.body.appendChild(ghost);
            const scale = Math.min(110 / landing.width, end.width * .65 / landing.width);
            const dx = end.left + (end.width - landing.width * scale) / 2 - landing.left;
            const dy = end.top + end.height * .18 - landing.top;
            const arrival = ghost.animate([
                { transform: 'translate3d(0,0,0) scale(1)', opacity: 1 },
                { transform: `translate3d(${dx}px,${dy}px,0) scale(${scale})`, opacity: 1, offset: .75 },
                { transform: `translate3d(${dx}px,${dy + end.height * .25}px,0) scale(${scale * .92})`, opacity: 0 },
            ], { duration: 360, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
            void arrival.finished.catch(() => {}).finally(() => ghost.remove());
            destination.animate([{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(5px) scale(.975)', offset: .25 }, { transform: 'translateY(-2px) scale(1.01)', offset: .6 }, { transform: 'translateY(0) scale(1)' }], { duration: 420, easing: 'ease-out' });
        }
        clearTarget();
        resetPending = true;
        const shouldSettle = Boolean(landing && !destination && !reducedMotion);
        if (!shouldSettle) resetVisuals();
        if (row.hasPointerCapture?.(press.pointerId)) row.releasePointerCapture(press.pointerId);
        if (active) {
            delete document.body.dataset.studioTreeDragging;
            document.body.style.cursor = cursor;
            // A pointerup can still generate a click which must not open/collapse the row.
            if (save) afterRelease();
        }
        window.removeEventListener('pointermove', move, { capture: true });
        window.removeEventListener('pointerup', up, { capture: true });
        window.removeEventListener('pointercancel', cancel, { capture: true });
        window.removeEventListener('blur', cancel);
        window.removeEventListener('keydown', key);
        window.removeEventListener('resize', cancel);
        scrollHost.removeEventListener('scroll', schedule);
        row.removeEventListener('dragstart', preventNativeDrag);
        if (save && active && result) onDrop(result);
        if (shouldSettle && landing) {
            // Reset drag transforms and kick off the FLIP animation in the same frame so nothing snaps for 1 frame.
            settleFrame = requestAnimationFrame(() => {
                settleFrame = 0;
                resetVisuals();
                if (!row.isConnected) return;
                const end = row.getBoundingClientRect();
                row.animate([{ transform: `translate3d(${landing.left - end.left}px, ${landing.top - end.top}px, 0)` }, { transform: transform || 'none' }], { duration: 420, easing: SPRING });
            });
        }
    };
    const move = (event: PointerEvent) => {
        if (event.pointerId !== press.pointerId) return;
        x = event.clientX; y = event.clientY;
        if (!active) {
            if (Math.hypot(x - press.clientX, y - press.clientY) <= 8) return;
            if (press.pointerType === 'touch') { finish(); return; }
            activate();
        }
        event.preventDefault();
        schedule();
    };
    const up = (event: PointerEvent) => {
        if (event.pointerId !== press.pointerId) return;
        if (active) { x = event.clientX; y = event.clientY; hitTest(); }
        finish(true);
    };
    const cancel = (event: Event) => {
        if (event.type === 'pointercancel' && (event as PointerEvent).pointerId !== press.pointerId) return;
        finish();
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); finish(); } };
    row.addEventListener('dragstart', preventNativeDrag);
    window.addEventListener('pointermove', move, { capture: true, passive: false });
    window.addEventListener('pointerup', up, { capture: true });
    window.addEventListener('pointercancel', cancel, { capture: true });
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', key);
    window.addEventListener('resize', cancel);
    scrollHost.addEventListener('scroll', schedule, { passive: true });
    return () => {
        finish();
        if (settleFrame) {
            cancelAnimationFrame(settleFrame);
            settleFrame = 0;
        }
        resetVisuals();
        releaseClickBlock();
    };
}
