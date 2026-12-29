/** Window listener ownership for a live connection gesture, independent of React. */
export function bindConnectionBoundary(p: {
  window: EventTarget; document: EventTarget;
  bounds: () => Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'> | undefined;
  stickyMenu: () => boolean; cancel: () => void;
}) {
  const release: EventListener = event => {
    const e = event as MouseEvent;
    if ((e.target as HTMLElement | null)?.closest?.('[data-connection-drop-menu]')) return;
    if (p.stickyMenu()) return;
    const rect = p.bounds();
    if (!rect || e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) p.cancel();
  };
  const blur = () => { if (!p.stickyMenu()) p.cancel(); };
  const leave: EventListener = e => { if (!(e as MouseEvent).relatedTarget && !p.stickyMenu()) p.cancel(); };
  p.window.addEventListener('mouseup', release, { capture: true });
  p.window.addEventListener('pointerup', release, { capture: true });
  p.window.addEventListener('blur', blur);
  p.document.addEventListener('mouseleave', leave);
  return () => {
    p.window.removeEventListener('mouseup', release, { capture: true });
    p.window.removeEventListener('pointerup', release, { capture: true });
    p.window.removeEventListener('blur', blur);
    p.document.removeEventListener('mouseleave', leave);
  };
}
