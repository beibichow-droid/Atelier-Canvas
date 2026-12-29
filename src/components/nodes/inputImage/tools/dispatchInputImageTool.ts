import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, ImageMarker } from '../../../../types';
import { commitCanvasNodes } from '../../../../app/nodeCommands/useCanvasDocumentState';
import { createNode } from '../../../../utils/nodeFactory';
import { withIsolatedToolDispatchSettings } from '../../../../utils/mediaToolDispatch';
import { requestCompactGenPromptAutoOpen } from '../../../../utils/compactGenPromptAutoOpen';
import { mediaIdentity } from '../media/mediaDocument';

export type InputImageToolDispatchOptions = {
    settingsPatch?: Record<string, unknown>;
    markers?: ImageMarker[];
    prompt?: string;
    nodeName?: string;
    valid?: () => boolean;
    sourceIdentity?: string;
};
export type InputImageToolDispatchPorts = {
    node: CanvasNode;
    nodes?: CanvasNode[];
    connections?: Connection[];
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections?: Dispatch<SetStateAction<Connection[]>>;
    generateId?: () => string;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
};

/** One tool snapshot creates one isolated image node; follow-up effects wait for its commit. */
export function dispatchInputImageTool(ports: InputImageToolDispatchPorts, options: InputImageToolDispatchOptions = {}): void {
    const { node, setNodes, setConnections, generateId, setSelectedNodeId } = ports;
    if (!setNodes || !setConnections || !generateId) return;
    const valid = () => options.valid?.() ?? true;
    const guarded = Boolean(options.valid || options.sourceIdentity);
    const identity = options.sourceIdentity ?? mediaIdentity(node);
    if (!valid() || (guarded && mediaIdentity(node) !== identity)) return;
    const allNodes = ports.nodes || [];
    const outbound = (ports.connections || []).filter(connection => connection.from === node.id &&
        (!connection.inputType || connection.inputType === 'default')).length;
    // Allocate both IDs before entering replayable React updaters.
    const newId = generateId(), connectionId = generateId();
    const created = createNode(newId, 'gen-image', node.x + node.width + 80, node.y + outbound * 48,
        undefined, undefined, allNodes);
    const isolated: CanvasNode = {
        ...created,
        ...(options.prompt != null ? { prompt: options.prompt } : {}),
        ...(options.nodeName ? { nodeName: options.nodeName } : {}),
        ...(options.markers ? { markers: options.markers } : {}),
        settings: withIsolatedToolDispatchSettings(created.settings, options.settingsPatch || {}),
    };
    const reduce = (previous: CanvasNode[]) => {
        if (!valid() || (guarded && !previous.some(source => mediaIdentity(source) === identity))) {
            return { nodes: previous, result: false };
        }
        return { nodes: [...previous, isolated], result: true };
    };
    let published = false;
    const receive = (inserted: boolean) => {
        if (published || !inserted || !valid()) return;
        published = true;
        setConnections(previous => !valid() ? previous :
            [...previous, { id: connectionId, from: node.id, to: newId }]);
        if (!valid()) return;
        requestCompactGenPromptAutoOpen(newId);
        setSelectedNodeId?.(previous => valid() ? newId : previous);
    };
    if (commitCanvasNodes(setNodes, reduce, receive)) return;
    // Plain standalone writers have no receipt port; preserve their existing planned-dispatch behavior.
    const planned = reduce(ports.nodes || [node]);
    if (!planned.result) return;
    setNodes(previous => reduce(previous).nodes);
    receive(planned.result);
}
