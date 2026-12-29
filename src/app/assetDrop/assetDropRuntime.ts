import type { CanvasNode } from '../../types';
import { createImportObjectUrlSession } from '../projectLifecycle/importObjectUrlSession';
import type { AssetDropBindings, AssetDropPayload, AssetDropServices, Point } from './assetDropTypes';
import { prepareAssetDrop } from './prepareAssetDrop';
import { commitCanvasInsertion, commitCanvasNodeReplace } from './commitCanvasInsertion';
import { buildHistoryDropNode } from './assetDropNodes';
import { previewHistoryItemForCanvas } from './previewHistoryDrop';

/** Concurrent drop transactions share the existing document, never a stale node snapshot. */
export function createAssetDropRuntime(read: () => AssetDropBindings, services: AssetDropServices) {
    let mounted = false, revision = 0;
    const pending = new Map<AbortController, () => void>();
    const cancel = () => { revision++; for (const [controller, cleanup] of pending) { controller.abort(); cleanup(); } pending.clear(); };
    return {
        activate() { mounted = true; },
        cancel,
        dispose() { mounted = false; cancel(); },
        async insert(payload: AssetDropPayload, world: Point) {
            const r = read(), lease = r.document.lease();
            if (!mounted || !lease.isCurrent()) return false;
            const controller = new AbortController(), own = revision;
            const current = () => mounted && revision === own && !controller.signal.aborted && lease.isCurrent();
            // End the old gesture once, before insertion. Late media IO must not end a new drag.
            r.endInteraction();
            if (!current()) return false;
            const frozen = { ...world };
            const objectUrls = createImportObjectUrlSession();
            let toastId: string | undefined;
            const cleanup = () => { if (toastId !== undefined) { services.removeLoading(toastId); toastId = undefined; } };
            pending.set(controller, cleanup);
            try {
                if (payload.type === 'local-skill-image') toastId = services.loading();
                let id = '', original: CanvasNode | undefined;
                if (payload.type === 'history-item') {
                    const preview = previewHistoryItemForCanvas(payload.item);
                    if (preview && current()) {
                        id = read().generateId();
                        original = buildHistoryDropNode(id, payload.item, preview, frozen, read().nodesRef.current);
                        commitCanvasInsertion(
                            read(), current, [id],
                            previous => {
                                const node = buildHistoryDropNode(id, payload.item, preview, frozen, previous);
                                original = node;
                                return [node];
                            },
                            'replace',
                        );
                    }
                }
                const plan = await prepareAssetDrop(payload, frozen, read, services, current, controller.signal, objectUrls.create);
                if (!plan || !current()) return Boolean(id) && !controller.signal.aborted && lease.isCurrent();
                if (!id) id = read().generateId();
                // React may replay or defer these updaters; keep IDs stable and recheck ownership.
                const wrote = payload.type === 'history-item'
                    ? commitCanvasNodeReplace(read(), current, id, previous => plan.build(id, previous), original)
                    : commitCanvasInsertion(read(), current, [id], previous => [plan.build(id, previous)], plan.selection);
                if (wrote) objectUrls.adopt();
                if (!current()) return false;
                if (current() && payload.type === 'local-skill-image') services.success('已发送到画布');
                return current();
            } catch (error) {
                if (current()) {
                    services.report(error);
                    services.error(error instanceof Error ? error.message : '素材发送到画布失败');
                }
                return false;
            } finally { objectUrls.dispose(); cleanup(); pending.delete(controller); }
        },
    };
}
