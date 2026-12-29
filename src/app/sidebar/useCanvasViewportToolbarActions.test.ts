import { describe, expect, it, vi } from 'vitest';
import {
    createLeftToolbarActionsForwarder,
    getLeftToolbarActions,
    registerLeftToolbarActions,
    type LeftToolbarActions,
} from '../../utils/leftToolbarActionsStore';

function stubActions(overrides: Partial<LeftToolbarActions> = {}): LeftToolbarActions {
    const noop = () => undefined;
    return {
        onToggleCollapsed: noop,
        onSetActiveTool: noop,
        onToggleHistory: noop,
        onToggleCharacters: noop,
        onToggleKlingSubjects: noop,
        onToggleRhAppLibrary: noop,
        onToggleProjectPanel: noop,
        onTogglePoseLibrary: noop,
        onToggleProductionCenter: noop,
        onToggleProjectMemory: noop,
        onToggleChat: noop,
        onToggleTextTool: noop,
        onToggleDoodleTool: noop,
        onSaveProject: noop,
        onLoadProject: noop,
        onImportWorkflow: noop,
        onOpenSkillToWorkflow: noop,
        onToggleAlignPanel: noop,
        onCategorizedExport: noop,
        onCreateNodeAtCanvasCenter: noop,
        ...overrides,
    };
}

describe('viewport toolbar action forwarder', () => {
    it('keeps the registered shell identity while forwarding production-center and project-memory', () => {
        const first = stubActions({
            onToggleProductionCenter: vi.fn(),
            onToggleProjectMemory: vi.fn(),
        });
        const second = stubActions({
            onToggleProductionCenter: vi.fn(),
            onToggleProjectMemory: vi.fn(),
        });
        const latest = { current: first };
        const shell = createLeftToolbarActionsForwarder(latest);
        const registered = registerLeftToolbarActions(shell);
        expect(registered).toBe(shell);
        expect(getLeftToolbarActions()).toBe(shell);
        shell.onToggleProductionCenter?.();
        shell.onToggleProjectMemory?.();
        expect(first.onToggleProductionCenter).toHaveBeenCalledTimes(1);
        expect(first.onToggleProjectMemory).toHaveBeenCalledTimes(1);
        latest.current = second;
        shell.onToggleProductionCenter?.();
        shell.onToggleProjectMemory?.();
        expect(first.onToggleProductionCenter).toHaveBeenCalledTimes(1);
        expect(second.onToggleProductionCenter).toHaveBeenCalledTimes(1);
        expect(second.onToggleProjectMemory).toHaveBeenCalledTimes(1);
    });
});
