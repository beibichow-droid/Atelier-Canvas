import type { CanvasNode } from '../../types';
import { showAppToast } from '../../utils/appToastBridge';
import { getSmartEditDocumentLease } from './canvasLease';
import { resolveSmartEditSource } from './resolveSource';
import { openSmartEditSession } from './store';

/** 节点工具菜单入口：对该图片打开全屏智能改图。 */
export function openSmartEditFromNode(node: CanvasNode): void {
    const lease = getSmartEditDocumentLease();
    const live = lease?.getNodes() ?? [];
    const nodes = live.some((item) => item.id === node.id) ? live : [...live, node];
    const resolved = resolveSmartEditSource({
        nodes,
        selectedIds: [node.id],
    });
    if (!resolved.ok) {
        showAppToast('error', resolved.message);
        return;
    }
    openSmartEditSession(resolved.source);
}
