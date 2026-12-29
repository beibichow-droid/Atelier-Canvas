import { describe, expect, it } from 'vitest';
import {
    advanceCanvasAgentGenLayout,
    canChainCanvasAgentGenLayout,
    createCanvasAgentAutoLayoutState,
    resolveCanvasAgentCreatedNodeSize,
    resolveCanvasAgentCollisionAwarePosition,
    resolveCanvasAgentAutoPosition,
    resolveCanvasAgentLayoutAnchor,
    resolveCanvasAgentNextFreeGenSlot,
    resolveCanvasAgentNextFreeGenX,
    resolveCanvasAgentSeriesStartY,
} from '../canvasAgentAutoLayout';
import { ELEMENT_X_GAP, ELEMENT_Y_GAP } from '../canvasAgentTaskShape';

describe('resolveCanvasAgentCreatedNodeSize', () => {
    it('treats output pixels as aspect ratio, not giant canvas dimensions', () => {
        expect(
            resolveCanvasAgentCreatedNodeSize({
                type: 'gen-image',
                defaultWidth: 250,
                defaultHeight: 250,
                requestedWidth: 1920,
                requestedHeight: 1080,
            }),
        ).toEqual({ width: 360, height: 203 });
    });

    it('keeps normal default media nodes unchanged when no size was requested', () => {
        expect(
            resolveCanvasAgentCreatedNodeSize({
                type: 'gen-image',
                defaultWidth: 250,
                defaultHeight: 250,
            }),
        ).toEqual({ width: 250, height: 250 });
    });
});

describe('resolveCanvasAgentSeriesStartY', () => {
    it('vertically centers a 4-row stack on the source node', () => {
        const startY = resolveCanvasAgentSeriesStartY({
            sourceY: 100,
            sourceHeight: 220,
            itemCount: 4,
            columns: 1,
            nodeHeight: 220,
            gapY: 76,
        });
        // stack = 4*220 + 3*76 = 1108; center offset = (220-1108)/2 = -444
        expect(startY).toBe(100 - 444);
    });

    it('respects explicitY', () => {
        expect(
            resolveCanvasAgentSeriesStartY({
                sourceY: 100,
                sourceHeight: 220,
                itemCount: 4,
                columns: 1,
                nodeHeight: 220,
                gapY: 76,
                explicitY: 33,
            }),
        ).toBe(33);
    });
});

describe('resolveCanvasAgentLayoutAnchor', () => {
    it('prefers selected media node over viewport center', () => {
        expect(
            resolveCanvasAgentLayoutAnchor({
                viewportCenter: { x: 0, y: 0 },
                selectedNode: { type: 'input-image', x: 10, y: 20, width: 200, height: 100 },
            }),
        ).toEqual({ x: 10 + 200 + ELEMENT_X_GAP, y: 20 + 50 });
    });
});

describe('resolveCanvasAgentAutoPosition', () => {
    it('places first gen node centered on anchorY', () => {
        const state = createCanvasAgentAutoLayoutState();
        const pos = resolveCanvasAgentAutoPosition(state, {
            type: 'gen-image',
            nodeWidth: 220,
            nodeHeight: 220,
            anchorX: 500,
            anchorY: 400,
        });
        expect(pos.x).toBe(500);
        expect(pos.y).toBe(400 - 110);
    });

    it('places independent generation tasks left-to-right in API order', () => {
        const state = createCanvasAgentAutoLayoutState();
        const first = resolveCanvasAgentAutoPosition(state, {
            type: 'gen-image',
            nodeWidth: 360,
            nodeHeight: 203,
            anchorX: 500,
            anchorY: 400,
        });
        const second = resolveCanvasAgentAutoPosition(state, {
            type: 'gen-image',
            nodeWidth: 360,
            nodeHeight: 203,
            anchorX: 500,
            anchorY: 400,
        });
        expect(second.x).toBe(first.x + 360 + ELEMENT_X_GAP);
        expect(second.y).toBe(first.y);
    });

    it('wraps the 6th independent generation card onto a new row', () => {
        const state = createCanvasAgentAutoLayoutState();
        const placed = Array.from({ length: 6 }, () => resolveCanvasAgentAutoPosition(state, {
            type: 'gen-image',
            nodeWidth: 250,
            nodeHeight: 250,
            anchorX: 100,
            anchorY: 200,
        }));
        expect(placed[4].y).toBe(placed[0].y);
        expect(placed[5].x).toBe(placed[0].x);
        expect(placed[5].y).toBe(placed[0].y + 250 + ELEMENT_Y_GAP);
    });

    it('starts the gen lane after existing cards instead of stacking on them', () => {
        const state = createCanvasAgentAutoLayoutState();
        const pos = resolveCanvasAgentAutoPosition(state, {
            type: 'gen-image',
            nodeWidth: 360,
            nodeHeight: 203,
            anchorX: 332,
            anchorY: 140,
            nodes: [
                { type: 'input-image', x: 50, y: 40, width: 250, height: 250 },
                { type: 'gen-image', x: 332, y: 40, width: 360, height: 203 },
                { type: 'gen-image', x: 724, y: 40, width: 360, height: 203 },
            ],
        });
        expect(pos.x).toBe(724 + 360 + ELEMENT_X_GAP);
        expect(pos.y).toBe(40);
    });
});

