import { describe, expect, it } from 'vitest';
import type { Connection } from '../../types';
import {
    applyDenseConnectionMountPlan,
    BOX_SELECT_CONNECTION_HALVE_THRESHOLD,
} from '../connectionDensitySimplify';

const makeConnections = (count: number): Connection[] =>
    Array.from({ length: count }, (_, index) => ({
        id: `internal-${index}`,
        from: 'a',
        to: 'b',
    })) as Connection[];

const makeContext = (
    activeDragNodeIds?: ReadonlySet<string>,
) => ({
    selectedNodeId: null,
    selectedNodeIds: new Set(['a', 'b']),
    selectedConnectionId: null,
    connectingNodeIds: new Set<string>(),
    activeDragNodeIds,
});

describe('dense connection mount policy', () => {
    it.each(['flow', 'selected', 'connecting'] as const)(
        'keeps an outside %s edge when a different pair of nodes is selected',
        (reason) => {
            const connection = { id: 'outside', from: 'c', to: 'd' } as Connection;
            const mounted = applyDenseConnectionMountPlan([connection], {
                ...makeContext(),
                denseOverview: true,
                taskActiveConnectionIds: new Set(reason === 'flow' ? ['outside'] : []),
                selectedConnectionId: reason === 'selected' ? 'outside' : null,
                connectingNodeIds: new Set(reason === 'connecting' ? ['c'] : []),
            });
            expect(mounted.map(item => item.connection.id)).toEqual(['outside']);
        },
    );

    it('restores sparse mode at the production threshold', () => {
        expect(BOX_SELECT_CONNECTION_HALVE_THRESHOLD).toBe(28);
    });

    it('keeps every box-selection connection, same as idle browsing', () => {
        const connections = makeConnections(BOX_SELECT_CONNECTION_HALVE_THRESHOLD + 12);
        const mounted = applyDenseConnectionMountPlan(connections, makeContext());
        expect(mounted.length).toBe(connections.length);
    });

    it('does not promote every sparse edge when a box selection starts dragging', () => {
        const connections = makeConnections(BOX_SELECT_CONNECTION_HALVE_THRESHOLD + 12);
        const idle = applyDenseConnectionMountPlan(connections, makeContext());
        const dragging = applyDenseConnectionMountPlan(
            connections,
            makeContext(new Set(['a', 'b'])),
        );
        expect(dragging.map((item) => item.connection.id)).toEqual(
            idle.map((item) => item.connection.id),
        );
    });

    it('shows the dragged node incident edges without promoting unrelated sparse edges', () => {
        const hubConnections = Array.from({ length: 12 }, (_, index) => ({
            id: `hub-${index}`,
            from: 'hub',
            to: `leaf-${index}`,
        })) as Connection[];
        const backgroundConnections = Array.from(
            { length: BOX_SELECT_CONNECTION_HALVE_THRESHOLD + 20 },
            (_, index) => ({
                id: `bg-${index}`,
                from: `x-${index}`,
                to: `y-${index}`,
            }),
        ) as Connection[];
        const connections = [...hubConnections, ...backgroundConnections];
        const idleCtx = {
            selectedNodeId: null,
            selectedNodeIds: new Set<string>(),
            selectedConnectionId: null,
            connectingNodeIds: new Set<string>(),
        };
        const idle = applyDenseConnectionMountPlan(connections, idleCtx);
        const dragging = applyDenseConnectionMountPlan(connections, {
            ...idleCtx,
            activeDragNodeIds: new Set(['hub']),
            freezeMountedIds: new Set(idle.map((item) => item.connection.id)),
        });
        const draggingIds = new Set(dragging.map((item) => item.connection.id));
        const idleIds = new Set(idle.map((item) => item.connection.id));
        for (const conn of hubConnections) {
            expect(draggingIds.has(conn.id)).toBe(true);
        }
        for (const conn of backgroundConnections) {
            if (!idleIds.has(conn.id)) {
                expect(draggingIds.has(conn.id)).toBe(false);
            }
        }
        expect(dragging.length).toBe(connections.length);
    });

    it('keeps all intra-group connections in idle dense plan (no selection)', () => {
        const connections = makeConnections(BOX_SELECT_CONNECTION_HALVE_THRESHOLD + 20);
        const intraIds = new Set(connections.slice(0, 10).map((c) => c.id));
        const mounted = applyDenseConnectionMountPlan(connections, {
            selectedNodeId: null,
            selectedNodeIds: new Set<string>(),
            selectedConnectionId: null,
            connectingNodeIds: new Set<string>(),
            intraGroupConnectionIds: intraIds,
        });
        const mountedIds = new Set(mounted.map((m) => m.connection.id));
        for (const id of intraIds) expect(mountedIds.has(id)).toBe(true);
        expect(mounted.length).toBe(connections.length);
    });

    it('keeps viewport connections visible in dense overview', () => {
        const connections = makeConnections(BOX_SELECT_CONNECTION_HALVE_THRESHOLD + 20);
        const intraIds = new Set(connections.slice(0, 8).map((c) => c.id));
        const mounted = applyDenseConnectionMountPlan(connections, {
            selectedNodeId: null,
            selectedNodeIds: new Set<string>(),
            selectedConnectionId: null,
            connectingNodeIds: new Set<string>(),
            denseOverview: true,
            intraGroupConnectionIds: intraIds,
        });
        const mountedIds = new Set(mounted.map((m) => m.connection.id));
        for (const id of intraIds) expect(mountedIds.has(id)).toBe(true);
        expect(mounted.length).toBe(connections.length);
    });

    it('keeps intra-group connections even when selection-internal count exceeds spider-web threshold', () => {
        const connections = makeConnections(BOX_SELECT_CONNECTION_HALVE_THRESHOLD + 20);
        const intraIds = new Set(connections.slice(0, 15).map((c) => c.id));
        const mounted = applyDenseConnectionMountPlan(connections, {
            selectedNodeId: null,
            selectedNodeIds: new Set(['a', 'b']),
            selectedConnectionId: null,
            connectingNodeIds: new Set<string>(),
            intraGroupConnectionIds: intraIds,
        });
        const mountedIds = new Set(mounted.map((m) => m.connection.id));
        for (const id of intraIds) expect(mountedIds.has(id)).toBe(true);
        expect(mounted.length).toBe(connections.length);
    });

    it('mounts every connection when fullDisplay is on', () => {
        const connections = makeConnections(BOX_SELECT_CONNECTION_HALVE_THRESHOLD + 20);
        const mounted = applyDenseConnectionMountPlan(connections, {
            ...makeContext(),
            denseOverview: true,
            fullDisplay: true,
        });
        expect(mounted.length).toBe(connections.length);
    });
});
