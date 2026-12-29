import type { CanvasDoodleStroke, CanvasTextBox } from '../app/canvasDoodle';
import type { CanvasNode, Connection, NodeGroup, ViewState } from '../types';
import { isProgressOnlyNodeChange } from './nodesStructuralVersion';

export const PROJECT_AUTOSAVE_PATCH_FILENAME = 'autosave-patch.json';
export const PROJECT_AUTOSAVE_PATCH_VERSION = 1 as const;

/**
 * payload.json remains the compatible, compact snapshot. Autosave writes this
 * sidecar relative to that snapshot so a hot save never has to clone/stringify
 * the whole canvas.
 */
export interface ProjectAutosavePatch {
  version: typeof PROJECT_AUTOSAVE_PATCH_VERSION;
  baseSnapshotId: string;
  updatedAt: number;
  nodeCount: number;
  upserts: CanvasNode[];
  deletedIds: string[];
  connections?: Connection[];
  view?: ViewState;
  groups?: NodeGroup[];
  canvasTextBoxes?: CanvasTextBox[];
  canvasDoodleStrokes?: CanvasDoodleStroke[];
  persistFormat?: string;
  cacheDir?: string;
  assetIdToLocalPath?: Record<string, string>;
}

export interface ProjectAutosaveDelta {
  upserts: CanvasNode[];
  deletedIds: string[];
  connections?: Connection[];
  view?: ViewState;
  groups?: NodeGroup[];
  canvasTextBoxes?: CanvasTextBox[];
  canvasDoodleStrokes?: CanvasDoodleStroke[];
  nodeCount: number;
}

export interface ProjectAutosaveTrackableState {
  nodes: CanvasNode[];
  connections: Connection[];
  view: ViewState;
  groups: NodeGroup[];
  canvasTextBoxes: CanvasTextBox[];
  canvasDoodleStrokes: CanvasDoodleStroke[];
}

export interface ProjectSnapshotLike {
  __snapshotId?: string;
  nodes: CanvasNode[];
  connections: Connection[];
  view: ViewState;
  groups: NodeGroup[];
  canvasTextBoxes?: CanvasTextBox[];
  canvasDoodleStrokes?: CanvasDoodleStroke[];
  cacheDir?: string;
  assetIdToLocalPath?: Record<string, string>;
}

type TrackerBaseline = {
  nodeById: Map<string, CanvasNode>;
  connections: Connection[];
  viewKey: string;
  groups: NodeGroup[];
  canvasTextBoxes: CanvasTextBox[];
  canvasDoodleStrokes: CanvasDoodleStroke[];
};

function viewKey(view: ViewState): string {
  const x = Number.isFinite(view.x) ? view.x : 0;
  const y = Number.isFinite(view.y) ? view.y : 0;
  const zoom = Number.isFinite(view.zoom) && view.zoom > 0 ? view.zoom : 1;
  return `${x.toFixed(2)},${y.toFixed(2)},${zoom.toFixed(4)}`;
}

function toBaseline(state: ProjectAutosaveTrackableState): TrackerBaseline {
  return {
    nodeById: new Map(state.nodes.map((node) => [node.id, node])),
    connections: state.connections,
    viewKey: viewKey(state.view),
    groups: state.groups,
    canvasTextBoxes: state.canvasTextBoxes,
    canvasDoodleStrokes: state.canvasDoodleStrokes,
  };
}

/**
 * Tracks React structural sharing instead of serializing the full canvas to
 * discover dirtiness. Canvas mutations in this project replace changed node or
 * collection references; unchanged nodes retain their object identity.
 */
export class ProjectAutosaveDeltaTracker {
  private baseline: TrackerBaseline | null = null;

  reset(state: ProjectAutosaveTrackableState): void {
    this.baseline = toBaseline(state);
  }

