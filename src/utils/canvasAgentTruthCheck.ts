/**
 * 画布真相驱动的完成闭环：以「画布上真实启动的生成节点数」对账用户目标数，
 * 杜绝模型「声称提交 N 个、画布只做 1 个」的半途而废。
 *
 * 纯函数、无副作用，供 canvasChatAgent.service.ts 在 loop 收尾判定前调用。
 */
import type { SafeCanvasAgentState } from './canvasAgentBridgeState';
import { detectBatchTaskIntent, harvestAnalyzedDeliverableCount, isHardPinnedGenerationQuantity, parseDeliverableSuites, parseFollowUpSpokenCount, parseGenerationQuantity } from './chatAgentCreativeIntent';

export type AgentExpectedGenCount = {
    /** 期望生成数量（三路合并后的上界，恒 >= 1） */
    expected: number;
    /** 是否存在明确的生成目标（数字 / 批量意图 / 创作计划生成任务） */
    hasGenerationGoal: boolean;
};

/**
 * 三路合并期望生成数量。说死的张数优先（只要两张、一张就行）；
 * 没说死时，详情页按画布一排抬高，不让顺口的「2 张」截掉后面几屏。
 * 1. 用户原话（「做一张就行」「生成 3 张」）
 * 2. 批量意图 minExpected（仅在用户没说张数时，才用附件数 / 关键词）
 * 3. 创作计划里 generation 任务的 quantity 之和（不得大于说死的张数）
 */
export function resolveAgentExpectedGenCount(opts: {
    userText: string;
    chatImageCount: number;
    planGenQuantities?: number[];
}): AgentExpectedGenCount {
    const explicit = parseFollowUpSpokenCount(opts.userText)
        || parseGenerationQuantity(opts.userText)
        || harvestAnalyzedDeliverableCount(opts.userText);
    const batch = detectBatchTaskIntent(opts.userText, opts.chatImageCount);
    const suiteTotal = parseDeliverableSuites(opts.userText).reduce(
        (sum, suite) => sum + suite.quantity,
        0,
    );
    const planTotal = (opts.planGenQuantities ?? []).reduce(
        (sum, n) => sum + (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0),
        0,
    );
    if (explicit >= 1 && (isHardPinnedGenerationQuantity(opts.userText) || suiteTotal <= explicit)) {
        return { expected: explicit, hasGenerationGoal: true };
    }
    if (explicit >= 1 && suiteTotal > explicit) {
        return { expected: suiteTotal, hasGenerationGoal: true };
    }
    const expected = Math.max(batch.isBatch ? batch.minExpected : 0, planTotal, suiteTotal);
    const hasGenerationGoal = batch.isBatch || planTotal >= 1 || suiteTotal >= 2;
    return { expected: Math.max(1, expected), hasGenerationGoal };
}

function rowActionPayload(row: Record<string, unknown>): { action: string; payload: Record<string, unknown> } {
    const action = String(row.action || '').trim();
    const nested =
        row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
            ? { ...(row.payload as Record<string, unknown>) }
            : {};
    const top = { ...row };
    delete top.action;
    delete top.requestId;
    delete top.payload;
    return { action, payload: { ...top, ...nested } };
}

function seriesListLength(payload: Record<string, unknown>): number {
    for (const key of ['prompts', 'items', 'variants', 'regions'] as const) {
        if (Array.isArray(payload[key])) return payload[key].length;
    }
    return 0;
}

function isGenNodeCreate(action: string, payload: Record<string, unknown>): boolean {
    if ((action === 'gen_image' || action === 'create_gen_image')) return true;
    if (action !== 'create_node') return false;
    const type = String(payload.type || '');
    return (
        type === 'gen-image' ||
        type === 'gen-video' ||
        payload.run === true ||
        payload.agentForceRun === true
    );
}

function isGenerationRunAction(action: string, payload: Record<string, unknown>): boolean {
    if (action === 'run_generation' || action === 'create_image_series' || (action === 'gen_image' || action === 'create_gen_image')) {
        return true;
    }
    return action === 'create_node' && (payload.run === true || payload.agentForceRun === true);
}

/**
 * 把 batch_actions 里多出来的生成步骤裁掉，使本批生成不超过 remaining。
 * 参考节点 / 连线 / 更新提示词保留。
 */
export function capBatchActionsToGenerationQuota(actions: unknown[], remaining: number): unknown[] {
    const budget = Math.max(0, Math.floor(remaining));
    let genCreates = 0;
    let genRuns = 0;
    const out: unknown[] = [];
    for (const raw of actions) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const row = raw as Record<string, unknown>;
        const { action, payload } = rowActionPayload(row);
        if (isGenNodeCreate(action, payload)) {
            if (genCreates >= budget) continue;
            genCreates += 1;
            if (isGenerationRunAction(action, payload)) genRuns += 1;
            out.push(raw);
            continue;
        }
        if (action === 'create_image_series') {
            const room = Math.max(0, budget - genRuns);
            if (room <= 0) continue;
            const next = { ...row };
            const nextPayload = { ...payload };
            let sliced = false;
            for (const key of ['prompts', 'items', 'variants', 'regions'] as const) {
                const list = Array.isArray(payload[key]) ? payload[key] : null;
                if (!list) continue;
                nextPayload[key] = list.slice(0, room);
                sliced = true;
            }
            genRuns += sliced ? Math.min(room, seriesListLength(nextPayload) || room) : Math.min(room, 1);
            if (next.payload && typeof next.payload === 'object' && !Array.isArray(next.payload)) {
                next.payload = nextPayload;
            } else {
                Object.assign(next, nextPayload);
            }
            out.push(next);
            continue;
        }
        if (isGenerationRunAction(action, payload)) {
            if (genRuns >= budget) continue;
            genRuns += 1;
            out.push(raw);
            continue;
        }
        out.push(raw);
    }
    return out;
}

/**
 * 画布上「真实启动」的生成节点数：isGenerating / hasOutput / 有 errorMsg 任一即算已启动。
 * 未点发送的 idle 节点不计入。
 */
export function countCanvasStartedGenNodes(state: SafeCanvasAgentState): { count: number; ids: string[] } {
    const ids: string[] = [];
    for (const node of state.nodes ?? []) {
        if (node.type !== 'gen-image' && node.type !== 'gen-video') continue;
        if (node.isGenerating || node.hasOutput || Boolean(node.errorMsg)) {
            ids.push(node.id);
        }
    }
    return { count: ids.length, ids };
}

/** 目标数未达标时的强制续跑提示（先核对再补齐，禁止文字收尾）。 */
export function buildCanvasTruthShortfallRepair(expected: number, actual: number, ids: string[]): string {
    const idPreview = ids.slice(0, 20).join('、') + (ids.length > 20 ? '…' : '');
    return [
        `【画布真相对账】目标约 ${expected} 个生成，画布当前真实启动/在途只有 ${actual} 个${idPreview ? `（${idPreview}）` : '（无）'}。`,
        `还差 ${expected - actual} 个。请先 get_canvas_state 核实现状（避免重复创建已在途/已启动的节点），再对确实缺失的部分 create_node → connect_nodes/connect_multi_refs → run_generation 补齐。禁止用文字收尾、禁止声称已完成。`,
    ].join('\n');
}
