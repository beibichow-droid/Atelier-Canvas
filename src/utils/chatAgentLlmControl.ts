/**
 * 画布 Agent 的 LLM 控制层。
 * Qiaodoumayi 把「何时问、给哪些工具、同轮能不能生成」放在服务端；
 * 这里没有自有编排后端，控制发生在本地循环 + 第三方 Chat Completions / Responses / Codex。
 */
import type { ChatAgentAskMode } from './chatAgentGenPrefs';
import {
    isOpenStyleChangeRequest,
    isVagueQualityFeedback,
    needsAgentSetPlanning,
    parseGenerationQuantity,
} from './chatAgentCreativeIntent';
import { resolveAgentExpectedGenCount } from './canvasAgentTruthCheck';

export const ASK_CHOICE_RANGE = { min: 2, max: 5 } as const;

export type CanvasAgentAskTrigger =
    | 'reference_analysis'
    | 'missing_constraint'
    | 'cost_divergence'
    | 'model_tie'
    | 'clarify_request';

export type CanvasAgentAskDecision = {
    shouldAsk: boolean;
    trigger?: CanvasAgentAskTrigger;
    missingConstraints: string[];
    reason?: string;
};

export type CanvasAgentVendorFamily = 'gemini' | 'claude' | 'codex' | 'gpt' | 'other';

export type CanvasAgentVendorControl = {
    family: CanvasAgentVendorFamily;
    allowToolChoiceRequired: boolean;
    stripExtendedSchema: boolean;
    parallelToolCalls?: boolean;
    inquireTemperature: number;
    defaultTemperature: number;
};

export type CanvasAgentControlViolation = {
    rule: string;
    detail: string;
};

export type CanvasAgentControlCall = {
    name: string;
    action?: string;
    payload?: Record<string, unknown>;
};

const RATIO_RE = /16\s*[:：]\s*9|9\s*[:：]\s*16|1\s*[:：]\s*1|4\s*[:：]\s*3|3\s*[:：]\s*4|竖版|横版|方形|正方形|比例/;
const STYLE_RE = /风格|赛博|水彩|写实|动漫|扁平|插画|油画|像素|电影感|国潮|潮玩|厚涂|线稿/;
const THEME_RE = /主题|标题|海报|封面|角色|UI|视频|包装|logo|LOGO/;
const MUTE_RE = /直接生成|不用问|别问|不要问|马上出图/;

const GENERATE_ACTIONS = new Set([
    'gen_image',
    'create_gen_image',
    'run_generation',
    'create_image_series',
]);

export function extractMissingCanvasConstraints(
    userText: string,
    opts?: { hasSourceSnap?: boolean },
): string[] {
    const text = String(userText || '');
    const missing: string[] = [];
    if (!RATIO_RE.test(text) && !opts?.hasSourceSnap) missing.push('ratio');
    if (!STYLE_RE.test(text)) missing.push('style');
    if (text.trim().length < 12 && !THEME_RE.test(text)) missing.push('theme');
    return missing;
}

export function decideCanvasAgentAsk(input: {
    askMode: ChatAgentAskMode;
    userText: string;
    hasReferences: boolean;
    referencesCurated?: boolean;
    userMuted?: boolean;
    needsUserChoice?: boolean;
    needsCostConfirm?: boolean;
    hasSourceSnap?: boolean;
}): CanvasAgentAskDecision {
    const missingConstraints = extractMissingCanvasConstraints(input.userText, {
        hasSourceSnap: input.hasSourceSnap,
    });
    if (input.askMode !== 'inquire') {
        return { shouldAsk: false, missingConstraints };
    }
    if (input.userMuted || MUTE_RE.test(input.userText)) {
        return { shouldAsk: false, missingConstraints, reason: 'user_muted' };
    }
    if (isVagueQualityFeedback(input.userText) || isOpenStyleChangeRequest(input.userText)) {
        return {
            shouldAsk: true,
            trigger: 'clarify_request',
            missingConstraints,
            reason: 'Vague quality or open style change; ask with clickable options.',
        };
    }
    if (input.needsUserChoice) {
        return {
            shouldAsk: true,
            trigger: 'model_tie',
            missingConstraints,
            reason: 'Visible models tied; user must pick one.',
        };
    }
    if (input.needsCostConfirm) {
        return {
            shouldAsk: true,
            trigger: 'cost_divergence',
            missingConstraints,
            reason: 'Top candidate is premium/heavy.',
        };
    }
    if (input.hasReferences && !input.referencesCurated) {
        return {
            shouldAsk: false,
            trigger: 'reference_analysis',
            missingConstraints,
            reason: 'References present; ask only if a lock or release is still unknown.',
        };
    }
    if (missingConstraints.length > 0) {
        return {
            shouldAsk: false,
            trigger: 'missing_constraint',
            missingConstraints,
            reason: `Unknown axes: ${missingConstraints.join(', ')}. Ask only if the answer would change the deliverable.`,
        };
    }
    return {
        shouldAsk: false,
        missingConstraints,
        reason: 'Enough to infer; asking is optional.',
    };
}

