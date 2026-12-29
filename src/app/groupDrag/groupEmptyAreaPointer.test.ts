import { expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { beginGroupEmptyAreaPointer } from './groupEmptyAreaPointer';

it('clears node selection chrome, selects the group, then starts the existing drag', () => {
    const setSelectedNodeId = vi.fn();
    const setSelectedNodeIds = vi.fn();
    const setSelectedGroupId = vi.fn();
    const setShowCollectionForBoxSelect = vi.fn();
    const setShowBoxSelectBounds = vi.fn();
    const startGroupDragAtPoint = vi.fn();
    beginGroupEmptyAreaPointer({
        groupId: 'g1',
        clientX: 12,
        clientY: 34,
        selection: {
            setSelectedNodeId,
            setSelectedNodeIds,
            setSelectedGroupId,
            setShowCollectionForBoxSelect,
            setShowBoxSelectBounds,
        },
        startGroupDragAtPoint,
    });
    expect(setSelectedNodeId).toHaveBeenCalledWith(null);
    expect(setSelectedNodeIds.mock.calls[0][0]).toEqual(new Set());
    expect(setShowCollectionForBoxSelect).toHaveBeenCalledWith(false);
    expect(setShowBoxSelectBounds).toHaveBeenCalledWith(false);
    expect(setSelectedGroupId).toHaveBeenCalledWith('g1');
    expect(startGroupDragAtPoint).toHaveBeenCalledWith('g1', 12, 34);
    expect(startGroupDragAtPoint.mock.invocationCallOrder[0]).toBeGreaterThan(
        setSelectedGroupId.mock.invocationCallOrder[0],
    );
});

it('does not write nodes or invent a generate dispatcher', () => {
    const startGroupDragAtPoint = vi.fn();
    const params = {
        groupId: 'g1',
        clientX: 0,
        clientY: 0,
        selection: {
            setSelectedNodeId: vi.fn(),
            setSelectedNodeIds: vi.fn(),
            setSelectedGroupId: vi.fn(),
            setShowCollectionForBoxSelect: vi.fn(),
            setShowBoxSelectBounds: vi.fn(),
        },
        startGroupDragAtPoint,
    };
    beginGroupEmptyAreaPointer(params);
    expect('generate' in params).toBe(false);
    expect('setNodes' in params.selection).toBe(false);
    expect(startGroupDragAtPoint).toHaveBeenCalledOnce();
});

it('App wires the group-blank pointer hook instead of an inline selection reset', () => {
    const source = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    expect(source).toContain('useGroupEmptyAreaPointer');
    expect(source).toContain('useGroupDrag');
    expect(source).not.toMatch(/const onGroupEmptyAreaPointerDown = useCallback\(/);
    expect(source).not.toMatch(/startGroupDragAtPoint\(groupId, clientX, clientY\)/);
});
