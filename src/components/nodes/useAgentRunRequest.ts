import { useEffect, useRef } from 'react';
import type { CanvasNode } from '../../types';
import { AGENT_RUN_PENDING_KEY, AGENT_RUN_PENDING_TTL_MS } from '../../app/canvasAgent/canvasAgentComponentRun';

/**
 * Runs a node's own generate handler when an external agent requested it.
 * The pending flag is always cleared, and a refusal is written to errorMsg, so the agent's task can settle.
 */
export function useAgentRunRequest(
    node: CanvasNode,
    canStart: boolean,
    blockedReason: string,
    run: () => Promise<unknown> | unknown,
    updateNode: (id: string, updates: Partial<CanvasNode>) => void,
) {
    const pending = Number(node.settings?.[AGENT_RUN_PENDING_KEY]) || 0;
    const handled = useRef(0);
    const latest = useRef({ node, canStart, blockedReason, run, updateNode });
    latest.current = { node, canStart, blockedReason, run, updateNode };
    useEffect(() => {
        if (!pending || handled.current === pending) return;
        handled.current = pending;
        const { node: current, canStart: ready, blockedReason: reason, run: start, updateNode: update } = latest.current;
        const clear = (patch: Partial<CanvasNode> = {}) => update(current.id, {
            ...patch, settings: { ...latest.current.node.settings, ...patch.settings, [AGENT_RUN_PENDING_KEY]: undefined },
        });
        if (Date.now() - pending > AGENT_RUN_PENDING_TTL_MS) { clear({ errorMsg: 'agent_run_expired: 运行请求已过期，未执行' }); return; }
        if (!ready) { clear({ errorMsg: reason || '节点输入不完整，无法开始生成' }); return; }
        // The handler marks isGenerating before its first await, so clearing the flag afterwards leaves no idle gap.
        const running = Promise.resolve().then(start);
        clear();
        void running.catch((error) => {
            update(current.id, { isGenerating: false, errorMsg: error instanceof Error ? error.message : String(error) });
        });
    }, [pending]);
}
