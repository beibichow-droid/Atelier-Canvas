import { describe, expect, it, vi } from 'vitest';
import { createNodeDragWindowSession } from './createNodeDragWindowSession';
import { shouldEndNodeDragFromReleasedButtons } from '../../utils/canvasTouchTarget';

function fixture() {
  const target = new EventTarget(), move = vi.fn(), release = vi.fn();
  let dragging = true, ready = true, generation = 0, now = 100, touch = false;
  const add = vi.spyOn(target, 'addEventListener'), remove = vi.spyOn(target, 'removeEventListener');
  const session = createNodeDragWindowSession({ target, now: () => now, dragging: () => dragging,
    captureValidity: () => { const origin = generation; return () => ready && generation === origin; },
    move, release, shouldEnd: e => shouldEndNodeDragFromReleasedButtons(e, touch),
  });
  const emit = (type: string, props = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { clientX: 10, clientY: 20, buttons: 1, pointerType: 'mouse' }, props);
    target.dispatchEvent(event); return event;
  };
  return { session, target, move, release, add, remove, emit,
    dragging: (v: boolean) => { dragging = v; }, ready: (v: boolean) => { ready = v; },
    replace: () => generation++, clock: (value: number) => { now = value; }, touch: (v: boolean) => { touch = v; } };
}
describe('node drag window session', () => {
  it('attaches synchronously once and removes all five listeners', () => {
    const f = fixture(); f.session.attach(); f.session.attach(); expect(f.add).toHaveBeenCalledTimes(5);
    expect(f.add.mock.calls.filter(call => ['mouseup', 'pointerup', 'pointercancel'].includes(String(call[0]))).every(call => call[2] === true)).toBe(true);
    expect(f.session.owns()).toBe(true); f.session.detach(); f.session.detach(); expect(f.remove).toHaveBeenCalledTimes(5);
    f.emit('mousemove'); expect(f.move).not.toHaveBeenCalled();
  });
  it('does not attach without a live drag', () => {
    const f = fixture(); f.dragging(false); f.session.attach(); expect(f.add).not.toHaveBeenCalled();
  });
  it('does not attach to a loading or disposed document', () => {
    const f = fixture(); f.ready(false); f.session.attach(); expect(f.add).not.toHaveBeenCalled();
  });
  it('pointer movement prevents default and suppresses immediate compatibility mouse movement', () => {
    const f = fixture(); f.session.attach(); const event = f.emit('pointermove'); f.emit('mousemove');
    expect(event.defaultPrevented).toBe(true); expect(f.move).toHaveBeenCalledExactlyOnceWith({ clientX: 10, clientY: 20, buttons: 1 }); f.session.detach();
  });
  it('does not suppress different coordinates or a mouse fallback at 12ms', () => {
    const f = fixture(); f.session.attach(); f.emit('pointermove'); f.emit('mousemove', { clientX: 11 });
    f.clock(112); f.emit('mousemove'); expect(f.move).toHaveBeenCalledTimes(3); f.session.detach();
  });
  it.each(['touch', 'pen'])('%s pointer movement uses pressed buttons even when native buttons is zero', pointerType => {
    const f = fixture(); f.session.attach(); f.emit('pointermove', { pointerType, buttons: 0 });
    expect(f.move).toHaveBeenCalledExactlyOnceWith({ clientX: 10, clientY: 20, buttons: 1 }); expect(f.release).not.toHaveBeenCalled(); f.session.detach();
  });
  it('touch compatibility mouse movement must not finish dragging', () => {
    const f = fixture(); f.session.attach(); f.emit('mousemove', { buttons: 0, sourceCapabilities: { firesTouchEvents: true } });
    expect(f.release).not.toHaveBeenCalled(); expect(f.session.owns()).toBe(true); f.session.detach();
  });
  it('the existing global touch guard is respected', () => {
    const f = fixture(); f.touch(true); f.session.attach(); f.emit('mousemove', { buttons: 0 });
    expect(f.release).not.toHaveBeenCalled(); f.session.detach();
  });
  it.each(['mousemove', 'pointermove'])('%s with released mouse buttons preserves the drop location', type => {
    const f = fixture(); f.session.attach(); f.emit(type, { buttons: 0 }); f.emit('mouseup');
    expect(f.release).toHaveBeenCalledExactlyOnceWith({ clientX: 10, clientY: 20, target: f.target }); expect(f.session.owns()).toBe(false);
  });
  it.each(['mouseup', 'pointerup'])('%s forwards outside coordinates and releases only once', type => {
    const f = fixture(); f.session.attach(); f.emit(type, { clientX: -200, clientY: 2000 }); f.emit('mouseup'); f.emit('pointerup');
    expect(f.release).toHaveBeenCalledExactlyOnceWith({ clientX: -200, clientY: 2000, target: f.target }); expect(f.remove).toHaveBeenCalledTimes(5);
  });
  it('pointer cancellation ends the gesture without dropping into a target', () => {
    const f = fixture(); f.session.attach(); f.emit('pointercancel'); f.emit('mouseup');
    expect(f.release).toHaveBeenCalledExactlyOnceWith(undefined); expect(f.session.owns()).toBe(false);
  });
  it('stale window movement cannot act on an already-ended drag', () => {
    const f = fixture(); f.session.attach(); f.dragging(false); f.emit('mousemove'); expect(f.move).not.toHaveBeenCalled(); expect(f.release).not.toHaveBeenCalled(); expect(f.session.owns()).toBe(false);
  });
  it('old document events only detach, never write or release into the next project', () => {
    const f = fixture(); f.session.attach(); f.replace(); f.emit('pointermove'); f.emit('mouseup');
    expect(f.move).not.toHaveBeenCalled(); expect(f.release).not.toHaveBeenCalled(); expect(f.session.owns()).toBe(false);
  });
  it('a new gesture resets the compatibility deduplication window', () => {
    const f = fixture(); f.session.attach(); f.emit('pointermove'); f.emit('pointerup');
    f.session.attach(); f.emit('mousemove'); expect(f.move).toHaveBeenCalledTimes(2); f.session.detach();
  });
});
