import type { CanvasNode, ViewState } from '../../types';

/** Keep the existing 3D screenshot size/placement policy, independent of IO and React. */
export function screenshotPlacement(size: { width: number; height: number }, director: CanvasNode | undefined,
    view: ViewState, screen: { width: number; height: number }) {
    const aspect = size.width / Math.max(1, size.height);
    const width = Math.max(120, Math.round(aspect >= 1 ? Math.min(360, size.width) : Math.min(360 * aspect, size.width)));
    const height = Math.max(90, Math.round(aspect >= 1 ? Math.min(300 / aspect, size.height) : Math.min(300, size.height)));
    return { width, height,
        x: director ? director.x + director.width + 48 : (screen.width / 2 - view.x) / view.zoom - width / 2,
        y: director ? director.y + Math.max(0, (director.height - height) / 2) : (screen.height / 2 - view.y) / view.zoom - height / 2,
    };
}
