/**
 * 画布 Agent 自动选模型：池子只来自当前画布可见模型，
 * 用能力标签 + 成本档位匹配。全自动能定就定；问询在平局/高成本时交给用户。
 */
import type { ApiType } from '../config/api.types';
import type { ChatAgentAskPolicy, ChatAgentIntent } from './chatAgentIntent';
import {
    isOpenStyleChangeRequest,
    isVagueQualityFeedback,
    readCanvasAgentTurnDemand,
} from './chatAgentCreativeIntent';
import type { ChatAgentAskMode, ChatAgentGenPrefs, ChatAgentMediaType } from './chatAgentGenPrefs';

export type CanvasAgentModelNeed =
    | 'consistency'
    | 'chinese_text'
    | 'aesthetics'
    | 'speed'
    | 'economy'
    | 'reference'
    | 'multimodal'
    | 'audio_sync'
    | 'multi_shot'
    | 'instruction'
    | 'semantic'
    | 'fidelity';

export type CanvasAgentCostTier = 'fast' | 'standard' | 'premium' | 'heavy';

export type CanvasAgentSelectableModel = {
    id: string;
    type: ApiType;
    provider?: string;
    modelName?: string;
    imageCapabilities?: {
        supportsMultipleImages?: boolean;
        inputType?: string;
    };
};

export type CanvasAgentModelCandidate = {
    model: CanvasAgentSelectableModel;
    score: number;
    matched: CanvasAgentModelNeed[];
    tier: CanvasAgentCostTier;
};

export type CanvasAgentModelSelection = {
    decided: boolean;
    model?: CanvasAgentSelectableModel;
    mediaType: ChatAgentMediaType;
    candidates: CanvasAgentModelCandidate[];
    needsUserChoice: boolean;
    needsCostConfirm: boolean;
    reason?: string;
};

const NEED_KEYWORDS: Record<CanvasAgentModelNeed, string[]> = {
    consistency: ['一致性', '角色一致', '多角色', '主体一致', '保持一致', '要一致', 'consistent'],
    chinese_text: ['中文', '文字', '标题', '文案', '海报字', '书写'],
    aesthetics: ['美学', '艺术', '氛围', '质感', '审美', '好看'],
    speed: ['快点', '先出', '草稿', '快速', '极速'],
    economy: ['便宜', '省', '经济', '低成本'],
    reference: ['参考', '垫图', '图生', '按这张', '还原'],
    multimodal: ['多图', '融合', '多参考', '多模态'],
    audio_sync: ['音画', '口播', '对口型', '带声音', '配音'],
    multi_shot: ['分镜', '多镜头', '多机位', '镜头'],
    instruction: ['严格', '按我说', '指令', '精确'],
    semantic: ['复杂', '语义', '场景丰富'],
    fidelity: ['高清', '4k', '4K', '细节', '精细'],
};

const VIDEO_RE = /视频|成片|镜头|分镜|动起来|animate|video/i;

export function normalizeChatAgentAskMode(value: unknown): ChatAgentAskMode {
    return value === 'inquire' ? 'inquire' : 'auto';
}

export function extractCanvasAgentModelNeeds(text: string, hasRefs: boolean): CanvasAgentModelNeed[] {
    const source = String(text || '');
    const needs = (Object.keys(NEED_KEYWORDS) as CanvasAgentModelNeed[]).filter((need) =>
        NEED_KEYWORDS[need].some((keyword) => source.includes(keyword)),
    );
    if (hasRefs && !needs.includes('reference')) needs.push('reference');
    return needs;
}

function modelHaystack(model: CanvasAgentSelectableModel): string {
    return `${model.id} ${model.modelName || ''} ${model.provider || ''}`.toLowerCase();
}

function isNanoFamily(hay: string): boolean {
    return hay.includes('nano-banana') || hay.includes('nano banana');
}

function isGptImage25(hay: string): boolean {
    return hay.includes('gpt-image-2.5') || hay.includes('gpt-image-25') || hay.includes('gpt-image-2.6') || hay.includes('gpt-image-26');
}

function isGptImage2(hay: string): boolean {
    return hay.includes('gpt-image-2') && !isGptImage25(hay);
}

