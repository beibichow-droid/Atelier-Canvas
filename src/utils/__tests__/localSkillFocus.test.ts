import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '../../types';
import {
    buildLocalSkillFollowUpBrief,
    extractLocalSkillFocusTokens,
    isBroadLocalSkillGrep,
    isPinnedLocalSkillInstructionPath,
    shouldOmitUnfocusedLocalSkillFile,
    stemLocalSkillDeliverableName,
    stripLocalSkillAssistantNoise,
} from '../localSkillFocus';
import { isLocalSkillSkippedRelPath } from '../localSkillWorkspace';

describe('Local Skill follow-up focus', () => {
    it('stems deliverable names down to the character/project', () => {
        expect(stemLocalSkillDeliverableName('outputs/森林刺猬幼兽_Seedance2.5整片视频提示词.md')).toBe(
            '森林刺猬幼兽',
        );
        expect(stemLocalSkillDeliverableName('火山装甲小兽_文字资产_单张整合图.md')).toBe('火山装甲小兽');
    });

    it('uses last deliverable as focus so sibling character docs are omitted', () => {
        const history: ChatMessage[] = [
            {
                id: 'a1',
                role: 'assistant',
                content: '已写好脚本',
                localSkillEdits: [
                    {
                        undoId: 'u1',
                        path: 'E:/ws/outputs/森林刺猬幼兽_Seedance2.5整片视频提示词.md',
                        relPath: 'outputs/森林刺猬幼兽_Seedance2.5整片视频提示词.md',
                        added: 116,
                        removed: 0,
                        created: true,
                    },
                ],
            },
        ];
        const tokens = extractLocalSkillFocusTokens('脚本确认。请整理视频中出现的全部文字。', history);
        expect(tokens.some((item) => item.includes('森林刺猬幼兽'))).toBe(true);
        expect(shouldOmitUnfocusedLocalSkillFile('火山装甲小兽_9x16_PV脚本.md', 'file', tokens)).toBe(true);
        expect(shouldOmitUnfocusedLocalSkillFile('SKILL.md', 'file', tokens)).toBe(false);
        expect(
            shouldOmitUnfocusedLocalSkillFile('森林刺猬幼兽_9x16_PV脚本.md', 'file', tokens),
        ).toBe(false);
    });

    it('treats SKILL as pinned and rejects full-library grep', () => {
        expect(isPinnedLocalSkillInstructionPath('动漫seedance-pv/SKILL.md')).toBe(true);
        expect(isBroadLocalSkillGrep('.*')).toBe(true);
        expect(isBroadLocalSkillGrep('森林刺猬')).toBe(false);
    });

    it('hides direct outputs paths and strips think blocks', () => {
        expect(isLocalSkillSkippedRelPath('动漫seedance-pv/outputs')).toBe(true);
        expect(isLocalSkillSkippedRelPath('动漫seedance-pv/outputs/a.md')).toBe(true);
        expect(isLocalSkillSkippedRelPath('动漫seedance-pv')).toBe(false);
        expect(stripLocalSkillAssistantNoise('<think>secret</think>\n已完成')).toBe('已完成');
    });

    it('tells follow-up turns not to rescan the workspace', () => {
        const history: ChatMessage[] = [
            { id: 'u1', role: 'user', content: '写森林刺猬幼兽脚本' },
            {
                id: 'a1',
                role: 'assistant',
                content: '已写入 `outputs/森林刺猬幼兽_Seedance2.5整片视频提示词.md`',
                localSkillEdits: [
                    {
                        undoId: 'u1',
                        path: 'E:/ws/outputs/森林刺猬幼兽_Seedance2.5整片视频提示词.md',
                        relPath: 'outputs/森林刺猬幼兽_Seedance2.5整片视频提示词.md',
                        added: 10,
                        removed: 0,
                    },
                ],
            },
        ];
        const brief = buildLocalSkillFollowUpBrief('脚本确认。请整理文字。', history);
        expect(brief).toContain('同一对话跟进');
        expect(brief).toContain('禁止再 list_dir');
        expect(brief).toContain('森林刺猬幼兽');
    });
});
