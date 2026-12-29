import type { DoodleKeyboardBindings } from './doodleKeyboardCommands';
import { consumeShortcut, isEditingShortcutTarget } from './keyboardEventPolicy';

type WidthBindings = Pick<DoodleKeyboardBindings, 'activeTool' | 'subTool' | 'setBrushWidth' | 'setEraserWidth'>;
export type WidthTimers = { every: (callback: () => void, ms: number) => number; clear: (id: number) => void };

function widthDirection(event: KeyboardEvent): 1 | -1 | null {
    if (event.code === 'Equal' || event.code === 'NumpadAdd' || event.key === '+') return 1;
    if (event.code === 'Minus' || event.code === 'NumpadSubtract') return -1;
    return null;
}

/** A held key is transient interaction state, never React state or document history. */
export function createDoodleWidthShortcut(read: () => WidthBindings, timers: WidthTimers) {
    let timer: number | null = null;
    const cancel = () => { if (timer !== null) timers.clear(timer); timer = null; };
    const eligible = () => {
        const r = read();
        return r.activeTool === 'doodle' && (r.subTool === 'brush' || r.subTool === 'eraser');
    };
    const step = (direction: 1 | -1) => {
        if (!eligible()) { cancel(); return; }
        const r = read();
        if (r.subTool === 'brush') r.setBrushWidth(width => Math.max(1, Math.min(16, Math.round((width + direction * 0.5) * 2) / 2)));
        else r.setEraserWidth(width => Math.max(4, Math.min(48, width + direction)));
    };
    return {
        cancel,
        keydown(event: KeyboardEvent) {
            if (isEditingShortcutTarget(event.target) || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) {
                cancel(); return;
            }
            if (!eligible()) { cancel(); return; }
            const direction = widthDirection(event);
            if (direction === null || event.repeat) return;
            consumeShortcut(event);
            cancel(); step(direction);
            timer = timers.every(() => step(direction), 55);
        },
        keyup(event: KeyboardEvent) {
            // Same matcher as keydown: a '+' event with no physical code must release too.
            if (widthDirection(event) !== null) cancel();
        },
    };
}
