import type { Connection, NodeGroup } from '../../types';
import type { CollectionEndpoints } from '../../hooks/useEdgeSystem';
import { filterConnectionsForGroupDisplay } from '../../utils/groupIntraConnectionDisplay';

/** Ordinals preserve overlapping membership (and even duplicate imported group IDs).
 * No document writes or global cache: one index per immutable groups snapshot.
 */
export function indexCollapsedGroupMembership(groups: NodeGroup[]): ReadonlyMap<string, ReadonlySet<number>> {
    const memberships = new Map<string, Set<number>>();
    groups.forEach((group, ordinal) => {
        if (!group.collapsed) return;
        for (const id of group.nodeIds) {
            let memberOf = memberships.get(id);
            if (!memberOf) memberships.set(id, memberOf = new Set());
            memberOf.add(ordinal);
        }
    });
    return memberships;
}

export interface ConnectionDisplayPolicy {
    collectedNodeIds: ReadonlySet<string>;
    collectionEndpoints: CollectionEndpoints;
    previewCollapsedOrCompactNodeIds: ReadonlySet<string>;
    groupOutputNodeToGroupId: Map<string, string>;
    collapsedMembership: ReturnType<typeof indexCollapsedGroupMembership>;
}

function sharesCollapsedGroup(a: string, b: string, index: ConnectionDisplayPolicy['collapsedMembership']) {
    const first = index.get(a), second = index.get(b);
    if (!first || !second) return false;
    for (const ordinal of first) if (second.has(ordinal)) return true;
    return false;
}

/** Display filtering precedes viewport/interaction whitelists. Hidden internal
 * folder edges must not reappear just because an endpoint is selected or dragged.
 * Preserve edge order: the group-output merge keeps the first eligible edge.
 */
export function filterCanvasDisplayConnections(connections: Connection[], policy: ConnectionDisplayPolicy) {
    const eligible = connections.filter(conn => {
        const { collectedNodeIds, collectionEndpoints, previewCollapsedOrCompactNodeIds } = policy;
        if (previewCollapsedOrCompactNodeIds.has(conn.from) && previewCollapsedOrCompactNodeIds.has(conn.to)) return false;
        const fromCollected = collectedNodeIds.has(conn.from), toCollected = collectedNodeIds.has(conn.to);
        if (fromCollected && toCollected) {
            if (sharesCollapsedGroup(conn.from, conn.to, policy.collapsedMembership)) return false;
            return !!(collectionEndpoints.get(conn.from) && collectionEndpoints.get(conn.to));
        }
        if (fromCollected) return !!collectionEndpoints.get(conn.from);
        if (toCollected) return !!collectionEndpoints.get(conn.to);
        return true;
    });
    return filterConnectionsForGroupDisplay(eligible, policy.groupOutputNodeToGroupId);
}
