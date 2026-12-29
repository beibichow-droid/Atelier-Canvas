import { bindWindowCaptureReleases } from '../canvasInteraction/canvasGestureWindowSession';

export type DragMoveSample = { clientX: number; clientY: number; buttons: number };
export type DragReleaseSample = { clientX: number; clientY: number; target: EventTarget | null };
type Ports = {
  target: EventTarget; now: () => number; dragging: () => boolean;
  captureValidity: () => () => boolean;
  move: (sample: DragMoveSample) => void; release: (sample?: DragReleaseSample) => void;
  shouldEnd: (event: MouseEvent) => boolean;
};

/** Owns native window listeners, not node geometry, document state or React state. */
export function createNodeDragWindowSession(p: Ports) {
  let attached = false, valid = () => false, unbindReleases: (() => void) | null = null;
  let lastPointer = { x: NaN, y: NaN, at: -Infinity };
  const detach = () => {
    if (!attached) return;
    attached = false;
    p.target.removeEventListener('mousemove', mouseMove);
    p.target.removeEventListener('pointermove', pointerMove, { capture: true });
    unbindReleases?.();
    unbindReleases = null;
  };
  const owns = () => {
    if (!attached) return false;
    if (!valid() || !p.dragging()) { detach(); return false; }
    return true;
  };
  const finish = (sample?: DragReleaseSample) => {
    if (!owns()) return;
    detach(); // A following compatibility mouseup cannot finish the same gesture twice.
    p.release(sample);
  };
  const mouseMove: EventListener = event => {
    if (!owns()) return;
    const e = event as MouseEvent, age = p.now() - lastPointer.at;
    if (lastPointer.x === e.clientX && lastPointer.y === e.clientY && age >= 0 && age < 12) return;
    if ((e.buttons & 1) === 0) { if (p.shouldEnd(e)) finish({ clientX: e.clientX, clientY: e.clientY, target: e.target }); return; }
    p.move({ clientX: e.clientX, clientY: e.clientY, buttons: e.buttons });
  };
  const pointerMove: EventListener = event => {
    if (!owns()) return;
    const e = event as PointerEvent;
    if (e.cancelable) e.preventDefault();
    lastPointer = { x: e.clientX, y: e.clientY, at: p.now() };
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) { if (p.shouldEnd(e)) finish({ clientX: e.clientX, clientY: e.clientY, target: e.target }); return; }
    p.move({ clientX: e.clientX, clientY: e.clientY, buttons: e.pointerType === 'mouse' ? e.buttons : 1 });
  };
  return {
    attach() {
      if (attached || !p.dragging()) return;
      valid = p.captureValidity(); if (!valid()) return;
      lastPointer = { x: NaN, y: NaN, at: -Infinity }; attached = true;
      p.target.addEventListener('mousemove', mouseMove, { passive: false });
      p.target.addEventListener('pointermove', pointerMove, { capture: true, passive: false });
      unbindReleases = bindWindowCaptureReleases(event => {
        const e = event as MouseEvent;
        finish(event.type === 'pointercancel' ? undefined : { clientX: e.clientX, clientY: e.clientY, target: e.target });
      }, p.target);
    },
    detach,
    owns,
  };
}
