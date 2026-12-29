import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../../../types';
import type { GenerationDocumentSession } from '../../../../app/generation/generationDocumentSession';
import { commitCanvasNodes } from '../../../../app/nodeCommands/useCanvasDocumentState';
import { mediaIdentity } from '../media/mediaDocument';
import type { EditImageLayerRecord as Layer } from '../inputImageEditImagePrimitives';
import { cloneLayers } from './layerChange';
import { checkedLayerChange } from './checkedLayerChange';
import { nodeLayers, type Change, type Outcome, type createEditLayerHistoryStore } from './editLayerHistoryStore';
import { reorderPanelLayers, setPanelLayerOpacity } from '../layerPanel/layerPanelCommands';

export type EditLayerPorts = { node: CanvasNode; document?: GenerationDocumentSession;
  setNodes?: Dispatch<SetStateAction<CanvasNode[]>>; updateNode: (id: string, patch: Partial<CanvasNode>) => void;
  onHistoryApplied?: () => void };
type Transform = (layers: Layer[]) => { layers: Layer[]; conflict: boolean };
const conflictMessage = '图层已被其他操作修改，本次操作未应用；撤销历史已保留。';

/** Semantic commands read the current document in the reducer; only receipts mutate history. */
export function createEditLayerCommands(get: () => EditLayerPorts, store: ReturnType<typeof createEditLayerHistoryStore>) {
  let gesture: { id: string; token: object } | null = null;
  const ready = (node = get().node) => (!get().document || get().document!.current().ready) && store.accepts(node);
  const dispatch = (source: CanvasNode, transform: Transform, kind: 'edit' | 'undo' | 'redo' | 'skip', change?: Change, group?: object,
    operationValid: () => boolean = () => true, settled?: (applied: boolean) => void) => {
    if (!ready(source) || !operationValid()) return false;
    const ports = get(), lease = ports.document?.lease(), identity = mediaIdentity(source);
    const valid = () => (!lease || lease.isCurrent()) && operationValid();
    const finish = store.begin(source, kind, change, group);
    const reduce = (nodes: CanvasNode[]): { nodes: CanvasNode[]; result: Outcome } => {
      if (!valid()) return { nodes, result: { before: [], after: [], ignored: true } };
      const index = nodes.findIndex(node => node.id === source.id && mediaIdentity(node) === identity);
      if (index < 0) return { nodes, result: { before: [], after: [], ignored: true } };
      const node = nodes[index], before = nodeLayers(node), next = transform(before);
      if (next.conflict) return { nodes, result: { before, after: before, error: conflictMessage } };
      if (next.layers === before) return { nodes, result: { before, after: before } };
      const result = nodes.slice(); result[index] = { ...node, settings: { ...node.settings, editImageLayers: next.layers } };
      return { nodes: result, result: { before, after: next.layers } };
    };
    const receive = (result: Outcome) => {
      // Once committed, keep its history even if a newer export starts before acknowledgement.
      // The reducer, not the receipt, decides whether an operation may change the document.
      finish(!lease || lease.isCurrent() ? result : { before: [], after: [], ignored: true });
      settled?.((!lease || lease.isCurrent()) && !result.error && !result.ignored && result.before !== result.after);
      if (valid() && mediaIdentity(get().node) === identity && !result.error && !result.ignored && result.before !== result.after && (kind === 'undo' || kind === 'redo')) get().onHistoryApplied?.();
    };
    if (!commitCanvasNodes(ports.setNodes, reduce, receive)) {
      // Standalone compatibility only; App uses the acknowledgement-capable writer.
      const planned = reduce([ports.node]);
      if (ports.setNodes) ports.setNodes(nodes => reduce(nodes).nodes);
      else if (planned.nodes[0] !== ports.node) ports.updateNode(source.id, { settings: planned.nodes[0].settings });
      receive(planned.result);
    }
    return true;
  };
  const delta = (before: Layer[], after: Layer[]): Transform => current => checkedLayerChange(current, before, after);
  const history = (direction: 'undo' | 'redo') => {
    gesture = null;
    if (!ready()) return false;
    const node = get().node, change = store.peek(node, direction); if (!change) return false;
    return dispatch(node, direction === 'undo' ? delta(change.after, change.before) : delta(change.before, change.after), direction, change);
  };
  return {
    commit(layers: Layer[], options?: { skipHistory?: boolean }) {
      gesture = null; const node = get().node;
      return dispatch(node, delta(cloneLayers(nodeLayers(node)), cloneLayers(layers)), options?.skipHistory ? 'skip' : 'edit');
    },
    append(source: CanvasNode, layer: Layer) { return dispatch(source, delta([], cloneLayers([layer])), 'edit'); },
    replaceContent(source: CanvasNode, layerId: string, expectedContent: string, content: string, valid: () => boolean): Promise<boolean> {
      return new Promise(resolve => {
        const accepted = dispatch(source, layers => {
          const index = layers.findIndex(layer => layer.id === layerId);
          if (index < 0 || layers[index].content !== expectedContent) return { layers, conflict: true };
          if (layers[index].content === content) return { layers, conflict: false };
          const next = layers.slice(); next[index] = { ...layers[index], content }; return { layers: next, conflict: false };
        }, 'edit', undefined, undefined, valid, resolve);
        if (!accepted) resolve(false);
      });
    },
    undo: () => history('undo'), redo: () => history('redo'),
    beginOpacityGesture(id: string) { if (gesture?.id !== id) gesture = { id, token: {} }; },
    endOpacityGesture() { gesture = null; },
    setOpacity(id: string, value: number) {
      const source = get().node, expected = nodeLayers(source).find(layer => layer.id === id);
      return dispatch(source, current => {
        const layer = current.find(layer => layer.id === id);
        if (!layer || !expected || layer.content !== expected.content) return { layers: current, conflict: true };
        return { layers: setPanelLayerOpacity(current, id, value), conflict: false };
      }, 'edit', undefined, gesture?.id === id ? gesture.token : undefined);
    },
    reorder(sourceId: string, targetId: string) {
      gesture = null;
      return dispatch(get().node, current => ({ layers: reorderPanelLayers(current, sourceId, targetId), conflict: false }), 'edit');
    },
  };
}
