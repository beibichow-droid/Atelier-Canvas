export const sidebarPanelKeys = [
    'history', 'characters', 'kling-subjects', 'rh-app-library', 'project',
    'material', 'pose', 'production-center', 'project-memory',
] as const;

export type SidebarPanelKey = typeof sidebarPanelKeys[number];
export type SidebarTool = 'characters' | 'kling-subjects' | 'rh-app-library';
export type SidebarPointerEvent = { preventDefault(): void; stopPropagation(): void };
export type SidebarPanelPort = { close(): void; toggle(): void };

/** Toolbar policy only. Direct opens from node actions retain their existing behavior. */
export function createSidebarController(
    panels: Record<SidebarPanelKey, SidebarPanelPort>,
    setActiveTool: (tool: SidebarTool) => void,
    batch: (run: () => void) => void = run => run(),
): Record<SidebarPanelKey, (event?: SidebarPointerEvent) => void> {
    const actions = {} as Record<SidebarPanelKey, (event?: SidebarPointerEvent) => void>;
    for (const key of sidebarPanelKeys) {
        actions[key] = (event) => {
            event?.preventDefault();
            event?.stopPropagation();
            // Material browsers are modals; preserve the canvas panels and their dock positions.
            if (key === 'pose' || key === 'material') {
                panels[key].toggle();
                return;
            }
            if (key === 'characters' || key === 'kling-subjects' || key === 'rh-app-library') {
                setActiveTool(key);
            }
            // Chat is not part of this group. Individual open services may enforce narrow-screen rules.
            batch(() => {
                for (const other of sidebarPanelKeys) if (other !== key) panels[other].close();
                panels[key].toggle();
            });
        };
    }
    return actions;
}
