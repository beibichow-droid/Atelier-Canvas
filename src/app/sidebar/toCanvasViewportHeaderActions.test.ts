import { expect, it, vi } from 'vitest';
import {
    toCanvasViewportHeaderDisplayActions,
    toCanvasViewportHeaderProjectActions,
    toCanvasViewportHeaderWireActions,
} from './toCanvasViewportHeaderActions';

it('aliases project chrome onto the header bus without generate or world', () => {
    const setProjectName = vi.fn();
    const finishEditingProjectName = vi.fn();
    const openSettingsPanel = vi.fn();
    const toggleConsolePanel = vi.fn();
    const handleDownloadSelected = vi.fn();
    const project = toCanvasViewportHeaderProjectActions({
        setProjectName,
        handleEditProjectNameStart: vi.fn(),
        finishEditingProjectName,
        setLeftToolbarDock: vi.fn(),
        refreshProjectList: vi.fn(async () => undefined),
        handleOpenProjectFromSwitcher: vi.fn(),
        handleCreateNewCanvasFromSwitcher: vi.fn(),
        openSettingsPanel,
        toggleConsolePanel,
        openStorageManagePanel: vi.fn(),
        handleDownloadSelected,
    });
    expect('onToggleHelpPanel' in project).toBe(false);
    expect(project.onProjectNameChange).toBe(setProjectName);
    expect(project.onEditProjectNameEnd).toBe(finishEditingProjectName);
    expect(project.onOpenSettings).toBe(openSettingsPanel);
    expect(project.onOpenConsole).toBe(toggleConsolePanel);
    expect(project.onDownloadSelected).toBe(handleDownloadSelected);
    expect('onClearCanvas' in project).toBe(false);
    expect('generate' in project).toBe(false);
    expect('setProjectName' in project).toBe(false);
    expect('onCanvasGridToggle' in project).toBe(false);
    expect('nodes' in project).toBe(false);
});

it('keeps minimap dock as a no-op and does not invent a second minimap store', () => {
    const handleCanvasMinimapToggle = vi.fn();
    const display = toCanvasViewportHeaderDisplayActions({
        handleCanvasGridToggle: vi.fn(),
        setCanvasGridSpacing: vi.fn(),
        setCanvasGridDotSize: vi.fn(),
        handleCanvasSnapToggle: vi.fn(),
        handleFollowDownstreamOnDragToggle: vi.fn(),
        handleCanvasMinimapToggle,
        handleShowAllCanvasConnectionsToggle: vi.fn(),
        setConnectionHitWidth: vi.fn(),
        handleHideAllInputImagePreviewsToggle: vi.fn(),
        handleAlignmentGuidesToggle: vi.fn(),
        setLocateAnimationMaxNodes: vi.fn(),
        handleCanvasBgGlowToggle: vi.fn(),
        handleNodeDeleteButtonToggle: vi.fn(),
    });
    expect(display.onCanvasMinimapToggle).toBe(handleCanvasMinimapToggle);
    expect(display.onCanvasMinimapDockChange).toBeTypeOf('function');
    expect(() => display.onCanvasMinimapDockChange('right')).not.toThrow();
    expect('handleCanvasMinimapToggle' in display).toBe(false);
    expect('isCanvasPanningActive' in display).toBe(false);
    expect('generate' in display).toBe(false);
});

it('maps wire chrome setters without node generate', () => {
    const handleEnableConnectWireTiltToggle = vi.fn();
    const handleEnableGenerationConnectionFlowToggle = vi.fn();
    const handleGenerationConnectionFlowModeChange = vi.fn();
    const setConnectionLineStrokeWidthRaw = vi.fn();
    const onConnectionLineColorChange = vi.fn();
    const wire = toCanvasViewportHeaderWireActions({
        handleEnableConnectWireTiltToggle,
        handleEnableConnectWireMarqueeToggle: vi.fn(),
        handleEnableGenerationConnectionFlowToggle,
        handleGenerationConnectionFlowModeChange,
        handleEnableGenerationNodeAnimationToggle: vi.fn(),
        handleGenerationNodeAnimationModeChange: vi.fn(),
        handleCanvasGenerationTimerToggle: vi.fn(),
        setConnectionLineStrokeWidthRaw,
        setConnectionLineOpacityPercentRaw: vi.fn(),
        onConnectionLineColorChange,
    });
    expect(wire.onEnableConnectWireTiltToggle).toBe(handleEnableConnectWireTiltToggle);
    expect(wire.onEnableGenerationConnectionFlowToggle).toBe(handleEnableGenerationConnectionFlowToggle);
    expect(wire.onGenerationConnectionFlowModeChange).toBe(handleGenerationConnectionFlowModeChange);
    expect(wire.onConnectionLineStrokeWidthChange).toBe(setConnectionLineStrokeWidthRaw);
    expect(wire.onConnectionLineColorChange).toBe(onConnectionLineColorChange);
    expect('generate' in wire).toBe(false);
    expect('onToggleChat' in wire).toBe(false);
    expect('setConnectionLineStrokeWidthRaw' in wire).toBe(false);
});
