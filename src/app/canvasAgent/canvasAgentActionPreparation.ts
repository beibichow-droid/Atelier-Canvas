import type { CanvasNode, Connection } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import { isLocalBridgeAllowedAction } from '../../utils/canvasAgentBridgeState';
import { validateCanvasAgentAction, resolveCanvasAgentActionPayload } from '../../utils/canvasAgentActionValidation';
import { healAgentBatchActionsPayload, healAgentConnectNodesPayload } from '../../utils/canvasAgentConnectHeal';
import { applyChatAgentGenPrefsToPayload, type ChatAgentGenPrefs } from '../../utils/chatAgentGenPrefs';
import { promoteGenImageRefsToRevision } from '../../utils/canvasAgentImageRequest';
import type { CanvasAgentPlatformGroupsCapability } from '../../utils/canvasAgentPlatformGroups';
import type { CanvasAgentAction, CanvasAgentActionOptions, CanvasAgentPayload } from './canvasAgentActionRuntime';
import { doesCanvasAgentActionGenerate } from './canvasAgentBatchPolicy';

interface CanvasAgentActionPreparationContext {
    nodes: CanvasNode[];
    connections: Connection[];
    preferences: ChatAgentGenPrefs;
    platformGroups: CanvasAgentPlatformGroupsCapability;
    redesignGate: boolean;
    warn: (...args: unknown[]) => void;
}

type PreparedCanvasAgentAction =
    | { kind: 'ready'; action: string; payload: CanvasAgentPayload }
    | { kind: 'blocked'; result: CanvasAgentExecuteResult };

/** Shared entry policy for events, bridge calls and ordered batch children. */
export function prepareCanvasAgentAction(
    message: CanvasAgentAction,
    context: CanvasAgentActionPreparationContext,
    options?: CanvasAgentActionOptions,
): PreparedCanvasAgentAction {
    const action = String(message?.action || '').trim();
    let payload = options?.preserveGenerationSettings
        ? resolveCanvasAgentActionPayload(message as unknown as CanvasAgentPayload)
        : applyChatAgentGenPrefsToPayload(
            action,
            resolveCanvasAgentActionPayload(message as unknown as CanvasAgentPayload),
            context.preferences,
        );
    if (!isLocalBridgeAllowedAction(action) &&
        action !== 'create_gen_image' && action !== 'execute_node') {
        context.warn('[CanvasAgent] action denied:', action);
        return { kind: 'blocked', result: { ok: false, error: `action denied: ${action}` } };
    }
    if (action === 'connect_nodes') {
        payload = healAgentConnectNodesPayload(payload, context.nodes, context.connections);
    } else if (action === 'batch_actions') {
        payload = healAgentBatchActionsPayload(payload, context.nodes, context.connections);
    } else if (action === 'gen_image') {
        payload = promoteGenImageRefsToRevision(payload, context.nodes);
    }
    const incomingFromByNodeId = new Map<string, string[]>();
    for (const connection of context.connections) {
        const incoming = incomingFromByNodeId.get(connection.to) || [];
        if (!incoming.includes(connection.from)) incoming.push(connection.from);
        incomingFromByNodeId.set(connection.to, incoming);
    }
    const validationMessage = action === 'connect_nodes' || action === 'batch_actions' || action === 'gen_image'
        ? { ...message, payload, ...payload }
        : message as unknown as CanvasAgentPayload;
    const validation = validateCanvasAgentAction(action, validationMessage, {
        nodes: context.nodes,
        nodeTypesById: new Map(context.nodes.map((node) => [node.id, node.type])),
        incomingFromByNodeId,
        connections: context.connections,
        platformGroups: context.platformGroups,
    });
    if (!validation.ok) {
        context.warn('[CanvasAgent] validation failed:', validation.error);
        throw new Error(validation.error || 'action validation failed');
    }
    if (context.redesignGate && doesCanvasAgentActionGenerate(action, payload)) {
        return {
            kind: 'blocked',
            result: {
                ok: false,
                error: '重新设计门禁：须先 ask_user_choice 让用户选定新方向',
                hint: '禁止在征询方向前提交生成',
            },
        };
    }
    return { kind: 'ready', action, payload };
}
