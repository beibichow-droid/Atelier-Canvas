import { describe, expect, it } from 'vitest';
import {
    buildChatAgentReferencePlanPrompt,
    buildChatAgentVisibleReferenceAnchors,
    collapseDuplicateInlineReferenceTags,
    hasChatAgentInternalReferenceBlock,
    finalizeChatAgentGenerationPrompt,
    isChatAgentPassThroughUserPrompt,
    localizeChatAgentSplitPromptReferences,
    resolveChatAgentReferencePlan,
    rewriteChatAgentPromptReferenceTags,
    stripChatAgentReasoningMarkup,
    stripChatAgentInternalReferenceInstructions,
} from '../chatAgentReferenceSemantics';

describe('chat agent reference semantics', () => {
    it('assigns image 1 to visual style and image 2 to character identity', () => {
        const plan = resolveChatAgentReferencePlan(
            '参考图一的UI帮我给图二设计一个类似的符合图二这个角色的',
            2,
        );
        expect(plan.current).toEqual([
            { imageIndex: 1, role: 'style', note: '图1只负责画面风格、构图和视觉语言' },
            { imageIndex: 2, role: 'character', note: '图2只负责角色身份与外观' },
        ]);
        expect(plan.needsPreviousCharacter).toBe(false);
        expect(buildChatAgentReferencePlanPrompt(plan)).toContain('共同服务一个成品');
        expect(buildChatAgentReferencePlanPrompt(plan)).toContain('@1');
        expect(buildChatAgentReferencePlanPrompt(plan)).toContain('@2');
        expect(buildChatAgentVisibleReferenceAnchors(plan)).toBe('');
    });

    it('keeps illustration style transfer free of UI and game assumptions', () => {
        const plan = resolveChatAgentReferencePlan(
            '参考图一的这个画风，帮图二的角色设计类似图一这种画风的插画',
            2,
        );
        const prompt = buildChatAgentReferencePlanPrompt(plan);
        expect(plan.current.map((item) => item.role)).toEqual(['style', 'character']);
        expect(prompt).toContain('@1');
        expect(prompt).toContain('@2');
        expect(prompt).toContain('职责由视觉模型决定');
        expect(prompt).toContain('不预先指定哪张是风格、角色或背景');
        expect(prompt).not.toContain('升级成电影感');
        expect(prompt).not.toContain('画面/UI样式');
        expect(buildChatAgentVisibleReferenceAnchors(plan)).toBe('');
    });

    it('uses current image 2 as UI while inheriting the previous character', () => {
        const plan = resolveChatAgentReferencePlan(
            'UI样式不太像，你我需要和图二这个一样的UI设计和整体设计，根据的之前的参考角色来',
            2,
        );
        expect(plan.current).toEqual([
            { imageIndex: 2, role: 'style', note: '当前图二是目标 UI、布局与整体视觉参考' },
        ]);
        expect(plan.needsPreviousCharacter).toBe(true);
        expect(buildChatAgentReferencePlanPrompt(plan)).toContain('沿用历史角色');
    });

    it('does not invent multiple outputs for generic shared references', () => {
        const plan = resolveChatAgentReferencePlan('参考这两张图设计一个游戏UI', 2);
        expect(plan.current.map((item) => item.role)).toEqual(['primary', 'primary']);
        expect(plan.singleOutputByDefault).toBe(true);
    });

    it('treats newly uploaded image 1 as style and image 2 as the new character', () => {
        const plan = resolveChatAgentReferencePlan(
            '现在参考图一的这个设计，帮我给图二的这个角色设计一个类似图一这种风格的画面，然后需要两张',
            2,
        );
        expect(plan.current.map(({ imageIndex, role }) => ({ imageIndex, role }))).toEqual([
            { imageIndex: 1, role: 'style' },
            { imageIndex: 2, role: 'character' },
        ]);
        expect(plan.needsPreviousCharacter).toBe(false);
    });

    it('splits UI and standalone character outputs instead of connecting every reference to both', () => {
        const plan = resolveChatAgentReferencePlan(
            '图一用于横版游戏UI设计；图二是角色，需要单独设计人物；人物材质和背景类似图三。我要UI和人物两个画面，分开输出两张，不是一张。',
            3,
        );
        expect(plan.singleOutputByDefault).toBe(false);
        expect(plan.current.map(({ imageIndex, role }) => ({ imageIndex, role }))).toEqual([
            { imageIndex: 1, role: 'style' },
            { imageIndex: 2, role: 'character' },
            { imageIndex: 3, role: 'supplementary' },
        ]);
        expect(buildChatAgentReferencePlanPrompt(plan)).toContain('不要默认每个任务列入全部附件');
        expect(buildChatAgentVisibleReferenceAnchors(plan)).toBe('');
    });

    it('labels and splits the exact UI + character + material request', () => {
        const plan = resolveChatAgentReferencePlan(
            '根据图一的UI设计，帮我给图二的角色设计一个类似的，然后名字你自己去。UI的背景是绿幕的，然后人物2需要你单独设计一个参考图3这种背景，然后人物的质感和材质类似参考图3这种3渲2的模型样式。然后我需要一个横版的画面，UI设计不要太像，UI和人物是分开的，UI的左侧不要有人物头像，最后是两张！',
            3,
        );
        expect(plan.singleOutputByDefault).toBe(false);
        expect(plan.current.map(({ imageIndex, role }) => ({ imageIndex, role }))).toEqual([
            { imageIndex: 1, role: 'style' },
            { imageIndex: 2, role: 'character' },
            { imageIndex: 3, role: 'supplementary' },
        ]);
        const prompt = buildChatAgentReferencePlanPrompt(plan);
        expect(prompt).toContain('可用附件槽位：图1、图2、图3');
        expect(prompt).toContain('本成品 references 顺序');
        expect(prompt).toContain('R编号固定对应本轮附件');
        expect(prompt).not.toContain('先按视觉职责排好连接');
        expect(prompt).not.toContain('[图1｜style');
        expect(prompt).not.toContain('[图2｜character');
        expect(prompt).not.toContain('[图3｜supplementary');
    });

    it('converts global role labels to each split node local reference numbering', () => {
        const plan = resolveChatAgentReferencePlan(
            '图一做UI；图二是独立角色，背景材质参考图三。UI和人物分开输出两张。',
            3,
        );
        const localized = localizeChatAgentSplitPromptReferences(
            '成品B只使用【图2 | character | 角色】与【图3 | supplementary | 背景】。',
            plan,
        );
        expect(localized).toContain('【本地图1 | character | 角色】');
        expect(localized).toContain('【本地图2 | supplementary | 背景】');
        expect(localized).not.toContain('【图3');
    });

    it('dynamically remaps natural global references for each split output', () => {
        const plan = resolveChatAgentReferencePlan(
            '图一做UI；图二是独立角色，背景材质参考图三。UI和人物分开输出两张。',
            3,
        );
        expect(
            finalizeChatAgentGenerationPrompt('角色保持图二身份，材质和背景参考图3。', plan),
        ).toBe('角色保持 @1 身份，材质和背景 @2。');
        expect(
            finalizeChatAgentGenerationPrompt('UI信息层级参考图1，配色语义参考图二。', plan),
        ).toBe('UI信息层级 @1，配色语义 @2。');
        expect(
            finalizeChatAgentGenerationPrompt('仅保留图2的角色身份，不使用其他附件。', plan),
        ).toBe('仅保留 @1 的角色身份，不使用其他附件。');
    });

    it('does not reinterpret explicit local @ slots in a split prompt', () => {
        const plan = resolveChatAgentReferencePlan(
            '图一做UI；图二是独立角色，背景材质参考图三。UI和人物分开输出两张。',
            3,
        );
        expect(finalizeChatAgentGenerationPrompt('使用 @1 的角色和 @2 的材质。', plan)).toBe(
            '使用 @1 的角色和 @2 的材质。',
        );
    });

    it('strips injected 画面基准 / 角色基准 paragraphs from visible prompts', () => {
        const polluted = [
            '3:4 竖版概念插画，精致奇幻半厚涂。',
            '',
            '画面基准（第1张参考）：延续该图实际可见的主色、构图框架、线条与笔触；除非用户要求界面，不要自行把这些特征改写成 UI。',
            '角色基准（第2张参考）：必须使用同一角色，保留其轮廓、五官、主色。',
        ].join('\n');
        expect(stripChatAgentInternalReferenceInstructions(polluted)).toBe('3:4 竖版概念插画，精致奇幻半厚涂。');
    });

    it('strips harvested style-guard instructions from visible prompts', () => {
        const user = '参考图一的这个画面风格，帮我给图二的角色设计一个类似的';
        const polluted = `${user}。构图、媒介和风格只按参考图里看得见的内容写，不要改写成电影感厚涂或游戏界面。`;
        expect(stripChatAgentInternalReferenceInstructions(polluted)).toBe(user);
        expect(isChatAgentPassThroughUserPrompt(polluted, user)).toBe(true);
        expect(
            isChatAgentPassThroughUserPrompt(
                '以 @1 的平涂蓝底和垃圾袋构图为模板，把 @2 的白色角色放进去，袋上写疯狂星期六',
                user,
            ),
        ).toBe(false);
    });

    it('rewrites 参考图一 / 图二 into inline @1 @2 tags', () => {
        expect(
            rewriteChatAgentPromptReferenceTags('以参考图一为风格，将图二角色画成竖版插画'),
        ).toBe('以 @1 为风格，将 @2 角色画成竖版插画');
        expect(
            finalizeChatAgentGenerationPrompt(
                '以参考图一为风格，将图二角色画成竖版插画。\n\n画面基准（第1张参考）：不要改写成 UI。',
            ),
        ).toBe('以 @1 为风格，将 @2 角色画成竖版插画。');
        expect(
            collapseDuplicateInlineReferenceTags(
                '一张竖版商业促销海报成片： @1 @2 中的海报式画面构图； @1 @2 中的主要形象作为海报中心角色。',
            ),
        ).toBe('一张竖版商业促销海报成片： @1 @2 中的海报式画面构图； 中的主要形象作为海报中心角色。');
        expect(
            finalizeChatAgentGenerationPrompt('用 @1 的蓝底大字，把图一和图2的角色放中间'),
        ).toBe('用 @1 的蓝底大字，把 和 @2 的角色放中间');
    });

    it('keeps user img2img prompts that mention 图N + 不要/不得', () => {
        const userPrompt =
            '图1是角色参考，不要改变外貌和服装。图2是场景风格。黑暗城堡里吐着粉红舌头的恶魔生物';
        expect(stripChatAgentInternalReferenceInstructions(userPrompt)).toBe(userPrompt);
        expect(hasChatAgentInternalReferenceBlock(userPrompt)).toBe(false);
    });

    it('strips only the Agent-injected reference-role block', () => {
        const plan = resolveChatAgentReferencePlan(
            '参考图一的UI帮我给图二设计一个类似的符合图二这个角色的',
            2,
        );
        const userPrompt = '保持图二角色，不要改变五官，做成横版游戏封面';
        const combined = `${userPrompt}\n\n${buildChatAgentReferencePlanPrompt(plan)}`;
        expect(hasChatAgentInternalReferenceBlock(combined)).toBe(true);
        expect(stripChatAgentInternalReferenceInstructions(combined)).toBe(userPrompt);
    });

    it('removes leaked model reasoning before it reaches a generation prompt', () => {
        const leaked = '<think>Planning sequential generation and linking</think>\n无人物、无文字的蓝色海浪封面底板';
        expect(stripChatAgentReasoningMarkup(leaked)).toBe('无人物、无文字的蓝色海浪封面底板');
        expect(stripChatAgentInternalReferenceInstructions(leaked)).toBe('无人物、无文字的蓝色海浪封面底板');
    });

    it('strips GPT-5 thinking summaries mixed into text-node content', () => {
        const leaked =
            '<think>**Drafting Chinese prompt for fire skull beast**</think>\n紫蓝渐变背景上的火焰骷髅小兽，3D卡通风格';
        expect(stripChatAgentReasoningMarkup(leaked)).toBe(
            '紫蓝渐变背景上的火焰骷髅小兽，3D卡通风格',
        );
    });

    it('hides an unfinished streamed think block', () => {
        expect(stripChatAgentReasoningMarkup('<think>Planning batch creation')).toBe('');
    });
});
