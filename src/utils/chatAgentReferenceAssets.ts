import type { ChatAgentReferenceAsset, ChatAgentReferenceRoleLabel, ChatFile } from '../types';
import { pickTrustedChatDisplayUrl, pickTrustedChatPublicUrl } from './chatLocalMedia';

type ChatReferenceSourceMessage = {
    id: string;
    role: string;
    files?: ChatFile[];
    agentReferenceAssets?: ChatAgentReferenceAsset[];
};

function isChatImageFile(file: ChatFile | undefined): file is ChatFile {
    if (!file) return false;
    return Boolean(file.isImage || String(file.type || '').toLowerCase().startsWith('image/'));
}

function hasReferenceVisual(asset: ChatAgentReferenceAsset | undefined): asset is ChatAgentReferenceAsset {
    if (!asset || !Number.isFinite(asset.index) || asset.index < 1) return false;
    return Boolean(String(asset.preview || '').trim() || String(asset.url || '').trim() || String(asset.assetId || '').trim());
}

export function chatFileToAgentReferenceAsset(
    file: ChatFile,
    index: number,
    role: ChatAgentReferenceRoleLabel = 'primary',
): ChatAgentReferenceAsset | null {
    if (!Number.isInteger(index) || index < 1) return null;
    const preview = pickTrustedChatDisplayUrl(file) || String(file.preview || '').trim();
    const url = pickTrustedChatPublicUrl(file) || String(file.url || '').trim();
    const assetId = String(file._assetId || '').trim();
    if (!preview && !url && !assetId) return null;
    return {
        index,
        name: file.name || `图${index}`,
        ...(file._canvasNodeId ? { sourceNodeId: file._canvasNodeId } : {}),
        preview: preview || undefined,
        url: url || undefined,
        assetId: assetId || undefined,
        role,
    };
}

function preferVisualUrl(incoming?: string, previous?: string): string | undefined {
    const next = String(incoming || '').trim();
    const prev = String(previous || '').trim();
    if (next && !/^(blob:|data:)/i.test(next)) return next;
    if (prev && !/^(blob:|data:)/i.test(prev)) return prev;
    return next || prev || undefined;
}

function mergeReferenceAsset(
    previous: ChatAgentReferenceAsset | undefined,
    incoming: ChatAgentReferenceAsset,
): ChatAgentReferenceAsset {
    // 同号换成新素材时，不能把上一张的缓存 ID 或节点身份带过来。
    const sameSource = !previous || (
        previous.sourceNodeId && incoming.sourceNodeId
            ? previous.sourceNodeId === incoming.sourceNodeId
            : previous.name === incoming.name
    );
    if (!sameSource) return incoming;
    return {
        ...previous,
        ...incoming,
        assetId: String(incoming.assetId || previous?.assetId || '').trim() || undefined,
        preview: preferVisualUrl(incoming.preview, previous?.preview),
        url: preferVisualUrl(incoming.url, previous?.url),
        name: incoming.name || previous?.name || `图${incoming.index}`,
        role: incoming.role || previous?.role || 'primary',
    };
}

function applyUserImageFiles(
    byIndex: Map<number, ChatAgentReferenceAsset>,
    files: ChatFile[] | undefined,
) {
    const images = (files || []).filter(isChatImageFile);
    images.forEach((file, i) => {
        const asset = chatFileToAgentReferenceAsset(file, i + 1);
        if (!asset) return;
        byIndex.set(asset.index, mergeReferenceAsset(byIndex.get(asset.index), asset));
    });
}

function applyStoredReferenceAssets(
    byIndex: Map<number, ChatAgentReferenceAsset>,
    assets: ChatAgentReferenceAsset[] | undefined,
) {
    for (const asset of assets || []) {
        if (!hasReferenceVisual(asset)) continue;
        byIndex.set(asset.index, mergeReferenceAsset(byIndex.get(asset.index), {
            ...asset,
            assetId: String(asset.assetId || '').trim() || undefined,
            preview: String(asset.preview || '').trim() || undefined,
            url: String(asset.url || '').trim() || undefined,
        }));
    }
}

function snapshotReferenceAssets(byIndex: Map<number, ChatAgentReferenceAsset>): ChatAgentReferenceAsset[] {
    return [...byIndex.values()].sort((a, b) => a.index - b.index);
}

/** 把参考图编号走会话历史往前继承：本轮新附件覆盖同号，否则沿用上一轮。 */
export function collectChatAgentReferenceAssetsForUi(
    messages: ChatReferenceSourceMessage[],
    upToMessageId?: string,
): ChatAgentReferenceAsset[] {
    const byIndex = new Map<number, ChatAgentReferenceAsset>();
    for (const msg of messages || []) {
        if (msg.role === 'user') applyUserImageFiles(byIndex, msg.files);
        applyStoredReferenceAssets(byIndex, msg.agentReferenceAssets);
        if (upToMessageId && msg.id === upToMessageId) break;
    }
    return snapshotReferenceAssets(byIndex);
}

/** 每条助手消息截一份当时可见的参考图快照，避免后续新附件改写旧卡片缩略图。 */
export function collectChatAgentReferenceAssetsByMessageId(
    messages: ChatReferenceSourceMessage[],
): Map<string, ChatAgentReferenceAsset[]> {
    const result = new Map<string, ChatAgentReferenceAsset[]>();
    const byIndex = new Map<number, ChatAgentReferenceAsset>();
    for (const msg of messages || []) {
        if (msg.role === 'user') applyUserImageFiles(byIndex, msg.files);
        applyStoredReferenceAssets(byIndex, msg.agentReferenceAssets);
        if (msg.role === 'assistant') {
            result.set(msg.id, snapshotReferenceAssets(byIndex));
        }
    }
    return result;
}

export function applyReferencePlanRolesToAssets(
    assets: ChatAgentReferenceAsset[],
    planItems?: Array<{ imageIndex: number; role: ChatAgentReferenceRoleLabel }>,
): ChatAgentReferenceAsset[] {
    if (!planItems?.length) return assets;
    return assets.map((asset) => ({
        ...asset,
        role: planItems.find((item) => item.imageIndex === asset.index)?.role || asset.role,
    }));
}

export function pickAgentReferenceAssetDisplaySrc(asset?: ChatAgentReferenceAsset): string {
    if (!asset) return '';
    return (
        pickTrustedChatDisplayUrl({ preview: asset.preview, url: asset.url }) ||
        pickTrustedChatPublicUrl({ preview: asset.preview, url: asset.url }) ||
        String(asset.preview || asset.url || '').trim()
    );
}