export function capabilitiesOfCanvasModel(model: CanvasAgentSelectableModel): CanvasAgentModelNeed[] {
    const hay = modelHaystack(model);
    const caps = new Set<CanvasAgentModelNeed>();
    const add = (...items: CanvasAgentModelNeed[]) => items.forEach((item) => caps.add(item));

    if (isNanoFamily(hay)) {
        add('speed', 'economy', 'multimodal');
        if (hay.includes('nano-banana-2') || hay.includes('nano banana 2') || hay.includes('pro')) {
            add('consistency');
        }
    } else if (hay.includes('gemini') && hay.includes('image')) {
        add('instruction', 'semantic');
    }
    if (hay.includes('gpt-image')) {
        add('instruction', 'semantic', 'chinese_text', 'reference');
        if (hay.includes('flare') || hay.includes('fast')) add('speed');
        if (hay.includes('sunburst') || (isGptImage25(hay) && hay.includes('pro'))) add('fidelity', 'aesthetics');
    }
    if (hay.includes('seedream') || hay.includes('即梦')) add('chinese_text', 'consistency', 'speed');
    if (hay.includes('midjourney') || /(^|[^a-z])mj([^a-z]|$)/.test(hay)) add('aesthetics');
    if (hay.includes('flux')) add('fidelity', 'speed');
    if (hay.includes('grok')) add('speed');
    if (hay.includes('qwen') && hay.includes('edit')) add('reference', 'instruction');
    if (hay.includes('kling') || hay.includes('可灵')) add('reference', 'fidelity', 'instruction');
    if (hay.includes('seedance')) add('audio_sync', hay.includes('mini') ? 'economy' : 'speed', 'multimodal');
    if (hay.includes('veo')) add('audio_sync', 'semantic');
    if (hay.includes('sora')) add('aesthetics', 'semantic');
    if (hay.includes('hailuo') || hay.includes('minimax') || hay.includes('海螺')) {
        add('instruction', 'audio_sync');
    }
    if (hay.includes('wan') || hay.includes('万相')) add('multimodal', 'multi_shot');
    if (model.imageCapabilities?.supportsMultipleImages) add('reference', 'multimodal');
    if (hay.includes('turbo') || hay.includes('flash') || hay.includes('lite') || hay.includes('flare') || hay.includes('mini')) {
        add('speed');
    }
    if (hay.includes('4k') || hay.includes('pro') || hay.includes('sunburst') || hay.includes('max')) {
        add('fidelity');
    }
    return [...caps];
}

export function costTierOfCanvasModel(model: CanvasAgentSelectableModel): CanvasAgentCostTier {
    const hay = modelHaystack(model);
    const isVideo = model.type === 'Video';
    if (hay.includes('4k') || hay.includes('max') || hay.includes('omni')) return isVideo ? 'heavy' : 'premium';
    if (hay.includes('pro') || hay.includes('sunburst') || hay.includes('prime')) return 'premium';
    if (hay.includes('turbo') || hay.includes('flash') || hay.includes('lite') || hay.includes('mini') || hay.includes('flare') || hay.includes('fast')) {
        return 'fast';
    }
    return isVideo ? 'standard' : 'fast';
}

/**
 * Qiaodoumayi Image 列表顺序：Flare → Sunburst → GPT Image 2，Nano 不当前置默认。
 * 只在当前画布可见模型池里排序，数字越小越靠前。
 */
export function familyPreferenceRank(model: CanvasAgentSelectableModel): number {
    const hay = modelHaystack(model);
    if (model.type === 'Video') {
        if (hay.includes('seedance') && (hay.includes('mini') || hay.includes('fast') || hay.includes('lite'))) return 0;
        if (hay.includes('seedance')) return 1;
        if (hay.includes('kling') || hay.includes('可灵')) return 2;
        if (hay.includes('hailuo') || hay.includes('minimax') || hay.includes('海螺')) return 3;
        if (hay.includes('wan') || hay.includes('万相')) return 4;
        if (hay.includes('veo')) return 5;
        if (hay.includes('sora')) return 6;
        return 8;
    }
    if (isGptImage25(hay)) {
        if (hay.includes('flare') || hay.includes('fast')) return 0;
        if (hay.includes('sunburst')) return 1;
        return 1;
    }
    if (isGptImage2(hay)) return 2;
    if (hay.includes('gpt-image')) return 3;
    if (hay.includes('seedream') || hay.includes('即梦')) return 4;
    if (hay.includes('qwen') && hay.includes('edit')) return 5;
    if (hay.includes('flux')) return 6;
    if (hay.includes('midjourney') || /(^|[^a-z])mj([^a-z]|$)/.test(hay)) return 7;
    if (hay.includes('grok')) return 8;
    if (isNanoFamily(hay) && (hay.includes('nano-banana-2') || hay.includes('nano banana 2') || hay.includes('pro'))) {
        return 12;
    }
    if (isNanoFamily(hay)) return 13;
    if (hay.includes('gemini') && hay.includes('image')) return 9;
    return 10;
}

