import { describe, expect, it, vi } from 'vitest';
import { createDoodleKeyboardCommands, type DoodleKeyboardBindings } from './doodleKeyboardCommands';
import type { CanvasDoodleStroke } from '../canvasDoodle';

const stroke = (id: string): CanvasDoodleStroke => ({ id, points: [], width: 2, color: '#000' });
function setup() {
    let selected = ['one', 'two', 'other'];
    const state: DoodleKeyboardBindings = { activeTool: 'doodle', subTool: 'brush',
        strokesRef: { current: [stroke('one'), stroke('two')] }, setStrokes: vi.fn(),
        setSelectedIds: update => { selected = typeof update === 'function' ? update(selected) : update; },
        setSubTool: vi.fn(), setBrushWidth: vi.fn(), setEraserWidth: vi.fn() };
    return { state, selected: () => selected, commands: createDoodleKeyboardCommands(() => state) };
}
describe('doodle document keyboard commands', () => {
    it('undo synchronously advances the ref, preserves other selections and never mutates source', () => {
        const f = setup(), before = f.state.strokesRef.current;
        expect(f.commands.tryConsumeUndoForDoodle()).toBe(true);
        expect(f.state.strokesRef.current).toEqual([before[0]]); expect(before).toHaveLength(2);
        expect(f.selected()).toEqual(['one', 'other']);
        expect(f.commands.tryConsumeUndoForDoodle()).toBe(true); expect(f.selected()).toEqual(['other']);
        expect(f.commands.tryConsumeUndoForDoodle()).toBe(false); expect(f.state.setStrokes).toHaveBeenCalledTimes(2);
    });
    it('reads replacement document refs, and does not consume undo outside doodle', () => {
        const f = setup(); f.state.activeTool = 'text'; expect(f.commands.tryConsumeUndoForDoodle()).toBe(false);
        f.state.strokesRef.current = [stroke('replacement')]; f.state.activeTool = 'doodle';
        expect(f.commands.tryConsumeUndoForDoodle()).toBe(true); expect(f.state.setStrokes).toHaveBeenCalledWith([]);
    });
    it('maps V/B/E, uses latest tool, and leaves composition or unknown keys alone', () => {
        const f = setup();
        for (const [key, tool] of [['V', 'select'], ['b', 'brush'], ['e', 'eraser']]) {
            expect(f.commands.tryConsumeDoodleSubToolKey({ key } as KeyboardEvent)).toBe(true);
            expect(f.state.setSubTool).toHaveBeenLastCalledWith(tool);
        }
        expect(f.commands.tryConsumeDoodleSubToolKey({ key: 'q' } as KeyboardEvent)).toBe(false);
        expect(f.commands.tryConsumeDoodleSubToolKey({ key: 'b', isComposing: true } as KeyboardEvent)).toBe(false);
        f.state.activeTool = 'select'; expect(f.commands.tryConsumeDoodleSubToolKey({ key: 'v' } as KeyboardEvent)).toBe(false);
    });
});
