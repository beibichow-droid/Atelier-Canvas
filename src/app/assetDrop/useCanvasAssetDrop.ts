import { useCallback, useLayoutEffect, useRef } from 'react';
import { canvasPointerEventToWorld } from '../../utils/canvasRenderScale';
import { createAssetDropRuntime } from './assetDropRuntime';
import { attachAssetDropEvents } from './assetDropEvents';
import { browserAssetDropServices } from './assetDropServices';
import type { AssetDropBindings, AssetDropServices, Point } from './assetDropTypes';

/** App only supplies document/UI ports; listeners do not track the nodes/material arrays. */
export function useCanvasAssetDrop(bindings: AssetDropBindings, services: AssetDropServices = browserAssetDropServices) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const runtimeRef = useRef<ReturnType<typeof createAssetDropRuntime>>();
    if (!runtimeRef.current) runtimeRef.current = createAssetDropRuntime(() => latest.current, services);
    const runtime = runtimeRef.current;
    useLayoutEffect(() => {
        runtime.activate();
        const unsubscribe = bindings.document.subscribe(runtime.cancel);
        return () => { unsubscribe(); runtime.dispose(); };
    }, [bindings.document, runtime]);
    useLayoutEffect(() => {
        const canvas = bindings.canvasRef.current;
        if (bindings.suspended || !canvas) return;
        const detach = attachAssetDropEvents(canvas, () => latest.current, runtime);
        return () => { detach(); runtime.cancel(); };
    }, [bindings.canvasRef, bindings.suspended, runtime]);
    /** client 是屏幕坐标；world 直接给画布世界坐标（项目工作台按画板布局批量放置时用）。 */
    const sendLocalSkillImageToCanvas = useCallback(async (payload: { rootPath: string; relPath: string }, client?: Point, worldPoint?: Point) => {
        const rootPath = String(payload?.rootPath || '').trim(), relPath = String(payload?.relPath || '').trim();
        if (!rootPath || !relPath) return;
        const r = latest.current, view = r.viewRef.current;
        // Freeze placement before resolving media; panning during IO must not move the drop point.
        const world = worldPoint ?? canvasPointerEventToWorld(client?.x ?? window.innerWidth / 2, client?.y ?? window.innerHeight / 2, view, r.canvasRef.current)
            ?? { x: -view.x / view.zoom, y: -view.y / view.zoom };
        await runtime.insert({ type: 'local-skill-image', rootPath, relPath }, world);
    }, [runtime]);
    return { sendLocalSkillImageToCanvas };
}
