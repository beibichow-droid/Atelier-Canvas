import { describe, expect, it } from 'vitest';
import {
    applyAskModeToIntent,
    applyAskModeToModelSelection,
    attachResolvedAutoModel,
    capabilitiesOfCanvasModel,
    extractCanvasAgentModelNeeds,
    familyPreferenceRank,
    selectCanvasAgentModel,
    sortCanvasModelsByFamilyPreference,
    shouldForceInquireGate,
    shouldRejectInquiryForAskMode,
} from '../chatAgentAutoModelSelect';
import { DEFAULT_CHAT_AGENT_GEN_PREFS } from '../chatAgentGenPrefs';
import { resolveChatAgentIntent } from '../chatAgentIntent';

const models = [
    { id: 'nano-banana-2', type: 'Image' as const, modelName: 'Nano Banana 2', imageCapabilities: { supportsMultipleImages: true } },
    { id: 'seedream-4.5', type: 'Image' as const, modelName: 'Seedream 4.5' },
    { id: 'mj-v6', type: 'Image' as const, modelName: 'Midjourney v6' },
    { id: 'kling-v3-fal', type: 'Video' as const, modelName: 'Kling 3' },
    { id: 'seedance-2.0-mini-sdols', type: 'Video' as const, modelName: 'Seedance 2.0 Mini' },
];

const canvasPool = [
    { id: 'gpt-image-2.5-flare', type: 'Image' as const, modelName: 'GPT Image 2.5 Fast', imageCapabilities: { supportsMultipleImages: true } },
    { id: 'gpt-image-2.5-sunburst', type: 'Image' as const, modelName: 'GPT Image 2.5 Pro', imageCapabilities: { supportsMultipleImages: true } },
    { id: 'gpt-image-2', type: 'Image' as const, modelName: 'GPT Image 2', imageCapabilities: { supportsMultipleImages: true } },
    { id: 'nano-banana-2', type: 'Image' as const, modelName: 'Nano Banana 2', imageCapabilities: { supportsMultipleImages: true } },
    { id: 'seedream-4.5', type: 'Image' as const, modelName: 'Seedream 4.5' },
];

describe('extractCanvasAgentModelNeeds', () => {
    it('maps poster copy and consistency to canvas capability tags', () => {
        const needs = extractCanvasAgentModelNeeds('海报标题要中文，角色保持一致', true);
        expect(needs).toEqual(expect.arrayContaining(['chinese_text', 'consistency', 'reference']));
    });

    it('does not treat a reference image as a consistency requirement', () => {
        expect(extractCanvasAgentModelNeeds('帮我给它设计一个3D的角色设计图', true)).toEqual(['reference']);
    });
});

describe('selectCanvasAgentModel', () => {
    it('only scores models currently visible on the canvas', () => {
        expect(capabilitiesOfCanvasModel(models[1])).toEqual(expect.arrayContaining(['chinese_text', 'consistency']));
        const result = selectCanvasAgentModel({
            prefs: { ...DEFAULT_CHAT_AGENT_GEN_PREFS, auto: true },
            visibleModels: models,
            userText: '做一张中文标题海报，角色要一致',
        });
        expect(result.mediaType).toBe('image');
        expect(result.candidates.every((item) => item.model.type === 'Image')).toBe(true);
        expect(result.candidates.map((item) => item.model.id)).not.toContain('kling-v3-fal');
    });

    it('locks the user-picked canvas model when 模型自动 is off', () => {
        const result = selectCanvasAgentModel({
            prefs: { ...DEFAULT_CHAT_AGENT_GEN_PREFS, auto: false, modelId: 'mj-v6', mediaType: 'image' },
            visibleModels: models,
            userText: '中文海报',
        });
        expect(result.decided).toBe(true);
        expect(result.model?.id).toBe('mj-v6');
    });

    it('switches the pool to visible video models for video tasks', () => {
        const result = selectCanvasAgentModel({
            prefs: { ...DEFAULT_CHAT_AGENT_GEN_PREFS, auto: true, mediaType: 'image' },
            visibleModels: models,
            userText: '参考这张图生成一段角色一致性强的视频',
            hasRefs: true,
        });
        expect(result.mediaType).toBe('video');
        expect(result.candidates.every((item) => item.model.type === 'Video')).toBe(true);
    });

    it('prefers GPT Image 2.5 Flare over Nano when the canvas has Qiaodoumayi-style image models', () => {
        expect(familyPreferenceRank(canvasPool[0])).toBeLessThan(familyPreferenceRank(canvasPool[3]));
        const result = selectCanvasAgentModel({
            prefs: { ...DEFAULT_CHAT_AGENT_GEN_PREFS, auto: true },
            visibleModels: canvasPool,
            userText: '帮我给它设计一个3D的角色设计图',
            hasRefs: true,
        });
        expect(result.decided).toBe(true);
        expect(result.model?.id).toBe('gpt-image-2.5-flare');
        expect(result.candidates.slice(0, 3).map((item) => item.model.id)).toEqual([
            'gpt-image-2.5-flare',
            'gpt-image-2.5-sunburst',
            'gpt-image-2',
        ]);
    });

    it('picks Sunburst when the user asks for finer detail', () => {
        const result = selectCanvasAgentModel({
            prefs: { ...DEFAULT_CHAT_AGENT_GEN_PREFS, auto: true },
            visibleModels: canvasPool,
            userText: '精细一点，4K 细节要足',
            hasRefs: true,
        });
        expect(result.model?.id).toBe('gpt-image-2.5-sunburst');
    });

    it('keeps Nano for cheap/economy asks', () => {
        const result = selectCanvasAgentModel({
            prefs: { ...DEFAULT_CHAT_AGENT_GEN_PREFS, auto: true },
            visibleModels: canvasPool,
            userText: '先便宜出一张草稿',
        });
        expect(result.model?.id).toBe('nano-banana-2');
    });

    it('lists GPT Image 2.5 family ahead of Nano without dropping canvas models', () => {
        const ordered = sortCanvasModelsByFamilyPreference([...canvasPool].reverse());
        expect(ordered.map((item) => item.id)).toEqual([
            'gpt-image-2.5-flare',
            'gpt-image-2.5-sunburst',
            'gpt-image-2',
            'seedream-4.5',
            'nano-banana-2',
        ]);
    });
});

