import { describe, expect, it } from 'vitest';
import {
    isLocalSkillCanvasTextFile,
    isLocalSkillImageFile,
    isLocalSkillVideoFile,
    localSkillCanvasKind,
    localSkillCanvasSource,
} from '../localSkillAssetKinds';

describe('localSkillCanvasKind', () => {
    it('routes design files to canvas nodes and leaves office files out', () => {
        expect(localSkillCanvasKind('ref.png')).toBe('image');
        expect(localSkillCanvasKind('clip.mp4')).toBe('video');
        expect(localSkillCanvasKind('outputs/文字资产.md')).toBe('text');
        expect(localSkillCanvasKind('SKILL.md')).toBe('text');
        expect(localSkillCanvasKind('brief.pdf')).toBe('other');
        expect(localSkillCanvasKind('data.xlsx')).toBe('other');
    });

    it('keeps absolute paths as local source', () => {
        expect(localSkillCanvasSource('refs/a.png')).toBe('workspace');
        expect(localSkillCanvasSource('C:/Users/me/Desktop/a.png')).toBe('local');
        expect(isLocalSkillImageFile('a.WEBP')).toBe(true);
        expect(isLocalSkillVideoFile('b.MOV')).toBe(true);
        expect(isLocalSkillCanvasTextFile('style.yaml')).toBe(true);
        expect(isLocalSkillCanvasTextFile('app.ts')).toBe(false);
    });
});