  capture(state: ProjectAutosaveTrackableState): ProjectAutosaveDelta | null {
    if (!this.baseline) {
      this.reset(state);
      return null;
    }

    const currentIds = new Set<string>();
    const upserts: CanvasNode[] = [];
    for (const node of state.nodes) {
      currentIds.add(node.id);
      const previous = this.baseline.nodeById.get(node.id);
      if (previous !== node && (!previous || !isProgressOnlyNodeChange(previous, node))) {
        upserts.push(node);
      }
    }

    const deletedIds: string[] = [];
    for (const id of this.baseline.nodeById.keys()) {
      if (!currentIds.has(id)) deletedIds.push(id);
    }

    const connections = this.baseline.connections !== state.connections ? state.connections : undefined;
    const groups = this.baseline.groups !== state.groups ? state.groups : undefined;
    const canvasTextBoxes =
      this.baseline.canvasTextBoxes !== state.canvasTextBoxes ? state.canvasTextBoxes : undefined;
    const canvasDoodleStrokes =
      this.baseline.canvasDoodleStrokes !== state.canvasDoodleStrokes
        ? state.canvasDoodleStrokes
        : undefined;
    const view = this.baseline.viewKey !== viewKey(state.view) ? state.view : undefined;

    if (
      upserts.length === 0 &&
      deletedIds.length === 0 &&
      connections === undefined &&
      groups === undefined &&
      canvasTextBoxes === undefined &&
      canvasDoodleStrokes === undefined &&
      view === undefined
    ) {
      return null;
    }

    return {
      upserts,
      deletedIds,
      nodeCount: state.nodes.length,
      ...(connections !== undefined ? { connections } : {}),
      ...(groups !== undefined ? { groups } : {}),
      ...(canvasTextBoxes !== undefined ? { canvasTextBoxes } : {}),
      ...(canvasDoodleStrokes !== undefined ? { canvasDoodleStrokes } : {}),
      ...(view !== undefined ? { view } : {}),
    };
  }

  commit(state: ProjectAutosaveTrackableState): void {
    this.reset(state);
  }
}

function isPatch(value: unknown): value is ProjectAutosavePatch {
  if (!value || typeof value !== 'object') return false;
  const patch = value as Partial<ProjectAutosavePatch>;
  return (
    patch.version === PROJECT_AUTOSAVE_PATCH_VERSION &&
    typeof patch.baseSnapshotId === 'string' &&
    Array.isArray(patch.upserts) &&
    Array.isArray(patch.deletedIds)
  );
}

export function parseProjectAutosavePatch(text: string | null | undefined): ProjectAutosavePatch | null {
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return isPatch(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Merge two sidecars relative to the same snapshot; newest entity state wins. */
export function mergeProjectAutosavePatches(
  previous: ProjectAutosavePatch | null,
  incoming: ProjectAutosavePatch,
): ProjectAutosavePatch {
  if (!previous || previous.baseSnapshotId !== incoming.baseSnapshotId) return incoming;

  const upserts = new Map(previous.upserts.map((node) => [node.id, node]));
  const deleted = new Set(previous.deletedIds);
  for (const id of incoming.deletedIds) {
    upserts.delete(id);
    deleted.add(id);
  }
  for (const node of incoming.upserts) {
    deleted.delete(node.id);
    upserts.set(node.id, node);
  }

  return {
    ...previous,
    ...incoming,
    upserts: [...upserts.values()],
    deletedIds: [...deleted],
    assetIdToLocalPath: {
      ...(previous.assetIdToLocalPath || {}),
      ...(incoming.assetIdToLocalPath || {}),
    },
  };
}

/** Apply only when the sidecar belongs to the exact payload.json snapshot. */
export function applyProjectAutosavePatch<T extends Partial<ProjectSnapshotLike>>(
  snapshot: T,
  patch: ProjectAutosavePatch | null,
): T {
  if (!patch || !snapshot.__snapshotId || patch.baseSnapshotId !== snapshot.__snapshotId) {
    return snapshot;
  }

  const deleted = new Set(patch.deletedIds);
  const replacementById = new Map(patch.upserts.map((node) => [node.id, node]));
  const nodes: CanvasNode[] = [];
  for (const node of snapshot.nodes || []) {
    if (deleted.has(node.id)) continue;
    nodes.push(replacementById.get(node.id) || node);
    replacementById.delete(node.id);
  }
  nodes.push(...replacementById.values());

  return {
    ...snapshot,
    nodes,
    ...(patch.connections !== undefined ? { connections: patch.connections } : {}),
    ...(patch.view !== undefined ? { view: patch.view } : {}),
    ...(patch.groups !== undefined ? { groups: patch.groups } : {}),
    ...(patch.canvasTextBoxes !== undefined ? { canvasTextBoxes: patch.canvasTextBoxes } : {}),
    ...(patch.canvasDoodleStrokes !== undefined
      ? { canvasDoodleStrokes: patch.canvasDoodleStrokes }
      : {}),
    ...(patch.persistFormat !== undefined ? { persistFormat: patch.persistFormat } : {}),
    ...(patch.cacheDir !== undefined ? { cacheDir: patch.cacheDir } : {}),
    assetIdToLocalPath: {
      ...(snapshot.assetIdToLocalPath || {}),
      ...(patch.assetIdToLocalPath || {}),
    },
  } as T;
}

export function createProjectSnapshotId(): string {
  return `snapshot_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}