function variantPenalty(model: CanvasAgentSelectableModel): number {
    const hay = modelHaystack(model);
    if (hay.includes('-fal') || /\bfal\b/.test(hay)) return 2;
    if (hay.includes('-all')) return 1;
    return 0;
}

/** 画布可见模型按 Qiaodoumayi Image 列表偏好排序，不增删池子。 */
export function sortCanvasModelsByFamilyPreference<T extends CanvasAgentSelectableModel>(
    models: readonly T[],
): T[] {
    return [...models].sort((a, b) => {
        const family = familyPreferenceRank(a) - familyPreferenceRank(b);
        if (family !== 0) return family;
        const variant = variantPenalty(a) - variantPenalty(b);
        if (variant !== 0) return variant;
        return a.id.localeCompare(b.id);
    });
}

function tierRank(tier: CanvasAgentCostTier): number {
    switch (tier) {
        case 'fast':
            return 0;
        case 'standard':
            return 1;
        case 'premium':
            return 2;
        case 'heavy':
            return 3;
    }
}

export function resolveCanvasAgentMediaType(
    prefs: ChatAgentGenPrefs,
    userText: string,
): ChatAgentMediaType {
    if (!prefs.auto) return prefs.mediaType;
    if (VIDEO_RE.test(userText)) return 'video';
    return prefs.mediaType || 'image';
}

function toCandidate(model: CanvasAgentSelectableModel, needs: readonly CanvasAgentModelNeed[]): CanvasAgentModelCandidate {
    const caps = capabilitiesOfCanvasModel(model);
    const matched = needs.filter((need) => caps.includes(need));
    return {
        model,
        score: matched.length,
        matched,
        tier: costTierOfCanvasModel(model),
    };
}

export function selectCanvasAgentModel(input: {
    prefs: ChatAgentGenPrefs;
    visibleModels: readonly CanvasAgentSelectableModel[];
    userText: string;
    hasRefs?: boolean;
}): CanvasAgentModelSelection {
    const mediaType = resolveCanvasAgentMediaType(input.prefs, input.userText);
    const wantType: ApiType = mediaType === 'video' ? 'Video' : 'Image';
    const needs = extractCanvasAgentModelNeeds(input.userText, Boolean(input.hasRefs));
    let pool = input.visibleModels.filter((model) => model.type === wantType);

    if (!input.prefs.auto && input.prefs.modelId) {
        const pinned = pool.find((model) => model.id === input.prefs.modelId)
            || input.visibleModels.find((model) => model.id === input.prefs.modelId);
        if (pinned) {
            const candidate = toCandidate(pinned, needs);
            return {
                decided: true,
                model: pinned,
                mediaType,
                candidates: [candidate],
                needsUserChoice: false,
                needsCostConfirm: false,
            };
        }
    }

    if (pool.length === 0) {
        return {
            decided: false,
            mediaType,
            candidates: [],
            needsUserChoice: false,
            needsCostConfirm: false,
            reason: 'no_model_in_pool',
        };
    }

    const scored = pool.map((model) => toCandidate(model, needs));
    scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const family = familyPreferenceRank(a.model) - familyPreferenceRank(b.model);
        if (family !== 0) return family;
        const variant = variantPenalty(a.model) - variantPenalty(b.model);
        if (variant !== 0) return variant;
        if (tierRank(a.tier) !== tierRank(b.tier)) return tierRank(a.tier) - tierRank(b.tier);
        return a.model.id.localeCompare(b.model.id);
    });

    const top = scored[0];
    const tied = scored.filter((item) => (
        item.score === top.score
        && familyPreferenceRank(item.model) === familyPreferenceRank(top.model)
        && variantPenalty(item.model) === variantPenalty(top.model)
    ));
    const needsUserChoice = tied.length > 1 && top.score > 0;
    const needsCostConfirm = !needsUserChoice && (top.tier === 'premium' || top.tier === 'heavy');

    return {
        decided: !needsUserChoice,
        model: needsUserChoice ? undefined : top.model,
        mediaType,
        candidates: scored,
        needsUserChoice,
        needsCostConfirm,
        reason: needsUserChoice ? 'tie' : top.score === 0 ? 'no_capability_match' : undefined,
    };
}

