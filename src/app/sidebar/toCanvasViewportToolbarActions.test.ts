import { expect, it, vi } from 'vitest';
import {
    toCanvasViewportToolbarPanelActions,
    toCanvasViewportToolbarProjectIoActions,
    toCanvasViewportToolbarToolActions,
} from './toCanvasViewportToolbarActions';

it('keeps Chat on the action bus without adding a toolbar Chat button field', () => {
    const toggleChatPanel = vi.fn();
    const handleToggleHistoryFromToolbar = vi.fn();
    const panels = toCanvasViewportToolbarPanelActions({
        handleToggleHistoryFromToolbar,
        handleToggleCharactersFromToolbar: vi.fn(),
        handleToggleKlingSubjectsFromToolbar: vi.fn(),
        handleToggleRhAppLibraryFromToolbar: vi.fn(),
        handleToggleProjectPanelFromToolbar: vi.fn(),
        handleTogglePoseLibraryFromToolbar: vi.fn(),
        handleToggleProductionCenterFromToolbar: vi.fn(),
        handleToggleProjectMemoryFromToolbar: vi.fn(),
        toggleChatPanel,
    });
    expect(panels.onToggleChat).toBe(toggleChatPanel);
    expect(panels.onToggleHistory).toBe(handleToggleHistoryFromToolbar);
    expect('historyOpen' in panels).toBe(false);
    expect('generate' in panels).toBe(false);
    expect('toggleChatPanel' in panels).toBe(false);
});

it('aliases tool chrome without world nodes', () => {
    const setActiveTool = vi.fn();
    const handleCreateNodeAtCanvasCenter = vi.fn();
    const tools = toCanvasViewportToolbarToolActions({
        handleToggleLeftToolbarCollapsed: vi.fn(),
        setActiveTool,
        handleToggleTextToolFromToolbar: vi.fn(),
        handleToggleDoodleToolFromToolbar: vi.fn(),
        handleToggleAlignPanel: vi.fn(),
        handleCreateNodeAtCanvasCenter,
    });
    expect(tools.onSetActiveTool).toBe(setActiveTool);
    expect(tools.onCreateNodeAtCanvasCenter).toBe(handleCreateNodeAtCanvasCenter);
    expect('nodes' in tools).toBe(false);
    expect('onToggleChat' in tools).toBe(false);
    expect('setActiveTool' in tools).toBe(false);
});

it('routes save and categorized export through the same App handler', () => {
    const handleOpenCategorizedExport = vi.fn();
    const handleLoadProject = vi.fn();
    const handleOpenEmptySkillToWorkflow = vi.fn();
    const io = toCanvasViewportToolbarProjectIoActions({
        handleOpenCategorizedExport,
        handleLoadProject,
        handleImportWorkflow: vi.fn(),
        handleOpenEmptySkillToWorkflow,
    });
    expect(io.onSaveProject).toBe(handleOpenCategorizedExport);
    expect(io.onCategorizedExport).toBe(handleOpenCategorizedExport);
    expect(io.onSaveProject).toBe(io.onCategorizedExport);
    expect(io.onLoadProject).toBe(handleLoadProject);
    expect(io.onOpenSkillToWorkflow).toBe(handleOpenEmptySkillToWorkflow);
    expect('handleOpenCategorizedExport' in io).toBe(false);
});
