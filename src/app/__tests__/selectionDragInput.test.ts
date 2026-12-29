import { describe, expect, it, vi } from 'vitest';
import { attachSelectionDragInput } from '../selectionDrag/selectionDragInput';
describe('selection drag browser input adapter', () => {
    function setup() {
        const events = new Map<string, Function>();
        const target = { addEventListener: vi.fn((name, callback) => events.set(name, callback)), removeEventListener: vi.fn((name) => events.delete(name)) };
        const session = { finish: vi.fn(), move: vi.fn(), refreshAfterMount: vi.fn() };
        const detach = attachSelectionDragInput(session, target as unknown as Window);
        return { session, events, target, detach, send: (name: string, fields = {}) => events.get(name)?.(fields) };
    }
    it('captures release before canvas bubble handlers and removes every listener on finish', () => {
        const s = setup();
        expect(s.target.addEventListener).toHaveBeenCalledWith('mouseup', expect.any(Function), true);
        expect(s.target.addEventListener).toHaveBeenCalledWith('pointerup', expect.any(Function), true);
        s.detach(); expect(s.events.size).toBe(0);
    });
    it('uses mouse buttons=0 as missed-release recovery', () => {
        const s = setup(); s.send('mousemove', { buttons: 1, clientX: 30, clientY: 40 });
        s.send('mousemove', { buttons: 0, clientX: 70, clientY: 80 });
        expect(s.session.move).toHaveBeenCalledWith({ x: 30, y: 40 }); expect(s.session.finish).toHaveBeenCalledWith(true, { x: 70, y: 80 });
    });
    it('ignores emulated mouse moves after touch/pen input and settles at the touch release point', () => {
        const s = setup(); s.send('pointermove', { pointerType: 'touch', buttons: 1, clientX: 2, clientY: 3 });
        s.send('mousemove', { buttons: 1, clientX: 99, clientY: 99 });
        expect(s.session.move).toHaveBeenCalledOnce();
        s.send('pointermove', { pointerType: 'touch', buttons: 0, clientX: 4, clientY: 5 });
        expect(s.session.finish).toHaveBeenCalledWith(true, { x: 4, y: 5 });
    });
    it('blur/pointercancel use pending coordinates, not their often meaningless zero coordinates', () => {
        const s = setup(); s.send('pointercancel', { clientX: 0, clientY: 0 }); s.send('blur');
        expect(s.session.finish.mock.calls).toEqual([[true], [true]]);
    });
});
