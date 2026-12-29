import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CanvasDoodleStroke } from '../canvasDoodle';
import type { DoodleSubTool } from '../../components/Canvas/DoodleFloatingToolbars';

export type DoodleKeyboardBindings = {
    activeTool: string;
    subTool: DoodleSubTool;
    strokesRef: MutableRefObject<CanvasDoodleStroke[]>;
    setStrokes: Dispatch<SetStateAction<CanvasDoodleStroke[]>>;
    setSelectedIds: Dispatch<SetStateAction<string[]>>;
    setSubTool: Dispatch<SetStateAction<DoodleSubTool>>;
    setBrushWidth: Dispatch<SetStateAction<number>>;
    setEraserWidth: Dispatch<SetStateAction<number>>;
};

/** Commands read the last committed document/tool; they never keep a copied stroke list. */
export function createDoodleKeyboardCommands(read: () => DoodleKeyboardBindings) {
    return {
        tryConsumeUndoForDoodle() {
            const r = read(), previous = r.strokesRef.current;
            if (r.activeTool !== 'doodle' || !previous.length) return false;
            const removed = previous[previous.length - 1], next = previous.slice(0, -1);
            r.strokesRef.current = next;
            r.setStrokes(next);
            r.setSelectedIds(ids => ids.filter(id => id !== removed.id));
            return true;
        },
        tryConsumeDoodleSubToolKey(event: KeyboardEvent) {
            const r = read();
            if (r.activeTool !== 'doodle' || event.isComposing) return false;
            const key = event.key?.toLowerCase();
            const tool = key === 'v' ? 'select' : key === 'b' ? 'brush' : key === 'e' ? 'eraser' : null;
            if (!tool) return false;
            r.setSubTool(tool);
            return true;
        },
    };
}