describe('resolveCanvasAgentNextFreeGenX', () => {
    it('keeps the preferred x when the gen lane is empty', () => {
        expect(resolveCanvasAgentNextFreeGenX({
            preferredX: 282,
            nodes: [{ type: 'input-image', x: 0, y: 0, width: 250, height: 250 }],
        })).toBe(282);
    });

    it('advances past the rightmost gen card by its real width plus the gap', () => {
        expect(resolveCanvasAgentNextFreeGenX({
            preferredX: 282,
            nodes: [
                { type: 'gen-image', x: 282, y: 40, width: 444, height: 250 },
                { type: 'gen-image', x: 200, y: 40, width: 250, height: 250 },
            ],
        })).toBe(282 + 444 + ELEMENT_X_GAP);
    });
});

describe('resolveCanvasAgentNextFreeGenSlot', () => {
    it('wraps the 6th card under the first of the row', () => {
        const row = [0, 1, 2, 3, 4].map((index) => ({
            type: 'gen-image' as const,
            x: 100 + index * (250 + ELEMENT_X_GAP),
            y: 40,
            width: 250,
            height: 250,
        }));
        expect(resolveCanvasAgentNextFreeGenSlot({
            preferred: { x: 100, y: 40 },
            nodes: row,
        })).toEqual({ x: 100, y: 40 + 250 + ELEMENT_Y_GAP });
    });
});

describe('advanceCanvasAgentGenLayout', () => {
    it('chains the next card from the committed width, not a 250 placeholder', () => {
        const state = createCanvasAgentAutoLayoutState();
        advanceCanvasAgentGenLayout(state, { x: 332, y: 40, width: 360 });
        expect(state.nextGenX).toBe(332 + 360 + ELEMENT_X_GAP);
        expect(state.anchorY).toBe(40);
        expect(state.initialized).toBe(true);
    });
});

describe('resolveCanvasAgentCollisionAwarePosition', () => {
    it('keeps a downstream node close to the right when nearby tall agents block the first slot', () => {
        const anchor = { id: 'source', x: 2419, y: 1067, width: 448, height: 250 };
        const rightAgent = { x: 3180, y: 294, width: 620, height: 800 };
        const lowerAgent = { x: 2128, y: 1413, width: 620, height: 800 };
        expect(resolveCanvasAgentCollisionAwarePosition({
            preferred: { x: anchor.x + anchor.width + ELEMENT_X_GAP, y: anchor.y },
            nodeWidth: 250, nodeHeight: 250, anchor,
            keepRightOfAnchor: true,
            nodes: [anchor, rightAgent, lowerAgent],
        })).toEqual({ x: 2931, y: 294 + 800 + ELEMENT_X_GAP + 40 });
    });

    it('uses the nearer space above a right-hand obstacle instead of dropping below the source', () => {
        const anchor = { id: 'source', x: 100, y: 300, width: 250, height: 250 };
        expect(resolveCanvasAgentCollisionAwarePosition({
            preferred: { x: 414, y: 300 }, nodeWidth: 250, nodeHeight: 250, anchor,
            keepRightOfAnchor: true,
            nodes: [anchor, { x: 414, y: 500, width: 250, height: 250 }],
        })).toEqual({ x: 414, y: 500 - 250 - ELEMENT_X_GAP - 40 });
    });

    it('falls below the selected reference when the right-hand lane is occupied', () => {
        const anchor = { id: 'style', type: 'input-image', x: 300, y: 100, width: 250, height: 250 };
        const occupiedRight = { id: 'old-output', type: 'gen-image', x: 620, y: 100, width: 360, height: 203 };
        expect(resolveCanvasAgentCollisionAwarePosition({
            preferred: { x: 640, y: 123 },
            nodeWidth: 360,
            nodeHeight: 203,
            anchor,
            nodes: [anchor, occupiedRight],
        })).toEqual({ x: 300, y: 100 + 250 + ELEMENT_Y_GAP });
    });

    it('slides right past a non-generated node instead of landing on it', () => {
        const blocker = { id: 'note', type: 'text-node', x: 500, y: 100, width: 300, height: 200 };
        expect(resolveCanvasAgentCollisionAwarePosition({
            preferred: { x: 520, y: 120 }, nodeWidth: 250, nodeHeight: 250, nodes: [blocker],
        })).toEqual({ x: 500 + 300 + ELEMENT_X_GAP, y: 120 });
    });
});

