/**
 * Qiaodoumayi-style ask qualification: the model writes questions, the framework
 * only checks eligibility. No topic bank, no example questions.
 */
import {
    isOpenStyleChangeRequest,
    parseFollowUpSpokenCount,
    parseGenerationQuantity,
} from './chatAgentCreativeIntent';
import { extractExplicitRatioFromText } from './chatAgentRatioResolve';

export type CanvasAgentConstraintSource =
    | { kind: 'user'; quote: string }
    | { kind: 'artifact'; refId?: string }
    | { kind: 'answer'; question: string }
    | { kind: 'inferred'; reason: string };

export type CanvasAgentResolvedAxis = {
    axis: string;
    value: string;
    source: CanvasAgentConstraintSource;
};

export type CanvasAgentAskDraft = {
    id?: string;
    question: string;
    mode?: 'single' | 'multiple' | 'text';
    options?: Array<{ id: string; label: string }>;
    rationale?: string;
    axis?: string;
};

export type CanvasAgentAskRejectReason =
    | 'no-rationale'
    | 'axis-resolved'
    | 'empty-question'
    | 'duplicate-axis-in-batch'
    | 'budget-questions'
    | 'budget-rounds'
    | 'generic-script';

const GENERIC_ASK_SCRIPT =
    /模块与张数怎么定|画面里的文案怎么处理|要先出哪几屏|风格怎么统一|要不要加LOGO|主题是什么[？?]?$/;

function isGenericAskScript(question: string): boolean {
    const text = String(question || '').replace(/\s+/g, '');
    if (!GENERIC_ASK_SCRIPT.test(text)) return false;
    return !/这[台款张个]|一加|旗舰|婴儿|邀请函|咖啡|手机|镜头|模组|品牌/.test(text);
}

export const ASK_CUSTOM_OPTION_LABEL = '其他…';
export const DEFAULT_ASK_BUDGET = { maxQuestions: 6, maxQuestionRounds: 2 };

const LOCK_MARKERS: ReadonlyArray<{ axis: string; markers: readonly string[] }> = [
    { axis: 'palette', markers: ['色彩', '配色', '色值', 'hex', 'palette', 'colour', 'color'] },
    { axis: 'typography', markers: ['字体', '字号', '字重', '行高', 'typography', 'font'] },
    { axis: 'layout', markers: ['排版', '版面', '布局', '层级比例', 'layout'] },
    { axis: 'composition', markers: ['构图', '取景', '视角', 'composition'] },
    { axis: 'subject', markers: ['主体', '人物', '角色', '产品', 'subject'] },
    { axis: 'lighting', markers: ['光影', '光线', 'lighting'] },
];
const RELEASE_MARKERS = ['不绑定', '不限制', '不限', '无需', '不约束', 'not bind', 'unconstrained'];

const SYSTEM_ASK_TYPES = new Set([
    'confirm_action',
    'generation_model',
    'skill_direction',
    'destruction_level',
    'creative_project_approval',
]);

export function isSystemAskChoiceType(choiceType?: string): boolean {
    return SYSTEM_ASK_TYPES.has(String(choiceType || ''));
}

export function deriveContractAxes(text: string): { locks: string[]; releases: string[] } {
    const locks = new Set<string>();
    const releases = new Set<string>();
    for (const clause of String(text || '').split(/[；;。\n，,]/)) {
        const granting = RELEASE_MARKERS.some((marker) => clause.includes(marker));
        for (const { axis, markers } of LOCK_MARKERS) {
            if (!markers.some((marker) => clause.includes(marker))) continue;
            if (granting) releases.add(axis);
            else locks.add(axis);
        }
    }
    for (const axis of releases) locks.delete(axis);
    return { locks: [...locks], releases: [...releases] };
}

const RATIO_ASK_RE = /画幅|比例|竖版|横版|方形|正方形/;
const PLATFORM_ASK_RE = /投放平台|主要投放|淘宝|天猫|京东|抖音|小红书|得物|拼多多/;

export function inferAskAxisFromQuestion(question: string): string {
    const text = String(question || '');
    if (RATIO_ASK_RE.test(text)) return 'ratio';
    if (PLATFORM_ASK_RE.test(text)) return 'platform';
    return '';
}

