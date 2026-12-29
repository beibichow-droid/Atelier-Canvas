import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';

type Receipt = { token: object; deliver: () => void };
type State = { nodes: CanvasNode[]; receipts: Receipt[] };
type Commit = <R>(reduce: (nodes: CanvasNode[]) => { nodes: CanvasNode[]; result: R }, receive: (result: R) => void) => void;
const commitKey = Symbol('canvas-document-commit');
type Writer = Dispatch<SetStateAction<CanvasNode[]>> & { [commitKey]?: Commit };

/** The existing React node state, with an optional post-commit acknowledgement port.
 * Receipts live outside nodes/settings and can never enter project serialization.
 */
export function useCanvasDocumentState(initial: CanvasNode[] | (() => CanvasNode[])) {
  const [state, setState] = useState<State>(() => ({ nodes: typeof initial === 'function' ? initial() : initial, receipts: [] }));
  const acknowledged = useRef<ReadonlySet<object>>(new Set());
  const delivered = useRef(new WeakSet<object>());
  const writer = useMemo(() => {
    const write: Writer = action => {
      // Capture an immutable pruning snapshot before scheduling; updater replay has no external effects.
      const prune = acknowledged.current;
      setState(previous => {
        const nodes = typeof action === 'function' ? action(previous.nodes) : action;
        if (nodes === previous.nodes) return previous;
        return { nodes, receipts: previous.receipts.filter(r => !prune.has(r.token)) };
      });
    };
    write[commitKey] = (reduce, receive) => {
      const token = {}, prune = acknowledged.current;
      setState(previous => {
        const { nodes, result } = reduce(previous.nodes);
        return { nodes, receipts: [...previous.receipts.filter(r => !prune.has(r.token)), { token, deliver: () => receive(result) }] };
      });
    };
    return write;
  }, []);
  useLayoutEffect(() => {
    acknowledged.current = new Set(state.receipts.map(r => r.token));
    for (const receipt of state.receipts) {
      if (delivered.current.has(receipt.token)) continue;
      delivered.current.add(receipt.token);
      try { receipt.deliver(); }
      catch (error) { console.error('Canvas document acknowledgement failed', error); }
    }
  }, [state]);
  return [state.nodes, writer] as const;
}

export function commitCanvasNodes<R>(writer: Dispatch<SetStateAction<CanvasNode[]>> | undefined,
  reduce: (nodes: CanvasNode[]) => { nodes: CanvasNode[]; result: R }, receive: (result: R) => void): boolean {
  const commit = (writer as Writer | undefined)?.[commitKey];
  if (!commit) return false;
  commit(reduce, receive); return true;
}

/** 文档 writer 可带提交回执。身份闸门套在同一支 writer 上，不另建节点状态源。 */
export function bindCanvasDocumentIdentity(
  writer: Dispatch<SetStateAction<CanvasNode[]>>,
  isCurrent: (nodes?: CanvasNode[]) => boolean,
): Dispatch<SetStateAction<CanvasNode[]>> {
  const commit = (writer as Writer)[commitKey];
  const gated: Writer = (action) => {
    if (!isCurrent()) return;
    return writer((previous) => !isCurrent(previous) ? previous
      : typeof action === 'function' ? action(previous) : action);
  };
  if (commit) {
    gated[commitKey] = (reduce, receive) => {
      if (!isCurrent()) return;
      commit(
        (nodes) => isCurrent(nodes) ? reduce(nodes) : { nodes, result: reduce(nodes).result },
        (result) => { if (isCurrent()) receive(result); },
      );
    };
  }
  return gated;
}
