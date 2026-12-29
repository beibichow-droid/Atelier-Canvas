import { toCanvasNodeRendererPickSession } from './toCanvasNodeRendererPickSession';
import { toCanvasNodeRendererFocusDial } from './toCanvasNodeRendererFocusDial';
import { toCanvasNodeRendererShellGesture } from './toCanvasNodeRendererShellGesture';
import {
    toCanvasNodeRendererCallbacks,
    toCanvasNodeRendererHostSession,
} from './toCanvasNodeRendererHostBindings';

/**
 * Node-shell host: callbacks + pick + focus-dial + gesture + boot session.
 * Graph index stays beside this (layer reuses it). Content stays
 * bindCanvasNodeRendererContentServices so content mappers do not import gesture.
 * Flatten of generate/Chat still happens only inside NodeContent group boundary.
 */
export function toCanvasNodeRendererHost(p: {
    callbacks: Parameters<typeof toCanvasNodeRendererCallbacks>[0];
    pick: Parameters<typeof toCanvasNodeRendererPickSession>[0];
    focusDial: Parameters<typeof toCanvasNodeRendererFocusDial>[0];
    shell: Parameters<typeof toCanvasNodeRendererShellGesture>[0];
    session: Parameters<typeof toCanvasNodeRendererHostSession>[0];
}) {
    return {
        ...toCanvasNodeRendererCallbacks(p.callbacks),
        ...toCanvasNodeRendererPickSession(p.pick),
        ...toCanvasNodeRendererFocusDial(p.focusDial),
        ...toCanvasNodeRendererShellGesture(p.shell),
        ...toCanvasNodeRendererHostSession(p.session),
    };
}
