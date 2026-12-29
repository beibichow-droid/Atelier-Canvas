import type { CanvasDoodleStroke, CanvasTextBox } from '../app/canvasDoodle';
import { getStrokeBounds, rectIntersectsBounds } from './doodleGeometry';
import { getWorldViewportByScreenMargin } from './ossThumbViewport';

export interface CanvasOverlayViewState {
    x: number;
    y: number;
    zoom: number;
}

/** 略带环带，避免平移到视口边缘时文字/笔迹突然出现。 */
export const CANVAS_OVERLAY_CULL_MARGIN_SCREENS = 1.25;

function canCull(viewportWidth: number, viewportHeight: number): boolean {
    return Number.isFinite(viewportWidth) && viewportWidth > 0 &&
        Number.isFinite(viewportHeight) && viewportHeight > 0;
}

export function filterCanvasTextBoxesForViewport(
    items: CanvasTextBox[],
    view: CanvasOverlayViewState,
    viewportWidth: number,
    viewportHeight: number,
    forceIncludeIds?: ReadonlySet<string>,
    marginScreens = CANVAS_OVERLAY_CULL_MARGIN_SCREENS,
): CanvasTextBox[] {
    if (!canCull(viewportWidth, viewportHeight) || items.length === 0) return items;
    const world = getWorldViewportByScreenMargin(
        view,
        viewportWidth,
        viewportHeight,
        marginScreens,
    );
    return items.filter((item) =>
        forceIncludeIds?.has(item.id) ||
        (
            item.x + item.width >= world.worldLeft &&
            item.x <= world.worldRight &&
            item.y + item.height >= world.worldTop &&
            item.y <= world.worldBottom
        ),
    );
}

export function filterCanvasDoodleStrokesForViewport(
    strokes: CanvasDoodleStroke[],
    view: CanvasOverlayViewState,
    viewportWidth: number,
    viewportHeight: number,
    forceIncludeIds?: ReadonlySet<string>,
    marginScreens = CANVAS_OVERLAY_CULL_MARGIN_SCREENS,
): CanvasDoodleStroke[] {
    if (!canCull(viewportWidth, viewportHeight) || strokes.length === 0) return strokes;
    const world = getWorldViewportByScreenMargin(
        view,
        viewportWidth,
        viewportHeight,
        marginScreens,
    );
    return strokes.filter((stroke) => {
        if (forceIncludeIds?.has(stroke.id)) return true;
        const bounds = getStrokeBounds(stroke.points, stroke.width / 2 + 1);
        return rectIntersectsBounds(
            world.worldLeft,
            world.worldTop,
            world.worldRight,
            world.worldBottom,
            bounds,
        );
    });
}
