import { useLayoutEffect, useEffect, useRef } from 'react';
import { createTextToolRuntime } from './textToolRuntime';
import { attachTextToolEvents } from './textToolEvents';
import type { TextFrameServices, TextToolBindings } from './textToolTypes';

const browserFrames: TextFrameServices = { request: callback => requestAnimationFrame(callback), cancel: id => cancelAnimationFrame(id) };
export function useCanvasTextTool(bindings: TextToolBindings, frames: TextFrameServices = browserFrames) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const instance = useRef<ReturnType<typeof createTextToolRuntime>>();
    if (!instance.current) instance.current = createTextToolRuntime(() => latest.current, frames);
    const runtime = instance.current;
    useLayoutEffect(() => {
        runtime.activate();
        const unsubscribe = bindings.document.subscribe(runtime.cancel);
        const detach = attachTextToolEvents(() => latest.current, runtime);
        return () => { detach(); unsubscribe(); runtime.dispose(); };
    }, [bindings.document, runtime]);
    useLayoutEffect(() => { runtime.reconcile(); });
    useEffect(() => {
        const id = bindings.editingId;
        if (!id) return;
        const current = runtime.guard();
        const frame = frames.request(() => {
            if (!current() || latest.current.editingId !== id) return;
            const element = Array.from(document.querySelectorAll<HTMLTextAreaElement>('textarea[data-canvas-text-id]'))
                .find(candidate => candidate.dataset.canvasTextId === id);
            if (!element) return;
            element.focus(); element.setSelectionRange(element.value.length, element.value.length);
        });
        return () => frames.cancel(frame);
    }, [bindings.editingId, bindings.document, runtime, frames]);
    return runtime;
}
