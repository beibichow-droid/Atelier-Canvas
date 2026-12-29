import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it('persists the preference, restores it on load, and preserves raw project names', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) });
    const store = await import('../projectPrivacy');
    const project = { name: '保密项目', id: 'original-id' };
    expect(store.getProjectPrivacy()).toBe(false);
    store.setProjectPrivacy(true);
    expect(store.privateProjectName(project.name, store.getProjectPrivacy())).toBe('已隐藏项目');
    expect(project).toEqual({ name: '保密项目', id: 'original-id' });
    vi.resetModules();
    const reloaded = await import('../projectPrivacy');
    expect(reloaded.getProjectPrivacy()).toBe(true);
    reloaded.setProjectPrivacy(false);
    expect(reloaded.privateProjectName(project.name, reloaded.getProjectPrivacy())).toBe('保密项目');
    expect(values.get('studio-project-privacy')).toBe('0');
});

it('keeps masking active in memory if persistence is unavailable', async () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw Error('blocked'); }, setItem: () => { throw Error('full'); } });
    const store = await import('../projectPrivacy');
    store.setProjectPrivacy(true);
    expect(store.getProjectPrivacy()).toBe(true);
    expect(store.privateProjectName(undefined, true)).toBe('已隐藏项目');
});