export function collectResolvedAxesFromBrief(input: {
    userText: string;
    pixelFacts?: string;
    answers?: Array<{ axis?: string; question?: string; value: string }>;
    prefsRatio?: string;
}): CanvasAgentResolvedAxis[] {
    const axes = new Map<string, CanvasAgentResolvedAxis>();
    const pin = (item: CanvasAgentResolvedAxis) => {
        if (!axes.has(item.axis)) axes.set(item.axis, item);
    };
    const text = String(input.userText || '').trim();
    const qty = parseFollowUpSpokenCount(text) || parseGenerationQuantity(text);
    if (qty >= 1) {
        const quote = text.match(/([一二三四五六七八九十两]|\d+)\s*[张个幅组屏]/)?.[0] || `${qty}张`;
        pin({ axis: 'count', value: String(qty), source: { kind: 'user', quote } });
    }
    const ratio = extractExplicitRatioFromText(text);
    if (ratio) {
        pin({ axis: 'ratio', value: ratio, source: { kind: 'user', quote: ratio } });
    }
    const prefsRatio = String(input.prefsRatio || '').trim();
    if (prefsRatio && prefsRatio !== '智能') {
        pin({
            axis: 'ratio',
            value: prefsRatio,
            source: { kind: 'user', quote: `设定 ${prefsRatio}` },
        });
    }
    if (!PLATFORM_ASK_RE.test(text)) {
        pin({
            axis: 'platform',
            value: 'skip',
            source: { kind: 'inferred', reason: '用户未提投放平台' },
        });
    }
    if (/风格一致|统一风格/.test(text)) {
        const quote = text.match(/风格一致|统一风格/)?.[0] || '风格一致';
        pin({
            axis: 'consistency',
            value: 'keep-set-consistent',
            source: { kind: 'user', quote },
        });
    }
    const namedStyle = text.match(/蜡笔小新|赛博|水彩|写实|动漫|扁平|国潮|油画|像素|复古/)?.[0];
    if (namedStyle && !isOpenStyleChangeRequest(text)) {
        pin({
            axis: 'style',
            value: namedStyle,
            source: { kind: 'user', quote: namedStyle },
        });
    }
    const facts = String(input.pixelFacts || '').trim();
    if (facts) {
        const contract = deriveContractAxes(facts);
        for (const axis of contract.locks) {
            pin({
                axis,
                value: 'locked-by-reference',
                source: { kind: 'artifact', refId: 'look' },
            });
        }
        for (const axis of contract.releases) {
            pin({
                axis: `${axis}:free`,
                value: 'released-by-reference',
                source: { kind: 'artifact', refId: 'look' },
            });
        }
    }
    for (const answer of input.answers || []) {
        const axis = String(answer.axis || '').trim();
        if (!axis) continue;
        pin({
            axis,
            value: answer.value,
            source: { kind: 'answer', question: answer.question || axis },
        });
    }
    return [...axes.values()];
}

export function renderAlreadyDecidedBlock(axes: readonly CanvasAgentResolvedAxis[]): string {
    if (!axes.length) return '';
    const lines = axes.map((item) => {
        const origin = item.source.kind === 'user'
            ? `from the request: "${item.source.quote}"`
            : item.source.kind === 'artifact'
                ? `from reference ${item.source.refId || 'look'}`
                : item.source.kind === 'answer'
                    ? `from what the user answered`
                    : `inferred: ${item.source.reason}`;
        return `- ${item.axis} = ${item.value}  (${origin})`;
    });
    return ['【Already decided】', 'Do not ask about any of these.', ...lines].join('\n');
}

/** Locks/releases from looked-at references. Style consistency lives here, not in a topic bank. */
export function renderReferenceContractBlock(axes: readonly CanvasAgentResolvedAxis[]): string {
    const locks = axes
        .filter((item) => item.source.kind === 'artifact' && !item.axis.endsWith(':free'))
        .map((item) => item.axis);
    const releases = axes
        .filter((item) => item.source.kind === 'artifact' && item.axis.endsWith(':free'))
        .map((item) => item.axis.replace(/:free$/, ''));
    if (!locks.length && !releases.length) return '';
    return [
        '【参考契约】',
        locks.length ? `locks: ${locks.join(', ')}` : '',
        releases.length ? `releases: ${releases.join(', ')}` : '',
        '生成时遵守 locks，必须行使 releases：锁住的轴整套一致，放开的轴每张都要变。',
    ].filter(Boolean).join('\n');
}

