import { expect, it } from 'vitest';
import {
    dockForStudioSidebarToggle,
    toCanvasViewportToolChromeLayout,
    toCanvasViewportToolbarVisual,
} from './toCanvasViewportToolbarVisual';

it('maps dock and activeTool onto LeftToolbar orientation and text/doodle flags', () => {
    const bottom = toCanvasViewportToolbarVisual({
        leftToolbarDock: 'bottom',
        leftToolbarCollapsed: true,
        isDark: true,
        activeTool: 'text-create',
        projectPanelOpen: true,
        poseLibraryOpen: false,
        projectMemoryOpen: true,
    });
    expect(bottom.orientation).toBe('horizontal');
    expect(bottom.collapsed).toBe(true);
    expect(bottom.textToolActive).toBe(true);
    expect(bottom.doodleToolActive).toBe(false);
    expect(bottom.activeTool).toBe('text-create');
    expect('onToggleChat' in bottom).toBe(false);
    expect('onToggleHistory' in bottom).toBe(false);
    expect('historyOpen' in bottom).toBe(false);

    const doodle = toCanvasViewportToolbarVisual({
        leftToolbarDock: 'side',
        leftToolbarCollapsed: false,
        isDark: false,
        activeTool: 'doodle',
        projectPanelOpen: false,
        poseLibraryOpen: true,
        projectMemoryOpen: false,
    });
    expect(doodle.orientation).toBe('vertical');
    expect(doodle.textToolActive).toBe(false);
    expect(doodle.doodleToolActive).toBe(true);
});

it('keeps the viewport bar inset when the resource library opens', () => {
    expect(toCanvasViewportToolChromeLayout({
        dock: 'side',
        aiRoleLibraryOpen: true,
        canvasViewportBarLeftPx: 256,
        collapsed: false,
    })).toEqual({ dock: 'side', leftInsetPx: 256, collapsed: false });
    expect(toCanvasViewportToolChromeLayout({
        dock: 'bottom',
        aiRoleLibraryOpen: false,
        canvasViewportBarLeftPx: 360,
        collapsed: true,
    })).toEqual({ dock: 'bottom', leftInsetPx: 360, collapsed: true });
});

it('maps studio sidebar toggle transitions to side when hidden and bottom when visible', () => {
    expect(dockForStudioSidebarToggle(true)).toBe('side');
    expect(dockForStudioSidebarToggle(false)).toBe('bottom');
});
