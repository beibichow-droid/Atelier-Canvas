import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    buildBoxSelectCollapseAnimItems,
    buildBoxSelectExpandAnimItems,
    computeBoxSelectPileGeometry,
    isBoxSelectStackAnimNodeHidden,
    pileEntryTotalMs,
    pileStackTransform,
    pileUnstackTotalMs,
    resolveStackRestoreLayouts,
    setBoxSelectStackAnimNodeHidden,
} from '../boxSelectStackAnim';

function node(id: string, x: number, y: number): CanvasNode {
    return { id, type: 'gen-image', x, y, width: 100, height: 80, content: '' } as CanvasNode;
}

describe('boxSelectStackAnim pile', () => {
    it('uses the N4 poker-fan table: last slot is always the upright cover', () => {
        expect(pileStackTransform(1, 2, 1)).toEqual({ x: 0, y: 0, rotate: 0 });
        expect(pileStackTransform(0, 2, 1)).toEqual({ x: -14, y: 5, rotate: -3.5 });
        expect(pileStackTransform(2, 3, 1)).toEqual({ x: 0, y: 0, rotate: 0 });
    });

    it('lifts only the front card when expansion > 1', () => {
        expect(pileStackTransform(2, 3, 2).y).toBe(-8);
        expect(pileStackTransform(0, 3, 2).y).toBe(12);
    });

    it('caps text cover size to 320 like Qiaodoumayi', () => {
        const text = {
            id: 't',
            type: 'text-node',
            x: 0,
            y: 0,
            width: 800,
            height: 600,
            content: 'hello',
        } as CanvasNode;
        const geo = computeBoxSelectPileGeometry([text]);
        expect(geo.cover).toEqual({ width: 320, height: 240 });
    });

    it('places the pile at the union bbox center', () => {
        const geo = computeBoxSelectPileGeometry([node('a', 0, 0), node('b', 200, 40)]);
        expect(geo.center).toEqual({ x: 150, y: 60 });
        expect(geo.cover).toEqual({ width: 100, height: 80 });
    });

    it('flies collapse items from each node center into N4 slots, not a single point', () => {
        const items = buildBoxSelectCollapseAnimItems([node('a', 0, 0), node('b', 200, 40)]);
        expect(items).toHaveLength(2);
        expect(items[0].from).toMatchObject({ cx: 50, cy: 40, rotate: 0 });
        expect(items[1].from).toMatchObject({ cx: 250, cy: 80, rotate: 0 });
        expect(items[0].to.rotate).toBe(-3.5);
        expect(items[1].to.rotate).toBe(0);
        expect(items[0].to.cx).not.toBe(items[1].to.cx);
        expect(items[1].zIndex).toBeGreaterThan(items[0].zIndex);
    });

    it('unstacks from the fan back to restore layout centers', () => {
        const items = buildBoxSelectExpandAnimItems(
            {
                id: 'g1',
                name: '叠卡',
                color: '#fff',
                nodeIds: ['a', 'b'],
                stackRestoreLayout: [
                    { nodeId: 'a', x: 0, y: 0, width: 100, height: 80 },
                    { nodeId: 'b', x: 200, y: 40, width: 100, height: 80 },
                ],
                createdAt: 1,
                updatedAt: 1,
            },
            [node('a', 0, 0), node('b', 200, 40)],
            { width: 100, height: 80, centerX: 150, centerY: 60 },
        );
        expect(items[0].from.rotate).toBe(-3.5);
        expect(items[1].to).toMatchObject({ cx: 250, cy: 80, rotate: 0 });
        expect(items[1].staggerIndex).toBe(0);
    });

    it('shifts unstack targets by the pile drag delta so anim and commit land together', () => {
        const group = {
            id: 'g1',
            name: '叠卡',
            color: '#fff',
            nodeIds: ['a', 'b'],
            collapsedX: 250,
            collapsedY: 80,
            stackRestoreLayout: [
                { nodeId: 'a', x: 0, y: 0, width: 100, height: 80 },
                { nodeId: 'b', x: 200, y: 40, width: 100, height: 80 },
            ],
            createdAt: 1,
            updatedAt: 1,
        };
        const layouts = resolveStackRestoreLayouts(group, [node('a', 0, 0), node('b', 200, 40)], {
            x: 250,
            y: 80,
        });
        expect(layouts[0]).toMatchObject({ nodeId: 'a', x: 100, y: 20 });
        expect(layouts[1]).toMatchObject({ nodeId: 'b', x: 300, y: 60 });

        const items = buildBoxSelectExpandAnimItems(group, [node('a', 0, 0), node('b', 200, 40)], {
            width: 100,
            height: 80,
            centerX: 250,
            centerY: 80,
        });
        expect(items[1].to).toMatchObject({ cx: 350, cy: 100, rotate: 0 });
    });

    it('budgets entry/unstack with Qiaodoumayi durations', () => {
        expect(pileEntryTotalMs()).toBe(532);
        expect(pileUnstackTotalMs(3)).toBe(472);
    });

    it('keeps anim-hidden ids so React className can hide originals', () => {
        setBoxSelectStackAnimNodeHidden(['a', 'b'], true);
        expect(isBoxSelectStackAnimNodeHidden('a')).toBe(true);
        expect(isBoxSelectStackAnimNodeHidden('c')).toBe(false);
        setBoxSelectStackAnimNodeHidden(['a', 'b'], false);
        expect(isBoxSelectStackAnimNodeHidden('a')).toBe(false);
    });
});
