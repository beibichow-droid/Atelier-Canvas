import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadScriptSkillPrompt } from './scriptSkills';
import { hydrateSkillLibraryItem, resolveSkillLibraryItem } from './localFileSkills';

vi.mock('./savedSkills', () => ({ getSavedSkills: () => [{ id: 'saved', name: '叙事', content: '保持人物动机一致' }] }));
vi.mock('./localFileSkills', () => ({
    resolveSkillLibraryItem: vi.fn(id => id === 'saved' ? { id, name: '叙事', content: '保持人物动机一致' } : id === 'localfile:D:/skills/story.md' ? { id, name: 'story', content: '' } : null),
    hydrateSkillLibraryItem: vi.fn(async skill => skill ? { ...skill, content: skill.content || '磁盘上的最新内容' } : null),
}));

describe('script Skill selection compatibility', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubGlobal('localStorage', { getItem: () => JSON.stringify([{ id: 'preset', name: '分镜', prompt: '保留镜头连续性' }]) });
    });
    it('preserves previous prefixed saved and Agent selections', async () => {
        expect(await loadScriptSkillPrompt('skill:saved')).toBe('保持人物动机一致');
        expect(await loadScriptSkillPrompt('agent:preset')).toBe('保留镜头连续性');
        expect(hydrateSkillLibraryItem).not.toHaveBeenCalled();
    });
    it('resolves raw cached IDs produced by the shared Agent picker', async () => {
        expect(await loadScriptSkillPrompt('saved')).toBe('保持人物动机一致');
        expect(resolveSkillLibraryItem).toHaveBeenCalledWith('saved');
    });
    it('hydrates local files on each request and propagates read failures', async () => {
        expect(await loadScriptSkillPrompt('localfile:D:/skills/story.md')).toBe('磁盘上的最新内容');
        vi.mocked(hydrateSkillLibraryItem).mockRejectedValueOnce(new Error('文件已移动'));
        await expect(loadScriptSkillPrompt('localfile:D:/skills/story.md')).rejects.toThrow('文件已移动');
        expect(hydrateSkillLibraryItem).toHaveBeenCalledTimes(2);
    });
    it('uses defaults only for an empty selection and rejects missing selected skills', async () => {
        expect(await loadScriptSkillPrompt(null)).toBeNull();
        await expect(loadScriptSkillPrompt('removed')).rejects.toThrow('所选 Skill');
    });
});
