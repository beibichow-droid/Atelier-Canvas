import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CanvasNode } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { useShiftKey } from '../../hooks/useShiftKey';
import { useMultiImageSelection } from '../../hooks/useMultiImageSelection';
import { useReverseBatchSelection } from '../../hooks/useReverseBatchSelection';
import { batchConnectionMode, selectBatchConnectionBounds, selectBoxBatchSourceIds } from './batchSelection';
import { keepsBatchConnectionPreview, shouldClearBatchPreview, type BatchConnectionMenu } from './batchConnectionLifecycle';

type Point = { x: number; y: number };
type Mode = 'forward' | 'reverse' | null;
type Ports = {
  document: GenerationDocumentSession; nodes: CanvasNode[]; selectedNodeIds: Set<string>;
  selecting: boolean; showBoxBounds: boolean; menu: BatchConnectionMenu;
  projectPointer: (point: Point) => Point | null; clearPreview: () => void;
};

/** Owns candidate direction and lifecycle, not document edges or the actual wire-drag session. */
export function useBatchConnectionController(p: Ports) {
  const shiftPressed = useShiftKey(), latest = useRef(p), mounted = useRef(false);
  const [mode, setMode] = useState<Mode>(null), modeRef = useRef<Mode>(null);
  const client = useRef<Point | null>(null), world = useRef<Point | null>(null);
  const epoch = useSyncExternalStore(p.document.subscribe, () => p.document.current().token);
  const lease = useMemo(() => p.document.lease(), [p.document, epoch]);
  useLayoutEffect(() => { latest.current = p; });
  const changeMode = useCallback((next: Mode) => {
    if (modeRef.current === next) return;
    modeRef.current = next; setMode(next);
  }, []);
  const reset = useCallback(() => {
    client.current = null; world.current = null; changeMode(null);
  }, [changeMode]);
  useLayoutEffect(() => {
    mounted.current = true;
    const off = p.document.subscribe(() => { reset(); latest.current.clearPreview(); });
    return () => { mounted.current = false; off(); client.current = null; world.current = null; };
  }, [p.document, reset]);
  const sync = useCallback((overrideSelectedIds?: string[]) => {
    if (!mounted.current || !lease.isCurrent() || !shiftPressed) return;
    const current = latest.current;
    // A just-completed box selection supplies IDs before its React selection state commits.
    if (!overrideSelectedIds && current.selecting) return;
    const selection = selectBatchConnectionBounds(current.nodes, overrideSelectedIds ?? [...current.selectedNodeIds]);
    if (!selection) return;
    const projected = client.current ? current.projectPointer(client.current) : world.current;
    if (projected) world.current = projected;
    changeMode(batchConnectionMode(selection.bounds, projected?.x));
  }, [lease, shiftPressed, changeMode]);
  const sticky = keepsBatchConnectionPreview(p.menu);
  useEffect(() => {
    if (!shiftPressed || !p.selectedNodeIds.size || !lease.isCurrent()) changeMode(null);
    else sync();
  }, [shiftPressed, p.nodes, p.selectedNodeIds, p.selecting, lease, sync, changeMode]);
  const wasShiftPressed = useRef(shiftPressed);
  useEffect(() => {
    const previous = wasShiftPressed.current; wasShiftPressed.current = shiftPressed;
    if (shouldClearBatchPreview(previous, shiftPressed, !p.selectedNodeIds.size, sticky)) latest.current.clearPreview();
  }, [shiftPressed, p.selectedNodeIds, sticky]);

  const forwardSelection = useMultiImageSelection({ nodes: p.nodes, selectedNodeIds: p.selectedNodeIds,
    isActive: mode === 'forward' && !p.showBoxBounds });
  const reverseSelection = useReverseBatchSelection({ nodes: p.nodes, selectedNodeIds: p.selectedNodeIds, isActive: mode === 'reverse' });
  const boxSourceIds = useMemo(() => selectBoxBatchSourceIds(p.nodes, p.selectedNodeIds, p.showBoxBounds),
    [p.nodes, p.selectedNodeIds, p.showBoxBounds]);
  const candidateEnabled = lease.isCurrent() && !p.selecting && shiftPressed && p.selectedNodeIds.size >= 2;
  const pointer = useMemo(() => ({ client, world, candidateEnabled }), [candidateEnabled]);
  return { forwardSelection, reverseSelection, boxSourceIds, reverseActive: mode === 'reverse', sync, reset, pointer };
}
