import type { AtMentionImageAssetItem } from '../components/nodes/genImageVideo/types/genImageVideoNodeTypes';
import type { PromptReferenceDisplayItem } from './referenceStripAtTag';
import { referenceStripTypeLabel } from './referenceStripAtTag';
import type { ReactNode } from 'react';

export type AtMentionConnectorItem = { id: string; name: string; token: string; icon: ReactNode; searchText?: string };

export type AtMentionNavItem =
    | { kind: 'connector'; item: AtMentionConnectorItem }
    | { kind: 'connected'; position1Based: number }
    | { kind: 'folder'; categoryId: string }
    | { kind: 'asset'; item: AtMentionImageAssetItem }
    | { kind: 'back' };

export function filterAtMentionConnectors(items: AtMentionConnectorItem[], searchQuery: string): AtMentionConnectorItem[] {
    const query = searchQuery.trim().toLowerCase();
    return query ? items.filter(item => `${item.name} ${item.searchText || ''}`.toLowerCase().includes(query)) : items;
}

export function filterAtMentionConnected(
    connectedNodes: PromptReferenceDisplayItem[],
    searchQuery: string,
): PromptReferenceDisplayItem[] {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return connectedNodes;
    return connectedNodes.filter((n) =>
        `${n.nodeName} @${referenceStripTypeLabel(n.mediaType, n.position1Based, connectedNodes)}`.toLowerCase().includes(q));
}

export function filterAtMentionFolders(
    folderCategories: Array<{ id: string; label: string; count: number }>,
    searchQuery: string,
): Array<{ id: string; label: string; count: number }> {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return folderCategories;
    return folderCategories.filter((c) => c.label.toLowerCase().includes(q));
}

export function filterAtMentionCategoryAssets(
    assetItems: AtMentionImageAssetItem[],
    categoryView: string | null,
    searchQuery: string,
): AtMentionImageAssetItem[] {
    if (!categoryView) return [];
    const categoryAssets = assetItems.filter((i) =>
        categoryView === 'from-canvas' ? !!i.fromCanvas : i.category === categoryView,
    );
    const q = searchQuery.trim().toLowerCase();
    if (!q) return categoryAssets;
    return categoryAssets.filter((i) => i.name.toLowerCase().includes(q));
}

/** 与 @ 弹层展示一致的可键盘导航项（全量过滤结果，不受「还有 N 个」折叠限制） */
export function buildAtMentionNavItems(params: {
    categoryView: string | null;
    connectedNodes: PromptReferenceDisplayItem[];
    folderCategories: Array<{ id: string; label: string; count: number }>;
    assetItems: AtMentionImageAssetItem[];
    searchQuery: string;
    connectors?: AtMentionConnectorItem[];
}): AtMentionNavItem[] {
    const { categoryView, connectedNodes, folderCategories, assetItems, searchQuery } = params;
    if (categoryView !== null) {
        const items: AtMentionNavItem[] = [{ kind: 'back' }];
        for (const item of filterAtMentionCategoryAssets(assetItems, categoryView, searchQuery)) {
            items.push({ kind: 'asset', item });
        }
        return items;
    }
    const items: AtMentionNavItem[] = [];
    for (const node of filterAtMentionConnected(connectedNodes, searchQuery)) {
        items.push({ kind: 'connected', position1Based: node.position1Based });
    }
    for (const item of filterAtMentionConnectors(params.connectors || [], searchQuery)) items.push({ kind: 'connector', item });
    for (const cat of filterAtMentionFolders(folderCategories, searchQuery)) {
        items.push({ kind: 'folder', categoryId: cat.id });
    }
    return items;
}

export function atMentionNavItemKey(item: AtMentionNavItem): string {
    if (item.kind === 'connector') return `connector-${item.item.id}`;
    if (item.kind === 'connected') return `conn-${item.position1Based}`;
    if (item.kind === 'folder') return `folder-${item.categoryId}`;
    if (item.kind === 'asset') return `asset-${item.item.id}`;
    return 'back';
}
