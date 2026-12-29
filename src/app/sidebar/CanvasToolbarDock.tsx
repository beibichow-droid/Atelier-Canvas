import type { ReactNode } from 'react';

export function canvasToolbarDockClass(dock: 'side' | 'bottom', leftInsetPx: number): string {
    if (dock === 'bottom') {
        // Absolute to the canvas viewport so 50% is the live canvas width, not the window.
        return 'left-toolbar-dock-bottom absolute bottom-4 left-1/2 -translate-x-1/2 z-50 pointer-events-auto max-w-full px-2';
    }
    const left = leftInsetPx === 376 ? 'left-[376px]' : leftInsetPx === 360 ? 'left-[360px]' : leftInsetPx === 256 ? 'left-[256px]' : 'left-4';
    return `left-toolbar-dock-side absolute top-1/2 -translate-y-1/2 z-50 transition-[left] duration-300 ${left}`;
}

export function doodleToolbarBottomOffset(dock: 'side' | 'bottom', collapsed: boolean): number {
    if (dock !== 'bottom') return 24;
    return collapsed ? 80 : 96;
}

/** Render-only geometry boundary. No panel subscriptions or forwarded toolbar action tree. */
export function CanvasToolbarDock({ dock, leftInsetPx, children }: {
    dock: 'side' | 'bottom'; leftInsetPx: number; children: ReactNode;
}) {
    // Preserve remount on orientation change, avoiding an animated flight from bottom to side.
    return <div key={dock} className={canvasToolbarDockClass(dock, leftInsetPx)}>{children}</div>;
}