/** Mechanism ④: a constraint without a source is a guess presented as a requirement. */
export function formatConstraintSourceRule(): string {
    return [
        '【约束来源】写进计划或提示词的每条约束必须能指出从哪来：',
        '- user + 原文引用',
        '- artifact + 参考契约',
        '- answer + 用户刚答',
        '- inferred + 具体理由（少用）',
        '没有来源的不要写成需求。',
    ].join('\n');
}

export function ensureAskEscapeHatch<T extends { id: string; label: string }>(
    options: T[],
): T[] {
    if (options.some((item) => item.label === ASK_CUSTOM_OPTION_LABEL || item.id === '__custom__')) {
        return options;
    }
    return [...options, { id: '__custom__', label: ASK_CUSTOM_OPTION_LABEL } as T];
}

export function qualifyCanvasAgentAsk(input: {
    questions: CanvasAgentAskDraft[];
    resolvedAxes?: readonly CanvasAgentResolvedAxis[];
    questionRounds?: number;
    questionsAsked?: number;
    budget?: { maxQuestions: number; maxQuestionRounds: number };
    /** 问询模式由用户主动打开：缺 rationale 仍可出题，避免整卡被框架吃掉。 */
    requireRationale?: boolean;
}): {
    accepted: CanvasAgentAskDraft[];
    rejected: Array<{ question: string; axis?: string; reason: CanvasAgentAskRejectReason }>;
} {
    const budget = input.budget || DEFAULT_ASK_BUDGET;
    const resolved = new Set((input.resolvedAxes || []).map((item) => item.axis));
    const accepted: CanvasAgentAskDraft[] = [];
    const rejected: Array<{ question: string; axis?: string; reason: CanvasAgentAskRejectReason }> = [];
    if ((input.questionRounds || 0) >= budget.maxQuestionRounds) {
        for (const question of input.questions) {
            rejected.push({ question: question.question, axis: question.axis, reason: 'budget-rounds' });
        }
        return { accepted, rejected };
    }
    const seenAxes = new Set<string>();
    let used = input.questionsAsked || 0;
    for (const question of input.questions) {
        const text = String(question.question || '').trim();
        const rationale = String(question.rationale || '').trim();
        const axis = String(question.axis || inferAskAxisFromQuestion(text) || '').trim();
        if (!text) {
            rejected.push({ question: text, axis, reason: 'empty-question' });
            continue;
        }
        if (isGenericAskScript(text)) {
            rejected.push({ question: text, axis, reason: 'generic-script' });
            continue;
        }
        if (!rationale && input.requireRationale !== false) {
            rejected.push({ question: text, axis, reason: 'no-rationale' });
            continue;
        }
        if (axis && resolved.has(axis)) {
            rejected.push({ question: text, axis, reason: 'axis-resolved' });
            continue;
        }
        if (axis && seenAxes.has(axis)) {
            rejected.push({ question: text, axis, reason: 'duplicate-axis-in-batch' });
            continue;
        }
        if (used >= budget.maxQuestions) {
            rejected.push({ question: text, axis, reason: 'budget-questions' });
            continue;
        }
        if (axis) seenAxes.add(axis);
        used += 1;
        accepted.push({
            ...question,
            question: text,
            rationale,
            axis: axis || undefined,
            options: question.options?.length
                ? ensureAskEscapeHatch(question.options)
                : question.options,
        });
    }
    return { accepted, rejected };
}

export function isAskNothingLeftToAsk(
    rejected: Array<{ reason: CanvasAgentAskRejectReason }>,
): boolean {
    return rejected.length > 0 && rejected.every((item) => (
        item.reason === 'axis-resolved'
        || item.reason === 'budget-rounds'
        || item.reason === 'budget-questions'
        || item.reason === 'duplicate-axis-in-batch'
    ));
}

export function formatAskRejectionInstruction(
    rejected: Array<{ question: string; axis?: string; reason: CanvasAgentAskRejectReason }>,
    opts?: { inquire?: boolean },
): string {
    const canned = rejected.some((item) => item.reason === 'generic-script');
    const inquire = Boolean(opts?.inquire);
    return JSON.stringify({
        ask_user_rejected: rejected,
        instruction: canned
            ? 'Do not use canned scripts. Name the actual product/subject from the look facts, then ask a market-professional design decision with executable options.'
            : inquire
              ? 'Rewrite ask_user_choice with a new axis and clickable options. Do not write 已在内部定稿 / 已内部确认, and do not gen_image until the user clicks.'
              : 'Do not ask. Proceed with what you can infer, or revise the question with rationale and a new axis.',
    });
}
