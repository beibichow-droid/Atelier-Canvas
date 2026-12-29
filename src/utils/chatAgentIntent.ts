/**
 * Canvas Chat Agent 结构化意图：进模型前决定问不问、计划还是执行、暴露哪些工具。
 * 规则快路径复用 chatAgentCreativeIntent，避免再把分类写进巨型 system prompt。
 */
import {
    detectBatchTaskIntent,
    detectChatAgentCreativeIntent,
    isAgentUserSelectionText,
    isCreativeDesignBriefIntent,
    isCreativeProjectBriefIntent,
    isRedesignExecutionApproved,
    isRedesignIntent,
    isReferenceDirectedCreationIntent,
    isSimilarVariationIntent,
    isSkipDesignInquiryIntent,
    isStyleContinuationIntent,
    requiresOriginalUiLayoutChoice,
    requiresRedesignDirectionGate,
    type ChatAgentCreativeIntent,
} from './chatAgentCreativeIntent';
import {
    isApproveOnlyDemand,
    isInquireOnlyDemand,
    resolveChatAgentVideoDepth,
    splitChatAgentDemandAtoms,
    type ChatAgentDemandAtom,
    type ChatAgentVideoDepth,
} from './chatAgentThinkingContract';

export type ChatAgentTaskClass =
    | 'analyze'
    | 'design_brief'
    | 'redesign'
    | 'project'
    | 'continuation'
    | 'execute'
    | 'manage'
    | 'destroy'
    | 'default';

export type ChatAgentAskPolicy = 'must_ask' | 'may_ask' | 'must_not_ask';
export type ChatAgentLoopMode = 'observe' | 'plan' | 'execute';
export type ChatAgentMediaRole = 'this_turn_attachment' | 'selected_node' | 'named_reference' | 'none';
export type ChatAgentOutputKind = 'none' | 'image' | 'series' | 'video' | 'project';

export type ChatAgentIntent = {
    taskClass: ChatAgentTaskClass;
    confidence: 'high' | 'medium' | 'low';
    askPolicy: ChatAgentAskPolicy;
    loopMode: ChatAgentLoopMode;
    mediaRole: ChatAgentMediaRole;
    outputKind: ChatAgentOutputKind;
    creativeIntent: ChatAgentCreativeIntent;
    needsDesignDirectionGate: boolean;
    needsProjectPlanGate: boolean;
    demandAtoms: ChatAgentDemandAtom[];
    videoDepth: ChatAgentVideoDepth;
    originalText: string;
    summary: string;
};

export type { ChatAgentDemandAtom, ChatAgentVideoDepth };

const ANALYZE_RE = /^(分析|看看|描述一下|这是什么|讲讲|解读|对比一下|比较一下)/;
const ANALYZE_BODY_RE = /分析|看看这|描述一下|这是什么|解读这/;
const GEN_RE = /生成|出图|做一|做张|做个|画一|海报|封面|设计|出一/;

function summarizeIntent(
    taskClass: ChatAgentTaskClass,
    loopMode: ChatAgentLoopMode,
    askPolicy: ChatAgentAskPolicy,
    atoms: ChatAgentDemandAtom[],
    videoDepth: ChatAgentVideoDepth,
): string {
    const extras = [
        atoms.length ? atoms.join('+') : '',
        videoDepth !== 'none' ? `视频${videoDepth}` : '',
    ].filter(Boolean);
    return `${labelFor(taskClass)} · ${loopMode} · ${askPolicy}${extras.length ? ` · ${extras.join(' · ')}` : ''}`;
}
const SERIES_RE = /每个|各出|分别|多张|批量|几个角色|每张|一套|一组|一批|几个|几张/;
const DESTROY_RE = /删除节点|删掉节点|清掉孤立|清理孤立|删除这些|把这[张个]删/;
const MANAGE_RE = /正稿|定稿|哪张更好|选一张当|标记为|对比候选|选正稿/;
const NAMED_REF_RE = /参考这[个张]|参考那个|参考节点|参考画面|用这[张个]当参考/;

