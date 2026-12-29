import { createNode } from '../../utils/nodeFactory';
import { captureDoodleExport } from './doodleExportRaster';
import type { DoodleExportBindings, DoodleExportServices, PreparedDoodleImage } from './doodleExportTypes';

type Operation = { current(): boolean; stop(): void; stopped?: boolean; id?: string; image?: PreparedDoodleImage };
export function createDoodleExportRuntime(read: () => DoodleExportBindings, services: DoodleExportServices) {
    let mounted = false, revision = 0, active: Operation | null = null;
    const inserted = (op: Operation) => !!op.image && read().nodesRef.current.some(node => node.id === op.id && node.content === op.image!.content);
    const release = (op: Operation) => {
        if (!op.stopped) { op.stopped = true; op.stop(); }
        if (active === op) active = null;
    };
    const cancel = () => {
        revision++;
        if (active) { if (!inserted(active)) active.image?.dispose(); release(active); }
    };
    return {
        activate() { mounted = true; }, cancel,
        dispose() { mounted = false; cancel(); },
        reconcile() {
            if (!active?.image) return;
            if (inserted(active)) { const op = active; release(op); if (op.current()) services.success(); }
            else if (!active.current()) cancel();
        },
        async run() {
            if (active) return false; // Ignore repeated clicks while the same export is in flight.
            const r = read(), lease = r.document.lease(), own = revision;
            const current = () => mounted && revision === own && lease.isCurrent();
            if (!current()) return false;
            let op: Operation | null = null;
            try {
                const request = captureDoodleExport(r); if (!request) return false;
                op = { current, stop: services.loading() }; active = op;
                const blob = await services.encode(request); if (!current()) return false;
                const id = r.generateId(); op.id = id;
                const image = await services.prepare(blob, request, id, current);
                if (!current()) { image.dispose(); return false; }
                op.image = image;
                // Allocate the node outside React's updater; no IDs, IO or selection effects on replay.
                const node = createNode(id, 'input-image', request.bounds.minX, request.bounds.minY, '涂鸦画板');
                Object.assign(node, { content: image.content, width: image.width, height: image.height, settings: image.settings, _contentAssetId: image.assetId });
                read().setNodes(previous => current() ? [...previous, node] : previous);
                read().setSelectedNodeId(previous => current() ? id : previous);
                return true;
            } catch (error) {
                if (op?.image && !inserted(op)) op.image.dispose();
                if (op) release(op);
                if (current()) services.error(error);
                return false;
            } finally {
                // A prepared image remains owned here until a committed node adopts its URL.
                if (op && (!op.image || !current())) release(op);
            }
        },
    };
}
