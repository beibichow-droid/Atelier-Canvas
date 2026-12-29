import { describe, expect, it } from 'vitest';
import { emitLocalSkillFileWrite, subscribeLocalSkillFileWrite } from '../localSkillFileEvents';

describe('localSkillFileWrite events', () => {
    it('notifies subscribers of the written path', () => {
        const seen: string[] = [];
        const stop = subscribeLocalSkillFileWrite((event) => {
            seen.push(event.relPath);
        });
        emitLocalSkillFileWrite({ rootPath: 'E:/skill', relPath: 'outputs/a.md', absPath: 'E:/skill/outputs/a.md' });
        stop();
        emitLocalSkillFileWrite({ rootPath: 'E:/skill', relPath: 'outputs/b.md', absPath: 'E:/skill/outputs/b.md' });
        expect(seen).toEqual(['outputs/a.md']);
    });
});