export type ResolveChatAgentIntentInput = {
    userText: string;
    chatImageCount?: number;
    chatVideoCount?: number;
    hasSelectedCanvasNodes?: boolean;
};

function resolveMediaRole(input: ResolveChatAgentIntentInput): ChatAgentMediaRole {
    if ((input.chatImageCount ?? 0) > 0 || (input.chatVideoCount ?? 0) > 0) return 'this_turn_attachment';
    if (NAMED_REF_RE.test(input.userText)) return 'named_reference';
    if (input.hasSelectedCanvasNodes) return 'selected_node';
    return 'none';
}

function isPureAnalysis(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed) return false;
    if (GEN_RE.test(trimmed) && /设计|海报|封面|生成|做一/.test(trimmed)) return false;
    if (ANALYZE_RE.test(trimmed) && !/设计|海报|封面|生成|做一/.test(trimmed)) return true;
    return ANALYZE_BODY_RE.test(trimmed) && !GEN_RE.test(trimmed);
}

function labelFor(taskClass: ChatAgentTaskClass): string {
    switch (taskClass) {
        case 'analyze':
            return '纯分析 / 视觉问答';
        case 'design_brief':
            return '创意设计简报（先征询方向）';
        case 'redesign':
            return '重新设计 / 换风格';
        case 'project':
            return '一套资产（先计划后确认）';
        case 'continuation':
            return '延续既有风格';
        case 'execute':
            return '已确认，直接执行';
        case 'manage':
            return '资产管理 / 选正稿';
        case 'destroy':
            return '破坏性操作（须确认）';
        default:
            return '常规画布任务';
    }
}

