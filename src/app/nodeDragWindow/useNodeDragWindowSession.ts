import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent, MutableRefObject } from 'react';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { shouldEndNodeDragFromReleasedButtons } from '../../utils/canvasTouchTarget';
import { createNodeDragWindowSession } from './createNodeDragWindowSession';

export function useNodeDragWindowSession(p: {
  dragNodeId: string | null; dragNodeIdRef: MutableRefObject<string | null>;
  document: GenerationDocumentSession;
  move: (e: ReactMouseEvent<HTMLDivElement>) => void;
  release: (e?: ReactMouseEvent<HTMLDivElement>) => void;
}) {
  const latest = useRef(p);
  const active = useRef(false);
  useLayoutEffect(() => { latest.current = p; });
  const session = useMemo(() => createNodeDragWindowSession({
    target: window, now: () => performance.now(),
    dragging: () => active.current && Boolean(latest.current.dragNodeIdRef.current),
    captureValidity: () => latest.current.document.lease().isCurrent,
    move: sample => latest.current.move(sample as ReactMouseEvent<HTMLDivElement>),
    release: sample => latest.current.release(sample as ReactMouseEvent<HTMLDivElement> | undefined),
    shouldEnd: shouldEndNodeDragFromReleasedButtons,
  }), []);
  useLayoutEffect(() => {
    active.current = true;
    const off = p.document.subscribe(session.detach);
    return () => { active.current = false; off(); session.detach(); };
  }, [p.document, session]);
  useEffect(() => {
    // Immediate mousedown attachment already owns the gesture: do not reattach on its first React commit.
    if (p.dragNodeId) session.attach();
    else if (!p.dragNodeIdRef.current) session.detach();
  }, [p.dragNodeId, p.dragNodeIdRef, session]);
  return session;
}
