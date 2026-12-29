/**
 * 顶栏项目切换菜单：位置不动，只按窗口 / 左侧工具栏的空隙做列表长短自适应。
 */

export const PROJECT_SWITCHER_PANEL_WIDTH = 280;
export const PROJECT_SWITCHER_LIST_MAX_HEIGHT = 280;
export const PROJECT_SWITCHER_CHROME_HEIGHT = 120;
export const PROJECT_SWITCHER_GAP = 6;
export const PROJECT_SWITCHER_MARGIN = 8;
export const PROJECT_SWITCHER_ALIGN_NUDGE = 36;
export const PROJECT_SWITCHER_MIN_LIST_HEIGHT = 80;

const HEIGHT_OBSTACLE_SELECTORS = [
    '.left-toolbar-dock-side',
    '[data-canvas-bottom-left-dock="true"]',
].join(',');

export type ProjectSwitcherBox = {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
};

const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), Math.max(min, max));

/** 只收「菜单正下方同列」的障碍顶边；全高侧栏从上方盖下来的不算，避免把列表收成一条缝。 */
export function resolveProjectSwitcherCeiling(
    menu: { left: number; top: number; width: number },
    viewportHeight: number,
    obstacles: ProjectSwitcherBox[],
    margin = PROJECT_SWITCHER_MARGIN,
): number {
    let ceiling = Math.max(0, viewportHeight - margin);
    const menuRight = menu.left + menu.width;
    for (const rect of obstacles) {
        if (rect.width <= 0 || rect.height <= 0) continue;
        if (rect.right <= menu.left || rect.left >= menuRight) continue;
        if (rect.top <= menu.top + 4) continue;
        ceiling = Math.min(ceiling, rect.top - margin);
    }
    return ceiling;
}

export function measureProjectSwitcherHeightObstaclesFromDom(
    root: ParentNode = document,
): ProjectSwitcherBox[] {
    return Array.from(root.querySelectorAll(HEIGHT_OBSTACLE_SELECTORS)).map((node) =>
        (node as HTMLElement).getBoundingClientRect(),
    );
}

/** 位置保持触发器左对齐；列表高度填到工具栏 / 窗口底边，短窗收、高窗放。 */
export function resolveProjectSwitcherListMaxHeight({
    menuTop,
    menuLeft,
    menuWidth = PROJECT_SWITCHER_PANEL_WIDTH,
    viewportHeight,
    obstacles = [],
    preferredMax = PROJECT_SWITCHER_LIST_MAX_HEIGHT,
    chromeHeight = PROJECT_SWITCHER_CHROME_HEIGHT,
    margin = PROJECT_SWITCHER_MARGIN,
    minHeight = PROJECT_SWITCHER_MIN_LIST_HEIGHT,
}: {
    menuTop: number;
    menuLeft: number;
    menuWidth?: number;
    viewportHeight: number;
    obstacles?: ProjectSwitcherBox[];
    preferredMax?: number;
    chromeHeight?: number;
    margin?: number;
    minHeight?: number;
}): number {
    const ceiling = resolveProjectSwitcherCeiling(
        { left: menuLeft, top: menuTop, width: menuWidth },
        viewportHeight,
        obstacles,
        margin,
    );
    const windowCeiling = Math.max(0, viewportHeight - margin);
    const available = ceiling - menuTop - chromeHeight;
    const canGrowPastPreferred = ceiling < windowCeiling;
    const maxHeight = canGrowPastPreferred ? Math.max(preferredMax, available) : preferredMax;
    return clamp(available, minHeight, maxHeight);
}