export function isCanvasAgentAskTool(name: string): boolean {
    return name === 'ask_user_choice';
}

function payloadLooksLikeGeneration(payload: Record<string, unknown> | undefined): boolean {
    if (!payload) return false;
    const type = String(payload.type || payload.nodeType || '').trim().toLowerCase();
    if (type.startsWith('gen-')) return true;
    if (payload.run === true || payload.agentForceRun === true) return true;
    if (Array.isArray(payload.actions)) {
        return payload.actions.some((item) => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
            const row = item as Record<string, unknown>;
            return isCanvasAgentGenerateCall({
                name: 'execute_canvas_action',
                action: String(row.action || ''),
                payload: (row.payload && typeof row.payload === 'object'
                    ? row.payload
                    : row) as Record<string, unknown>,
            });
        });
    }
    return false;
}

export function isCanvasAgentGenerateCall(call: CanvasAgentControlCall): boolean {
    const name = String(call.name || '');
    if (name !== 'execute_canvas_action') return false;
    const action = String(call.action || '').trim();
    if (GENERATE_ACTIONS.has(action)) return true;
    if (action === 'create_node' || action === 'batch_actions') {
        return payloadLooksLikeGeneration(call.payload);
    }
    return false;
}

export function clampAskChoices<T>(choices: readonly T[]): T[] {
    return choices.slice(0, ASK_CHOICE_RANGE.max);
}

export function filterCanvasAgentToolCalls<T>(
    calls: readonly T[],
    inspect: (call: T) => CanvasAgentControlCall,
    opts: { askMode: ChatAgentAskMode; inquireGateActive?: boolean },
): { kept: T[]; dropped: T[]; violations: CanvasAgentControlViolation[] } {
    const inspected = calls.map((call) => ({ call, info: inspect(call) }));
    const asking = inspected.filter((row) => isCanvasAgentAskTool(row.info.name));
    const generating = inspected.filter((row) => isCanvasAgentGenerateCall(row.info));
    const violations: CanvasAgentControlViolation[] = [];

    if (asking.length > 0 && generating.length > 0) {
        violations.push({
            rule: 'no_ask_while_generating',
            detail: 'Cannot ask and generate in the same turn.',
        });
        const dropGenerate = opts.inquireGateActive || opts.askMode === 'inquire';
        const droppedSet = new Set(dropGenerate ? generating.map((row) => row.call) : asking.map((row) => row.call));
        return {
            kept: calls.filter((call) => !droppedSet.has(call)),
            dropped: calls.filter((call) => droppedSet.has(call)),
            violations,
        };
    }

    if (opts.inquireGateActive && generating.length > 0 && asking.length === 0) {
        violations.push({
            rule: 'inquire_must_ask_first',
            detail: 'Inquire mode asks before generating.',
        });
        const droppedSet = new Set(generating.map((row) => row.call));
        return {
            kept: calls.filter((call) => !droppedSet.has(call)),
            dropped: calls.filter((call) => droppedSet.has(call)),
            violations,
        };
    }

    return { kept: [...calls], dropped: [], violations };
}

export function resolveCanvasAgentVendorFamily(modelName: string): CanvasAgentVendorFamily {
    const hay = String(modelName || '').toLowerCase();
    if (/codex|gpt-5\.6|gpt-6\.1-sol|gpt-6-(astra|luna|sol)/.test(hay) && !hay.includes('gpt-image')) return /codex/.test(hay) ? 'codex' : 'gpt';
    if (/gemini|nano-banana/.test(hay)) return 'gemini';
    if (/claude|fable/.test(hay)) return 'claude';
    if (/gpt-/.test(hay)) return 'gpt';
    if (/codex/.test(hay)) return 'codex';
    return 'other';
}

