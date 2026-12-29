import type { ReactNode } from 'react';

/**
 * Viewport clip + boot fade. Side panels and the stage live here;
 * TopNavbar stays a sibling so it can overlay the infinite canvas.
 */
export function CanvasViewportFrame({
    fadedIn: _fadedIn,
    isDark,
    children,
}: {
    fadedIn: boolean;
    isDark: boolean;
    children: ReactNode;
}) {
    return (
        <div
            className={`app-canvas-viewport absolute inset-0 max-w-full min-w-0 overflow-hidden ${
                isDark ? 'bg-[#09090b]' : 'bg-zinc-100'
            }`}
        >
            {children}
        </div>
    );
}