describe('全自动 vs 问询', () => {
    it('全自动：平局也直接定模型，并写回 resolvedModelId', () => {
        const raw = {
            decided: false,
            mediaType: 'image' as const,
            candidates: [
                { model: models[0], score: 2, matched: ['consistency' as const], tier: 'fast' as const },
                { model: models[1], score: 2, matched: ['consistency' as const], tier: 'standard' as const },
            ],
            needsUserChoice: true,
            needsCostConfirm: false,
            reason: 'tie',
        };
        const auto = applyAskModeToModelSelection(raw, 'auto');
        expect(auto.decided).toBe(true);
        expect(auto.model?.id).toBe('nano-banana-2');
        expect(auto.needsUserChoice).toBe(false);
        expect(attachResolvedAutoModel({ ...DEFAULT_CHAT_AGENT_GEN_PREFS, auto: true }, auto).resolvedModelId)
            .toBe('nano-banana-2');
    });

    it('问询：平局必须 ask_user_choice(generation_model)', () => {
        const inquire = applyAskModeToModelSelection({
            decided: false,
            mediaType: 'image',
            candidates: [
                { model: models[0], score: 2, matched: ['consistency'], tier: 'fast' },
                { model: models[1], score: 2, matched: ['consistency'], tier: 'fast' },
            ],
            needsUserChoice: true,
            needsCostConfirm: false,
            reason: 'tie',
        }, 'inquire');
        expect(inquire.needsUserChoice).toBe(true);
        expect(inquire.decided).toBe(false);
        expect(shouldRejectInquiryForAskMode('inquire', 'may_ask', 'generation_model')).toBe(false);
        expect(shouldRejectInquiryForAskMode('auto', 'must_not_ask', 'generation_model')).toBe(true);
        expect(shouldRejectInquiryForAskMode('auto', 'must_not_ask', 'confirm_action')).toBe(false);
    });

    it('全自动把普通出图改成 must_not_ask，删除仍须确认', () => {
        const generate = applyAskModeToIntent(resolveChatAgentIntent({ userText: '生成一张图' }), 'auto');
        expect(generate.askPolicy).toBe('must_not_ask');
        expect(generate.needsDesignDirectionGate).toBe(false);
        expect(applyAskModeToIntent(resolveChatAgentIntent({ userText: '清掉孤立参考图' }), 'auto').askPolicy)
            .toBe('must_ask');
    });

    it('问询：出图任务允许提问，但不把提问做成必经步骤', () => {
        const poster = applyAskModeToIntent(
            resolveChatAgentIntent({ userText: '帮我设计一个主题海报封面', chatImageCount: 1 }),
            'inquire',
        );
        expect(poster.askPolicy).toBe('may_ask');
        expect(shouldForceInquireGate(poster, 'inquire')).toBe(true);

        const similar = applyAskModeToIntent(
            resolveChatAgentIntent({
                userText: '参考图一的这个画面，帮我给图二设计三个类似图一的这种画面。',
                chatImageCount: 2,
            }),
            'inquire',
        );
        expect(similar.askPolicy).toBe('may_ask');
        expect(shouldRejectInquiryForAskMode('inquire', 'must_not_ask', 'design_direction')).toBe(false);

        const catHead = applyAskModeToIntent(
            resolveChatAgentIntent({
                userText: '帮我给这个猫头生成一个画面',
                chatImageCount: 1,
            }),
            'inquire',
        );
        expect(shouldForceInquireGate(catHead, 'inquire')).toBe(true);
        expect(catHead.askPolicy).toBe('may_ask');
    });

    it('问询：直接生成、延续风格、纯分析不强制提问', () => {
        expect(applyAskModeToIntent(resolveChatAgentIntent({ userText: '直接生成' }), 'inquire').askPolicy)
            .toBe('must_not_ask');
        expect(applyAskModeToIntent(resolveChatAgentIntent({ userText: '继续同样风格再出一张' }), 'inquire').askPolicy)
            .toBe('must_not_ask');
        expect(shouldForceInquireGate(resolveChatAgentIntent({ userText: '分析一下这张图' }), 'inquire')).toBe(false);
        expect(shouldForceInquireGate(
            resolveChatAgentIntent({ userText: '第二张角色放大一点，标题和背景别变。', hasSelectedCanvasNodes: true }),
            'inquire',
        )).toBe(false);
        expect(shouldForceInquireGate(
            resolveChatAgentIntent({ userText: '然后再帮我来一个蜡笔小新那种彩绘风格的' }),
            'inquire',
        )).toBe(false);
        expect(shouldForceInquireGate(
            resolveChatAgentIntent({ userText: '蜡笔小新的帮我再来四种风格' }),
            'inquire',
        )).toBe(false);
        expect(shouldForceInquireGate(
            resolveChatAgentIntent({ userText: '感觉没有质感' }),
            'inquire',
        )).toBe(true);
        expect(shouldForceInquireGate(
            resolveChatAgentIntent({ userText: '再设计一套风格看看' }),
            'inquire',
        )).toBe(true);
        expect(shouldForceInquireGate(
            resolveChatAgentIntent({ userText: '帮我在设计一套极简的那种 白色的那种' }),
            'inquire',
        )).toBe(true);
    });
});
