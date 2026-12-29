import { useSyncExternalStore } from 'react';
import type { AgentToolRisk } from '../utils/agentToolRegistry';
import { saveSkillSourcePermission } from '../utils/agentRuntimePermission';

export type AgentRuntimeApprovalRequest = {
    id: string;
    title: string;
    summary: string;
    tool: string;
    risk: AgentToolRisk;
    skillId?: string;
    persistentGrant?: AgentRuntimePersistentGrant;
    /** 同一对话的标识；选「每次允许」后，这个对话之后的授权自动通过。 */
    sessionKey?: string;
};

export type AgentRuntimePersistentGrant = {
    kind: 'skill_canvas_access';
    skillId: string;
    label?: string;
};

export type AgentRuntimeApprovalChoice = 'allow_once' | 'deny' | 'allow_skill' | 'allow_session';

/** 选过「每次允许」的对话，只在本次运行内有效，重启应用后恢复逐次询问。 */
const sessionAllowed = new Set<string>();
export function isAgentSessionAllowed(sessionKey: string | undefined): boolean { return !!sessionKey && sessionAllowed.has(sessionKey); }
export function revokeAgentSessionAllowed(sessionKey: string): void { sessionAllowed.delete(sessionKey); }

type Listener = () => void;

let active: AgentRuntimeApprovalRequest | null = null;
const queue: Array<{ request: AgentRuntimeApprovalRequest; resolve: (choice: AgentRuntimeApprovalChoice) => void }> = [];
let sequence = 0;
const listeners = new Set<Listener>();

function emit(): void {
    for (const listener of listeners) listener();
}

export function getAgentRuntimeApproval(): AgentRuntimeApprovalRequest | null {
    return active;
}

export function subscribeAgentRuntimeApproval(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useAgentRuntimeApproval(): AgentRuntimeApprovalRequest | null {
    return useSyncExternalStore(subscribeAgentRuntimeApproval, getAgentRuntimeApproval, getAgentRuntimeApproval);
}

export function requestAgentRuntimeApproval(
    request: Omit<AgentRuntimeApprovalRequest, 'id'> & { id?: string },
    signal?: AbortSignal,
): Promise<AgentRuntimeApprovalChoice> {
    const id = request.id || `agent-approval-${Date.now().toString(36)}-${++sequence}`;
    return new Promise((resolve) => {
        let settled = false;
        const finish = (choice: AgentRuntimeApprovalChoice) => {
            if (settled) return;
            settled = true;
            signal?.removeEventListener('abort', abort);
            const index = queue.findIndex(item => item.resolve === finish);
            if (index >= 0) queue.splice(index, 1);
            active = queue[0]?.request || null;
            emit();
            if (choice === 'allow_skill' && request.persistentGrant?.kind === 'skill_canvas_access') {
                saveSkillSourcePermission(request.persistentGrant.skillId, { canvasAccess: 'allow' });
            }
            resolve(choice);
            if (choice === 'allow_session' && request.sessionKey) {
                sessionAllowed.add(request.sessionKey);
                // 同一对话已经排队的授权一起放行。
                for (const item of queue.filter(entry => entry.request.sessionKey === request.sessionKey)) item.resolve('allow_session');
            }
        };
        const abort = () => finish('deny');
        queue.push({ request: { ...request, id }, resolve: finish });
        active = queue[0].request;
        emit();
        if (signal?.aborted) abort();
        else signal?.addEventListener('abort', abort, { once: true });
    });
}

export function resolveAgentRuntimeApproval(id: string, choice: AgentRuntimeApprovalChoice): void {
    if (queue[0]?.request.id !== id) return;
    queue[0].resolve(choice);
}

export async function ensureAgentToolApproved(input: {
    decision: 'allow' | 'ask' | 'deny';
    title: string;
    summary: string;
    tool: string;
    risk: AgentToolRisk;
    skillId?: string;
    persistentGrant?: AgentRuntimePersistentGrant;
    sessionKey?: string;
    signal?: AbortSignal;
}): Promise<boolean> {
    if (input.decision === 'deny') return false;
    if (input.decision === 'allow' || isAgentSessionAllowed(input.sessionKey)) return true;
    const choice = await requestAgentRuntimeApproval({
        title: input.title,
        summary: input.summary,
        tool: input.tool,
        risk: input.risk,
        skillId: input.skillId,
        persistentGrant: input.persistentGrant,
        sessionKey: input.sessionKey,
    }, input.signal);
    return choice !== 'deny';
}
