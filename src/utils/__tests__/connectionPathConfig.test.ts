import { afterEach, describe, expect, it } from 'vitest';
import {
    buildConnectionPathD,
    NODE_FAN_STRAIGHT_LINE_THRESHOLD,
} from '../connectionPathConfig';
import {
    clearActiveNodeDragIds,
    setActiveNodeDragIds,
} from '../canvasDragState';

afterEach(() => {
    clearActiveNodeDragIds();
});

describe('connection path geometry policy', () => {
    it('keeps low-density idle edges curved', () => {
        const path = buildConnectionPathD(0, 10, 100, 40, {
            targetIncomingCount: NODE_FAN_STRAIGHT_LINE_THRESHOLD,
            fromNodeId: 'from',
            toNodeId: 'to',
        });
        expect(path).toContain(' C ');
    });

    it('keeps dense fan-in curved while idle', () => {
        const path = buildConnectionPathD(0, 10, 100, 40, {
            targetIncomingCount: NODE_FAN_STRAIGHT_LINE_THRESHOLD + 1,
            fromNodeId: 'from',
            toNodeId: 'to',
        });
        expect(path).toContain(' C ');
        expect(path).not.toContain(' L ');
    });

    it('uses straight touched edges for a multi-node drag only', () => {
        setActiveNodeDragIds(['from', 'peer']);
        const path = buildConnectionPathD(0, 10, 100, 40, {
            targetIncomingCount: 1,
            sourceOutgoingCount: 1,
            fromNodeId: 'from',
            toNodeId: 'to',
        });
        expect(path).toContain(' L ');

        clearActiveNodeDragIds();
        setActiveNodeDragIds(['from']);
        const singleDragPath = buildConnectionPathD(0, 10, 100, 40, {
            targetIncomingCount: 1,
            sourceOutgoingCount: 1,
            fromNodeId: 'from',
            toNodeId: 'to',
        });
        expect(singleDragPath).toContain(' C ');
    });

    it('keeps a dense fan-out curved while dragging a single source', () => {
        setActiveNodeDragIds(['from']);
        const path = buildConnectionPathD(0, 10, 100, 40, {
            targetIncomingCount: 1,
            sourceOutgoingCount: NODE_FAN_STRAIGHT_LINE_THRESHOLD + 1,
            fromNodeId: 'from',
            toNodeId: 'to',
        });
        expect(path).toContain(' C ');
        expect(path).not.toContain(' L ');
    });

    it('keeps a dense fan-in curved while dragging a single target', () => {
        setActiveNodeDragIds(['to']);
        const path = buildConnectionPathD(0, 10, 100, 40, {
            targetIncomingCount: NODE_FAN_STRAIGHT_LINE_THRESHOLD + 1,
            sourceOutgoingCount: 1,
            fromNodeId: 'from',
            toNodeId: 'to',
        });
        expect(path).toContain(' C ');
        expect(path).not.toContain(' L ');
    });

    it('keeps a low-density single-node drag curved', () => {
        setActiveNodeDragIds(['from']);
        const path = buildConnectionPathD(0, 10, 100, 40, {
            targetIncomingCount: 1,
            sourceOutgoingCount: NODE_FAN_STRAIGHT_LINE_THRESHOLD,
            fromNodeId: 'from',
            toNodeId: 'to',
        });
        expect(path).toContain(' C ');
        expect(path).not.toContain(' L ');
    });

});
