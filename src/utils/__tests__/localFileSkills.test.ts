import { describe, expect, it } from 'vitest';
import {
    categoryFromRelPath,
    filterBrowsableSkills,
    isBrowsableSkillDirName,
    isBrowsableSkillFileName,
    isLocalFileSkillId,
    joinLocalFileSkillPath,
    localFileSkillIdFromPath,
    normalizeLocalFileSkillPath,
    pathFromLocalFileSkillId,
    skillNameFromFileName,
    uniqueLocalFileSkillPaths,
    folderDisplayName,
    toBrowsableLocalFileSkill,
    toWindowsLocalPath,
} from '../../config/localFileSkills';

describe('localFileSkills', () => {
    it('round-trips Windows paths into localfile ids without writing cache', () => {
        const abs = 'C:\\workspace\\skill-library\\01-游戏开发\\游戏角色生成.md';
        const id = localFileSkillIdFromPath(abs);
        expect(isLocalFileSkillId(id)).toBe(true);
        expect(pathFromLocalFileSkillId(id)).toBe(
            'C:/workspace/skill-library/01-游戏开发/游戏角色生成.md',
        );
        expect(toWindowsLocalPath(pathFromLocalFileSkillId(id))).toBe(
            'C:\\workspace\\skill-library\\01-游戏开发\\游戏角色生成.md',
        );
    });

    it('names files from markdown and groups by first folder', () => {
        expect(skillNameFromFileName('游戏角色生成.md')).toBe('游戏角色生成');
        expect(categoryFromRelPath('01-游戏开发/游戏角色生成.md')).toBe('01-游戏开发');
        expect(categoryFromRelPath('游戏角色生成.md')).toBe('未分类');
        expect(joinLocalFileSkillPath('E:/skills', '01-游戏开发/角色.md')).toBe('E:/skills/01-游戏开发/角色.md');
        expect(normalizeLocalFileSkillPath('E:\\skills\\')).toBe('E:/skills');
    });

    it('keeps multiple folder paths unique and shows the last folder name', () => {
        expect(folderDisplayName('C:/workspace/Qiaodoumayi-Skills技能库')).toBe('Qiaodoumayi-Skills技能库');
        expect(folderDisplayName('E:\\skills\\01-游戏开发\\')).toBe('01-游戏开发');
        expect(uniqueLocalFileSkillPaths([
            'E:\\skills\\Qiaodoumayi-Skills技能库',
            'E:/skills/Qiaodoumayi-Skills技能库/',
            'D:/other/brand-skills',
        ])).toEqual([
            'E:/skills/Qiaodoumayi-Skills技能库',
            'D:/other/brand-skills',
        ]);
    });

    it('skips index/meta files and hidden folders, keeps clustered skill markdown', () => {
        expect(isBrowsableSkillFileName('游戏角色生成.md')).toBe(true);
        expect(isBrowsableSkillFileName('_INDEX.md')).toBe(false);
        expect(isBrowsableSkillFileName('README.md')).toBe(false);
        expect(isBrowsableSkillFileName('marketplace-index.json')).toBe(false);
        expect(isBrowsableSkillFileName('SECURITY-REPORT.md')).toBe(false);
        expect(isBrowsableSkillDirName('01-游戏开发')).toBe(true);
        expect(isBrowsableSkillDirName('.git')).toBe(false);
        expect(isBrowsableSkillDirName('_drafts')).toBe(false);
    });

    it('filters slash queries by name and category', () => {
        const items = [
            toBrowsableLocalFileSkill({
                id: 'localfile:E:/skills/01-游戏开发/游戏角色生成.md',
                name: '游戏角色生成',
                relPath: '01-游戏开发/游戏角色生成.md',
                absPath: 'E:/skills/01-游戏开发/游戏角色生成.md',
                category: '01-游戏开发',
            }),
            toBrowsableLocalFileSkill({
                id: 'localfile:E:/skills/02-品牌与IP/品牌视觉专家.md',
                name: '品牌视觉专家',
                relPath: '02-品牌与IP/品牌视觉专家.md',
                absPath: 'E:/skills/02-品牌与IP/品牌视觉专家.md',
                category: '02-品牌与IP',
            }),
        ];
        expect(filterBrowsableSkills(items, '角色').map((item) => item.name)).toEqual(['游戏角色生成']);
        expect(filterBrowsableSkills(items, '品牌').map((item) => item.name)).toEqual(['品牌视觉专家']);
        expect(filterBrowsableSkills(items, '').length).toBe(2);
        expect(items.every((item) => item.content === '')).toBe(true);
    });
});
