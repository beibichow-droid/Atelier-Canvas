import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    loadKnownLocalSkillWorkspaces,
    loadLastLocalSkillRoot,
    rememberLocalSkillWorkspace,
    forgetLocalSkillWorkspace,
} from '../localSkillRoots';

vi.mock('../localSkillWorkspaceRecord', () => ({ persistLocalSkillWorkspaceMarker: vi.fn(async () => {}) }));

describe('local skill workspace scopes', () => {
    const storage = new Map<string, string>();
    beforeEach(() => {
        storage.clear();
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => storage.set(key, value),
            removeItem: (key: string) => storage.delete(key),
            clear: () => storage.clear(),
        });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('isolates teaching workspaces and restores both lists on return', () => {
        rememberLocalSkillWorkspace('D:/ordinary', 'studio-home');
        storage.set('qiaodoumayi_teaching_mode', '1');
        expect(loadKnownLocalSkillWorkspaces(undefined, 'studio-home')).toEqual([]);
        expect(loadLastLocalSkillRoot('studio-home')).toBeUndefined();
        rememberLocalSkillWorkspace('D:/lesson', 'studio-home');
        expect(loadKnownLocalSkillWorkspaces(undefined, 'studio-home')).toEqual(['D:/lesson']);
        storage.set('qiaodoumayi_teaching_mode', '0');
        expect(loadKnownLocalSkillWorkspaces(undefined, 'studio-home')).toEqual(['D:/ordinary', 'D:/lesson']);
    });

    it('clears legacy shared home registrations once without deleting conversations or canvas preferences', () => {
        const canvasKeys = {
            qiaodoumayi_local_skill_workspaces: JSON.stringify(['D:/Shared']),
            qiaodoumayi_local_skill_roots: JSON.stringify({ canvas: 'D:/mapped' }),
            qiaodoumayi_local_skill_last_root: 'D:/last',
        };
        for (const [key, value] of Object.entries(canvasKeys)) storage.set(key, value);
        const history = JSON.stringify({ byRoot: { home: { rootPath: 'D:/Shared', messages: ['keep'] } } });
        storage.set('qiaodoumayi_studio_home_local_skill', history);
        storage.set('qiaodoumayi_studio_home_local_skill_workspaces', JSON.stringify(['d:\\shared\\', 'D:/mapped', 'D:/last', 'D:/home-only']));
        storage.set('qiaodoumayi_studio_home_local_skill_last_root', 'D:/SHARED');
        expect(loadKnownLocalSkillWorkspaces(undefined, 'studio-home')).toEqual(['D:/home-only']);
        expect(loadLastLocalSkillRoot('studio-home')).toBeUndefined();
        expect(storage.get('qiaodoumayi_studio_home_local_skill')).toBe(history);
        for (const [key, value] of Object.entries(canvasKeys)) expect(storage.get(key)).toBe(value);
        rememberLocalSkillWorkspace('D:/Shared', 'studio-home');
        expect(loadKnownLocalSkillWorkspaces(undefined, 'studio-home')).toEqual(['D:/Shared', 'D:/home-only']);
    });

    it('does not turn restored conversation paths or a stale last-used path into home registrations', () => {
        storage.set('qiaodoumayi_studio_home_local_skill_last_root', 'D:/stale');
        expect(loadKnownLocalSkillWorkspaces(['D:/conversation'], 'studio-home')).toEqual([]);
        expect(loadKnownLocalSkillWorkspaces(['D:/conversation'], 'canvas')).toEqual(['D:/conversation']);
    });

    it('keeps studio home workspaces out of the canvas list', () => {
        rememberLocalSkillWorkspace('D:/canvas-app', 'canvas');
        rememberLocalSkillWorkspace('D:/home-app', 'studio-home');
        expect(loadKnownLocalSkillWorkspaces()).toEqual(['D:/canvas-app']);
        expect(loadKnownLocalSkillWorkspaces(undefined, 'studio-home')).toEqual(['D:/home-app']);
        expect(loadLastLocalSkillRoot()).toBe('D:/canvas-app');
        expect(loadLastLocalSkillRoot('studio-home')).toBe('D:/home-app');
    });

    it('registers and removes the same directory independently in each surface', () => {
        rememberLocalSkillWorkspace('D:/same', 'canvas');
        expect(loadKnownLocalSkillWorkspaces(undefined, 'studio-home')).toEqual([]);
        rememberLocalSkillWorkspace('D:/same', 'studio-home');
        forgetLocalSkillWorkspace('D:/same', 'studio-home');
        expect(loadKnownLocalSkillWorkspaces(undefined, 'studio-home')).toEqual([]);
        expect(loadKnownLocalSkillWorkspaces(undefined, 'canvas')).toEqual(['D:/same']);
        expect(loadLastLocalSkillRoot('canvas')).toBe('D:/same');
        expect(loadLastLocalSkillRoot('studio-home')).toBeUndefined();
    });
});
