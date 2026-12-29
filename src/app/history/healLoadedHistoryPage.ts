import type { CanvasNode, HistoryItem } from '../../types';
import { healHistoryMjImagesFromStoredThumbs, applyCanvasOssRemoteHealToHistoryItem } from '../../utils/globalOssMaterial';
import { demoteHistoryEphemeralBlobUrls, isHistoryPromptPreview, matchFullPromptByPreviewPrefix } from '../../utils/historyListLoadPolicy';
import { sortHistoryItemsNewestFirst } from '../../utils/historySort';

export function healLoadedHistoryPage(loaded: HistoryItem[], nodes: CanvasNode[]) {
    const byId = new Map(loaded.map((h) => [String(h.id), h]));
    let healedOssRemote = false;
    const promptSidecarHeals: HistoryItem[] = [];
    const genNodePrompts = nodes
        .filter((n) => n.type === 'gen-image' || n.type === 'gen-video')
        .map((n) => n.prompt);
    // 【性能】避免逐条 nodes.find：800+ 条历史时这是 O(items×nodes) 主线程热点
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    for (const [id, h] of byId) {
        if (h._globalOssUrlOnly || h.ossUploaded) {
            let healed = healHistoryMjImagesFromStoredThumbs(h);
            healed = applyCanvasOssRemoteHealToHistoryItem(healed, nodes);
            if (healed !== h) {
                byId.set(id, healed);
                healedOssRemote = true;
            }
        }
        const cur = byId.get(id) || h;
        // 列表 UI 只显示预览；完整提示词写 sidecar，勿灌进 React history（打开面板 JS 暴涨）
        if (!isHistoryPromptPreview(cur.prompt)) continue;
        let nodePrompt: string | undefined;
        const sourceNodeId = cur.sourceNodeId ? String(cur.sourceNodeId) : '';
        if (sourceNodeId) {
            const node = nodeById.get(sourceNodeId);
            const p = node?.prompt;
            if (typeof p === 'string' && p.trim() && !isHistoryPromptPreview(p)) {
                nodePrompt = matchFullPromptByPreviewPrefix(cur.prompt, [p]) || p;
            }
        }
        if (!nodePrompt) {
            nodePrompt = matchFullPromptByPreviewPrefix(cur.prompt, genNodePrompts);
        }
        if (nodePrompt) {
            promptSidecarHeals.push({ ...cur, prompt: nodePrompt });
        }
    }
    const next = demoteHistoryEphemeralBlobUrls(
        sortHistoryItemsNewestFirst([...byId.values()]),
    );
    return { items: next, promptRepairs: promptSidecarHeals, ossChanged: healedOssRemote };
}
