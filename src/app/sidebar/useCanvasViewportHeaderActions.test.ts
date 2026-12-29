import { describe, expect, it, vi } from 'vitest';
import {
    createTopNavbarActionsForwarder,
    getTopNavbarActions,
    registerTopNavbarActions,
    type TopNavbarActions,
} from '../../utils/topNavbarActionsStore';

function stubActions(overrides: Partial<TopNavbarActions> = {}): TopNavbarActions {
    const noop = () => undefined;
    return {
        onToggleHelpPanel: noop,
        onProjectNameChange: noop,
        onEditProjectNameStart: noop,
        onEditProjectNameEnd: noop,
        onLeftToolbarDockChange: noop,
        onRefreshProjectList: async () => undefined,
        onOpenProjectFromSwitcher: noop,
        onCreateNewCanvasFromSwitcher: noop,
        onOpenSettings: noop,
        onOpenConsole: noop,
        onOpenStorageManage: noop,
        onDownloadSelected: noop,
        onCanvasGridToggle: noop,
        onCanvasGridSpacingChange: noop,
        onCanvasGridDotSizeChange: noop,
        onCanvasSnapToggle: noop,
        onFollowDownstreamOnDragToggle: noop,
        onCanvasMinimapToggle: noop,
        onCanvasMinimapDockChange: noop,
        onShowAllCanvasConnectionsToggle: noop,
        onConnectionHitWidthChange: noop,
        onHideAllInputImagePreviewsToggle: noop,
        onAlignmentGuidesToggle: noop,
        onLocateAnimationMaxNodesChange: noop,
        onCanvasBgGlowToggle: noop,
        onNodeDeleteButtonToggle: noop,
        onEnableConnectWireTiltToggle: noop,
        onEnableConnectWireMarqueeToggle: noop,
        onEnableGenerationConnectionFlowToggle: noop,
        onGenerationConnectionFlowModeChange: noop,
        onEnableGenerationNodeAnimationToggle: noop,
        onGenerationNodeAnimationModeChange: noop,
        onCanvasGenerationTimerToggle: noop,
        onConnectionLineStrokeWidthChange: noop,
        onConnectionLineOpacityPercentChange: noop,
        onConnectionLineColorChange: noop,
        ...overrides,
    };
}

describe('viewport header action forwarder', () => {
    it('keeps the registered shell identity while forwarding to the latest impl', () => {
        const first = stubActions({ onToggleHelpPanel: vi.fn() });
        const second = stubActions({ onToggleHelpPanel: vi.fn() });
        const latest = { current: first };
        const shell = createTopNavbarActionsForwarder(latest);
        const registered = registerTopNavbarActions(shell);
        expect(registered).toBe(shell);
        expect(getTopNavbarActions()).toBe(shell);
        shell.onToggleHelpPanel();
        expect(first.onToggleHelpPanel).toHaveBeenCalledTimes(1);
        latest.current = second;
        shell.onToggleHelpPanel();
        expect(first.onToggleHelpPanel).toHaveBeenCalledTimes(1);
        expect(second.onToggleHelpPanel).toHaveBeenCalledTimes(1);
    });
});
