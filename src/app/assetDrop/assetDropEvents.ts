import { canvasPointerEventToWorld } from '../../utils/canvasRenderScale';
import { resolveNodeWorldPosition } from '../../utils/boxSelectDragChrome';
import { parseAssetDropPayload } from './assetDropPayload';
import { delegatesHistoryToStoryboard } from './assetDropRouting';
import type { AssetDropBindings } from './assetDropTypes';
import type { createAssetDropRuntime } from './assetDropRuntime';

export function attachAssetDropEvents(canvas: HTMLDivElement, read: () => AssetDropBindings, runtime: ReturnType<typeof createAssetDropRuntime>) {
    const onDrop = (event: DragEvent) => {
        const payload = parseAssetDropPayload(event.dataTransfer?.getData('application/json') ?? '');
        if (!payload) return;
        const target = event.target as Element | null;
        // Route before preventDefault/stopPropagation; node upload handlers own these events.
        if (target?.closest?.('[data-rh-upload-zone]')) return;
        const r = read(), lease = r.document.lease();
        r.reconcileViewport();
        const world = canvasPointerEventToWorld(event.clientX, event.clientY, r.viewRef.current, canvas);
        if (!world) return;
        const targetId = target?.closest?.('[data-node-id]')?.getAttribute('data-node-id') ?? null;
        if (delegatesHistoryToStoryboard(payload, targetId, world, r.nodesRef.current, resolveNodeWorldPosition)) return;
        event.preventDefault(); event.stopPropagation();
        // Capture a project lease inside insert before asynchronous work starts.
        if (!lease.isCurrent()) return;
        void runtime.insert(payload, world);
    };
    const onDragOver = (event: DragEvent) => {
        if ((event.target as Element | null)?.closest?.('[data-rh-upload-zone]')) return;
        const types = event.dataTransfer?.types;
        if (!types?.includes('application/json') && !types?.includes('text/plain')) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    canvas.addEventListener('dragover', onDragOver, true);
    canvas.addEventListener('drop', onDrop, true);
    return () => {
        canvas.removeEventListener('dragover', onDragOver, true);
        canvas.removeEventListener('drop', onDrop, true);
    };
}
