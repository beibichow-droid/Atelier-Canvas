import { describe, expect, it, vi } from 'vitest';
import { bindConnectionBoundary } from './connectionBoundary';
function setup() {
  const window = new EventTarget(), document = new EventTarget(), cancel = vi.fn();
  let sticky = false;
  const bounds = vi.fn((): { left: number; right: number; top: number; bottom: number } | undefined => ({ left: 0, right: 100, top: 0, bottom: 100 }));
  const cleanup = bindConnectionBoundary({ window, document, cancel, bounds, stickyMenu: () => sticky });
  const event = (type: string, x = 50, y = 50, extra = {}) => Object.assign(new Event(type), { clientX: x, clientY: y }, extra);
  return { window, document, cancel, bounds, cleanup, event, sticky: (v: boolean) => { sticky = v; } };
}
describe('connection gesture window boundary', () => {
  it('preserves inside and edge releases', () => {
    const p = setup(); p.window.dispatchEvent(p.event('mouseup', 0, 100)); p.window.dispatchEvent(p.event('pointerup'));
    expect(p.cancel).not.toHaveBeenCalled(); p.cleanup();
  });
  it.each(['mouseup', 'pointerup'])('cancels outside %s', type => {
    const p = setup(); p.window.dispatchEvent(p.event(type, 101)); expect(p.cancel).toHaveBeenCalledOnce(); p.cleanup();
  });
  it('cancels when canvas no longer exists', () => {
    const p = setup(); p.bounds.mockReturnValue(undefined); p.window.dispatchEvent(p.event('mouseup')); expect(p.cancel).toHaveBeenCalledOnce(); p.cleanup();
  });
  it('uses live sticky menu state and avoids layout reads', () => {
    const p = setup(); p.sticky(true); p.window.dispatchEvent(p.event('mouseup', 200)); p.window.dispatchEvent(p.event('blur'));
    p.document.dispatchEvent(p.event('mouseleave')); expect(p.cancel).not.toHaveBeenCalled(); expect(p.bounds).not.toHaveBeenCalled();
    p.sticky(false); p.window.dispatchEvent(p.event('blur')); expect(p.cancel).toHaveBeenCalledOnce(); p.cleanup();
  });
  it('preserves release on the connection drop menu itself', () => {
    const p = setup(); const e = p.event('mouseup', 200);
    Object.defineProperty(e, 'target', { value: { closest: () => ({}) } });
    p.window.dispatchEvent(e); expect(p.cancel).not.toHaveBeenCalled(); p.cleanup();
  });
  it('only cancels actual document exit', () => {
    const p = setup(); p.document.dispatchEvent(p.event('mouseleave', 0, 0, { relatedTarget: {} })); expect(p.cancel).not.toHaveBeenCalled();
    p.document.dispatchEvent(p.event('mouseleave')); expect(p.cancel).toHaveBeenCalledOnce(); p.cleanup();
  });
  it('removes every listener and tolerates repeated cleanup', () => {
    const p = setup(); p.cleanup(); p.cleanup();
    for (const type of ['mouseup', 'pointerup', 'blur']) p.window.dispatchEvent(p.event(type, 200));
    p.document.dispatchEvent(p.event('mouseleave')); expect(p.cancel).not.toHaveBeenCalled();
  });
});
