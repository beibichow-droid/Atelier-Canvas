import { applyFrameAboveToolbarWrapStyleToElement } from '../../utils/selectionFrameStyles';
import type { CanvasNode } from '../../types';
import { translateGroupDragFrame, type DragPoint, type GroupDragSnapshot } from './groupDragGeometry';

export interface GroupDragVisualHost {
    find(attribute: string, id: string): HTMLElement | null;
    transform(element: HTMLElement): string;
}
const browser: GroupDragVisualHost = {
    find: (attribute, id) => {
        const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
        return document.querySelector<HTMLElement>(`[${attribute}="${escaped}"]`);
    },
    transform: element => window.getComputedStyle(element).transform,
};

/** DOM projection only; rebind nodes/chrome if a result callback remounts them mid-drag. */
export function createGroupDragVisuals(snapshot: GroupDragSnapshot, host: GroupDragVisualHost = browser) {
    const nodes = new Map<string, HTMLElement>();
    let toolbarBase: string | undefined;
    const node = (id: string) => {
        const cached = nodes.get(id);
        if (cached?.isConnected && cached.getAttribute('data-node-id') === id) return cached;
        const current = host.find('data-node-id', id);
        if (current) nodes.set(id, current); else nodes.delete(id);
        return current;
    };
    const toolbarTransform = (element: HTMLElement) => {
        if (toolbarBase !== undefined) return toolbarBase;
        const inline = element.style.transform.trim();
        const computed = inline || host.transform(element);
        toolbarBase = computed === 'none' ? '' : computed;
        return toolbarBase;
    };
    const chrome = () => ({
        background: host.find('data-group-frame-bg', snapshot.groupId),
        border: host.find('data-group-frame', snapshot.groupId),
        toolbar: host.find('data-group-toolbar-wrap', snapshot.groupId),
    });
    const transform = (element: HTMLElement | null, value: string) => {
        if (!element) return;
        if (element.style.willChange !== 'transform') element.style.willChange = 'transform';
        element.style.transform = value;
    };
    return {
        restoreDocument(currentNodes: CanvasNode[], frame?: GroupDragSnapshot['frame']) {
            const byId = new Map(currentNodes.map(item => [item.id, item]));
            for (const id of snapshot.positions.keys()) {
                const current = byId.get(id), element = node(id);
                if (current && element) element.style.transform = `translate3d(${current.x}px, ${current.y}px, 0)`;
            }
            const toolbar = chrome().toolbar;
            if (toolbar && frame) applyFrameAboveToolbarWrapStyleToElement(toolbar, frame);
        },
        paint(delta: DragPoint) {
            for (const [id, start] of snapshot.positions) transform(node(id), `translate3d(${start.x + delta.x}px, ${start.y + delta.y}px, 0)`);
            const { background, border, toolbar } = chrome();
            const offset = `translate3d(${delta.x}px, ${delta.y}px, 0)`;
            transform(background, offset); transform(border, offset);
            if (toolbar) { const base = toolbarTransform(toolbar); transform(toolbar, base ? `${offset} ${base}` : offset); }
        },
        cleanup(delta: DragPoint, committed: boolean, current: boolean) {
            for (const id of snapshot.nodeIds) { const el = node(id); if (el) el.style.willChange = ''; }
            const { background, border, toolbar } = chrome();
            for (const element of [background, border]) if (element) { element.style.willChange = ''; element.style.transform = ''; }
            if (toolbar) {
                toolbar.style.willChange = '';
                if (committed) applyFrameAboveToolbarWrapStyleToElement(toolbar, translateGroupDragFrame(snapshot, delta));
                else if (current) toolbar.style.transform = toolbarBase ?? '';
            }
            nodes.clear();
        },
    };
}
