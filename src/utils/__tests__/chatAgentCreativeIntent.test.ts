import { describe, expect, it } from 'vitest';
import {
    detectBatchTaskIntent,
    detectStyleSubjectMultiRefIntent,
    isCreativeDesignBriefIntent,
    isCreativeProjectBriefIntent,
    isReferenceDirectedCreationIntent,
    isSkipDesignInquiryIntent,
    isSimilarVariationIntent,
    isStyleContinuationIntent,
    harvestAnalyzedDeliverableCount,
    parseConfirmedGenerationCount,
    parseFollowUpSpokenCount,
    isOpenStyleChangeRequest,
    isVagueQualityFeedback,
    readCanvasAgentTurnDemand,
    needsAgentSetPlanning,
    parseDeliverableSuites,
    parseGenerationQuantity,
    requiresDesignDirectionGate,
    requiresRedesignDirectionGate,
} from '../chatAgentCreativeIntent';

describe('design direction gate', () => {
    it('no longer hard-gates poster/cover design briefs', () => {
        const text = '帮我设计一个主题海报封面，主题是今晚十点必早睡';
        expect(isCreativeDesignBriefIntent(text)).toBe(true);
        expect(requiresDesignDirectionGate(text)).toBe(false);
        expect(requiresRedesignDirectionGate(text)).toBe(false);
    });

    it('treats a reference-driven asset suite as a creative project brief', () => {
        expect(isCreativeProjectBriefIntent('制作一套参考图风格的角色、道具和 UI 素材')).toBe(true);
        expect(requiresDesignDirectionGate('制作一套参考图风格的角色、道具和 UI 素材')).toBe(false);
    });

    it('splits 一套海报 + 一套落地页 into two deliverable suites', () => {
        const suites = parseDeliverableSuites('帮我做一套海报和一套落地页');
        expect(suites.map((suite) => suite.id)).toEqual(['poster-suite', 'landing-suite']);
        expect(detectBatchTaskIntent('帮我做一套海报和一套落地页', 1)).toEqual({
            isBatch: true,
            minExpected: 2,
        });
        expect(isCreativeProjectBriefIntent('帮我做一套海报和一套落地页')).toBe(true);
    });

    it('follows a conversation: keep copy/people, apply new style, use this-turn count', () => {
        const first = '帮我给图一和图二的人物，参考图三的样式，制作三种类似风格的邀请函，然后文案在图四里面的';
        expect(parseFollowUpSpokenCount(first)).toBe(0);
        expect(readCanvasAgentTurnDemand(first).shouldSkipInquire).toBe(false);

        const keepStyle = readCanvasAgentTurnDemand('我需要风格就是中式百日宴这种样式的，文字是我之前说的那种');
        expect(keepStyle.isFollowUp).toBe(true);
        expect(keepStyle.reuseCopy).toBe(true);
        expect(keepStyle.reuseStyle).toBe(true);
        expect(keepStyle.shouldSkipInquire).toBe(true);

        const keepChefInThisStyle = readCanvasAgentTurnDemand('帮我设计一张这种风格的，角色还是刚才的那个厨师');
        expect(keepChefInThisStyle.isFollowUp).toBe(true);
        expect(keepChefInThisStyle.reuseStyle).toBe(true);
        expect(keepChefInThisStyle.reuseSubject).toBe(true);
        expect(isStyleContinuationIntent('帮我设计一张这种风格的，角色还是刚才的那个厨师')).toBe(true);
        expect(isCreativeDesignBriefIntent('帮我设计一张这种风格的，角色还是刚才的那个厨师')).toBe(false);

        const crayonOne = readCanvasAgentTurnDemand('然后再帮我来一个蜡笔小新那种彩绘风格的');
        expect(crayonOne.spokenCount).toBe(1);
        expect(crayonOne.newStyleCue).toContain('蜡笔小新');
        expect(crayonOne.shouldSkipInquire).toBe(true);

        const crayonFour = readCanvasAgentTurnDemand('蜡笔小新的帮我再来四种风格');
        expect(crayonFour.spokenCount).toBe(4);
        expect(readCanvasAgentTurnDemand('感觉没有质感').shouldSkipInquire).toBe(false);
        expect(readCanvasAgentTurnDemand('再设计一套风格看看').shouldSkipInquire).toBe(false);
        expect(isVagueQualityFeedback('感觉没有质感')).toBe(true);
        expect(isOpenStyleChangeRequest('再设计一套风格看看')).toBe(true);
        expect(isOpenStyleChangeRequest('帮我在设计一套极简的那种 白色的那种')).toBe(true);
        expect(isOpenStyleChangeRequest('然后再帮我来一个蜡笔小新那种彩绘风格的')).toBe(false);
        expect(detectBatchTaskIntent('蜡笔小新的帮我再来四种风格', 0)).toEqual({ isBatch: true, minExpected: 4 });
    });

    it('lets the model decide 三种件数 instead of hardcoding 种 as quantity', () => {
        const text = '帮我给图一和图二的人物，参考图三的样式，制作三种类似风格的邀请函，然后文案在图四里面的';
        expect(parseGenerationQuantity(text)).toBe(0);
        expect(harvestAnalyzedDeliverableCount(text)).toBe(3);
        expect(needsAgentSetPlanning(text)).toBe(true);
        expect(harvestAnalyzedDeliverableCount(
            '参考素材已分析完毕。现在为你生成三种版式的百日宴邀请函，均沿用图四文案。',
        )).toBe(3);
        expect(harvestAnalyzedDeliverableCount('沿用图四文案，以图一图二宝宝为主角。')).toBe(0);
        expect(parseGenerationQuantity('画面里有一种红色的纸纹')).toBe(0);
    });

    it('treats a consistent ecommerce detail-page set as a project suite', () => {
        const text = '给这个产品设计一套电商详情页，我需要风格一致，高端的那种';
        expect(isCreativeProjectBriefIntent(text)).toBe(true);
        expect(parseDeliverableSuites(text).map((suite) => suite.id)).toEqual(['detail-suite']);
        expect(needsAgentSetPlanning(text)).toBe(true);
        expect(needsAgentSetPlanning('帮我出5张电商详情页')).toBe(true);
        expect(parseGenerationQuantity('帮我出5屏电商详情')).toBe(5);
        expect(needsAgentSetPlanning('做一张9:16黑猫海报')).toBe(false);
        expect(parseConfirmedGenerationCount('5张：KV → 影像 → 屏幕/性能 → 外观细节 → CTA')).toBe(5);
        expect(parseConfirmedGenerationCount('B 5张：KV → 影像系统')).toBe(5);
        expect(parseConfirmedGenerationCount('绘本系列跨页（3件）')).toBe(3);
        expect(parseConfirmedGenerationCount('Q: 请点选要做的方向\nA: 绘本系列跨页（3件）')).toBe(3);
        expect(parseGenerationQuantity('绘本系列跨页（3件）')).toBe(3);
        expect(harvestAnalyzedDeliverableCount('我先按已确定的清单提交 5 张。')).toBe(5);
        expect(parseDeliverableSuites('感觉这套不够逼格，我需要那种电商详情页的那种')).toEqual([
            expect.objectContaining({ id: 'detail-suite', quantity: 5 }),
        ]);
    });

    it('flags unspecified redesign as an inquiry hint, not a generation lock', () => {
        expect(requiresDesignDirectionGate('重新设计，换个风格')).toBe(true);
    });

    it('skips gate after user selects direction or confirms', () => {
        expect(requiresDesignDirectionGate('选择 A')).toBe(false);
        expect(requiresDesignDirectionGate('确认生成')).toBe(false);
        expect(requiresDesignDirectionGate('继续')).toBe(false);
        expect(requiresDesignDirectionGate('继续生成')).toBe(false);
        expect(requiresDesignDirectionGate('直接生成')).toBe(false);
    });

    it('skips gate for explicit skip-inquiry and style continuation', () => {
        expect(isSkipDesignInquiryIntent('不用问，直接生成')).toBe(true);
        expect(requiresDesignDirectionGate('不用问，直接生成')).toBe(false);
        expect(requiresDesignDirectionGate('继续同样风格再出一张')).toBe(false);
        expect(requiresDesignDirectionGate('帮我设计几个类似的画面给我')).toBe(false);
        expect(isCreativeDesignBriefIntent('帮我设计几个类似的画面给我')).toBe(false);
        expect(isSimilarVariationIntent('帮我设计几个类似的画面给我')).toBe(true);
        expect(
            isSimilarVariationIntent('参考图一的这个画面，帮我给图二设计三个类似图一的这种画面。'),
        ).toBe(true);
        expect(requiresDesignDirectionGate('参考图一的这个画面，帮我给图二设计三个类似图一的这种画面。')).toBe(false);
    });

    it('detects style+subject multi-ref and numbered batch count', () => {
        const text = '参考图一的这个画面，帮我给图二设计三个类似图一的这种画面。';
        expect(detectStyleSubjectMultiRefIntent(text, 2)).toBe(true);
        expect(detectStyleSubjectMultiRefIntent('参考图一的这个画面帮我给图二设计一张类似的海报', 2)).toBe(true);
        expect(detectBatchTaskIntent(text, 2)).toEqual({ isBatch: true, minExpected: 3 });
        expect(parseGenerationQuantity(text)).toBe(3);
    });

    it('treats a trailing 两张 requirement as two outputs', () => {
        const text = 'UI和人物是分开的，UI左侧不要人物头像，最后是两张！';
        expect(parseGenerationQuantity(text)).toBe(2);
        expect(detectBatchTaskIntent(text, 3)).toEqual({ isBatch: true, minExpected: 2 });
    });

    it('user "做一张就行" wins over three attachments', () => {
        const text = '参考图一配色、图二角色、图三构图，做一张就行';
        expect(parseGenerationQuantity(text)).toBe(1);
        expect(detectBatchTaskIntent(text, 3)).toEqual({ isBatch: false, minExpected: 1 });
    });

    it('treats multiple attachments as shared references unless outputs are explicitly plural', () => {
        expect(detectBatchTaskIntent('参考这两张图帮我设计一个UI', 2)).toEqual({
            isBatch: false,
            minExpected: 1,
        });
        expect(
            detectBatchTaskIntent('UI样式要和图二一样，根据之前的参考角色来设计', 2),
        ).toEqual({ isBatch: false, minExpected: 1 });
        expect(detectBatchTaskIntent('两张附件分别各出一张UI', 2)).toEqual({
            isBatch: true,
            minExpected: 2,
        });
    });

    it('recognizes a concrete reference-directed request', () => {
        expect(
            isReferenceDirectedCreationIntent(
                '参考图一的UI帮我给图二设计一个类似的符合图二这个角色的',
                2,
            ),
        ).toBe(true);
    });

    it('ignores attachment counts like 三张参考 when user asks for one output', () => {
        const text = '参考这三张图的颜色和元素，只要一张成品';
        expect(parseGenerationQuantity(text)).toBe(1);
        expect(detectBatchTaskIntent(text, 3)).toEqual({ isBatch: false, minExpected: 1 });
    });

    it('each-attachment still batches when user says 各出一张', () => {
        expect(detectBatchTaskIntent('这三张附件各出一张', 3)).toEqual({ isBatch: true, minExpected: 3 });
        expect(detectBatchTaskIntent('这三张附件分别出一张', 3)).toEqual({ isBatch: true, minExpected: 3 });
    });

    it('「后面三张角色」with 4 attachments stays at 3, not 4', () => {
        const text =
            '参考图一个这个游戏商店页同样的背景和色调，帮我设计后面三张角色的商店页图片，后面三张主题分别是小岛建设、海岛探险、副本作战，根据我给你的这三个角色来就行';
        expect(parseGenerationQuantity(text)).toBe(3);
        expect(detectBatchTaskIntent(text, 4)).toEqual({ isBatch: true, minExpected: 3 });
    });

    it('does not force inquiry for pure analysis', () => {
        expect(isCreativeDesignBriefIntent('分析一下这张图')).toBe(false);
        expect(requiresDesignDirectionGate('分析一下这张图')).toBe(false);
    });
});
