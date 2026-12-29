import { useLayoutEffect, useRef, useState } from 'react';
import { createDoodleKeyboardCommands, type DoodleKeyboardBindings } from './doodleKeyboardCommands';
import { createDoodleWidthShortcut, type WidthTimers } from './doodleWidthShortcut';
import { isEditingShortcutTarget } from './keyboardEventPolicy';

// Keep browser calls bound to their owner (also required by some WebView runtimes).
const browserTimers: WidthTimers = {
    every: (callback, ms) => window.setInterval(callback, ms), clear: id => window.clearInterval(id),
};

export function useDoodleKeyboard(bindings: DoodleKeyboardBindings) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const [commands] = useState(() => createDoodleKeyboardCommands(() => latest.current));
    const [width] = useState(() => createDoodleWidthShortcut(() => latest.current, browserTimers));
    useLayoutEffect(() => {
        const visibility = () => { if (document.hidden) width.cancel(); };
        const focus = (event: FocusEvent) => { if (isEditingShortcutTarget(event.target)) width.cancel(); };
        window.addEventListener('keydown', width.keydown, true);
        window.addEventListener('keyup', width.keyup, true);
        window.addEventListener('blur', width.cancel);
        window.addEventListener('focusin', focus);
        document.addEventListener('visibilitychange', visibility);
        return () => {
            width.cancel();
            window.removeEventListener('keydown', width.keydown, true);
            window.removeEventListener('keyup', width.keyup, true);
            window.removeEventListener('blur', width.cancel);
            window.removeEventListener('focusin', focus);
            document.removeEventListener('visibilitychange', visibility);
        };
    }, [width]);
    // Tool switches cancel a hold, but width updates and unrelated App commits do not.
    useLayoutEffect(() => { width.cancel(); }, [width, bindings.activeTool, bindings.subTool]);
    return commands;
}
