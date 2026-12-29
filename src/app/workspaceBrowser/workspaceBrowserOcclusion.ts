const OVERLAYS = 'dialog, [role="dialog"], .sketch-lightbox-overlay, .sketch-modal-overlay, .sketch-assets-overlay';

/** Native WebViews sit above DOM z-index, so modal surfaces must hide the native page. */
export function hasWorkspaceBrowserOverlay(doc: Document): boolean {
    return Array.from(doc.querySelectorAll<HTMLElement>(OVERLAYS)).some(node => {
        if (node.tagName === 'DIALOG' && !node.hasAttribute('open')) return false;
        if (node.closest('[hidden], [aria-hidden="true"]')) return false;
        return node.getClientRects().length > 0;
    });
}

export function watchWorkspaceBrowserOverlays(doc: Document, changed: () => void): () => void {
    const touchesOverlay = (node: Node) => node.nodeType === 1 && ((node as Element).closest(OVERLAYS) || (node as Element).querySelector(OVERLAYS));
    const observer = new MutationObserver(records => {
        if (records.some(record => touchesOverlay(record.target) || Array.from(record.addedNodes).some(touchesOverlay) || Array.from(record.removedNodes).some(touchesOverlay))) changed();
    });
    observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden', 'aria-hidden', 'role', 'class', 'style'] });
    return () => observer.disconnect();
}
