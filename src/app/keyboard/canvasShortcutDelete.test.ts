import { expect, it } from 'vitest';
import { decideCanvasShortcutDeleteTarget } from './canvasShortcutDelete';

const idle = {
    selectedConnectionId: null as string | null,
    selectedGroupId: null as string | null,
    canDeleteCollapsedStack: true,
    groupIsCollapsedStackCard: false,
    selectedNodeId: null as string | null,
    selectedNodeIdsCount: 0,
};

it('deletes connection first, then collapsed stack card, then primary over multi', () => {
    expect(decideCanvasShortcutDeleteTarget({
        ...idle,
        selectedConnectionId: 'c1',
        selectedNodeId: 'n1',
        selectedNodeIdsCount: 2,
    })).toBe('connection');
    expect(decideCanvasShortcutDeleteTarget({
        ...idle,
        selectedGroupId: 'g1',
        groupIsCollapsedStackCard: true,
        selectedNodeId: 'n1',
    })).toBe('collapsed-stack');
    expect(decideCanvasShortcutDeleteTarget({
        ...idle,
        selectedGroupId: 'g1',
        groupIsCollapsedStackCard: false,
        selectedNodeId: 'n1',
    })).toBe('primary-node');
    expect(decideCanvasShortcutDeleteTarget({
        ...idle,
        selectedNodeId: 'n1',
        selectedNodeIdsCount: 3,
    })).toBe('primary-node');
    expect(decideCanvasShortcutDeleteTarget({
        ...idle,
        selectedNodeIdsCount: 3,
    })).toBe('multi-nodes');
    expect(decideCanvasShortcutDeleteTarget(idle)).toBe('none');
});

it('does not delete a collapsed stack without the handler', () => {
    expect(decideCanvasShortcutDeleteTarget({
        ...idle,
        selectedGroupId: 'g1',
        canDeleteCollapsedStack: false,
        groupIsCollapsedStackCard: true,
        selectedNodeIdsCount: 1,
    })).toBe('multi-nodes');
});
