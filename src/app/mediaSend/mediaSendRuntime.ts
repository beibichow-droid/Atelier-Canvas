import { commitCanvasInsertion } from '../assetDrop/commitCanvasInsertion';
import { buildMediaSendNodes } from './mediaSendNodes';
import { prepareMediaSend } from './prepareMediaSend';
import type { MediaSendPorts, MediaSendRequest, MediaSendServices } from './mediaSendTypes';

/** Preview close is NOT cancellation: the send button deliberately closes before media IO completes. */
export function createMediaSendRuntime(read: () => MediaSendPorts, services: MediaSendServices) {
    let mounted = false, revision = 0;
    const cancel = () => { revision++; };
    return {
        activate() { mounted = true; }, cancel,
        dispose() { mounted = false; cancel(); },
        async send(request: MediaSendRequest) {
            const lease = read().document.lease(), own = revision;
            const current = () => mounted && own === revision && lease.isCurrent();
            if ((!request.urls.length && !request.historyItems?.length) || !current()) return false;
            try {
                const { drops, failed } = await prepareMediaSend(request, () => read().nodesRef.current, services, current);
                if (!current()) return false;
                if (failed) services.error(drops.length ? `${failed} 张素材读取失败，已发送其余 ${drops.length} 张` : '素材读取失败，未添加到画布');
                const ids = drops.map(() => read().generateId());
                return commitCanvasInsertion(read(), current, ids, previous => buildMediaSendNodes(request, drops, ids, previous), 'single');
            } catch (error) {
                if (current()) { services.report(error); services.error('发送到画布失败'); }
                return false;
            }
        },
    };
}
