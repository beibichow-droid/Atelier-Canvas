import { describe, expect, it } from 'vitest';
import { buildChatAgentContextLog, buildSessionContextLogPrompt } from '../chatAgentContextLog';
import {
    extractStandingBrief,
    formatStandingBriefBlock,
    mergeStandingBrief,
} from '../chatAgentStandingBrief';
import { buildPixelLookaheadSystemPrompt, buildPixelLookaheadUserPrompt } from '../chatAgentVisionAnalysis';

describe('chatAgentStandingBrief', () => {
    it('extracts primary/secondary tags written by the model', () => {
        const brief = extractStandingBrief([
            '图1名称：复古杂志',
            '建议职责：次要-视觉',
            '主要任务：（沿用）黑熊口红复古杂志海报',
            '主要参考：图2=主体/角色（黑熊）',
            '次要参考：图1=风格/版式',
            '主要任务沿用：是',
        ].join('\n'));
        expect(brief).toMatchObject({
            primaryTask: '黑熊口红复古杂志海报',
            primaryRefs: '图2=主体/角色（黑熊）',
            secondaryRefs: '图1=风格/版式',
            replacesPrimary: false,
        });
    });

    it('keeps the previous primary task unless the model marks a rewrite', () => {
        const previous = {
            primaryTask: '黑熊口红复古杂志海报',
            primaryRefs: '图2=角色',
            secondaryRefs: '图1=风格',
        };
        const invented = extractStandingBrief('主要任务：The READING CLUB 海报\n主要参考：图1=视觉\n次要参考：无');
        expect(mergeStandingBrief(previous, invented)?.primaryTask).toBe('黑熊口红复古杂志海报');
        const rewritten = extractStandingBrief('主要任务：（改口）百日宴邀请函\n主要参考：图2=宝宝\n主要任务沿用：否');
        expect(mergeStandingBrief(previous, rewritten)?.primaryTask).toBe('百日宴邀请函');
    });

    it('asks the look-ahead model to tag primary vs secondary for later recall', () => {
        expect(buildPixelLookaheadSystemPrompt()).toContain('主要任务');
        expect(buildPixelLookaheadSystemPrompt()).toContain('主要-主体');
        expect(buildPixelLookaheadUserPrompt(2, '按这个风格设计两张', formatStandingBriefBlock({
            primaryTask: '黑熊口红复古杂志海报',
            primaryRefs: '图2=角色',
            secondaryRefs: '图1=风格',
        }, { forLookahead: true }))).toContain('已有主次标签');
        expect(buildPixelLookaheadUserPrompt(1, '按这个风格设计两张')).toContain('不能覆盖已有主要任务');
    });
});

describe('standing brief in context log', () => {
    it('keeps the first-turn primary task when the user only asks for two more in this style', () => {
        const previous = buildChatAgentContextLog({
            userText: '设计一张复古单色杂志海报，成品是给黑熊口红这个角色做的品牌海报',
            standingBrief: {
                primaryTask: '黑熊口红复古杂志海报',
                primaryRefs: '图2=主体/角色（黑熊）',
                secondaryRefs: '图1=风格/版式',
            },
        });
        expect(previous).toContain('主要任务：黑熊口红复古杂志海报');
        expect(previous).toContain('主要参考：图2=主体/角色（黑熊）');

        const next = buildChatAgentContextLog({
            userText: '帮我按照这个风格设计两张看看',
            previousLog: previous,
        });
        expect(next).toContain('主要任务：黑熊口红复古杂志海报');
        expect(next).toContain('主要参考：图2=主体/角色（黑熊）');
        expect(next).toContain('帮我按照这个风格设计两张看看');
        expect(buildSessionContextLogPrompt(next)).toContain('不能覆盖主要任务和主要参考');
    });
});