export function resolveChatAgentIntent(input: ResolveChatAgentIntentInput): ChatAgentIntent {
    const userText = String(input.userText || '').trim();
    const mediaRole = resolveMediaRole(input);
    const chatImageCount = input.chatImageCount ?? 0;
    const referenceDirected = isReferenceDirectedCreationIntent(userText, chatImageCount);
    const explicitlyContinuesEarlierWork =
        /继续|同上|上面|之前|刚才|上一个|上一轮|前面那|延续已有|沿用已有|这种风格|这个风格|角色还是|主体还是|人物还是/i.test(userText);
    // “参考本轮图一，给图二做类似画面”是新的多模态合成，不是复制旧 prompt 的延续任务。
    // 旧规则把“类似”一律判为 continuation，正是模板化提示词的主要来源。
    const freshReferenceCreation = referenceDirected && chatImageCount > 0 && !explicitlyContinuesEarlierWork;
    const detectedCreativeIntent = detectChatAgentCreativeIntent(userText);
    const creativeIntent = freshReferenceCreation && detectedCreativeIntent === 'continuation'
        ? 'default'
        : detectedCreativeIntent;
    const needsDesignDirectionGate =
        (requiresRedesignDirectionGate(userText) && !referenceDirected) ||
        requiresOriginalUiLayoutChoice(userText);
    const needsProjectPlanGate = isCreativeProjectBriefIntent(userText);
    const batch = detectBatchTaskIntent(userText, chatImageCount);
    const series = batch.isBatch || SERIES_RE.test(userText);
    const demandAtoms = splitChatAgentDemandAtoms(userText);
    const videoDepth = resolveChatAgentVideoDepth(userText);
    const video = videoDepth === 'clip' || videoDepth === 'film';

    const base = {
        creativeIntent,
        needsDesignDirectionGate,
        needsProjectPlanGate,
        demandAtoms,
        videoDepth,
        originalText: userText,
        mediaRole,
    };

    const finish = (
        partial: Pick<ChatAgentIntent, 'taskClass' | 'confidence' | 'askPolicy' | 'loopMode' | 'outputKind'> &
            Partial<Pick<ChatAgentIntent, 'needsDesignDirectionGate' | 'needsProjectPlanGate'>>,
    ): ChatAgentIntent => applyThinkingOverlay({
        ...base,
        ...partial,
        needsDesignDirectionGate: partial.needsDesignDirectionGate ?? needsDesignDirectionGate,
        needsProjectPlanGate: partial.needsProjectPlanGate ?? needsProjectPlanGate,
        summary: summarizeIntent(
            partial.taskClass,
            partial.loopMode,
            partial.askPolicy,
            demandAtoms,
            videoDepth,
        ),
    });

    if (!userText) {
        return finish({
            taskClass: 'default',
            confidence: 'low',
            askPolicy: 'may_ask',
            loopMode: 'execute',
            outputKind: 'none',
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
        });
    }

    if (isRedesignExecutionApproved(userText) || isSkipDesignInquiryIntent(userText)) {
        return finish({
            taskClass: 'execute',
            confidence: 'high',
            askPolicy: 'must_not_ask',
            loopMode: 'execute',
            outputKind: video ? 'video' : series ? 'series' : 'image',
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
        });
    }

    if (isAgentUserSelectionText(userText)) {
        return finish({
            taskClass: 'execute',
            confidence: 'high',
            askPolicy: 'must_not_ask',
            loopMode: 'execute',
            outputKind: video ? 'video' : 'image',
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
        });
    }

    if (DESTROY_RE.test(userText)) {
        return finish({
            taskClass: 'destroy',
            confidence: 'high',
            askPolicy: 'must_ask',
            loopMode: 'execute',
            outputKind: 'none',
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
        });
    }

    if (isPureAnalysis(userText)) {
        return finish({
            taskClass: 'analyze',
            confidence: 'high',
            askPolicy: 'may_ask',
            loopMode: 'observe',
            outputKind: 'none',
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
        });
    }

    if (!video && (input.hasSelectedCanvasNodes || /第[一二三四五六七八九十\d]+张|这张|这幅|选中/u.test(userText)) &&
        /角色|标题|背景|文案|构图|配色|主体/u.test(userText) &&
        /修改|改成|改为|放大|缩小|换成|保留|不变|别变/u.test(userText)) {
        return finish({ taskClass: 'continuation', confidence: 'high', askPolicy: 'must_not_ask',
            loopMode: 'execute', outputKind: 'image', needsDesignDirectionGate: false, needsProjectPlanGate: false });
    }

    if (MANAGE_RE.test(userText) && !isCreativeDesignBriefIntent(userText) && !isRedesignIntent(userText)) {
        return finish({
            taskClass: 'manage',
            confidence: 'high',
            askPolicy: 'may_ask',
            loopMode: 'observe',
            outputKind: 'none',
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
        });
    }

    if (needsProjectPlanGate) {
        return finish({
            taskClass: 'project',
            confidence: 'high',
            // “一套资产”仍可让 LLM 在内部建立项目计划，但不再把计划当成人工审批门禁。
            // 只要用户已经明确要求生产，就像 qiaodomayi 一样直接进入工具执行。
            askPolicy: 'may_ask',
            loopMode: 'execute',
            outputKind: 'project',
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
        });
    }

    if (isRedesignIntent(userText) || creativeIntent === 'redesign') {
        return finish({
            taskClass: 'redesign',
            confidence: 'high',
            askPolicy: 'may_ask',
            loopMode: 'execute',
            outputKind: video ? 'video' : 'image',
            needsDesignDirectionGate: false,
        });
    }

    if (referenceDirected || isCreativeDesignBriefIntent(userText)) {
        return finish({
            taskClass: 'design_brief',
            confidence: 'high',
            askPolicy: needsDesignDirectionGate ? 'may_ask' : referenceDirected ? 'must_not_ask' : 'may_ask',
            loopMode: 'execute',
            outputKind: video ? 'video' : series ? 'series' : 'image',
            needsDesignDirectionGate,
        });
    }

    if (!freshReferenceCreation && (isStyleContinuationIntent(userText) || creativeIntent === 'continuation')) {
        return finish({
            taskClass: 'continuation',
            confidence: 'high',
            askPolicy: 'must_not_ask',
            loopMode: 'execute',
            outputKind: video ? 'video' : series ? 'series' : 'image',
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
        });
    }

    if (GEN_RE.test(userText)) {
        return finish({
            taskClass: 'default',
            confidence: 'medium',
            askPolicy: 'may_ask',
            loopMode: 'execute',
            outputKind: video ? 'video' : series ? 'series' : 'image',
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
        });
    }

    return finish({
        taskClass: 'default',
        confidence: 'low',
        askPolicy: 'may_ask',
        loopMode: 'execute',
        outputKind: 'none',
        needsDesignDirectionGate: false,
        needsProjectPlanGate: false,
    });
}

