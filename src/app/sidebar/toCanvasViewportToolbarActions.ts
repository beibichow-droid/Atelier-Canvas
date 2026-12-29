import type { LeftToolbarActions } from '../../utils/leftToolbarActionsStore';

export type CanvasViewportToolbarPanelActions = Pick<
    LeftToolbarActions,
    | 'onToggleHistory'
    | 'onToggleCharacters'
    | 'onToggleKlingSubjects'
    | 'onToggleRhAppLibrary'
    | 'onToggleProjectPanel'
    | 'onTogglePoseLibrary'
    | 'onToggleProductionCenter'
    | 'onToggleProjectMemory'
    | 'onToggleChat'
>;

export type CanvasViewportToolbarToolActions = Pick<
    LeftToolbarActions,
    | 'onToggleCollapsed'
    | 'onSetActiveTool'
    | 'onToggleTextTool'
    | 'onToggleDoodleTool'
    | 'onToggleAlignPanel'
    | 'onCreateNodeAtCanvasCenter'
>;

export type CanvasViewportToolbarProjectIoActions = Pick<
    LeftToolbarActions,
    | 'onSaveProject'
    | 'onLoadProject'
    | 'onImportWorkflow'
    | 'onOpenSkillToWorkflow'
    | 'onCategorizedExport'
>;

/**
 * Library / overlay panel toggles on the left toolbar bus.
 * Chat stays on the bus for the canvas Orb; LeftToolbar has no Chat button.
 */
export function toCanvasViewportToolbarPanelActions(params: {
    handleToggleHistoryFromToolbar: NonNullable<CanvasViewportToolbarPanelActions['onToggleHistory']>;
    handleToggleCharactersFromToolbar: NonNullable<CanvasViewportToolbarPanelActions['onToggleCharacters']>;
    handleToggleKlingSubjectsFromToolbar: NonNullable<CanvasViewportToolbarPanelActions['onToggleKlingSubjects']>;
    handleToggleRhAppLibraryFromToolbar: NonNullable<CanvasViewportToolbarPanelActions['onToggleRhAppLibrary']>;
    handleToggleProjectPanelFromToolbar: NonNullable<CanvasViewportToolbarPanelActions['onToggleProjectPanel']>;
    handleTogglePoseLibraryFromToolbar: NonNullable<CanvasViewportToolbarPanelActions['onTogglePoseLibrary']>;
    handleToggleProductionCenterFromToolbar: NonNullable<CanvasViewportToolbarPanelActions['onToggleProductionCenter']>;
    handleToggleProjectMemoryFromToolbar: NonNullable<CanvasViewportToolbarPanelActions['onToggleProjectMemory']>;
    toggleChatPanel: NonNullable<CanvasViewportToolbarPanelActions['onToggleChat']>;
}): CanvasViewportToolbarPanelActions {
    return {
        onToggleHistory: params.handleToggleHistoryFromToolbar,
        onToggleCharacters: params.handleToggleCharactersFromToolbar,
        onToggleKlingSubjects: params.handleToggleKlingSubjectsFromToolbar,
        onToggleRhAppLibrary: params.handleToggleRhAppLibraryFromToolbar,
        onToggleProjectPanel: params.handleToggleProjectPanelFromToolbar,
        onTogglePoseLibrary: params.handleTogglePoseLibraryFromToolbar,
        onToggleProductionCenter: params.handleToggleProductionCenterFromToolbar,
        onToggleProjectMemory: params.handleToggleProjectMemoryFromToolbar,
        onToggleChat: params.toggleChatPanel,
    };
}

export function toCanvasViewportToolbarToolActions(params: {
    handleToggleLeftToolbarCollapsed: NonNullable<CanvasViewportToolbarToolActions['onToggleCollapsed']>;
    setActiveTool: CanvasViewportToolbarToolActions['onSetActiveTool'];
    handleToggleTextToolFromToolbar: NonNullable<CanvasViewportToolbarToolActions['onToggleTextTool']>;
    handleToggleDoodleToolFromToolbar: NonNullable<CanvasViewportToolbarToolActions['onToggleDoodleTool']>;
    handleToggleAlignPanel: CanvasViewportToolbarToolActions['onToggleAlignPanel'];
    handleCreateNodeAtCanvasCenter: NonNullable<CanvasViewportToolbarToolActions['onCreateNodeAtCanvasCenter']>;
}): CanvasViewportToolbarToolActions {
    return {
        onToggleCollapsed: params.handleToggleLeftToolbarCollapsed,
        onSetActiveTool: params.setActiveTool,
        onToggleTextTool: params.handleToggleTextToolFromToolbar,
        onToggleDoodleTool: params.handleToggleDoodleToolFromToolbar,
        onToggleAlignPanel: params.handleToggleAlignPanel,
        onCreateNodeAtCanvasCenter: params.handleCreateNodeAtCanvasCenter,
    };
}

/** Save and categorized export share handleOpenCategorizedExport. */
export function toCanvasViewportToolbarProjectIoActions(params: {
    handleOpenCategorizedExport: NonNullable<CanvasViewportToolbarProjectIoActions['onSaveProject']>;
    handleLoadProject: CanvasViewportToolbarProjectIoActions['onLoadProject'];
    handleImportWorkflow: CanvasViewportToolbarProjectIoActions['onImportWorkflow'];
    handleOpenEmptySkillToWorkflow: NonNullable<CanvasViewportToolbarProjectIoActions['onOpenSkillToWorkflow']>;
}): CanvasViewportToolbarProjectIoActions {
    return {
        onSaveProject: params.handleOpenCategorizedExport,
        onLoadProject: params.handleLoadProject,
        onImportWorkflow: params.handleImportWorkflow,
        onOpenSkillToWorkflow: params.handleOpenEmptySkillToWorkflow,
        onCategorizedExport: params.handleOpenCategorizedExport,
    };
}