describe('agent gen chain across separate create calls', () => {
    it('fills a row of 5 left-to-right before wrapping, even with commit-time advances', () => {
        const state = createCanvasAgentAutoLayoutState();
        const nodes: Array<{ id: string; type: string; x: number; y: number; width: number; height: number }> = [];
        for (let index = 0; index < 6; index += 1) {
            const pos = resolveCanvasAgentAutoPosition(state, {
                type: 'gen-image', nodeWidth: 250, nodeHeight: index === 1 ? 444 : 250,
                anchorX: 100, anchorY: 225, nodes,
            });
            const node = { id: `g${index}`, type: 'gen-image', ...pos, width: 250, height: index === 1 ? 444 : 250 };
            nodes.push(node);
            advanceCanvasAgentGenLayout(state, node);
        }
        expect(nodes.slice(0, 5).map((node) => node.y)).toEqual([100, 100, 100, 100, 100]);
        expect(nodes.slice(0, 5).map((node) => node.x)).toEqual([0, 1, 2, 3, 4].map((i) => 100 + i * (250 + ELEMENT_X_GAP)));
        // The tall card sets the row height, so the next row clears it.
        expect(nodes[5]).toMatchObject({ x: 100, y: 100 + 444 + ELEMENT_Y_GAP });
        expect(canChainCanvasAgentGenLayout(state, nodes)).toBe(true);
    });

    it('stops chaining once the user moves the last card', () => {
        const state = createCanvasAgentAutoLayoutState();
        advanceCanvasAgentGenLayout(state, { id: 'g0', x: 0, y: 0, width: 250 });
        expect(canChainCanvasAgentGenLayout(state, [{ id: 'g0', x: 900, y: 0, width: 250 }])).toBe(false);
    });

    it('does not jump to a distant gen row', () => {
        expect(resolveCanvasAgentNextFreeGenSlot({
            preferred: { x: 400, y: 100 },
            nodes: [{ type: 'gen-image', x: 2000, y: 1200, width: 250, height: 250 }],
        })).toEqual({ x: 400, y: 100 });
    });

    it('wraps 12 separate fresh-layoutState MCP calls into a 5+5+2 grid instead of a single horizontal strip', () => {
        const nodes: Array<{ id: string; type: string; x: number; y: number; width: number; height: number }> = [
            { id: 'anchor', type: 'input-image', x: 100, y: 100, width: 250, height: 250 },
        ];
        for (let index = 0; index < 12; index += 1) {
            const state = createCanvasAgentAutoLayoutState();
            const anchor = resolveCanvasAgentLayoutAnchor({
                viewportCenter: { x: 0, y: 0 },
                nodes,
            });
            const pos = resolveCanvasAgentAutoPosition(state, {
                type: 'gen-image',
                nodeWidth: 250,
                nodeHeight: 250,
                anchorX: anchor.x,
                anchorY: anchor.y,
                nodes,
            });
            nodes.push({ id: `g${index}`, type: 'gen-image', ...pos, width: 250, height: 250 });
        }
        const gens = nodes.slice(1);
        const startX = gens[0].x;
        const row0Y = gens[0].y;
        expect(gens.slice(0, 5).map((n) => n.y)).toEqual([row0Y, row0Y, row0Y, row0Y, row0Y]);
        expect(gens[5].x).toBe(startX);
        expect(gens[5].y).toBe(row0Y + 250 + ELEMENT_Y_GAP);
        expect(gens.slice(5, 10).map((n) => n.y)).toEqual(Array(5).fill(gens[5].y));
        expect(gens[10].x).toBe(startX);
        expect(gens[10].y).toBe(gens[5].y + 250 + ELEMENT_Y_GAP);
        expect(gens[11].y).toBe(gens[10].y);
    });

    it('wraps 12 calls sharing the same preferred anchor into 5+5+2 non-overlapping rows', () => {
        const nodes: Array<{ id: string; type: string; x: number; y: number; width: number; height: number }> = [];
        const preferred = { x: 400, y: 100 };
        for (let index = 0; index < 12; index += 1) {
            const pos = resolveCanvasAgentNextFreeGenSlot({
                preferred,
                nodeWidth: 250,
                nodeHeight: 250,
                nodes,
            });
            nodes.push({ id: `s${index}`, type: 'gen-image', ...pos, width: 250, height: 250 });
        }
        expect(nodes.slice(0, 5).every((n) => n.y === 100)).toBe(true);
        expect(nodes[5]).toMatchObject({ x: 400, y: 100 + 250 + ELEMENT_Y_GAP });
        expect(nodes.slice(5, 10).every((n) => n.y === nodes[5].y)).toBe(true);
        expect(nodes[10]).toMatchObject({ x: 400, y: nodes[5].y + 250 + ELEMENT_Y_GAP });
        expect(nodes[11]).toMatchObject({ x: 400 + 250 + ELEMENT_X_GAP, y: nodes[10].y });
    });
});
