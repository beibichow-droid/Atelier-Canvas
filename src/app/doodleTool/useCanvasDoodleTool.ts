import { useLayoutEffect, useRef } from 'react';
import { createDoodleToolRuntime } from './doodleToolRuntime';
import type { DoodleFrames, DoodleToolBindings } from './doodleToolTypes';

const browserFrames: DoodleFrames = { request: callback => window.requestAnimationFrame(callback), cancel: id => window.cancelAnimationFrame(id) };
export function useCanvasDoodleTool(bindings: DoodleToolBindings, frames: DoodleFrames = browserFrames) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const instance = useRef<ReturnType<typeof createDoodleToolRuntime>>();
    if (!instance.current) instance.current = createDoodleToolRuntime(() => latest.current, frames);
    const runtime = instance.current;
    useLayoutEffect(() => {
        runtime.activate();
        const unsubscribe = bindings.document.subscribe(runtime.cancel);
        const key = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && runtime.isActive()) { runtime.cancel(); event.preventDefault(); event.stopPropagation(); }
        };
        const visibility = () => { if (document.hidden) runtime.cancel(); };
        window.addEventListener('mousemove', runtime.move);
        window.addEventListener('pointermove', runtime.move, { passive: true });
        window.addEventListener('mouseup', runtime.finish);
        window.addEventListener('pointerup', runtime.finish);
        window.addEventListener('pointercancel', runtime.cancelPointer);
        window.addEventListener('blur', runtime.cancel);
        window.addEventListener('keydown', key, true);
        document.addEventListener('visibilitychange', visibility);
        return () => {
            window.removeEventListener('mousemove', runtime.move);
            window.removeEventListener('pointermove', runtime.move);
            window.removeEventListener('mouseup', runtime.finish);
            window.removeEventListener('pointerup', runtime.finish);
            window.removeEventListener('pointercancel', runtime.cancelPointer);
            window.removeEventListener('blur', runtime.cancel);
            window.removeEventListener('keydown', key, true);
            document.removeEventListener('visibilitychange', visibility);
            unsubscribe(); runtime.dispose();
        };
    }, [bindings.document, runtime]);
    useLayoutEffect(() => { runtime.reconcile(); });
    return runtime;
}
