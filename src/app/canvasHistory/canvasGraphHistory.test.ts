import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection, NodeGroup } from '../../types';
import {
    CANVAS_GRAPH_HISTORY_MAX_SIZE,
    CanvasGraphHistoryStack,
    cloneCanvasGraphSnapshotForHistory,
    graphLengthChanged,
    HISTORY_LARGE_DATA_URL_CHARS,
    isIgnorableNodesChange,
    isSameCanvasGraph,
    nodeHasRecoverableMediaRef,
} from './canvasGraphHistory';

const node = (id: string, extra: Partial<CanvasNode> = {}): CanvasNode =>
    ({ id, type: 'gen-image', x: 0, y: 0, width: 100, height: 80, ...extra }) as CanvasNode;

const conn = (id: string, from: string, to: string): Connection => ({ id, from, to });

const group = (id: string, nodeIds: string[]): NodeGroup =>
    ({ id, name: id, color: '#fff', nodeIds, createdAt: 1, updatedAt: 1 });

const box = (id: string, text = 'hi') =>
    ({ id, x: 0, y: 0, width: 80, height: 24, text, fontSize: 14, color: '#000', bold: false, italic: false, underline: false, strike: false, align: 'left' as const });

const snap = (nodes: CanvasNode[], connections: Connection[] = [], groups: NodeGroup[] = [], textBoxes: ReturnType<typeof box>[] = []) =>
    ({ nodes, connections, groups, textBoxes });

describe('canvas graph history', () => {
    it('skips progress-only node ticks and records real moves', () => {
        const a = node('a');
        const tick = node('a', { isGenerating: true, settings: { progress: 12 } });
        const moved = node('a', { x: 40 });
        expect(isIgnorableNodesChange([a], [tick])).toBe(true);
        expect(isIgnorableNodesChange([a], [moved])).toBe(false);
        expect(isSameCanvasGraph(snap([a]), snap([tick]))).toBe(true);
    });

    it('truncates redo, caps at maxSize, and undoes to the previous snapshot', () => {
        const stack = new CanvasGraphHistoryStack(3);
        const a = snap([node('a')]);
        const b = snap([node('a'), node('b')]);
        const c = snap([node('a'), node('b'), node('c')]);
        const d = snap([node('d')]);
        stack.reset(a);
        expect(stack.canUndo).toBe(false);
        stack.push(b);
        stack.push(c);
        expect(stack.canUndo).toBe(true);
        expect(stack.undo()).toEqual(b);
        stack.push(d);
        expect(stack.canRedo).toBe(false);
        expect(stack.peek()).toEqual(d);
        expect(stack.size).toBe(3);
        stack.push(snap([node('e')]));
        expect(stack.size).toBe(3);
        expect(stack.undo()?.nodes[0].id).toBe('d');
    });

    it('treats add/delete as a length change so it can flush immediately', () => {
        expect(graphLengthChanged(snap([node('a')]), snap([node('a'), node('b')]))).toBe(true);
        expect(graphLengthChanged(snap([node('a')], [conn('c', 'a', 'b')]), snap([node('a')]))).toBe(true);
        expect(graphLengthChanged(snap([node('a')], [], [group('g', ['a'])]), snap([node('a')]))).toBe(true);
        expect(graphLengthChanged(snap([node('a', { x: 1 })]), snap([node('a', { x: 9 })]))).toBe(false);
        expect(graphLengthChanged(snap([], [], [], [box('t')]), snap([], [], [], [box('t'), box('u')]))).toBe(true);
        expect(isSameCanvasGraph(snap([], [], [], [box('t')]), snap([], [], [], [box('t', 'hey')]))).toBe(false);
    });

    it('clones on push and strips huge dataURL when asset refs exist', () => {
        const huge = `data:image/png;base64,${'A'.repeat(HISTORY_LARGE_DATA_URL_CHARS + 8)}`;
        const withRef = node('a', {
            content: huge,
            settings: { _contentAssetId: 'asset-a', _ossRemoteUrl: 'https://example.com/a.png' },
        });
        const withoutRef = node('b', { content: huge });
        expect(nodeHasRecoverableMediaRef(withRef)).toBe(true);
        expect(nodeHasRecoverableMediaRef(withoutRef)).toBe(false);
        const slimmed = cloneCanvasGraphSnapshotForHistory(snap([withRef, withoutRef]));
        expect(slimmed.nodes[0].content).toBeUndefined();
        expect((slimmed.nodes[0].settings as Record<string, unknown>)._contentAssetId).toBe('asset-a');
        expect(slimmed.nodes[1].content?.startsWith('data:')).toBe(true);
        // 克隆后改 live 不影响栈内快照
        const stack = new CanvasGraphHistoryStack(CANVAS_GRAPH_HISTORY_MAX_SIZE);
        const live = snap([node('x', { x: 1 })]);
        stack.reset(live);
        live.nodes[0].x = 99;
        expect(stack.peek()?.nodes[0].x).toBe(1);
        expect(CANVAS_GRAPH_HISTORY_MAX_SIZE).toBe(12);
    });
});
