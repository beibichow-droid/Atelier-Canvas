import { useRef, useState } from 'react';
import type { Connection, NodeGroup } from '../../types';

/**
 * Graph document: edges + groups. Nodes stay on useCanvasDocumentState
 * (receipts / generation commit). Interaction session (pan/drag/marquee) stays out.
 */
export function useCanvasGraphDocument(options?: { preserveConnectionsRef?: () => boolean }) {
    const [connections, setConnections] = useState<Connection[]>([]);
    const [groups, setGroups] = useState<NodeGroup[]>([]);
    const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
    const connectionsRef = useRef(connections);
    if (!options?.preserveConnectionsRef?.()) {
        connectionsRef.current = connections;
    }
    const groupsRef = useRef(groups);
    groupsRef.current = groups;
    const selectedGroupIdRef = useRef(selectedGroupId);
    selectedGroupIdRef.current = selectedGroupId;

    return {
        connections,
        setConnections,
        connectionsRef,
        groups,
        setGroups,
        groupsRef,
        selectedGroupId,
        setSelectedGroupId,
        selectedGroupIdRef,
    };
}
