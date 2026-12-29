import type { Dispatch, SetStateAction } from 'react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, Connection } from '../../types';

export type SmartEditDocumentLease = {
    getNodes: () => CanvasNode[];
    getConnections: () => Connection[];
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    generateId: () => string;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    apiConfigs: ApiConfig[];
    generate: (node: CanvasNode) => void;
};

let latest: SmartEditDocumentLease | null = null;

/** 节点层每帧同步；不要在卸载时清空，虚拟化卸载后仍要能提交。 */
export function syncSmartEditDocumentLease(lease: SmartEditDocumentLease): void {
    latest = lease;
}

export function getSmartEditDocumentLease(): SmartEditDocumentLease | null {
    return latest;
}
