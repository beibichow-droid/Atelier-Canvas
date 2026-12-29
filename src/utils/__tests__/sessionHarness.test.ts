import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../localSkillWorkspace', () => ({
    listLocalSkillDir: vi.fn(async () => []),
    globLocalSkillFiles: vi.fn(async () => ['a.txt']),
    grepLocalSkillFiles: vi.fn(async () => []),
    readLocalSkillText: vi.fn(async () => ({ relPath: 'a.txt', truncated: false, content: 'hello' })),
}));

import {
    composeSessionTools,
    listSessionPresetChoices,
    resolveSessionPreset,
    setSessionPluginEnabled,
    presetPlugins,
    sessionHarnessPrompt,
    deleteCustomPreset,
    saveCustomPreset,
    sessionHarnessToolDefs,
    loadStudioSessionPreset,
    saveStudioSessionPreset,
    DESIGN_ASSISTANT_PRESET,
    type SessionToolDef,
    sessionPluginAvailable,
} from '../sessionHarness';

const tool = (name: string): SessionToolDef => ({ type: 'function', function: { name, description: name, parameters: {} } });
const codingTools = [
    'list_dir', 'glob', 'read_file', 'grep', 'write_file', 'edit_file', 'move_file', 'copy_file', 'delete_file', 'mkdir',
    'view_image', 'transform_image', 'task_result', 'read_execution', 'list_skills', 'load_skill',
    'start_process', 'read_process', 'stop_process', 'update_plan', 'run_command',
].map(tool);

beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, value); },
    });
    vi.stubGlobal('window', { dispatchEvent: () => true });
});

describe('session harness presets', () => {
    it('defaults new conversations to design while preserving saved preferences and legacy preset resolution', () => {
        expect(loadStudioSessionPreset()).toBe(DESIGN_ASSISTANT_PRESET);
        expect(resolveSessionPreset(undefined).id).toBe('standard');
        saveStudioSessionPreset('ptc');
        expect(loadStudioSessionPreset()).toBe('ptc');
        saveCustomPreset({ id: 'my-designer', title: '我的设计', description: '', plugins: ['tool-fs'] });
        saveStudioSessionPreset('custom:my-designer');
        expect(loadStudioSessionPreset()).toBe('custom:my-designer');
        const names = composeSessionTools(codingTools, DESIGN_ASSISTANT_PRESET, sessionHarnessToolDefs(), 'design-thread').map(tool => tool.function.name);
        expect(names).toEqual(expect.arrayContaining(['view_image', 'read_file', 'write_file', 'list_skills', 'load_skill', 'task_result']));
        expect(names).not.toContain('generate_image');
        setSessionPluginEnabled(DESIGN_ASSISTANT_PRESET, 'tool-fs', false, 'design-thread');
        expect(composeSessionTools(codingTools, DESIGN_ASSISTANT_PRESET, [], 'design-thread').map(tool => tool.function.name)).not.toContain('write_file');
        expect(sessionHarnessPrompt(DESIGN_ASSISTANT_PRESET)).toContain('不能以方案或提示词冒充作品');
    });
    it('keeps the standard coding tools and leaves batch code on PTC', () => {
        const standard = composeSessionTools(codingTools, 'standard', sessionHarnessToolDefs()).map((item) => item.function.name);
        expect(standard).toEqual([...codingTools.map(item => item.function.name), 'fact_register', ...(sessionPluginAvailable('tool-win-bash') ? ['win_bash'] : []), 'todo_write', 'ask_user_question', 'get_goal', 'create_goal', 'update_goal']);
        expect(standard).not.toContain('run_code');
        const ptc = composeSessionTools(codingTools, 'ptc', sessionHarnessToolDefs()).map((item) => item.function.name);
        expect(ptc).toContain('run_command');
        expect(ptc).toContain('grep');
        expect(ptc).toContain('run_code');
    });

    it('reduces minimal mode to read, edit and the local command', () => {
        const names = composeSessionTools(codingTools, 'minimal', sessionHarnessToolDefs()).map((item) => item.function.name);
        expect(names.sort()).toEqual(['edit_file', 'read_file', 'run_command', 'write_file']);
    });

    it('lets cordis save a custom preset without replacing a built-in one', () => {
        expect(() => saveCustomPreset({ id: 'standard', title: '替换', description: '', plugins: ['tool-fs'] })).toThrow(/不能覆盖/);
        const saved = saveCustomPreset({
            id: 'docs-only',
            title: '只读资料',
            description: '只搜索和阅读',
            plugins: ['tool-fs', 'tool-fs-search', 'agent-instructions'],
        });
        expect(saved.plugins).toContain('persona');
        expect(saved.plugins).not.toContain('tool-preset-author');
        expect(listSessionPresetChoices().some((item) => item.id === 'custom:docs-only')).toBe(true);
        const names = composeSessionTools(codingTools, 'custom:docs-only', sessionHarnessToolDefs()).map((item) => item.function.name);
        expect(names).toEqual(expect.arrayContaining(['read_file', 'grep', 'task_result']));
        expect(names).not.toContain('run_command');
        expect(names).not.toContain('write_preset');
        expect(resolveSessionPreset('custom:missing').id).toBe('standard');
    });

    it('disables only a selected preset plugin and restores it without changing other modes', () => {
        setSessionPluginEnabled('ptc', 'tool-todo', false);
        expect(composeSessionTools(codingTools, 'ptc', sessionHarnessToolDefs()).map(item => item.function.name)).not.toContain('todo_write');
        expect(presetPlugins('standard')).toContain('tool-todo');
        setSessionPluginEnabled('ptc', 'tool-todo', true);
        expect(presetPlugins('ptc')).toContain('tool-todo');
        expect(() => setSessionPluginEnabled('ptc', 'persona', false)).toThrow();
    });
    it('retains custom instructions and removes a deleted custom preset', () => {
        saveCustomPreset({ id: 'local-docs', title: '资料', description: '', instructions: '先核对来源', plugins: ['tool-fs'] });
        expect(sessionHarnessPrompt('custom:local-docs')).toContain('先核对来源');
        deleteCustomPreset('custom:local-docs');
        expect(resolveSessionPreset('custom:local-docs').id).toBe('standard');
    });
});

it('scopes plugin toggles to one conversation across workspaces and surfaces and persists the real tools', () => {
    const a = 'studio-home:root-a:session-a', b = 'studio-home:root-b:session-b', canvas = 'canvas:root-a:session-a';
    setSessionPluginEnabled('standard', 'tool-fs', false, a);
    const names = (scope: string) => composeSessionTools(codingTools, 'standard', sessionHarnessToolDefs(), scope).map(tool => tool.function.name);
    expect(names(a)).not.toContain('write_file');
    expect(names(b)).toContain('write_file');
    expect(names(canvas)).toContain('write_file');
    expect(presetPlugins('standard', a)).not.toContain('tool-fs');
    expect(presetPlugins('standard', b)).toContain('tool-fs');
    setSessionPluginEnabled('standard', 'tool-fs', true, a);
    expect(names(a)).toContain('write_file');
});
