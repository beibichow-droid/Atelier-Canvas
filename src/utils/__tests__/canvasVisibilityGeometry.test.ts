import { describe, expect, it } from 'vitest';
import {
    canvasVisibilityGeometryChanged,
    canvasVisibilityNodePayload,
    shouldMountCanvasNodeFromWorkerResult,
} from '../canvasVisibilityGeometry';
import type { CanvasNode } from '../../types';

const node = (overrides: Partial<CanvasNode> = {}): CanvasNode => ({
    id: 'node-1',
    type: 'input-image',
    x: 100,
    y: 80,
    width: 260,
    height: 200,
    content: '',
    ...overrides,
} as CanvasNode);

describe('canvas visibility geometry', () => {
    it('does not treat content-only node replacements as geometry changes', () => {
        const before = node();
        const snapshot = new Map([[before.id, canvasVisibilityNodePayload(before)]]);
        expect(canvasVisibilityGeometryChanged(snapshot, [node({ content: 'updated' })])).toBe(false);
        expect(canvasVisibilityGeometryChanged(snapshot, [node({ x: 101 })])).toBe(true);
    });

    it('keeps a current-viewport node mounted while the worker result is stale', () => {
        expect(shouldMountCanvasNodeFromWorkerResult(
            node(),
            new Set(),
            new Set(),
            { x: 0, y: 0, zoom: 1 },
            1280,
            720,
        )).toBe(true);
    });

    it('keeps forced nodes mounted without waiting for a worker round trip', () => {
        const offscreen = node({ x: 5000, y: 5000 });
        expect(shouldMountCanvasNodeFromWorkerResult(
            offscreen,
            new Set(),
            new Set([offscreen.id]),
            { x: 0, y: 0, zoom: 1 },
            1280,
            720,
        )).toBe(true);
    });

    it('still culls an offscreen node absent from both worker and force sets', () => {
        expect(shouldMountCanvasNodeFromWorkerResult(
            node({ x: 5000, y: 5000 }),
            new Set(),
            new Set(),
            { x: 0, y: 0, zoom: 1 },
            1280,
            720,
        )).toBe(false);
    });

    it('keeps a producing text-node or agent mounted even if the worker result is stale', () => {
        const runningText = node({
            id: 'text-1',
            type: 'text-node',
            x: 5000,
            y: 5000,
            settings: { textNodeIsAnalyzing: true },
        });
        const runningAgent = node({
            id: 'agent-1',
            type: 'custom-agent',
            x: 5000,
            y: 5000,
            settings: { _agentRunning: true },
        });
        const view = { x: 0, y: 0, zoom: 1 };
        expect(shouldMountCanvasNodeFromWorkerResult(runningText, new Set(), new Set(), view, 1280, 720)).toBe(true);
        expect(shouldMountCanvasNodeFromWorkerResult(runningAgent, new Set(), new Set(), view, 1280, 720)).toBe(true);
        expect(canvasVisibilityGeometryChanged(
            new Map([[runningAgent.id, canvasVisibilityNodePayload({ ...runningAgent, settings: {} })]]),
            [runningAgent],
        )).toBe(true);
    });
});
