import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import {
    isConnectionInBufferedViewport,
    shouldMountConnectionForViewport,
} from '../connectionViewportFilter';

const node = (id: string, x: number, y = 0): CanvasNode =>
    ({ id, type: 'gen-image', x, y, width: 100, height: 80 } as CanvasNode);

const conn: Connection = { id: 'c1', from: 'a', to: 'b' } as Connection;

const idleSelection = {
    selectedConnectionId: null as string | null,
    selectedNodeId: null as string | null,
    selectedNodeIds: new Set<string>(),
    connectingNodeIds: new Set<string>(),
};

describe('shouldMountConnectionForViewport', () => {
    const farContext = {
        view: { x: 0, y: 0, zoom: 1 },
        viewportWidth: 800,
        viewportHeight: 600,
        nodesMap: new Map([
            ['a', node('a', 4000)],
            ['b', node('b', 4300)],
        ]),
        ...idleSelection,
    };

    it('keeps offscreen edges mounted when the canvas is not culling', () => {
        expect(shouldMountConnectionForViewport(conn, { ...farContext, cullOffscreen: true })).toBe(false);
        expect(shouldMountConnectionForViewport(conn, { ...farContext, cullOffscreen: false })).toBe(true);
    });

    it('unmounts wires whose endpoints are both more than a screen outside the viewport', () => {
        const context = {
            view: { x: 0, y: 0, zoom: 1 },
            viewportWidth: 800,
            viewportHeight: 600,
            nodesMap: new Map([
                ['a', node('a', -3000)],
                ['b', node('b', 4000)],
            ]),
            ...idleSelection,
            cullOffscreen: true,
        };
        expect(shouldMountConnectionForViewport(conn, context)).toBe(false);
    });

    it('mounts when one endpoint intersects the viewport', () => {
        const context = {
            view: { x: 0, y: 0, zoom: 1 },
            viewportWidth: 800,
            viewportHeight: 600,
            nodesMap: new Map([
                ['a', node('a', 120)],
                ['b', node('b', 2400)],
            ]),
            ...idleSelection,
            cullOffscreen: true,
        };
        expect(shouldMountConnectionForViewport(conn, context)).toBe(true);
    });
});

describe('isConnectionInBufferedViewport', () => {
    const nodesMap = new Map([
        ['a', node('a', 0)],
        ['b', node('b', 400)],
    ]);

    it('does not mount from endpoint-bbox union alone', () => {
        expect(isConnectionInBufferedViewport(
            conn,
            { left: 150, top: 0, right: 250, bottom: 200 },
            nodesMap,
        )).toBe(false);
        expect(isConnectionInBufferedViewport(
            conn,
            { left: 0, top: 0, right: 80, bottom: 200 },
            nodesMap,
        )).toBe(true);
    });
});