export function agentModelCanViewImages(modelName: string): boolean {
    // Flash now accepts images, including the retired V4 / vision-exp aliases.
    if (/(?:^|\/)deepseek-(?:flash|v4(?:\.1)?-flash)(?:$|-)/i.test(modelName)) return true;
    const family = resolveCanvasAgentVendorFamily(modelName);
    return family === 'gemini' || family === 'gpt' || family === 'claude' || family === 'codex';
}

export function resolveCanvasAgentVendorControl(modelName: string): CanvasAgentVendorControl {
    const family = resolveCanvasAgentVendorFamily(modelName);
    const geminiLike = family === 'gemini';
    const deepseekLike = String(modelName || '').toLowerCase().includes('deepseek');
    return {
        family,
        allowToolChoiceRequired: !geminiLike && !deepseekLike,
        stripExtendedSchema: true,
        parallelToolCalls: geminiLike ? false : undefined,
        inquireTemperature: 0.4,
        defaultTemperature: 0.7,
    };
}

export function resolveCanvasAgentToolChoice(modelName: string, toolChoice: unknown): unknown {
    const choice = toolChoice ?? 'auto';
    if (choice === 'required' && !resolveCanvasAgentVendorControl(modelName).allowToolChoiceRequired) {
        return 'auto';
    }
    return choice;
}

export function shouldRetryAgentCompletionForVendor(errorText: string): boolean {
    return /tool_choice|additionalProperties|parallel_tool_calls|minItems|maxItems|invalid[_ ]argument/i.test(
        String(errorText || ''),
    );
}

export function formatCanvasAgentLlmControlBlock(input: {
    askMode: ChatAgentAskMode;
    inquireGateActive?: boolean;
    decision: CanvasAgentAskDecision;
    skillName?: string;
}): string {
    const lines = [
        '【控制循环｜每轮三段】',
        '1. 分析上下文 — 用户原话、附件像素、画布状态。',
        '2. 选择工具 — 先定动作类型（提问 / 生成 / 观察），禁止同一回合既 ask_user_choice 又 create/run。',
        '3. 选择最优方案 — 再定模型、比例、参考用法；第三方网关只执行你选出的工具。',
    ];
    if (input.skillName) {
        lines.push(`【Skill 模式｜${input.skillName}】提问和出图都必须按已绑定 Skill 正文走，不要改成通用海报/通用出图流程。`);
    }
    if (input.askMode === 'inquire' || input.inquireGateActive) {
        lines.push(input.skillName
            ? '【问询｜Skill】选项必须从 Skill 步骤和用户本轮需求推导，choiceType=skill_direction。问完即停。'
            : '【问询｜用户已选择问询】每一轮先反思画布与上文，再 ask_user_choice 出可点选卡，用户答完再总结并执行。问题自己写（rationale + axis）。不要套题库，不要问 Already decided，不要只在正文里追问。');
        if (!input.skillName) lines.push(formatContentGroundedAskRule());
        if (input.decision.trigger === 'model_tie' || input.decision.trigger === 'cost_divergence') {
            lines.push('模型未决或成本偏高：先 ask_user_choice(choiceType=generation_model)。');
        }
        if (input.decision.trigger === 'clarify_request') {
            lines.push('用户这句是模糊反馈或要换方向：必须对照画布成品出 ask_user_choice，禁止纯文字追问。');
        }
    } else {
        lines.push('【全自动】先在内部规划交付物清单和每张提示词，再连续执行；删除/清理仍须确认。不要空转提问。比例：有参考图像素则吸附到当前模型档位，用户说了就用原话，否则用模型默认。');
    }
    return lines.join('\n');
}

export function formatContentGroundedAskRule(): string {
    return [
        '【提问必须先认内容】先把参考图/画布成品当成现实生活里的真实产品来想：它是什么品类、卖给谁、哪几块信息决定成交。',
        '问题和选项必须点名该产品，并落在该品类会拍板的决策上：交付类型、分块/模块、卖点怎么写。',
        'Already decided 或用户设定里已有画幅/比例时，禁止再问画幅、竖版横版或尺寸。',
        '用户没提投放/渠道时，禁止问平台投放、淘宝天猫或广告位。',
        '用户只说「没有质感 / 不好看 / 太假」时，必须对照画布上已出的成品诊断缺在哪一层，用 ask_user_choice 给出可点选原因（光影、材质、排版、构图），不要只回一句文字追问。',
        '用户要换风格、再设计一套时，再问风格方向；没说换风格就不要先抛风格题。',
        '禁止「模块与张数怎么定」「画面里的文案怎么处理」「哪几屏」「风格怎么统一」这类不带产品信息的固定话术。',
        '选项写成可执行方案（构图 + 模块 + 文案策略），不要只写「4张/5张」。',
        '问询开启的每一轮都走：反思画布与上文 → ask_user_choice 出可点选卡 → 用户答完再总结已确认项并执行。禁止只在正文里提问。',
        '禁止写「已在内部定稿 / 已内部确认」后直接 gen_image；用户没点选就不算出过方向。',
    ].join('\n');
}

