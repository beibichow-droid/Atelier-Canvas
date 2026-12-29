import { describe, expect, it, vi } from 'vitest';
import {
    computeProductionZoneElementBounds,
    computeProductionZoneScreenBounds,
    stabilizeProductionZoneScreenValue,
    shouldRenderProductionZoneOverlay,
    type ProductionZoneElementLike,
} from '../canvasProductionZoneGeometry';

function elementRect(
    left: number,
    top: number,
    width: number,
    height: number,
    isConnected = true,
): ProductionZoneElementLike {
    return {
        isConnected,
        getBoundingClientRect: vi.fn(() => ({
            left,
            top,
            right: left + width,
            bottom: top + height,
            width,
            height,
        })),
    };
}

describe('canvas production zone geometry', () => {
    it('keeps fractional geometry while zooming and pixel-snaps only after settling', () => {
        expect(stabilizeProductionZoneScreenValue(120.3337, {
            interacting: true,
            devicePixelRatio: 2,
        })).toBe(120.334);
        expect(stabilizeProductionZoneScreenValue(120.3337, {
            interacting: false,
            devicePixelRatio: 2,
        })).toBe(120.5);
    });

    it('merges only the cached production nodes into one live screen rectangle', () => {
        const first = elementRect(120, 80, 160, 90);
        const second = elementRect(360, 210, 100, 140);

        expect(computeProductionZoneElementBounds([first, second])).toEqual({
            left: 120,
            top: 80,
            width: 340,
            height: 270,
        });
        expect(first.getBoundingClientRect).toHaveBeenCalledTimes(1);
        expect(second.getBoundingClientRect).toHaveBeenCalledTimes(1);
    });

    it('ignores detached and zero-sized cached elements', () => {
        const detached = elementRect(0, 0, 100, 100, false);
        const hidden = elementRect(20, 30, 0, 80);
        const visible = elementRect(40, 50, 10, 12);

        expect(computeProductionZoneElementBounds([detached, hidden, visible])).toEqual({
            left: 40,
            top: 50,
            width: 24,
            height: 24,
        });
        expect(detached.getBoundingClientRect).not.toHaveBeenCalled();
    });

    it('returns null when no cached element can be measured', () => {
        expect(computeProductionZoneElementBounds([])).toBeNull();
        expect(computeProductionZoneElementBounds([elementRect(0, 0, 0, 0)])).toBeNull();
    });

    it('maps world nodes through the live viewport instead of stale screen rectangles', () => {
        expect(computeProductionZoneScreenBounds({
            containerRect: { left: 80, top: 40 },
            view: { x: 20, y: 10, zoom: 2 },
            nodes: [
                { id: 'a', x: 100, y: 50, width: 40, height: 30 },
                { id: 'b', x: 200, y: 80, width: 20, height: 20 },
            ],
            nodeIds: ['a', 'b'],
        })).toEqual({
            left: 80 + 20 + 200,
            top: 40 + 10 + 100,
            width: 240,
            height: 100,
        });
    });

    it('prefers in-flight drag positions and hides the overlay on empty canvases', () => {
        expect(computeProductionZoneScreenBounds({
            containerRect: { left: 0, top: 0 },
            view: { x: 0, y: 0, zoom: 1 },
            nodes: [{ id: 'n1', x: 10, y: 10, width: 40, height: 40 }],
            nodeIds: ['n1'],
            livePosition: () => ({ x: 80, y: 60 }),
        })).toEqual({
            left: 80,
            top: 60,
            width: 40,
            height: 40,
        });
        expect(shouldRenderProductionZoneOverlay({
            projectId: 'p1',
            runProjectId: 'p1',
            nodeCount: 0,
            matchedNodeCount: 0,
        })).toBe(false);
        expect(shouldRenderProductionZoneOverlay({
            projectId: 'p1',
            runProjectId: 'p2',
            nodeCount: 3,
            matchedNodeCount: 1,
        })).toBe(false);
        expect(shouldRenderProductionZoneOverlay({
            projectId: null,
            runProjectId: 'p1',
            nodeCount: 3,
            matchedNodeCount: 1,
        })).toBe(false);
        expect(shouldRenderProductionZoneOverlay({
            projectId: 'p1',
            runProjectId: 'p1',
            nodeCount: 2,
            matchedNodeCount: 1,
        })).toBe(true);
    });

    it.each([100, 500, 1000])('uses the node index instead of scanning all %i canvas nodes', (count) => {
        const nodes = Array.from({ length: count }, (_, index) => ({
            id: `node-${index}`,
            x: index * 10,
            y: index * 4,
            width: 80,
            height: 60,
        }));
        const nodeById = new Map(nodes.map((node) => [node.id, node]));
        const guardedNodes = new Proxy(nodes, {
            get(target, property, receiver) {
                if (property === Symbol.iterator) throw new Error('full canvas scan');
                return Reflect.get(target, property, receiver);
            },
        });

        expect(() => computeProductionZoneScreenBounds({
            containerRect: { left: 0, top: 0 },
            view: { x: 0, y: 0, zoom: 1 },
            nodes: guardedNodes,
            nodeById,
            nodeIds: ['node-1', `node-${count - 1}`],
        })).not.toThrow();
    });
});
