import type { MouseEvent } from 'react';

type Event = MouseEvent<HTMLDivElement>;
export type CanvasToolPointerDownPorts = {
    activeTool: string; subTool: string; lastPenDownAt: number; now: () => number;
    editingProjectName: boolean; finishProjectName: () => void;
    focusEditing: boolean; cancelFocusAnalysis: () => void;
    beginMarquee: (event: Event) => void; beginDoodle: (event: MouseEvent['nativeEvent']) => void;
    dismissEmptyState: () => void; beginText: (point: { x: number; y: number }) => boolean;
    fallback: (event: Event) => void;
};

/** Tool arbitration only. Window-owned strokes, text drafts and document commits stay in their existing controllers. */
export function routeCanvasToolPointerDown(e: Event, p: CanvasToolPointerDownPorts) {
    if (p.editingProjectName) p.finishProjectName();
    const native = e.nativeEvent;
    // Ignore only the compatibility mouse event; the real pen PointerEvent must reach the brush.
    if (p.activeTool === 'doodle' && !(native instanceof PointerEvent) && native.type === 'mousedown' &&
        p.now() - p.lastPenDownAt < 500) return;
    if (e.button !== 0) { p.fallback(e); return; }
    const target = e.target as HTMLElement;
    const background = target.id === 'canvas-bg' || target === e.currentTarget;
    if (p.focusEditing && !target.closest('.node-wrapper, [data-gen-prompt-panel], [data-focus-edit-mode-banner]')) {
        p.cancelFocusAnalysis();
    }
    const controls = 'button, input, textarea, select, [contenteditable="true"], .node-dropdown-button, .node-dropdown-menu, .connector';
    const painting = p.activeTool === 'doodle' && (p.subTool === 'brush' || p.subTool === 'eraser');
    const doodleTarget = background || !target.closest(painting ? controls : `.node-wrapper, ${controls}`);
    if (p.activeTool === 'doodle' && doodleTarget) {
        if (p.subTool === 'select') { p.beginMarquee(e); return; }
        p.dismissEmptyState(); p.beginDoodle(native); e.preventDefault(); e.stopPropagation(); return;
    }
    if (p.activeTool === 'text-create') {
        if (background && p.beginText({ x: e.clientX, y: e.clientY })) { e.preventDefault(); e.stopPropagation(); }
        return;
    }
    p.fallback(e);
}
