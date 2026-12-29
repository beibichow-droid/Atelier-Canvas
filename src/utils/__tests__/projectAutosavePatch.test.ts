import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
  PROJECT_AUTOSAVE_PATCH_VERSION,
  ProjectAutosaveDeltaTracker,
  applyProjectAutosavePatch,
  mergeProjectAutosavePatches,
  type ProjectAutosavePatch,
  type ProjectSnapshotLike,
} from '../projectAutosavePatch';

const node = (id: string, x: number) =>
  ({ id, type: 'text', x, y: 0, settings: {} }) as unknown as CanvasNode;

const snapshot = (nodes: CanvasNode[], snapshotId = 'base-1'): ProjectSnapshotLike => ({
  __snapshotId: snapshotId,
  nodes,
  connections: [],
  view: { x: 0, y: 0, zoom: 1 },
  groups: [],
  canvasTextBoxes: [],
  canvasDoodleStrokes: [],
});

const patch = (partial: Partial<ProjectAutosavePatch> = {}): ProjectAutosavePatch => ({
  version: PROJECT_AUTOSAVE_PATCH_VERSION,
  baseSnapshotId: 'base-1',
  updatedAt: 1,
  nodeCount: 1,
  upserts: [],
  deletedIds: [],
  ...partial,
});

describe('project autosave patch', () => {
  it('tracks only structurally changed nodes and collections', () => {
    const a = node('a', 0);
    const b = node('b', 0);
    const tracker = new ProjectAutosaveDeltaTracker();
    const base = snapshot([a, b]);
    tracker.reset(base);

    const moved = { ...a, x: 30 } as CanvasNode;
    const connections = [{ id: 'c1', from: 'a', to: 'b' }] as never[];
    const delta = tracker.capture({ ...base, nodes: [moved], connections });

    expect(delta?.upserts).toEqual([moved]);
    expect(delta?.deletedIds).toEqual(['b']);
    expect(delta?.connections).toBe(connections);
  });

  it('does not persist generation progress-only object churn', () => {
    const a = node('a', 0);
    const tracker = new ProjectAutosaveDeltaTracker();
    const base = snapshot([a]);
    tracker.reset(base);

    const progressOnly = { ...a, isGenerating: true } as CanvasNode;
    expect(tracker.capture({ ...base, nodes: [progressOnly] })).toBeNull();
  });

  it('merges repeated upserts and deletes with newest state winning', () => {
    const first = patch({ upserts: [node('a', 10), node('b', 0)] });
    const second = patch({
      updatedAt: 2,
      upserts: [node('a', 20)],
      deletedIds: ['b'],
    });

    const merged = mergeProjectAutosavePatches(first, second);
    expect(merged.upserts.map((item) => [item.id, item.x])).toEqual([['a', 20]]);
    expect(merged.deletedIds).toEqual(['b']);
  });

  it('replays a matching sidecar and ignores a stale snapshot id', () => {
    const base = snapshot([node('a', 0), node('b', 0)]);
    const currentPatch = patch({
      upserts: [node('a', 50), node('c', 10)],
      deletedIds: ['b'],
      view: { x: 100, y: 20, zoom: 0.8 },
    });

    const applied = applyProjectAutosavePatch(base, currentPatch);
    expect(applied.nodes.map((item) => item.id)).toEqual(['a', 'c']);
    expect(applied.nodes[0]?.x).toBe(50);
    expect(applied.view).toEqual({ x: 100, y: 20, zoom: 0.8 });

    const stale = applyProjectAutosavePatch(base, {
      ...currentPatch,
      baseSnapshotId: 'old-base',
    });
    expect(stale).toBe(base);
  });
});
