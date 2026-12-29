import { expect, it, vi } from 'vitest';
import {
    toCanvasKeyboardDocument,
    toCanvasKeyboardDoodle,
    toCanvasKeyboardHost,
    toCanvasKeyboardSelection,
} from './toCanvasKeyboardHostBindings';

it('keeps save/delete-nodes on the document bag without Chat or overlay select', () => {
    const deleteNode = vi.fn();
    const onSave = vi.fn(async () => undefined);
    const document = toCanvasKeyboardDocument({
        nodesRef: { current: [] },
        connectionsRef: { current: [] },
        mousePosRef: { current: { x: 0, y: 0 } },
        deleteNode,
        deleteNodes: vi.fn(),
        setNodes: vi.fn(),
        setConnections: vi.fn(),
        onSave,
    });
    expect(document.deleteNode).toBe(deleteNode);
    expect(document.onSave).toBe(onSave);
    expect('selectedNodeIdRef' in document).toBe(false);
    expect('onGroupSelect' in document).toBe(false);
    expect('generate' in document).toBe(false);
    expect('isChatOpen' in document).toBe(false);
});

it('keeps Del chrome clear as onClearGroupSelection, not overlay handleGroupSelect', () => {
    const onClearGroupSelection = vi.fn();
    const selection = toCanvasKeyboardSelection({
        selectedNodeIdRef: { current: null },
        selectedNodeIdsRef: { current: new Set() },
        selectedConnectionIdRef: { current: null },
        setSelectedNodeId: vi.fn(),
        setSelectedNodeIds: vi.fn(),
        setSelectedConnectionId: vi.fn(),
        selectedGroupIdRef: { current: 'g1' },
        groupsRef: { current: [] },
        onDeleteCollapsedStackGroup: vi.fn(),
        onClearGroupSelection,
    });
    expect(selection.onClearGroupSelection).toBe(onClearGroupSelection);
    expect('handleGroupSelect' in selection).toBe(false);
    expect('onGroupSelect' in selection).toBe(false);
    expect('onSave' in selection).toBe(false);
    expect('tryConsumeUndoForDoodle' in selection).toBe(false);
});

it('keeps doodle consume fns off document/selection', () => {
    const tryConsumeUndoForDoodle = vi.fn(() => false);
    const doodle = toCanvasKeyboardDoodle({
        tryConsumeUndoForDoodle,
        tryConsumeDoodleSubToolKey: vi.fn(() => false),
    });
    expect(doodle.tryConsumeUndoForDoodle).toBe(tryConsumeUndoForDoodle);
    expect('deleteNode' in doodle).toBe(false);
    expect('setSelectedNodeId' in doodle).toBe(false);
});

it('assembles one keyboard host with Del chrome clear, not overlay group select', () => {
    const onClearGroupSelection = vi.fn();
    const onSave = vi.fn(async () => undefined);
    const host = toCanvasKeyboardHost({
        nodesRef: { current: [] },
        connectionsRef: { current: [] },
        mousePosRef: { current: { x: 0, y: 0 } },
        deleteNode: vi.fn(),
        deleteNodes: vi.fn(),
        setNodes: vi.fn(),
        setConnections: vi.fn(),
        onSave,
        selectedNodeIdRef: { current: null },
        selectedNodeIdsRef: { current: new Set() },
        selectedConnectionIdRef: { current: null },
        setSelectedNodeId: vi.fn(),
        setSelectedNodeIds: vi.fn(),
        setSelectedConnectionId: vi.fn(),
        onClearGroupSelection,
        tryConsumeUndoForDoodle: vi.fn(() => false),
        tryConsumeDoodleSubToolKey: vi.fn(() => false),
    });
    expect(host.onSave).toBe(onSave);
    expect(host.onClearGroupSelection).toBe(onClearGroupSelection);
    expect('handleGroupSelect' in host).toBe(false);
    expect('onGroupSelect' in host).toBe(false);
    expect('isChatOpen' in host).toBe(false);
    expect('generate' in host).toBe(false);
});

it('forwards canvas graph undo/redo without mixing them into selection', () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const host = toCanvasKeyboardHost({
        nodesRef: { current: [] },
        connectionsRef: { current: [] },
        mousePosRef: { current: { x: 0, y: 0 } },
        deleteNode: vi.fn(),
        setNodes: vi.fn(),
        setConnections: vi.fn(),
        selectedNodeIdRef: { current: null },
        selectedNodeIdsRef: { current: new Set() },
        selectedConnectionIdRef: { current: null },
        setSelectedNodeId: vi.fn(),
        setSelectedNodeIds: vi.fn(),
        setSelectedConnectionId: vi.fn(),
        onUndo,
        onRedo,
    });
    expect(host.onUndo).toBe(onUndo);
    expect(host.onRedo).toBe(onRedo);
    const selection = toCanvasKeyboardSelection({
        selectedNodeIdRef: { current: null },
        selectedNodeIdsRef: { current: new Set() },
        selectedConnectionIdRef: { current: null },
        setSelectedNodeId: vi.fn(),
        setSelectedNodeIds: vi.fn(),
        setSelectedConnectionId: vi.fn(),
    });
    expect('onUndo' in selection).toBe(false);
});
