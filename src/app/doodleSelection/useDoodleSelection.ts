import { useEffect, useLayoutEffect, useRef } from 'react';
import { createDoodleSelectionRuntime } from './doodleSelectionRuntime';
import type { DoodleSelectionBindings, DoodleFrames } from './doodleSelectionTypes';

const browserFrames: DoodleFrames = { request: callback => window.requestAnimationFrame(callback), cancel: id => window.cancelAnimationFrame(id) };
export function useDoodleSelection(bindings: DoodleSelectionBindings, frames: DoodleFrames = browserFrames) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const instance = useRef<ReturnType<typeof createDoodleSelectionRuntime>>();
    if (!instance.current) instance.current = createDoodleSelectionRuntime(() => latest.current, frames);
    const runtime = instance.current;
    useLayoutEffect(() => {
        runtime.activate(); const unsubscribe = bindings.document.subscribe(runtime.cancel);
        const key = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && runtime.isActive()) { runtime.cancel(); event.preventDefault(); event.stopPropagation(); return; }
            const r = latest.current, target = event.target as HTMLElement | null;
            if (event.defaultPrevented || r.activeTool !== 'doodle' || r.subTool !== 'select' || !r.selectedIds.length) return;
            if (target && (['INPUT','TEXTAREA','SELECT'].includes(target.tagName) || target.isContentEditable)) return;
            if (!['Delete','Del'].includes(event.key) && event.code !== 'Delete') return;
            runtime.cancel(); const current = runtime.guard(); if (!current()) return;
            const ids = new Set(r.selectedIds);
            event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
            r.setStrokes(previous => current() ? previous.filter(stroke => !ids.has(stroke.id)) : previous);
            r.setSelectedIds(previous => current() ? previous.filter(id => !ids.has(id)) : previous);
        };
        const visibility = () => { if (document.hidden) runtime.cancel(); };
        window.addEventListener('mousemove', runtime.move);
        window.addEventListener('pointermove', runtime.move);
        window.addEventListener('mouseup', runtime.finish);
        window.addEventListener('pointerup', runtime.finish);
        window.addEventListener('pointercancel', runtime.cancelPointer);
        window.addEventListener('blur', runtime.cancel);
        window.addEventListener('keydown', key, true);
        document.addEventListener('visibilitychange', visibility);
        return () => {
            window.removeEventListener('mousemove', runtime.move); window.removeEventListener('pointermove', runtime.move);
            window.removeEventListener('mouseup', runtime.finish); window.removeEventListener('pointerup', runtime.finish);
            window.removeEventListener('pointercancel', runtime.cancelPointer); window.removeEventListener('blur', runtime.cancel);
            window.removeEventListener('keydown', key, true); document.removeEventListener('visibilitychange', visibility);
            unsubscribe(); runtime.dispose();
        };
    }, [bindings.document, runtime]);
    useLayoutEffect(() => { runtime.reconcile(); });
    useEffect(() => {
        if (bindings.activeTool !== 'doodle') bindings.setSelectedIds(previous => previous.length ? [] : previous);
    }, [bindings.activeTool, bindings.setSelectedIds]);
    return runtime;
}
