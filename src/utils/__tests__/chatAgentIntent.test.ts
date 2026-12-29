import { describe, expect, it } from 'vitest';
import {
    resolveChatAgentIntent,
    shouldRejectDesignInquiry,
    isWriteCanvasToolAllowed,
} from '../chatAgentIntent';

describe('resolveChatAgentIntent', () => {
    it.each([
        '狐狸海报创作方案：小狐狸坐在木凳上读书。只给一段简短构图方案，先不要生成图片。',
        '背景不要出现文字、水印或装饰花边。仅用一句话复述这个修改，不要生成图片，也不要向我提问。',
        '背景不要出现文字、水印或装饰花边。请只回复“已调整”，不要生成图片。',
    ])('keeps explicit text-only creation feedback out of generation gates: %s', (userText) => {
        const intent = resolveChatAgentIntent({ userText, hasSelectedCanvasNodes: true });
        expect(intent).toMatchObject({ taskClass: 'analyze', loopMode: 'observe', outputKind: 'none',
            askPolicy: 'must_not_ask', needsDesignDirectionGate: false, needsProjectPlanGate: false });
        expect(isWriteCanvasToolAllowed(intent.loopMode)).toBe(false);
    });

    it('classifies poster briefs as execute + may_ask so the model can analyze first', () => {
        const intent = resolveChatAgentIntent({
            userText: '帮我设计一个主题海报封面，主题是今晚十点必早睡',
            chatImageCount: 1,
        });
        expect(intent.taskClass).toBe('design_brief');
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('may_ask');
        expect(intent.needsDesignDirectionGate).toBe(false);
        expect(intent.mediaRole).toBe('this_turn_attachment');
        expect(intent.outputKind).toBe('image');
    });

    it('lets the LLM plan and execute asset suites without a fixed approval gate', () => {
        const intent = resolveChatAgentIntent({
            userText: '制作一套参考图风格的角色、道具和 UI 素材',
        });
        expect(intent.taskClass).toBe('project');
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('may_ask');
        expect(intent.needsProjectPlanGate).toBe(false);
        expect(intent.needsDesignDirectionGate).toBe(false);
        expect(intent.outputKind).toBe('project');
    });

    it('classifies redesign as execute + may_ask so analysis is not locked behind A/B/C', () => {
        const intent = resolveChatAgentIntent({ userText: '重新设计，换个风格' });
        expect(intent.taskClass).toBe('redesign');
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('may_ask');
        expect(intent.creativeIntent).toBe('redesign');
        expect(intent.needsDesignDirectionGate).toBe(false);
    });

    it('promotes confirmed / skip-inquiry turns to execute and must_not_ask', () => {
        for (const text of ['选择 A', '确认生成', '直接生成', '不用问，直接生成']) {
            const intent = resolveChatAgentIntent({ userText: text });
            expect(intent.taskClass).toBe('execute');
            expect(intent.loopMode).toBe('execute');
            expect(intent.askPolicy).toBe('must_not_ask');
            expect(intent.needsDesignDirectionGate).toBe(false);
        }
    });

    it('keeps style continuation in execute without inquiry', () => {
        const intent = resolveChatAgentIntent({ userText: '继续同样风格再出一张' });
        expect(intent.taskClass).toBe('continuation');
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('must_not_ask');
        expect(intent.creativeIntent).toBe('continuation');
    });

    it('keeps this-style + that-character follow-ups as continuation even with a new attachment', () => {
        const intent = resolveChatAgentIntent({
            userText: '帮我设计一张这种风格的，角色还是刚才的那个厨师',
            chatImageCount: 1,
        });
        expect(intent.taskClass).toBe('continuation');
        expect(intent.creativeIntent).toBe('continuation');
        expect(intent.askPolicy).toBe('must_not_ask');
        expect(resolveChatAgentIntent({
            userText: '参考图二的这个海报帮我设计一个类似的，然后我需要两张，角色参考图一的这个角色就行',
            chatImageCount: 2,
        }).taskClass).not.toBe('continuation');
    });

    it('uses observe mode for pure analysis', () => {
        const intent = resolveChatAgentIntent({ userText: '分析一下这张图' });
        expect(intent.taskClass).toBe('analyze');
        expect(intent.loopMode).toBe('observe');
        expect(intent.outputKind).toBe('none');
        expect(intent.needsDesignDirectionGate).toBe(false);
    });

    it('does not treat analysis-plus-design as pure analysis', () => {
        const intent = resolveChatAgentIntent({ userText: '分析这张图并做成下班主题封面' });
        expect(intent.taskClass).toBe('design_brief');
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('may_ask');
    });

    it('uses observe mode for canonical-asset decisions', () => {
        const intent = resolveChatAgentIntent({ userText: '哪张更好，选一张当正稿' });
        expect(intent.taskClass).toBe('manage');
        expect(intent.loopMode).toBe('observe');
    });

    it('treats similar-scene requests as continuation execute, not a plan', () => {
        const intent = resolveChatAgentIntent({ userText: '帮我设计几个类似的画面给我' });
        expect(intent.taskClass).toBe('continuation');
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('must_not_ask');
        expect(intent.needsDesignDirectionGate).toBe(false);
        expect(intent.outputKind).toBe('series');
    });

    it('treats fresh style-on-subject attachments as a new design rather than copying an old prompt', () => {
        const intent = resolveChatAgentIntent({
            userText: '参考图一的这个画面，帮我给图二设计三个类似图一的这种画面。',
            chatImageCount: 2,
        });
        expect(intent.taskClass).toBe('design_brief');
        expect(intent.creativeIntent).toBe('default');
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('must_not_ask');
        expect(intent.needsDesignDirectionGate).toBe(false);
        expect(intent.outputKind).toBe('series');
    });

    it('does not classify the current qiaodomayi-style two-reference request as continuation', () => {
        const intent = resolveChatAgentIntent({
            userText: '参考图一的这个画面风格，帮我给图二的角色设计一个类似的，然后白色垃圾袋上写疯狂星期六。',
            chatImageCount: 2,
        });
        expect(intent.taskClass).toBe('design_brief');
        expect(intent.creativeIntent).toBe('default');
        expect(intent.outputKind).toBe('image');
    });

    it('executes concrete UI+character reference requests as one coherent image', () => {
        const intent = resolveChatAgentIntent({
            userText: '参考图一的UI帮我给图二设计一个类似的符合图二这个角色的',
            chatImageCount: 2,
        });
        expect(intent.taskClass).toBe('design_brief');
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('must_not_ask');
        expect(intent.needsDesignDirectionGate).toBe(false);
        expect(intent.outputKind).toBe('image');
    });

    it('asks for an original UI layout when anti-copy intent leaves the structure unresolved', () => {
        const intent = resolveChatAgentIntent({
            userText: '参考图一的UI给图二角色做设计，UI不要太像，避免版权，UI和人物分开输出两张。',
            chatImageCount: 3,
        });
        expect(intent.taskClass).toBe('design_brief');
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('may_ask');
        expect(intent.needsDesignDirectionGate).toBe(true);
        expect(intent.outputKind).toBe('series');
    });

    it('does not ask again when an original UI layout is already concrete', () => {
        const intent = resolveChatAgentIntent({
            userText: '参考图一的UI但不要照搬，改成右侧模块卡片式布局，直接生成。',
            chatImageCount: 1,
        });
        expect(intent.needsDesignDirectionGate).toBe(false);
        expect(intent.askPolicy).toBe('must_not_ask');
    });

    it('keeps a corrective follow-up single-output even with two comparison images', () => {
        const intent = resolveChatAgentIntent({
            userText: 'UI样式不太像，需要和图二一样的UI和整体设计，根据之前的参考角色来',
            chatImageCount: 2,
        });
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('must_not_ask');
        expect(intent.outputKind).toBe('image');
    });

    it('keeps simple generation in execute so it does not over-plan', () => {
        const intent = resolveChatAgentIntent({ userText: '生成一张图' });
        expect(intent.taskClass).toBe('default');
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('may_ask');
        expect(intent.outputKind).toBe('image');
    });

    it('requires confirmation for destructive requests but stays in execute', () => {
        const intent = resolveChatAgentIntent({ userText: '清掉孤立参考图' });
        expect(intent.taskClass).toBe('destroy');
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('must_ask');
    });

    it('treats a why-question as inquire-only observe', () => {
        const intent = resolveChatAgentIntent({ userText: '这里为什么显得很突兀？' });
        expect(intent.demandAtoms).toEqual(['inquire']);
        expect(intent.loopMode).toBe('observe');
        expect(intent.outputKind).toBe('none');
        expect(intent.taskClass).toBe('analyze');
    });

    it('does not execute a polite suggestion question', () => {
        const intent = resolveChatAgentIntent({ userText: '换成近景会不会更好？' });
        expect(intent.demandAtoms).toEqual(['inquire']);
        expect(intent.loopMode).toBe('observe');
        expect(intent.outputKind).toBe('none');
    });

    it('executes an explicit modify without asking again', () => {
        const intent = resolveChatAgentIntent({ userText: '帮我把这里改成近景' });
        expect(intent.demandAtoms).toContain('modify');
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('must_not_ask');
    });

    it('keeps inquire+modify in execute so the change is not dropped', () => {
        const intent = resolveChatAgentIntent({ userText: '这里很跳，帮我改成近景' });
        expect(intent.demandAtoms).toEqual(['modify']);
        expect(intent.loopMode).toBe('execute');
        expect(intent.askPolicy).toBe('must_not_ask');
    });

    it('does not treat approve-only as authorization to generate', () => {
        const intent = resolveChatAgentIntent({ userText: '满意' });
        expect(intent.demandAtoms).toEqual(['approve']);
        expect(intent.loopMode).toBe('observe');
        expect(intent.outputKind).toBe('none');
    });

    it('routes a one-clip video request to execute video', () => {
        const intent = resolveChatAgentIntent({ userText: '让这张图动起来' });
        expect(intent.videoDepth).toBe('clip');
        expect(intent.outputKind).toBe('video');
        expect(intent.loopMode).toBe('execute');
    });

    it('keeps video understanding in observe', () => {
        const intent = resolveChatAgentIntent({ userText: '这视频讲的什么' });
        expect(intent.videoDepth).toBe('understand');
        expect(intent.loopMode).toBe('observe');
        expect(intent.outputKind).toBe('none');
    });

    it('keeps full reverse engineering in observe', () => {
        const intent = resolveChatAgentIntent({ userText: '完整反解这个视频' });
        expect(intent.videoDepth).toBe('reverse');
        expect(intent.loopMode).toBe('observe');
        expect(intent.outputKind).toBe('none');
    });

    it('marks TVC film but still executes without a project gate', () => {
        const intent = resolveChatAgentIntent({ userText: '按流程做一条TVC广告成片' });
        expect(intent.videoDepth).toBe('film');
        expect(intent.outputKind).toBe('video');
        expect(intent.loopMode).toBe('execute');
        expect(intent.needsProjectPlanGate).toBe(false);
    });

    it('does not treat a cinematic poster as a video task', () => {
        const intent = resolveChatAgentIntent({ userText: '帮我设计一个镜头感很强的主题海报封面' });
        expect(intent.videoDepth).toBe('none');
        expect(intent.outputKind).toBe('image');
    });
});

describe('intent policy helpers', () => {
    it('blocks canvas writes in plan/observe and allows them in execute', () => {
        expect(isWriteCanvasToolAllowed('plan')).toBe(false);
        expect(isWriteCanvasToolAllowed('observe')).toBe(false);
        expect(isWriteCanvasToolAllowed('execute')).toBe(true);
    });

    it('rejects repeat design inquiry after the user already confirmed', () => {
        expect(shouldRejectDesignInquiry('must_not_ask', 'design_direction')).toBe(true);
        expect(shouldRejectDesignInquiry('must_not_ask', 'generation_model')).toBe(false);
        expect(shouldRejectDesignInquiry('must_ask', 'design_direction')).toBe(false);
    });
});
