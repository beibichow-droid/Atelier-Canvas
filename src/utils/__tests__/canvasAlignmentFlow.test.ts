import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { arrangeNodesFlow, arrangeNodesGrid, hasConnectionsWithin } from '../canvasAlignment';

const node = (id: string, x: number, y: number, width = 250, height = 250) =>
    ({ id, type: 'gen-image', x, y, width, height }) as CanvasNode;
const link = (from: string, to: string): Connection => ({ id: `${from}-${to}`, from, to });

describe('arrangeNodesFlow', () => {
    it('puts downstream nodes to the right of their sources, even when they started on the left', () => {
        // Same shape as the screenshot: video (downstream) sits left of its source images.
        const nodes = [node('video', 0, 200, 250, 444), node('ref', 400, 0), node('story', 700, 0, 444, 250)];
        const placed = arrangeNodesFlow(nodes, new Set(['video', 'ref', 'story']),
            [link('ref', 'story'), link('story', 'video')], { x: 0, y: 0 }, 48, 80);
        const at = (id: string) => placed.find((n) => n.id === id)!;
        expect(at('ref').x).toBe(0);
        expect(at('story').x).toBe(250 + 48);
        expect(at('video').x).toBe(250 + 48 + 444 + 48);
        // Vertically centred in the chain's band.
        expect(at('ref').y + 125).toBe(at('video').y + 222);
    });

    it('stacks fan-out targets in one column and keeps unconnected nodes on a row below', () => {
        const nodes = [node('a', 0, 0), node('b', 0, 0), node('c', 0, 0), node('lone', 0, 0)];
        const placed = arrangeNodesFlow(nodes, new Set(['a', 'b', 'c', 'lone']),
            [link('a', 'b'), link('a', 'c')], { x: 0, y: 0 }, 40, 60);
        const at = (id: string) => placed.find((n) => n.id === id)!;
        expect(at('b').x).toBe(290);
        expect(at('c').x).toBe(290);
        expect(at('c').y).toBe(at('b').y + 250 + 60);
        expect(at('lone').y).toBe(250 * 2 + 60 + 60);
    });

    it('survives a cycle', () => {
        const nodes = [node('a', 0, 0), node('b', 300, 0)];
        const placed = arrangeNodesFlow(nodes, new Set(['a', 'b']), [link('a', 'b'), link('b', 'a')]);
        expect(new Set(placed.map((n) => n.x)).size).toBe(2);
    });

    it('detects connections inside the selection only', () => {
        expect(hasConnectionsWithin(new Set(['a', 'b']), [link('a', 'x')])).toBe(false);
        expect(hasConnectionsWithin(new Set(['a', 'b']), [link('a', 'b')])).toBe(true);
    });

    it('arranges isolated nodes in a 5-column grid instead of a single horizontal strip', () => {
        const nodes = Array.from({ length: 7 }, (_, i) => node(`n${i}`, i * 400, 0, 200, 200));
        const placed = arrangeNodesFlow(nodes, new Set(nodes.map((n) => n.id)), [], { x: 10, y: 20 }, 50, 80);
        const at = (id: string) => placed.find((n) => n.id === id)!;
        expect([0, 1, 2, 3, 4].every((i) => at(`n${i}`).y === 20)).toBe(true);
        expect(at('n5')).toMatchObject({ x: 10, y: 20 + 200 + 80 });
        expect(at('n6')).toMatchObject({ x: 10 + 200 + 50, y: 20 + 200 + 80 });
    });

    it('honors orderedIds in arrangeNodesGrid', () => {
        const nodes = [node('c', 0, 0, 100, 100), node('a', 300, 0, 100, 100), node('b', 150, 0, 100, 100)];
        const placed = arrangeNodesGrid(nodes, new Set(['a', 'b', 'c']), { x: 0, y: 0, centerX: 200 }, 20, 2, 40, ['b', 'c', 'a']);
        const at = (id: string) => placed.find((n) => n.id === id)!;
        expect(at('b')).toMatchObject({ x: 0, y: 0 });
        expect(at('c')).toMatchObject({ x: 120, y: 0 });
        expect(at('a')).toMatchObject({ x: 0, y: 140 });
    });
});
