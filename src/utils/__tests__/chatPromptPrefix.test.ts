import { describe, expect, it } from 'vitest';
import { joinPromptBlocks, joinPromptLayers } from '../chatPromptPrefix';
import { composeCanvasChatAgentSystemPrompt } from '../chatAgentSystemPrompt';
import { formatLocalSkillWorkspacePromptParts } from '../localSkillContext';

describe('chatPromptPrefix', () => {
    it('keeps a byte-stable prefix when only the dynamic tail changes', () => {
        const stable = ['人设', '工具说明'];
        const first = joinPromptLayers(stable, ['目标 A'], ['画布 v1']);
        const second = joinPromptLayers(stable, ['目标 B'], ['画布 v2']);
        const prefix = joinPromptBlocks(stable);
        expect(first.startsWith(prefix)).toBe(true);
        expect(second.startsWith(prefix)).toBe(true);
        expect(first.slice(0, prefix.length)).toBe(second.slice(0, prefix.length));
        expect(first).not.toBe(second);
    });
});

describe('composeCanvasChatAgentSystemPrompt', () => {
    it('places identity and tools before this-turn goal and canvas snapshot', () => {
        const prompt = composeCanvasChatAgentSystemPrompt({
            stable: ['你是 tuai 无限画布 Agent', '【Canvas capabilities — execute mode】'],
            turn: ['【用户目标｜压缩时必须保留】今晚十点'],
            round: ['【画布摘要】节点 3'],
        });
        expect(prompt.indexOf('你是 tuai')).toBeLessThan(prompt.indexOf('【用户目标'));
        expect(prompt.indexOf('Canvas capabilities')).toBeLessThan(prompt.indexOf('【用户目标'));
        expect(prompt.indexOf('【用户目标')).toBeLessThan(prompt.indexOf('【画布摘要'));
    });
});

describe('formatLocalSkillWorkspacePromptParts', () => {
    it('pins SKILL.md before follow-up brief and focused tree', () => {
        const first = formatLocalSkillWorkspacePromptParts({
            rootPath: 'D:/skills/poster',
            instructionFileName: 'SKILL.md',
            instructionContent: '# Poster skill',
            followUpBrief: '跟进：继续改角色',
            treeText: 'role.ts',
        });
        const second = formatLocalSkillWorkspacePromptParts({
            rootPath: 'D:/skills/poster',
            instructionFileName: 'SKILL.md',
            instructionContent: '# Poster skill',
            followUpBrief: '跟进：换一张参考图',
            treeText: 'ui.ts',
        });
        expect(first.stable).toBe(second.stable);
        expect(first.stable).toContain('# Poster skill');
        expect(first.stable).not.toContain('跟进：继续改角色');
        expect(first.dynamic).toContain('跟进：继续改角色');
        expect(first.dynamic).not.toBe(second.dynamic);
        expect(first.stable.indexOf('SKILL.md')).toBeGreaterThanOrEqual(0);
    });
});
