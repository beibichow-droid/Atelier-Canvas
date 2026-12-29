import { describe, expect, it } from 'vitest';
import type { NodeGroup } from '../../types';
import {
    expandPileCopySelection,
    isCollapsedStackMember,
    pruneGroupsAfterNodeDeletion,
    remapCopiedStackGroups,
} from '../pileCascade';

function stack(id: string, nodeIds: string[], extra?: Partial<NodeGroup>): NodeGroup {
    return {
        id,
        name: '叠卡 1',
        color: '#fff',
        nodeIds,
        collapsed: true,
        stackMode: 'card',
        collapsedX: 100,
        collapsedY: 80,
        stackRestoreLayout: nodeIds.map((nodeId, index) => ({
            nodeId,
            x: index * 10,
            y: 0,
            width: 100,
            height: 80,
        })),
        createdAt: 1,
        updatedAt: 1,
        ...extra,
    };
}

describe('pileCascade', () => {
    it('copies hidden pile members when the stack is selected', () => {
        const groups = [stack('p1', ['a', 'b'])];
        expect(expandPileCopySelection({
            groups,
            selectedNodeIds: [],
            selectedGroupId: 'p1',
        })).toEqual({
            nodeIds: ['a', 'b'],
            groups,
        });
        expect(isCollapsedStackMember(groups, 'a')).toBe(true);
        expect(isCollapsedStackMember(groups, 'z')).toBe(false);
    });

    it('prunes deleted members and dissolves leftover single-card stacks', () => {
        const groups = [
            stack('p1', ['a', 'b', 'c']),
            stack('p2', ['d', 'e']),
            { ...stack('g1', ['keep', 'gone']), collapsed: false, stackMode: 'folder' },
        ];
        const next = pruneGroupsAfterNodeDeletion(groups, new Set(['a', 'd', 'gone']));
        expect(next.map((g) => [g.id, g.nodeIds])).toEqual([
            ['p1', ['b', 'c']],
            ['g1', ['keep']],
        ]);
    });

    it('dissolves a stack that drops below two members', () => {
        expect(pruneGroupsAfterNodeDeletion([stack('p1', ['a', 'b'])], new Set(['a']))).toEqual([]);
    });

    it('remaps pasted stack members and drops missing ids', () => {
        const [pasted] = remapCopiedStackGroups(
            [stack('p1', ['a', 'b', 'missing'])],
            new Map([['a', 'a2'], ['b', 'b2']]),
            { x: 40, y: 20 },
        );
        expect(pasted.nodeIds).toEqual(['a2', 'b2']);
        expect(pasted.id).not.toBe('p1');
        expect(pasted.collapsedX).toBe(140);
        expect(pasted.collapsedY).toBe(100);
        expect(pasted.stackRestoreLayout?.[0]).toMatchObject({ nodeId: 'a2', x: 40, y: 20 });
    });
});
