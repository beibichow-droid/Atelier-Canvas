/**
 * Agent 收尾「整画布连接对账」：检测并规划断连修复。
 *
 * 仅规划（纯函数、无副作用），真正执行由 canvasChatAgent.service.ts 在 loop finally 里
 * 用 connect_nodes / connect_multi_refs 完成。只补不删：当前本地桥写白名单没有
 * disconnect/delete_connection 动作，故 dangling/duplicates 只做检测上报，供后续扩展。
 */
import type { SafeCanvasAgentState } from './canvasAgentBridgeState';

/** 可作为生成参考的节点类型（与 service 内 CHARACTER_REFERENCE_NODE_TYPES 对齐） */
const REFERENCE_TYPES = new Set(['input-image', 'preview']);
const GEN_TYPES = new Set(['gen-image', 'gen-video']);

export type AgentConnectionReconcilePlan = {
    /** 需要补连的参考边（from=参考图 id，to=生成节点 id，role=参考职责） */
    reconnect: Array<{ from: string; to: string; role?: string }>;
    /** from/to 指向已删除节点的断线 connection id */
    dangling: string[];
    /** 同 from→to 同输入口重复的 connection id */
    duplicates: string[];
};

/** 本轮参考计划里「每个目标生成节点应该连哪些参考」，由 service 按职责拆分后传入 */
export type PlannedReferenceLink = { from: string; role?: string };

function bestReferenceNodeId(state: SafeCanvasAgentState): string | null {
    const selected = state.selectedNodeIds?.length
        ? state.selectedNodeIds
        : state.selectedNodeId
          ? [state.selectedNodeId]
          : [];
    for (const id of selected) {
        const n = state.nodes.find((node) => node.id === id);
        if (n && REFERENCE_TYPES.has(n.type)) return n.id;
    }
    const ref = state.nodes.find((n) => REFERENCE_TYPES.has(n.type) && n.hasMedia !== false);
    return ref?.id ?? null;
}

function hasIncomingReference(state: SafeCanvasAgentState, nodeId: string): boolean {
    return state.connections.some((c) => {
        if (c.to !== nodeId) return false;
        const from = state.nodes.find((n) => n.id === c.from);
        return from != null && REFERENCE_TYPES.has(from.type);
    });
}

/**
 * 规划一次幂等的连接对账。
 * - reconnect：目标 gen 节点（默认仅 this-run 新建的空闲节点）若丢失参考连线，则规划补连。
 *   多参考任务（如「图2 角色 + 图3 背景」拆给同一个成品）必须把**全部**该目标的计划参考补上，
 *   而不是只补一个「最佳参考」——这正是「线连接少了」的根因。
 * - dangling：from/to 任一端点不在节点集合的断线。
 * - duplicates：同 from→to 同 inputType 的重复边（除第一条外）。
 */
export function planAgentConnectionReconcile(
    state: SafeCanvasAgentState,
    options?: {
        targetNodeIds?: Iterable<string>;
        /** 目标节点 → 该节点应有的参考（含职责）；提供时按计划补全，缺省时退化为单条最佳参考 */
        plannedLinksByTarget?: Map<string, PlannedReferenceLink[]>;
    },
): AgentConnectionReconcilePlan {
    const ids = new Set(state.nodes.map((n) => n.id));
    const conns = state.connections;

    const dangling: string[] = [];
    const duplicates: string[] = [];
    const seen = new Set<string>();
    for (const c of conns) {
        if (!ids.has(c.from) || !ids.has(c.to)) {
            dangling.push(c.id);
            continue;
        }
        const key = `${c.from}\u0000${c.to}\u0000${c.inputType || 'default'}`;
        if (seen.has(key)) {
            duplicates.push(c.id);
            continue;
        }
        seen.add(key);
    }

    const targets = options?.targetNodeIds ? new Set(options.targetNodeIds) : null;
    const reconnect: Array<{ from: string; to: string; role?: string }> = [];

    const plannedByTarget = options?.plannedLinksByTarget;
    if (plannedByTarget && plannedByTarget.size > 0) {
        // 按计划补全：每个目标节点缺失的**每一条**计划参考都补连，并带上职责 role
        for (const [targetId, links] of plannedByTarget.entries()) {
            if (targets && !targets.has(targetId)) continue;
            const target = state.nodes.find((n) => n.id === targetId);
            if (!target || !GEN_TYPES.has(target.type)) continue;
            // URL 直送节点（无画布连线）：bindings 可能是 assetId，补连会连到不存在的节点或旧 input-image。
            if (Array.isArray(target.generationReferences)) continue;
            const existingIncoming = new Set(
                state.connections
                    .filter((c) => c.to === targetId && ids.has(c.from))
                    .map((c) => c.from),
            );
            // 已出图且已经有参考线：不再改线，避免动完成结果。
            // 已出图但完全没线：只补视觉连线，不改图。旧逻辑这里直接跳过，Agent 发送后画布就会一直空线。
            if (target.hasOutput && existingIncoming.size > 0) continue;
            if (target.isGenerating && existingIncoming.size > 0) continue;
            for (const link of links || []) {
                if (!link || !link.from) continue;
                if (existingIncoming.has(link.from)) continue;
                reconnect.push({ from: link.from, to: targetId, role: link.role || 'primary' });
            }
        }
        return { reconnect, dangling, duplicates };
    }

    // 缺省（无计划上下文）：只把「最佳参考」补到缺线的空闲 gen 节点
    const refId = bestReferenceNodeId(state);
    if (refId) {
        for (const n of state.nodes) {
            if (!GEN_TYPES.has(n.type)) continue;
            if (Array.isArray(n.generationReferences)) continue;
            if (targets && !targets.has(n.id)) continue;
            const hasIncoming = hasIncomingReference(state, n.id);
            // 已有参考线的完成/生成中节点不改线；完全没线的完成节点仍补一条，只修画布显示。
            if ((n.isGenerating || n.hasOutput) && hasIncoming) continue;
            if (!n.hasOutput && !n.isGenerating && !String(n.promptPreview || '').trim()) continue;
            if (hasIncoming) continue;
            reconnect.push({ from: refId, to: n.id });
        }
    }

    return { reconnect, dangling, duplicates };
}
