import type { CanvasNode, Connection } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import { buildReferenceStripFromConnections } from '../../utils/connectedReferenceStripUtils';
import { hasSamePortConnection } from '../../utils/connectionDuplicate';
import { resolveCanvasAgentCollisionAwarePosition } from '../../utils/canvasAgentAutoLayout';
import { ELEMENT_X_GAP } from '../../utils/canvasAgentTaskShape';
import type {
    CanvasAgentMutationRuntime,
    CanvasAgentPayload,
} from './canvasAgentActionRuntime';

const REFERENCE_ROLES = new Set<NonNullable<Connection['referenceRole']>>([
    'primary',
    'character',
    'pet',
    'scene',
    'style',
    'supplementary',
]);

function resolveReferenceRole(value: unknown): Connection['referenceRole'] | undefined {
    const role = String(value || '').trim() as NonNullable<Connection['referenceRole']>;
    return REFERENCE_ROLES.has(role) ? role : undefined;
}

export function rebuildCanvasAgentTargetReferenceStrip(
    previous: CanvasNode[],
    targetId: string,
    connections: Connection[],
    options?: { includeGenImage?: boolean },
): CanvasNode[] {
    const target = previous.find((node) => node.id === targetId);
    if (!target || (target.type !== 'gen-image' && target.type !== 'gen-video')) {
        return previous;
    }
    const { referenceImages, inputImageOrder } = buildReferenceStripFromConnections({
        nodes: previous,
        connections,
        targetId,
        includeGenImage: options?.includeGenImage,
    });
    return previous.map((node) =>
        node.id === targetId
            ? {
                  ...node,
                  settings: {
                      ...(node.settings || {}),
                      referenceImages,
                      inputImageOrder,
                  },
              }
            : node,
    );
}

/**
 * A node the agent just created and then wired up should sit downstream (to the right) of its sources.
 * Nodes already right of every source, or placed by the user, are left alone.
 */
export function moveCanvasAgentTargetDownstream(
    runtime: CanvasAgentMutationRuntime,
    targetId: string,
    sourceIds: string[],
    canMove: (nodeId: string) => boolean,
): boolean {
    const nodes = runtime.getNodes();
    const target = nodes.find((node) => node.id === targetId);
    const sources = sourceIds
        .map((id) => nodes.find((node) => node.id === id))
        .filter((node): node is CanvasNode => Boolean(node) && node!.id !== targetId);
    if (!target || sources.length === 0 || !canMove(target.id)) return false;
    const rightEdge = Math.max(...sources.map((node) => node.x + node.width));
    if (target.x >= rightEdge + ELEMENT_X_GAP / 2) return false;
    const anchor = sources.reduce((best, node) => (node.x + node.width > best.x + best.width ? node : best));
    const preferred = {
        x: rightEdge + ELEMENT_X_GAP,
        y: Math.round(anchor.y + anchor.height / 2 - target.height / 2),
    };
    const position = resolveCanvasAgentCollisionAwarePosition({
        preferred,
        nodeWidth: target.width,
        nodeHeight: target.height,
        anchor,
        keepRightOfAnchor: true,
        nodes: nodes.filter((node) => node.id !== target.id),
    });
    runtime.commitNodes((previous) => previous.map((node) => (
        node.id === target.id ? { ...node, x: Math.round(position.x), y: Math.round(position.y) } : node
    )));
    return true;
}

