import { describe, expect, it } from 'vitest';
import type { CanvasNode, NodeGroup } from '../../types';
import { resolveGroupDrop } from './groupDropPlan';
const node: CanvasNode = { id: 'n', type: 'input-image', x: 0, y: 0, width: 100, height: 60 };
const group: NodeGroup = { id: 'g', name: 'g', color: 'red', createdAt: 0, updatedAt: 0,
    collapsed: true, collapsedX: 100, collapsedY: 100, stackMode: 'card', nodeIds: ['n'] };
describe('group drop decisions', () => {
    it('does nothing for empty selection', () => expect(resolveGroupDrop([group], [node], [], 100, 100)).toEqual({ kind: 'none' }));
    it('uses topmost overlapping collapsed group', () => {
        expect(resolveGroupDrop([group, { ...group, id: 'top' }], [node], ['new'], 100, 100)).toEqual({ kind: 'collect', groupId: 'top', nodeIds: ['new'] });
    });
    it('does not fall through when all dropped nodes are already members', () => {
        expect(resolveGroupDrop([group], [node], ['n'], 100, 100)).toEqual({ kind: 'collect', groupId: 'g', nodeIds: [] });
    });
    it('includes the exact card edge and syncs outside it', () => {
        expect(resolveGroupDrop([group], [node], ['new'], 150, 130).kind).toBe('collect');
        expect(resolveGroupDrop([group], [node], ['new'], 151, 130).kind).toBe('sync');
    });
    it('uses live card dimensions when the saved restore layout is stale', () => {
        const saved = { ...group, stackRestoreLayout: [{ nodeId: 'n', x: 0, y: 0, width: 400, height: 200 }] };
        expect(resolveGroupDrop([saved], [node], ['new'], 299, 100).kind).toBe('sync');
        expect(resolveGroupDrop([saved], [node], ['new'], 150, 130).kind).toBe('collect');
    });
    it('falls back to saved layout only when the live member is missing', () => {
        const saved = { ...group, stackRestoreLayout: [{ nodeId: 'n', x: 0, y: 0, width: 400, height: 200 }] };
        expect(resolveGroupDrop([saved], [], ['new'], 300, 200).kind).toBe('collect');
        expect(resolveGroupDrop([saved], [], ['new'], 301, 200).kind).toBe('sync');
    });
    it('ignores expanded groups and incomplete anchors', () => {
        expect(resolveGroupDrop([{ ...group, collapsed: false }, { ...group, collapsedX: undefined }], [node], ['new'], 100, 100).kind).toBe('sync');
    });
});
