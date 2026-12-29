import { describe, expect, it } from 'vitest';
import {
    buildAgentFastImageTask,
    buildAgentStyleContract,
    buildAskAnswerText,
    compileAskQuestions,
    inferAgentAskTaskKind,
    parseSuitePagesFromFeedback,
    inferAgentFastGenNodeName,
    inferFastGenSubject,
    resolveReferenceAwareSubject,
    inferReferenceRolesFromUserText,
    resolveAgentSuitePages,
    isCompiledAskFeedback,
    compileResolvedAskMemory,
    insertAskMemoryUserMessage,
    confirmationThoughtToAskMemory,
    isAskConfirmationThought,
    stripAskConfirmationCopy,
    normalizeAskDraft,
    resolveAgentFastGenCount,
    shouldSubmitAskOnEnter,
} from '../chatAgentAskEngine';

describe('chatAgentAskEngine', () => {
    it('compiles Q/A the same way the card shows it', () => {
        const text = compileAskQuestions([
            { question: '主题是什么？', mode: 'single', selected: [], custom: '这岛有幻兽' },
            { question: '要不要加LOGO？', mode: 'single', selected: ['要，按参考图加文案/标识'], custom: '' },
        ]);
        expect(text).toBe('Q: 主题是什么？\nA: 这岛有幻兽\nQ: 要不要加LOGO？\nA: 要，按参考图加文案/标识');
        expect(isCompiledAskFeedback(text)).toBe(true);
        expect(buildAskAnswerText({ question: '', mode: 'single', selected: ['A'], custom: '忽略' })).toBe('A');
        expect(normalizeAskDraft('a\n\nb')).toBe('a b');
        expect(shouldSubmitAskOnEnter('Enter', true)).toBe(false);
        expect(shouldSubmitAskOnEnter('Enter', false)).toBe(true);
        expect(compileResolvedAskMemory({
            question: '你觉得当前详情页缺质感，主要是哪些方面？',
            selectedId: 'lighting',
            selectedLabel: '手机光影不够真实，像插画不像实拍产品图',
        })).toBe('Q: 你觉得当前详情页缺质感，主要是哪些方面？\nA: 手机光影不够真实，像插画不像实拍产品图');
        expect(compileResolvedAskMemory({
            selectedId: 'luxury',
            selectedLabel: '4屏经典结构 + 玻璃光影奢华路线',
        })).toBe('Q: 已确认方向\nA: 4屏经典结构 + 玻璃光影奢华路线');
        expect(confirmationThoughtToAskMemory('已在内部定稿：4屏白色极简版，锁死主体身份。')).toBe('');
        expect(confirmationThoughtToAskMemory('已确认方向：4屏经典结构 + 玻璃光影奢华路线')).toBe(
            'Q: 已确认方向\nA: 4屏经典结构 + 玻璃光影奢华路线',
        );
        expect(isAskConfirmationThought('明白，主人。把整套换成极简白色。\n\n已在内部定稿：4屏白色极简版。')).toBe(true);
        expect(stripAskConfirmationCopy('已确认方向：4屏经典结构 + 玻璃光影奢华路线。现在连续提交 5 张。')).toBe('');
        expect(stripAskConfirmationCopy('先看清瓶身标签。\n\n已确认方向：4屏经典结构。')).toBe('先看清瓶身标签。');
        expect(stripAskConfirmationCopy('明白，主人。另出一套白色极简版。\n\n已在内部定稿：4屏白色极简版。')).toBe(
            '明白，主人。另出一套白色极简版。',
        );
        const inserted = insertAskMemoryUserMessage(
            [
                { id: 'u1', role: 'user', content: '帮我设计详情页' },
                { id: 'a1', role: 'assistant', content: '' },
            ],
            'a1',
            'Q: 主题？\nA: 这岛有幻兽',
            (content) => ({ id: 'qa', role: 'user', content }),
        );
        expect(inserted.map((item) => item.id)).toEqual(['u1', 'qa', 'a1']);
        expect(inserted[1].content).toContain('Q: 主题？');
    });

    it('builds a send-ready image task from Q/A without another model round', () => {
        const task = buildAgentFastImageTask({
            userText: '我想设计一个图一这个类似的海报，是给我图二这个角色设计的',
            pixelFacts: '图1名称：复古海报\n建议职责：视觉\n是否采用：是\n可见文字原文：「落地生根」粗黑手绘\n图2名称：黑猫\n建议职责：主体\n是否采用：是\n绿色大眼睛红色口红',
            feedback: 'Q: 主题？\nA: 这岛有幻兽\nQ: 比例？\nA: 9:16 竖版（适合手机海报）',
            imageCount: 2,
        });
        expect(task.ratio).toBe('9:16');
        expect(task.references.map((item) => item.refId)).toEqual(['R1', 'R2']);
        expect(task.prompt).toContain('这岛有幻兽');
        expect(task.prompt).toContain('落地生根');
        expect(task.prompt).toContain('@1');
        expect(task.prompt).toContain('【视觉】取自复古海报');
        expect(task.prompt).not.toMatch(/^我想设计/);
        // 提示词是分段简报，不是用户原话加一串数据连读。
        expect(task.prompt).toMatch(/^【目标】/);
        expect(task.prompt.split('\n').length).toBeGreaterThan(2);
    });

    it('does not send until look facts exist, and follows 图二风格 / 图一角色', () => {
        expect(buildAgentFastImageTask({
            userText: '参考图二的这个，帮我给图一这个角色设计3张不太一样但是风格差不多的画面',
            imageCount: 2,
        }).prompt).toBe('');
        expect(inferReferenceRolesFromUserText(
            '参考图二的这个，帮我给图一这个角色设计3张不太一样但是风格差不多的画面',
            2,
        )).toEqual({ 1: 'character', 2: 'style' });
        const task = buildAgentFastImageTask({
            userText: '参考图二的这个，帮我给图一这个角色设计3张不太一样但是风格差不多的画面',
            pixelFacts: '图1名称：黑猫读书\n建议职责：主体\n是否采用：是\n黄色底绿眼睛\n图2名称：复古印花\n建议职责：视觉\n是否采用：是\n可见文字原文：「LIPSTICK」奶油纸底粗黑线',
            imageCount: 2,
        });
        expect(task.references).toEqual([
            { refId: 'R1', use: 'character' },
            { refId: 'R2', use: 'style' },
        ]);
        expect(task.prompt).toContain('LIPSTICK');
        expect(task.prompt).toContain('【视觉】取自复古印花');
        expect(task.prompt).toContain('【主体】取自黑猫读书');
        expect(task.prompt).not.toMatch(/^参考图二/);
    });

    it('fans a numbered request into distinct variant cards', () => {
        expect(resolveAgentFastGenCount('帮我给图一这个角色设计3张不太一样但是风格差不多的画面')).toBe(3);
        expect(resolveAgentFastGenCount('帮我给图一和图二的人物，参考图三的样式，制作三种类似风格的邀请函，然后文案在图四里面的')).toBe(3);
        expect(resolveAgentFastGenCount('帮我给它设计一个3D的角色设计图')).toBe(1);
        expect(inferAgentFastGenNodeName('帮我给它设计一个3D的角色设计图', 2)).toBe('角色设计图3');
        const first = buildAgentFastImageTask({
            userText: '帮我给图一这个角色设计3张不太一样但是风格差不多的画面',
            pixelFacts: '图1名称：复古海报\n建议职责：视觉\n是否采用：是\n图2名称：黑猫\n建议职责：主体\n是否采用：是',
            imageCount: 2,
            variantIndex: 0,
            variantCount: 3,
        });
        const third = buildAgentFastImageTask({
            userText: '帮我给图一这个角色设计3张不太一样但是风格差不多的画面',
            pixelFacts: '图1名称：复古海报\n建议职责：视觉\n是否采用：是\n图2名称：黑猫\n建议职责：主体\n是否采用：是',
            imageCount: 2,
            variantIndex: 2,
            variantCount: 3,
        });
        expect(first.prompt).toContain('第 1/3 张');
        expect(third.prompt).toContain('第 3/3 张');
        expect(first.prompt).not.toBe(third.prompt);
        expect(inferFastGenSubject(
            '图1名称：趴桌白狗\n图2名称：百日宴邀请函',
            2,
        )).toBe('百日宴邀请函');
        expect(inferFastGenSubject('', 0, ['抽象画面', '百日宴邀请函'])).toBe('百日宴邀请函');
        expect(resolveReferenceAwareSubject({
            pixelFacts: '图1名称：趴桌白狗\n图2名称：抽象画面',
            imageCount: 2,
            primaryTask: '百日宴邀请函',
        })).toBe('百日宴邀请函');
    });

    it('takes the largest stated count, not the first truthy one', () => {
        // 实测反例：parseFollowUpSpokenCount 被口语「帮我来一个」命中返回 1，
        // 旧的 `a || b || c` 短路后永远到不了能解析「三张」的 parseGenerationQuantity，
        // 于是用户要 3 张只出了 1 张。
        const said3 = '在帮我来一个这种风格的，我需要三张就行，同样也是上面的内容。';
        expect(resolveAgentFastGenCount(said3)).toBe(3);
        expect(resolveAgentFastGenCount('再帮我来一个这种风格的，我需要三张就行')).toBe(3);
        // 只有口语、没有明确数量时，仍然按 1 张处理。
        expect(resolveAgentFastGenCount('再帮我来一个')).toBe(1);
        expect(resolveAgentFastGenCount('蜡笔小新的帮我再来四种风格')).toBe(4);
    });

    it('names a node by subject and variant, not by a bare counter', () => {
        // 多张：<主体>-<本张差异>，用户能拿这个当把手引用某一张。
        const named = inferAgentFastGenNodeName('做一套邀请函，三张', 0, undefined, {
            subject: '百日宴邀请函',
            variantCount: 3,
            variantIndex: 1,
        });
        expect(named).toMatch(/^百日宴邀请函-/);
        expect(named).not.toBe('百日宴邀请函1');
        // 同批各张名字必须不同，否则用户没法区分。
        const names = [0, 1, 2].map((i) =>
            inferAgentFastGenNodeName('做一套邀请函，三张', i, undefined, {
                subject: '百日宴邀请函',
                variantCount: 3,
                variantIndex: i,
            }),
        );
        expect(new Set(names).size).toBe(3);
        // 单张且无同批信息：不硬加序号。
        expect(inferAgentFastGenNodeName('做一张邀请函', 0, undefined, { subject: '百日宴邀请函' }))
            .toBe('百日宴邀请函');
        // 无同批信息但 index 非 0：保留序号，避免重名。
        expect(inferAgentFastGenNodeName('做一张邀请函', 2)).toBe('海报3');
    });

    it('describes the style contract by axis, never by a canned aesthetic', () => {
        // 旧实现：userText 里只要有「高端」就注入
        // 「锁产品色彩、材质、倒角金属质感与高端调性」——婴儿邀请函也会被塞进金属质感。
        const contract = buildAgentStyleContract({
            userText: '做三张高端一点的百日宴邀请函',
            pixelFacts: '图1名称：百日宴邀请函\n可见文字原文：「赞赞100天啦」',
            variantCount: 3,
        });
        expect(contract).not.toContain('倒角金属');
        expect(contract).not.toContain('产品色彩');
        // 改成轴级声明：锁什么、放开什么。
        expect(contract).toMatch(/风格契约/);
        expect(contract).toMatch(/锁|放开/);

        // 同批多张**必须**有契约：没有它，第 4 张和第 1 张之间没有共同约束，
        // 模型只能重新猜一次，结果就是越往后越不像一套。
        const batch = buildAgentStyleContract({
            userText: '参考图一的样式做三张',
            pixelFacts: '图1名称：百日宴邀请函',
            variantCount: 3,
        });
        expect(batch).toMatch(/风格契约/);

        // 单张、也没说要统一：不塞契约。
        const single = buildAgentStyleContract({
            userText: '参考图一的样式做一张',
            pixelFacts: '图1名称：百日宴邀请函',
            variantCount: 1,
        });
        expect(single).toBe('');
    });

    it('keeps prompt sections separated instead of concatenating them', () => {
        const task = buildAgentFastImageTask({
            userText: '参考图一的样式做一张海报',
            pixelFacts: '图1名称：百日宴邀请函\n建议职责：视觉\n是否采用：是\n可见文字原文：「赞赞100天啦」米黄底粗黑手绘\n主体：圆脸婴儿',
            imageCount: 1,
        });
        // 【】分段，且没有把字段名当画面名词混进目标行。
        expect(task.prompt).toContain('【目标】');
        expect(task.prompt).toContain('【视觉】');
        expect(task.prompt).not.toContain('主体元素：图名称');
        expect(task.prompt).not.toContain('主体元素：建议职责');
        expect(task.prompt).not.toContain('主体元素：是否采用');
    });

    it('asks how to plan a consistent ecommerce detail-page set before sending', () => {
        const userText = '给这个产品设计一套电商详情页，我需要风格一致，高端的那种';
        expect(inferAgentAskTaskKind(userText)).toBe('detail');
        expect(resolveAgentSuitePages(userText)).toEqual([
            expect.objectContaining({ name: '首屏' }),
            expect.objectContaining({ name: '卖点' }),
            expect.objectContaining({ name: '规格' }),
            expect.objectContaining({ name: '场景' }),
            expect.objectContaining({ name: '细节' }),
        ]);
        expect(resolveAgentFastGenCount(userText)).toBe(5);
        const feedback = [
            'Q: 这套电商详情页要先出哪几屏？',
            'A: 首屏主图（产品英雄图）, 卖点 / 功能拆解, 场景种草',
            'Q: 风格怎么统一？哪一层锁死，哪一层每张可以不同？',
            'A: 锁色彩、材质和高级感，每张换构图',
        ].join('\n');
        expect(resolveAgentFastGenCount(userText, feedback)).toBe(3);
        expect(inferAgentFastGenNodeName(userText, 2, feedback)).toBe('场景');
        const hero = buildAgentFastImageTask({
            userText,
            pixelFacts: '图1名称：折叠屏手机\n建议职责：主体\n是否采用：是\n金属中框深灰渐变背面可见铰链与摄像头模组',
            feedback,
            imageCount: 1,
            variantIndex: 0,
            variantCount: 3,
        });
        const scene = buildAgentFastImageTask({
            userText,
            pixelFacts: '图1名称：折叠屏手机\n建议职责：主体\n是否采用：是\n金属中框深灰渐变背面可见铰链与摄像头模组',
            feedback,
            imageCount: 1,
            variantIndex: 2,
            variantCount: 3,
        });
        expect(hero.prompt).toContain('本张职责：首屏');
        expect(hero.prompt).toContain('不绑定这一张的版面排版');
        expect(scene.prompt).toContain('本张职责：场景');
        expect(scene.prompt).not.toBe(hero.prompt);
        const fivePageFeedback = [
            'Q: 详情页的模块与张数怎么定？',
            'A: 5张：KV → 影像 → 屏幕/性能 → 外观细节 → CTA',
            'Q: 画面里的文案怎么处理？',
            'A: 中文卖点文案（大标题+短句副标）',
        ].join('\n');
        expect(parseSuitePagesFromFeedback(fivePageFeedback)).toHaveLength(5);
        expect(resolveAgentFastGenCount(userText, fivePageFeedback)).toBe(5);
        expect(resolveAgentFastGenCount(userText, '5张：KV → 影像 → 屏幕/性能 → 外观细节 → CTA')).toBe(5);
    });
});