export function executeCanvasAgentConnectNodes(
    payload: CanvasAgentPayload,
    runtime: CanvasAgentMutationRuntime,
): CanvasAgentExecuteResult | null {
    const rawFrom = String(payload.from || payload.fromNodeId || '');
    const rawTo = String(payload.to || payload.toNodeId || '');
    if (!rawFrom || !rawTo) return null;
    const fromNode = runtime.resolveNode(rawFrom);
    const toNode = runtime.resolveNode(rawTo);
    const from = fromNode?.id || rawFrom;
    const to = toNode?.id || rawTo;
    const inputType = typeof payload.inputType === 'string'
        ? payload.inputType as Connection['inputType']
        : undefined;
    const referenceRole = resolveReferenceRole(payload.referenceRole);
    const connectionExists = hasSamePortConnection(
        runtime.getConnections(),
        from,
        to,
        inputType,
    );
    const targetNode = toNode || runtime.resolveNode(to);
    const shouldSyncReference =
        payload.syncReference !== false &&
        (!inputType || inputType === 'default') &&
        targetNode?.type !== 'text-node' &&
        Boolean(fromNode && ['input-image', 'preview', 'gen-image'].includes(fromNode.type));
    const replaceInboundReference =
        targetNode?.type === 'gen-image' && payload.replaceInboundRef === true;

    runtime.commitConnections((previous) => {
        const exists = hasSamePortConnection(previous, from, to, inputType);
        const nodeById = new Map(runtime.getNodes().map((node) => [node.id, node]));
        const stripOtherInboundRefs = (connections: Connection[]) =>
            replaceInboundReference
                ? connections.filter((connection) => {
                      if (connection.to !== to) return true;
                      if (connection.from === from) return true;
                      const sourceType = nodeById.get(connection.from)?.type;
                      return sourceType !== 'input-image' && sourceType !== 'preview';
                  })
                : connections;
        if (exists && referenceRole) {
            return stripOtherInboundRefs(previous).map((connection) =>
                connection.from === from &&
                connection.to === to &&
                hasSamePortConnection([connection], from, to, inputType)
                    ? { ...connection, referenceRole }
                    : connection,
            );
        }
        if (exists) {
            const next = stripOtherInboundRefs(previous);
            return next === previous ? previous : next;
        }
        const base = replaceInboundReference
            ? previous.filter((connection) => {
                  if (connection.to !== to) return true;
                  const sourceType = nodeById.get(connection.from)?.type;
                  return sourceType !== 'input-image' && sourceType !== 'preview';
              })
            : previous;
        return [
            ...base,
            {
                id: String(payload.id || runtime.generateId()),
                from,
                to,
                inputType,
                referenceRole,
            },
        ];
    });

    if (shouldSyncReference) {
        runtime.commitNodes((previous) => rebuildCanvasAgentTargetReferenceStrip(
            previous,
            to,
            runtime.getConnections(),
            { includeGenImage: true },
        ));
    }
    return { ok: true, nodeId: to, noChange: connectionExists };
}

export function normalizeCanvasAgentMultiReferenceIds(value: unknown): string[] {
    return Array.isArray(value)
        ? value.map((id) => String(id).trim()).filter(Boolean)
        : typeof value === 'string' && value.trim()
          ? [value.trim()]
          : [];
}

export function executeCanvasAgentConnectMultiRefs(
    payload: CanvasAgentPayload,
    runtime: CanvasAgentMutationRuntime,
): CanvasAgentExecuteResult | null {
    const to = String(payload.to || payload.toNodeId || '');
    const fromNodes = normalizeCanvasAgentMultiReferenceIds(
        payload.fromNodes ?? payload.refs ?? payload.from,
    );
    if (!to || fromNodes.length === 0) return null;
    const inputType = typeof payload.inputType === 'string'
        ? payload.inputType as Connection['inputType']
        : undefined;
    const referenceRole = resolveReferenceRole(payload.referenceRole);
    const targetNode = runtime.resolveNode(to);
    const shouldSyncReference =
        payload.syncReference !== false &&
        (!inputType || inputType === 'default') &&
        targetNode?.type !== 'text-node';
    const replaceExistingTargets = payload.replaceExistingTargets === true;
    const allConnectionsAlreadyExist = fromNodes.every((from) =>
        runtime.getConnections().some((connection) =>
            connection.from === from &&
            connection.to === to &&
            connection.inputType === inputType,
        ),
    );

    runtime.commitConnections((previous) => {
        let next = replaceExistingTargets
            ? previous.filter((connection) => {
                  if (!fromNodes.includes(connection.from)) return true;
                  if (connection.to === to) return true;
                  return runtime.getNodes().find((node) => node.id === connection.to)?.type !== 'gen-video';
              })
            : previous;
        for (const from of fromNodes) {
            const exists = next.some((connection) =>
                connection.from === from &&
                connection.to === to &&
                connection.inputType === inputType,
            );
            if (exists && referenceRole) {
                next = next.map((connection) =>
                    connection.from === from &&
                    connection.to === to &&
                    connection.inputType === inputType
                        ? { ...connection, referenceRole }
                        : connection,
                );
                continue;
            }
            if (exists) continue;
            next = [
                ...next,
                {
                    id: runtime.generateId(),
                    from,
                    to,
                    inputType,
                    referenceRole,
                },
            ];
        }
        return next;
    });

    if (shouldSyncReference) {
        runtime.commitNodes((previous) => rebuildCanvasAgentTargetReferenceStrip(
            previous,
            to,
            runtime.getConnections(),
            { includeGenImage: true },
        ));
    }
    return {
        ok: true,
        nodeId: to,
        noChange: allConnectionsAlreadyExist && !replaceExistingTargets,
    };
}
