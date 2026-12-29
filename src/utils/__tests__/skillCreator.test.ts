import { describe, expect, it } from 'vitest';
import {
    SKILL_CREATE_PROMPT,
    SkillSaveState,
    collectSkillThumbImages,
    findSimilarSkill,
    formatExistingSkillsCatalog,
    formatSkillCreatorAnswers,
    initSkillSaveState,
    isRecommendedSkillOption,
    isSkillCreatePrompt,
    isSkillCreatorAnswerText,
    normalizeSkillCreatorQuestions,
    parseWriteSkillArgs,
    pickSkillThumbStack,
    planSkillCardFooter,
    skillCardStatusLabel,
    skillStorageKey,
} from '../skillCreator';

describe('skillCreator', () => {
    it('detects the canvas create prompt', () => {
        expect(isSkillCreatePrompt(SKILL_CREATE_PROMPT)).toBe(true);
        expect(isSkillCreatePrompt('随便做个技能')).toBe(false);
        expect(isSkillCreatorAnswerText('Q: 默认出多大？\nA: 竖版 9:16（推荐）')).toBe(true);
    });

    it('keeps 2+ text options and appends a free-input row', () => {
        const questions = normalizeSkillCreatorQuestions([
            {
                mode: 'single',
                question: '默认出多大？',
                options: [
                    { type: 'text', content: '竖版 9:16（推荐）' },
                    { type: 'text', content: '方版 1:1' },
                ],
            },
        ]);
        expect(questions).toHaveLength(1);
        expect(questions[0].options.at(-1)).toEqual({ type: 'input', content: '其它，请直接输入...' });
    });

    it('formats answers as Q/A blocks', () => {
        const text = formatSkillCreatorAnswers(
            [
                {
                    mode: 'single',
                    question: '默认出多大？',
                    options: [
                        { type: 'text', content: '竖版 9:16（推荐）' },
                        { type: 'input', content: '其它，请直接输入...' },
                    ],
                },
            ],
            [['竖版 9:16（推荐）']],
            [''],
        );
        expect(text).toBe('Q: 默认出多大？\nA: 竖版 9:16（推荐）');
    });

    it('parses write_skill payload', () => {
        const artifact = parseWriteSkillArgs({
            name: '竖版角色海报',
            description: '先锚点再出图',
            content: '# 竖版角色海报\n\n## 如何使用\n',
        });
        expect(artifact?.name).toBe('竖版角色海报');
        expect(artifact?.content).toContain('如何使用');
    });

    it('restores save state from task id and plans footer tri-state', () => {
        const storage = { getItem: (key: string) => (key === skillStorageKey('msg-1') ? '1' : null) };
        expect(initSkillSaveState(storage, 'msg-1')).toBe(SkillSaveState.Saved);
        expect(initSkillSaveState(storage, 'msg-2')).toBe(SkillSaveState.Unsaved);
        expect(planSkillCardFooter(SkillSaveState.Unsaved)).toMatchObject({
            showEdit: true,
            showSave: true,
            showSavedTag: false,
        });
        expect(planSkillCardFooter(SkillSaveState.Saving).saveDisabled).toBe(true);
        expect(planSkillCardFooter(SkillSaveState.Saved)).toMatchObject({
            showEdit: false,
            showSavedTag: true,
        });
        expect(skillCardStatusLabel({ saveState: SkillSaveState.Saved, saveKind: 'update' })).toBe('技能已更新');
        expect(findSimilarSkill([{ id: 'a', name: '竖版角色海报' }], ' 竖版角色海报 ' )?.id).toBe('a');
    });

    it('fans the thumb stack on hover and de-dupes preview urls', () => {
        expect(pickSkillThumbStack(3)[0].rotate).toBe(2.85);
        expect(pickSkillThumbStack(3, { hover: true })[1]).toEqual({ x: 9, y: 13, rotate: -16, zIndex: 2 });
        expect(isRecommendedSkillOption('竖版 9:16（推荐）')).toBe(true);
        expect(collectSkillThumbImages([
            { preview: 'a.png', name: '角色' },
            { url: 'a.png' },
            { preview: 'b.png' },
        ])).toHaveLength(2);
        expect(formatExistingSkillsCatalog([{ name: '海报', description: '先锚点' }])).toContain('更新已有');
    });

    it('drops internal execution channel questions from the ask list', () => {
        const questions = normalizeSkillCreatorQuestions([
            {
                mode: 'single',
                question: '默认出多大？',
                options: [
                    { type: 'text', content: '竖版 9:16（推荐）' },
                    { type: 'text', content: '方版 1:1' },
                ],
            },
            {
                mode: 'single',
                question: '【执行通道】生成结果主要落在哪个通道运行？',
                options: [
                    { type: 'text', content: '画布节点通道：自动创建 gen-image（推荐）' },
                    { type: 'text', content: '脚本通道：直接调用 generate.py 任务' },
                ],
            },
        ]);
        expect(questions).toHaveLength(1);
        expect(questions[0].question).toBe('默认出多大？');
    });
});