/** 全自动：平局取更便宜的，高成本也不打断。问询：平局/高成本交给用户。 */
export function applyAskModeToModelSelection(
    selection: CanvasAgentModelSelection,
    askMode: ChatAgentAskMode,
): CanvasAgentModelSelection {
    if (askMode === 'inquire') return selection;
    const winner = selection.model || selection.candidates[0]?.model;
    return {
        ...selection,
        decided: Boolean(winner),
        model: winner,
        needsUserChoice: false,
        needsCostConfirm: false,
        reason: winner ? undefined : selection.reason,
    };
}

export function shouldForceInquireGate(intent: ChatAgentIntent, askMode: ChatAgentAskMode): boolean {
    if (askMode !== 'inquire') return false;
    if (intent.loopMode === 'observe') return false;
    if (intent.taskClass === 'destroy' || intent.taskClass === 'analyze' || intent.taskClass === 'manage') {
        return false;
    }
    if (intent.taskClass === 'execute' && intent.askPolicy === 'must_not_ask') return false;
    if (isVagueQualityFeedback(intent.originalText) || isOpenStyleChangeRequest(intent.originalText)) {
        return true;
    }
    if (intent.taskClass === 'continuation' && (intent.askPolicy === 'must_not_ask' || /继续|同样风格|再出一张|同上/.test(intent.originalText))) {
        return false;
    }
    if (readCanvasAgentTurnDemand(intent.originalText).shouldSkipInquire) {
        return false;
    }
    if (intent.outputKind === 'none' && intent.taskClass === 'default') return false;
    return (
        intent.outputKind === 'image'
        || intent.outputKind === 'video'
        || intent.outputKind === 'series'
        || intent.outputKind === 'project'
        || intent.taskClass === 'design_brief'
        || intent.taskClass === 'redesign'
        || intent.taskClass === 'project'
        || intent.taskClass === 'default'
        || intent.taskClass === 'continuation'
    );
}

export function applyAskModeToIntent(intent: ChatAgentIntent, askMode: ChatAgentAskMode): ChatAgentIntent {
    if (askMode === 'auto') {
        if (intent.taskClass === 'destroy' || intent.loopMode === 'observe') return intent;
        return {
            ...intent,
            askPolicy: 'must_not_ask' as ChatAgentAskPolicy,
            needsDesignDirectionGate: false,
            needsProjectPlanGate: false,
            summary: `${intent.summary} · 全自动`,
        };
    }
    if (askMode === 'inquire' && shouldForceInquireGate(intent, askMode)) {
        return {
            ...intent,
            askPolicy: 'may_ask',
            summary: `${intent.summary} · 问询`,
        };
    }
    return intent;
}

export function shouldRejectInquiryForAskMode(
    askMode: ChatAgentAskMode,
    askPolicy: ChatAgentAskPolicy,
    choiceType?: string,
): boolean {
    if (askMode === 'auto') {
        return choiceType !== 'confirm_action'
            && choiceType !== 'destruction_level'
            && choiceType !== 'reference_source';
    }
    return false;
}

export function attachResolvedAutoModel(
    prefs: ChatAgentGenPrefs,
    selection: CanvasAgentModelSelection,
): ChatAgentGenPrefs {
    if (!prefs.auto || !selection.model) return { ...prefs, mediaType: selection.mediaType };
    return {
        ...prefs,
        mediaType: selection.mediaType,
        resolvedModelId: selection.model.id,
    };
}

export function formatCanvasAgentModelSelectionBlock(selection: CanvasAgentModelSelection, askMode: ChatAgentAskMode): string {
    if (!selection.candidates.length) return '';
    const top = selection.candidates.slice(0, 4).map((item) => {
        const name = item.model.modelName || item.model.id;
        const matched = item.matched.length ? item.matched.join('+') : '默认';
        return `${name}（${item.model.id}，${matched}，${item.tier}）`;
    });
    if (askMode === 'inquire' && selection.needsUserChoice) {
        return [
            '【问询 · 模型平局】必须先 ask_user_choice(choiceType=generation_model)，用下面候选做选项，等用户点选后再 create/run。',
            top.join('；'),
        ].join('\n');
    }
    if (askMode === 'inquire' && selection.needsCostConfirm && selection.model) {
        return [
            `【问询 · 高成本】候选 ${selection.model.modelName || selection.model.id} 档位 ${selection.candidates[0]?.tier}。`,
            '先 ask_user_choice(choiceType=generation_model) 让用户确认继续或改用更快模型；不要静默提交。',
        ].join('\n');
    }
    if (selection.model) {
        return `【自动选模】本轮使用 ${selection.model.modelName || selection.model.id}，payload.model 必须是 \`${selection.model.id}\`。禁止用 list_generation_models 覆盖。`;
    }
    return top.length ? `【自动选模候选】${top.join('；')}` : '';
}
