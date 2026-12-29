import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
vi.mock('./studioHomeLocalSkill', () => ({ useStudioHomeLocalSkill: () => ({ rootPath: 'D:/home', threadId: 'home-thread', preset: 'standard', sending: false }), setStudioHomeLocalSkillPreset: vi.fn() }));
import { StudioHarnessPluginsPage } from './StudioHarnessPluginsPage';
import { addSessionPlugin, setSessionPluginEnabled } from '../../utils/sessionHarness';
import { saveHarnessWebConfig } from '../../utils/studioHarnessWeb';
import { conversationScopeKey } from '../../utils/conversationBinding';

it('exposes opt-in adapted capabilities and existing session controls', () => {
    const html = renderToStaticMarkup(createElement(StudioHarnessPluginsPage));
    expect(html).toContain('添加插件');
    expect(html).toContain('设计助手');
    expect(html).toContain('在当前对话中使用');
    expect(html).toContain('适用任务与使用示例');
    expect(html).toContain('扩展插件的安装与执行需要桌面应用');
    expect(html).toContain('启用 tool-fs');
    expect(html).toContain('Agent 循环');
    expect(html).toContain('配置 Brave Search 后可独立搜索');
    expect(html).toMatch(/role="switch" aria-label="启用智能体团队" aria-checked="false" class/);
    expect(html).not.toContain('未接入');
});

it('distinguishes a missing search key from disabled web tools and configured search', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    try {
        const scope = conversationScopeKey('studio-home', 'D:/home', 'home-thread');
        addSessionPlugin('standard', 'tool-web', scope);
        expect(renderToStaticMarkup(createElement(StudioHarnessPluginsPage))).toContain('待配置搜索 · 网页读取可用');
        saveHarnessWebConfig(scope, { braveApiKey: 'test-only-key' });
        expect(renderToStaticMarkup(createElement(StudioHarnessPluginsPage))).toContain('搜索与网页读取已启用');
        setSessionPluginEnabled('standard', 'tool-web', false, scope);
        expect(renderToStaticMarkup(createElement(StudioHarnessPluginsPage))).not.toContain('搜索与网页读取已启用');
    } finally { vi.unstubAllGlobals(); }
});
