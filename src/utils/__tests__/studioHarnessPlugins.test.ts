import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addSessionPlugin, addedSessionPlugins, composeSessionTools, presetPlugins, removeAddedSessionPlugin, sessionHarnessToolDefs, setSessionPluginEnabled } from '../sessionHarness';
import { DEFAULT_HARNESS_PLUGIN_CONFIG, normalizeHarnessPluginConfig, readHarnessPluginConfig, saveHarnessPluginConfig } from '../studioHarnessPlugins';

beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value) });
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

describe('homepage plugin management', () => {
    it('adds real tools only to the selected session without editing the base preset', () => {
        addSessionPlugin('minimal', 'tool-todo', 'studio-home:A');
        expect(addedSessionPlugins('minimal', 'studio-home:A')).toEqual(['tool-todo']);
        expect(composeSessionTools([], 'minimal', sessionHarnessToolDefs(), 'studio-home:A').map(tool => tool.function.name)).toContain('todo_write');
        expect(presetPlugins('minimal', 'studio-home:B')).not.toContain('tool-todo');
        expect(presetPlugins('minimal', 'canvas:A')).not.toContain('tool-todo');
        expect(presetPlugins('minimal')).not.toContain('tool-todo');
        setSessionPluginEnabled('minimal', 'tool-todo', false, 'studio-home:A');
        expect(composeSessionTools([], 'minimal', sessionHarnessToolDefs(), 'studio-home:A')).toEqual([]);
        removeAddedSessionPlugin('minimal', 'tool-todo', 'studio-home:A');
        expect(addedSessionPlugins('minimal', 'studio-home:A')).toEqual([]);
        addSessionPlugin('minimal', 'tool-todo', 'studio-home:A');
        expect(presetPlugins('minimal', 'studio-home:A')).toContain('tool-todo');
    });
    it('rejects unknown plugins and removal of preset-owned plugins', () => {
        expect(() => addSessionPlugin('standard', 'unknown' as never, 'A')).toThrow();
        expect(() => removeAddedSessionPlugin('standard', 'persona', 'A')).toThrow();
        expect(() => addSessionPlugin('minimal', 'tool-todo', '')).toThrow();
    });
    it('exposes independent web tools only after adding the web plugin', () => {
        expect(composeSessionTools([], 'standard', sessionHarnessToolDefs(), 'A').map(tool => tool.function.name)).not.toContain('web_fetch');
        addSessionPlugin('standard', 'tool-web', 'A');
        const names = composeSessionTools([], 'standard', sessionHarnessToolDefs(), 'A').map(tool => tool.function.name);
        expect(names).toEqual(expect.arrayContaining(['web_fetch', 'web_search']));
        expect(composeSessionTools([], 'standard', sessionHarnessToolDefs(), 'B').map(tool => tool.function.name)).not.toContain('web_fetch');
    });
    it('persists limits per session and normalizes invalid imported values', () => {
        expect(readHarnessPluginConfig('A')).toEqual(DEFAULT_HARNESS_PLUGIN_CONFIG);
        saveHarnessPluginConfig('A', { commandTimeoutMs: 5000, commandOutputChars: 2000, maxRounds: 4, readConcurrency: 1 });
        expect(readHarnessPluginConfig('A')).toMatchObject({ commandTimeoutMs: 5000, commandOutputChars: 2000, maxRounds: 4, readConcurrency: 1 });
        expect(readHarnessPluginConfig('B')).toEqual(DEFAULT_HARNESS_PLUGIN_CONFIG);
        expect(normalizeHarnessPluginConfig({ commandTimeoutMs: -5, commandOutputChars: 900000, maxRounds: NaN, readConcurrency: 20 })).toMatchObject({ commandTimeoutMs: 1000, commandOutputChars: 200000, maxRounds: 1000, readConcurrency: 8 });
        expect(normalizeHarnessPluginConfig({ maxRounds: 24 }).maxRounds).toBe(1000);
        expect(normalizeHarnessPluginConfig({ maxRounds: 4 }).maxRounds).toBe(4);
    });
});