export function formatInquireGateNudge(trigger?: CanvasAgentAskTrigger, skillName?: string): string {
    if (skillName) {
        return `【问询模式 · Skill「${skillName}」】立即 ask_user_choice（choiceType=skill_direction）给出 3～5 个从技能步骤推导的方向。不要把技能步骤本身当选项，不要套通用海报模板。问完后停。禁止先 gen_image。禁止写「已在内部定稿」。`;
    }
    if (trigger === 'reference_analysis') {
        return [
            '【问询模式】参考契约已注入。先 ask_user_choice，只问仍会改变产物、且不在 Already decided 里的轴。问题自己写，带 rationale 与 axis，不要套题库。问完再写提示词并连续 gen_image。',
            formatContentGroundedAskRule(),
        ].join('\n');
    }
    if (trigger === 'model_tie' || trigger === 'cost_divergence') {
        return '【问询模式 · 模型】先 ask_user_choice(choiceType=generation_model) 让用户确认或改用更快模型。禁止先出图。';
    }
    if (trigger === 'missing_constraint') {
        return '【问询模式】先 ask_user_choice 补仍会改变产物的轴。问题自己写，带 rationale 与 axis。不要问 Already decided。';
    }
    if (trigger === 'clarify_request') {
        return [
            '【问询模式】用户这句还没点明改哪一层。先对照画布已有成品反思，再 ask_user_choice 给出可点选诊断或风格方向。禁止只回文字追问。',
            formatContentGroundedAskRule(),
        ].join('\n');
    }
    return [
        '【问询模式】用户选了问询，先反思再 ask_user_choice。问题自己写，不要套题库。问完再连续 gen_image。',
        '禁止写「已在内部定稿 / 已内部确认」后直接出图；用户没点选就不算出过方向。',
        formatContentGroundedAskRule(),
    ].join('\n');
}

export function formatAgentDeliverablePlanNudge(input: {
    askMode: ChatAgentAskMode;
    userText: string;
    hasPixelFacts?: boolean;
    skillName?: string;
}): string {
    const spoken = parseGenerationQuantity(input.userText);
    const goal = resolveAgentExpectedGenCount({ userText: input.userText, chatImageCount: 0 });
    const detailSet = /详情页|电商详情|产品详情|产品页/.test(input.userText);
    const qty = detailSet && goal.hasGenerationGoal && goal.expected > spoken ? goal.expected : spoken;
    const qtyLine = qty >= 2
        ? `本轮按画布交付 ${qty} 张，规划完成后必须连续提交 ${qty} 次 gen_image。`
        : '件数由分析得出，不要用画布默认值。先从用户原话和参考里分析要几件、每件职责，分析出几件就连续提交几次 gen_image，禁止只出一张交差。';
    const seen = input.hasPixelFacts
        ? '参考图已看过，规划必须用上像素事实与参考契约。'
        : '结合用户原话规划。';
    if (input.skillName) {
        return `【规划后出图 · Skill「${input.skillName}」】${seen}提问和拆页都按技能正文走。${qtyLine}`;
    }
    if (input.askMode === 'inquire') {
        return [
            `【规划后出图】${seen}先把用户原话变成交付物清单和每张职责。`,
            qtyLine,
            '用户选了问询：先反思画布与上文，再 ask_user_choice 出可点选卡，问题自己写（rationale + axis），不要套题库，不要问 Already decided，不要只在正文里追问。问完再为每一张写独立提示词并连续 gen_image。',
            formatContentGroundedAskRule(),
        ].join('');
    }
    if (needsAgentSetPlanning(input.userText)) {
        return [
            `【规划后出图】${seen}在内部完成同一套规划，不要提问。`,
            qtyLine,
            '然后连续 gen_image：每张一条独立提示词；锁已决定的轴，放开未锁定的轴，构图必须不同。',
        ].join('');
    }
    return `【规划后出图】${seen}写好这一张的提示词后立即 gen_image。`;
}

export function canvasAgentProcessingStepLabels(): { analyzing: string; selecting: string; choosing: string } {
    return {
        analyzing: '分析上下文',
        selecting: '选择工具',
        choosing: '选择最优方案',
    };
}