function applyThinkingOverlay(intent: ChatAgentIntent): ChatAgentIntent {
    const { demandAtoms, videoDepth, taskClass } = intent;
    if (taskClass === 'destroy' || taskClass === 'manage') return intent;

    const patch = (partial: Partial<ChatAgentIntent>): ChatAgentIntent => {
        const next = { ...intent, ...partial };
        next.summary = summarizeIntent(
            next.taskClass,
            next.loopMode,
            next.askPolicy,
            next.demandAtoms,
            next.videoDepth,
        );
        return next;
    };

    // Explicit text-only feedback must not enter generation or design-choice gates.
    if (/(?:只|仅)(?:用[^，。！？]{0,8})?(?:回复|复述|(?:给|提供|输出)[^。！？]{0,16}(?:文字|方案|文案|分析|提示词))/.test(intent.originalText)
        && /(?:不要|不用|别)(?:再)?(?:生图|出图|生成(?:图片|图像|视频|新图))/.test(intent.originalText)) {
        return patch({ taskClass: 'analyze', loopMode: 'observe', outputKind: 'none',
            askPolicy: 'must_not_ask', demandAtoms: ['inquire'],
            needsDesignDirectionGate: false, needsProjectPlanGate: false });
    }

    if (videoDepth === 'understand' || videoDepth === 'reverse') {
        return patch({
            taskClass: 'analyze',
            loopMode: 'observe',
            outputKind: 'none',
            askPolicy: 'may_ask',
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
        });
    }

    if (videoDepth === 'clip' || videoDepth === 'film') {
        return patch({
            outputKind: 'video',
            loopMode: 'execute',
            askPolicy: demandAtoms.includes('modify') ? 'must_not_ask' : intent.askPolicy,
            needsProjectPlanGate: false,
        });
    }

    if (isApproveOnlyDemand(demandAtoms)) {
        return patch({
            taskClass: 'analyze',
            loopMode: 'observe',
            outputKind: 'none',
            askPolicy: 'may_ask',
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
        });
    }

    if (isInquireOnlyDemand(demandAtoms) && intent.outputKind === 'none' && taskClass === 'default') {
        return patch({
            taskClass: 'analyze',
            loopMode: 'observe',
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
        });
    }

    if (demandAtoms.includes('modify') && !demandAtoms.includes('proceed') && taskClass !== 'design_brief') {
        return patch({
            loopMode: 'execute',
            askPolicy: 'must_not_ask',
            needsDesignDirectionGate: false,
        });
    }

    return intent;
}

export function isWriteCanvasToolAllowed(loopMode: ChatAgentLoopMode): boolean {
    return loopMode === 'execute';
}

export function shouldRejectDesignInquiry(askPolicy: ChatAgentAskPolicy, choiceType?: string): boolean {
    if (askPolicy !== 'must_not_ask') return false;
    return choiceType === 'design_direction' || choiceType === 'creative_project_approval';
}
