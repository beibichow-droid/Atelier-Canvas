import { describe, expect, it } from 'vitest';
import {
    buildAnalyzeCanvasImagesVisionPrompt,
    buildAttachedReferenceLookPrompt,
    buildDirectionResolvedExecuteNudge,
    buildPixelFactsInjectionMessage,
    buildPixelLookaheadSystemPrompt,
    extractReferenceSemanticLabels,
    extractReferenceVisualRouting,
    stripAgentProductLeak,
    agentSafeDisplayName,
    selectVisuallyAdoptedReferenceIndexes,
    generationPromptReusesPixelFacts,
    isPixelLookaheadReport,
    isReferencePromptAnalysisDump,
    isReferencePromptTemplateBoilerplate,
    normalizeAnalyzeComparisonMode,
    shouldAllowAnotherReferenceLook,
    shouldUseScoredComparisonAnalysis,
} from '../chatAgentVisionAnalysis';

describe('chat agent vision analysis contract', () => {
    it('keeps generation-reference analysis free-form and puts the user request first', () => {
        const prompt = buildAnalyzeCanvasImagesVisionPrompt({
            comparisonMode: 'auto',
            userIntentText: '参考图一画风给图二角色做一张插画',
            requestedInstruction: '提取可写进 prompt 的视觉特征',
            selectionLabel: 'These images were explicitly specified by node id.',
            assetLabels: ['图1 = nodeId:a', '图2 = nodeId:b'],
        });
        expect(prompt).toContain('【用户原话｜最高优先级】');
        expect(prompt.indexOf('参考图一画风给图二角色做一张插画')).toBeLessThan(
            prompt.indexOf('【分析指令】'),
        );
        expect(prompt).toContain('先读取像素事实');
        expect(prompt).toContain('主体的可辨认局部');
        expect(prompt).toContain('系统预填标签均可被像素证据推翻');
        expect(prompt).toContain('可直接作为 payload.prompt');
        expect(prompt).not.toContain('电影感角色插画');
        expect(prompt).toContain('不要输出 0–10 评分表');
        expect(prompt).not.toContain('权重之和必须为 100%');
        expect(prompt).not.toContain('canonical_reference');
        expect(shouldUseScoredComparisonAnalysis({
            comparisonMode: 'auto',
            userIntentText: '参考图一画风给图二角色做一张插画',
        })).toBe(false);
    });

    it('does not override a user illustration request when the agent instruction mentions UI', () => {
        const prompt = buildAnalyzeCanvasImagesVisionPrompt({
            comparisonMode: 'auto',
            userIntentText: '按图一插画画风给图二做角色立绘',
            requestedInstruction: '分析 UI 面板和游戏布局',
            selectionLabel: 'selected',
            assetLabels: ['图1 = nodeId:a'],
        });
        expect(prompt).toContain('按图一插画画风给图二做角色立绘');
        expect(prompt).toContain('分析 UI 面板和游戏布局');
        expect(prompt).toContain('以用户原话为准');
        expect(prompt).not.toContain('本次按插画视觉语言分析，不按 UI');
    });

    it('uses a scorecard only for explicit comparison or ranking', () => {
        expect(shouldUseScoredComparisonAnalysis({ comparisonMode: 'candidate_quality' })).toBe(true);
        expect(shouldUseScoredComparisonAnalysis({
            comparisonMode: 'auto',
            userIntentText: '哪张更好，选一张当正稿',
        })).toBe(true);
        const prompt = buildAnalyzeCanvasImagesVisionPrompt({
            comparisonMode: 'candidate_quality',
            userIntentText: '哪张更好',
            requestedInstruction: '',
            selectionLabel: 'selected',
            assetLabels: ['图1 = nodeId:a', '图2 = nodeId:b'],
        });
        expect(prompt).toContain('0–10');
        expect(prompt).toContain('哪张更好');
        expect(normalizeAnalyzeComparisonMode('not-a-mode')).toBe('auto');
    });

    it('rejects slot-filling reference templates but accepts pixel-specific synthesis', () => {
        const templated =
            '使用 @图片1 的画面风格为模板：保持 @图片1 的平面卡通感、简洁构图、明确轮廓线、干净色块。把 @图片2 中角色的外观识别特征、服装配色、姿态气质和关键轮廓设计成同一画面风格里的角色，角色与白色垃圾袋形成类似 @图片1 的画面关系。避免电影感、发光粒子、深色雾气、厚涂质感；保持简单、清晰、可读的卡通设计。';
        const specChecklist =
            '竖版 9:16 成品插画，把 @2 中的角色重新设计成 @1 那种简洁平涂卡通画面：主体居中偏下，清晰黑色轮廓线，干净的大色块，少量手绘质感和轻微纸面感，背景保持浅色、简洁、留白充足。角色保留 @2 可见的头部轮廓、发型、脸部比例、服装结构、服装配色、鞋子和随身配饰，做成可爱的卡通角色设计，姿态自然站立或微微侧身。画面中加入一个醒目的白色垃圾袋道具，垃圾袋鼓鼓的、袋口有扎结和褶皱，放在角色身旁或由角色提着，白色袋面朝向观众；垃圾袋正面用清楚可读的中文手写大字写：疯狂星期六。整体配色明快，线条干净，像角色设定海报一样完整呈现人物、白色垃圾袋、文字和简洁背景。';
        const pixelSpecific =
            '儿童绘本蜡笔涂鸦手绘插画风格。参考 @1 的艺术风格：温暖浅黄色背景，富有颗粒质感的蜡笔与油画棒粗粝笔触，纯真童趣的手绘质感。画面角色与动态参考 @2 ：一只圆润呆萌的黑猫（白爪子、白尾尖、橙色内耳、圆溜溜的可爱大眼睛），两只前爪抓着一个白色塑料购物袋把手，像降落伞一样在空中悠闲飘浮。在鼓起的白色塑料袋表面，清晰手绘印有醒目的橙色粗体中文字符“疯狂星期六”。整体画面温馨可爱、充满手绘插画的质感与趣味。';
        const posterSlot =
            '一张竖版商业促销海报成片： @1 @2 中的海报式画面构图，明亮醒目的背景色块、居中的主视觉区域、醒目的大字标题、四周点缀的装饰元素、干净直接的平面广告排版与卡通海报质感； @1 @2 中的主要形象作为海报中心角色，突出它可辨认的外观颜色、脸部特征、身体比例、服饰与道具，放在画面正中偏下位置，姿态活泼有号召力。背景上清晰写入中文大字“疯狂星期六”，文字作为主标题占据画面上方；整体是热闹、欢乐、促销感强的海报，适合社交媒体传播。';
        const cilantroBrief =
            'Create a 3:4 cute vector poster in the same playful graphic language as the green cilantro festival reference: solid bright green background, bold chunky yellow title lettering with dark green drop shadows, high-contrast poster layout, clean thick outlines, simplified mascot character, halftone dots, sparkles, hand-drawn doodles, lively street-poster energy. Replace the mascot with the character from @2, keeping the round black body, big eyes and the lipstick tube, adapted into the same oversized cartoon sticker style.';
        const saturdaySlot =
            '用 @1 那种平涂卡通促销海报语言来设计画面：保留明亮纯色底、大号醒目的中文标题字、简洁块面排版和周围小装饰的热闹感，不要做电影感、粒子、雾气或数字厚涂；把 @2 里那个圆滚滚的卡通角色作为画面中心，保留它可爱的头部轮廓、清晰的脸部五官、短小身体比例、原本的服饰颜色和旁边/手里的道具，让角色姿态显得活泼有号召力。海报背景上清楚写中文“疯狂星期六”，字要大、醒目、像促销标题一样占据视觉焦点，整体是干净鲜艳的商业卡通海报。';
        const idCardWatercolor =
            '以参考图一的挂牌/证件卡构图为模板：单个大号竖版卡片居中，顶部夹子与挂绳结构保留，卡面上方留出手写标题区，中间保留圆形头像窗和大面积留白，整体与参考图二的主体角色对应。角色身份、造型和识别特征严格参照参考图二，但画面风格改为水彩手作风：纸张纹理明显，边缘略微毛糙，手绘笔触和水粉晕染，绿色背景与卡面形成柔和层次，粗黑描边保留，色彩明亮、温暖、童趣。';
        expect(isReferencePromptTemplateBoilerplate(templated)).toBe(true);
        expect(isReferencePromptTemplateBoilerplate(specChecklist)).toBe(true);
        expect(isReferencePromptTemplateBoilerplate(posterSlot)).toBe(true);
        expect(isReferencePromptTemplateBoilerplate(saturdaySlot)).toBe(true);
        expect(isReferencePromptTemplateBoilerplate(pixelSpecific)).toBe(false);
        expect(isReferencePromptTemplateBoilerplate(cilantroBrief)).toBe(false);
        expect(isReferencePromptTemplateBoilerplate(idCardWatercolor)).toBe(false);
        const mondayPosterBrief =
            '@1 平面插画海报，蓝色底色，粗黑线、色块、颗粒纹理和白色刮擦点；上方有大字“MONDAY”，黑白猫的猫头居中占满画面，正面特写遮挡部分文字，可见三角耳、黑色头顶、白色脸颊、黄色圆眼、黑色瞳孔、白色眼白、黑色鼻子、胡须、白色胸腹和黑色身体轮廓。请参考这种竖幅海报的结构与粗线色块质感，为 @2 手绘插画中的浅黄色底、粗黑线、蜡笔感色块和软边笔触重新设计一张类似海报：把 @2 的黑色圆形动物作为居中放大的正面特写主体，保留黑色圆耳、绿色眼圈、黑色大眼、白色高光、红色嘴部和尾巴，让主体占满画面并遮挡上方部分标题；把白色橙色小动物、红色花盆、绿色植物、铅笔、书本、红色口红、黄色口红管整合为画面下方和侧边的小道具元素，其中小动物可坐在书本上，花盆与植物在一侧，口红位于黑色动物脸部中央附近。上方加入醒目的海报大字“MONDAY”，使用粗黑线与手绘块面文字，让整体像 @1 那样简洁、有颗粒纹理和刮擦点，但主体和道具来自 @2。';
        expect(isReferencePromptTemplateBoilerplate(mondayPosterBrief)).toBe(false);
        expect(isReferencePromptAnalysisDump(mondayPosterBrief)).toBe(true);
        const targetFirstBrief =
            '设计一张竖版复古手绘插画海报。主体内容严格取自 @1：保留圆滚滚的大黑猫、绿色大眼睛、手里竖直拿着的红色口红，以及书堆上探头的小白猫；让大黑猫自然趴伏在牛皮纸箱上。视觉语言取自 @2：米杏色纯色背景、粗黑手绘轮廓、扁平色块、轻微颗粒与旧印刷磨损质感。背景上半部准确写“疯狂星期六”，分成两行，字在角色后方且完整清晰；不可出现英文 NAP TIME。下方写黑色粗体“请勿打扰”。';
        expect(isReferencePromptAnalysisDump(targetFirstBrief)).toBe(false);
        expect(buildAttachedReferenceLookPrompt(2)).toContain('图1、图2');
        expect(buildAttachedReferenceLookPrompt(2)).toContain('只用一次');
        expect(buildAttachedReferenceLookPrompt(2)).toContain('不会自动生成画布节点');
        expect(buildAttachedReferenceLookPrompt(2)).toContain('参考图N-像素短名称');
        expect(buildAttachedReferenceLookPrompt(2)).toContain('不采用的附件不要放上画布');
        expect(buildPixelLookaheadSystemPrompt()).toContain('只做视觉读取');
        expect(buildPixelLookaheadSystemPrompt()).toContain('图N名称');
        expect(buildPixelLookaheadSystemPrompt()).toContain('忽略文件名');
        expect(buildPixelLookaheadSystemPrompt()).toContain('主要任务');
        expect(buildPixelLookaheadSystemPrompt()).toContain('主要-主体');
        expect(buildPixelLookaheadSystemPrompt()).not.toContain('纯色底加大号块面标题');
        expect(stripAgentProductLeak('图二这个地方有什么 画布五 TapNow')).toBe('图二这个地方有什么 画布五');
        expect(agentSafeDisplayName('5 TapNow.png', '图2')).toBe('图2');
        expect(stripAgentProductLeak('Qiaodoumayi 海报设计')).toBe('Qiaodoumayi 海报设计');
        expect(agentSafeDisplayName('image.png', '参考1')).toBe('参考1');
        expect(agentSafeDisplayName('IMG_8842.PNG', '参考2')).toBe('参考2');
        expect(agentSafeDisplayName('抽象画面.png', '参考3')).toBe('抽象画面');
        const pixelFacts =
            '图1：深蓝纯色底，顶部大写英文 MONDAY，黑头白胸猫咪，粗黑描边。图2：米黄底，圆滚黑猫坐着拿红色唇膏，旁边蓝红书堆和仓鼠，绿色铅笔筒。';
        expect(generationPromptReusesPixelFacts(saturdaySlot, pixelFacts)).toBe(false);
        expect(
            generationPromptReusesPixelFacts(
                '以 @1 的深蓝底和英文 MONDAY 大字海报为构图，把 @2 拿着红色唇膏的圆滚黑猫连同书堆、仓鼠放到画面中心，标题写疯狂星期六。',
                pixelFacts,
            ),
        ).toBe(true);
    });

    it('extracts stable semantic names for attached reference nodes', () => {
        expect(extractReferenceSemanticLabels(
            '图1名称：企鹅法师\n主体：蓝色斗篷企鹅。\n图2名称: 冒险少年，棕色短裤。\n图3名称：参考图',
            3,
        )).toEqual({ 1: '企鹅法师', 2: '冒险少年' });
        expect(extractReferenceVisualRouting(
            '图1名称：企鹅法师\n建议职责：主体\n是否采用：是\n图2名称：旧截图\n建议职责：补充\n是否采用：否',
            2,
        )).toEqual({
            1: { semanticLabel: '企鹅法师', role: 'character', use: true },
            2: { semanticLabel: '旧截图', role: 'supplementary', use: false },
        });
    });

    it('keeps undecided attachments but removes only explicitly rejected references', () => {
        expect(selectVisuallyAdoptedReferenceIndexes(
            [1, 2, 3],
            { 1: { use: true }, 2: { use: false } },
        )).toEqual([1, 3]);
        expect(selectVisuallyAdoptedReferenceIndexes(
            [1, 2],
            { 1: { use: false }, 2: { use: false } },
        )).toEqual([]);
        expect(selectVisuallyAdoptedReferenceIndexes([1, 2], {})).toEqual([1, 2]);
    });

    it('does not force a second look after pixel facts or a chosen direction', () => {
        expect(shouldAllowAnotherReferenceLook({
            successfulAnalyzeCount: 0,
            hasPixelFacts: false,
        })).toBe(true);
        expect(shouldAllowAnotherReferenceLook({
            successfulAnalyzeCount: 1,
            hasPixelFacts: false,
        })).toBe(false);
        expect(shouldAllowAnotherReferenceLook({
            successfulAnalyzeCount: 0,
            hasPixelFacts: true,
        })).toBe(false);
        expect(shouldAllowAnotherReferenceLook({
            successfulAnalyzeCount: 0,
            hasPixelFacts: false,
            directionResolved: true,
        })).toBe(false);
        expect(shouldAllowAnotherReferenceLook({
            successfulAnalyzeCount: 0,
            hasPixelFacts: false,
            directionGateActive: true,
        })).toBe(false);
        expect(buildPixelFactsInjectionMessage('图1名称：黑猫')).toContain('禁止再调用 analyze_canvas_images');
        expect(buildPixelFactsInjectionMessage('图1名称：黑猫')).toContain('只调用 gen_image');
        expect(buildPixelFactsInjectionMessage('图1名称：黑猫')).toContain('必须写进 payload.prompt');
        expect(buildPixelFactsInjectionMessage('图1名称：黑猫', '', true)).toContain('仅供 Skill 取用');
        expect(buildPixelFactsInjectionMessage('图1名称：黑猫', '', true)).not.toContain('必须写进 payload.prompt');
        expect(isPixelLookaheadReport('图1名称：黑猫\n建议职责：主要-主体\n是否采用：是')).toBe(true);
        expect(isPixelLookaheadReport('设计一张3:4竖版封面，主标题放上方留白，主视觉只占下半。')).toBe(false);
        expect(buildDirectionResolvedExecuteNudge('手绘封面')).toContain('手绘封面');
        expect(buildDirectionResolvedExecuteNudge('手绘封面')).toContain('禁止再调用 analyze_canvas_images');
        expect(buildDirectionResolvedExecuteNudge('手绘封面')).toContain('只调用 gen_image');
        expect(buildDirectionResolvedExecuteNudge('手绘封面', {
            name: '封面海报',
            content: '先定主标题层级，再写副标题和留白，主视觉只占下半。',
        })).toContain('先定主标题层级');
        expect(buildDirectionResolvedExecuteNudge('手绘封面', {
            name: '封面海报',
            content: '先定主标题层级，再写副标题和留白，主视觉只占下半。',
        })).toContain('禁止改写成与 Skill 无关的通用海报');
        expect(buildDirectionResolvedExecuteNudge('手绘封面', {
            name: '封面海报',
            content: '先定主标题层级，再写副标题和留白，主视觉只占下半。',
        })).toContain('禁止把上一轮逐图分析');
    });
});
