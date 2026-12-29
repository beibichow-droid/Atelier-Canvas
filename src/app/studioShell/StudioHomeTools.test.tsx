import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    readStudioHomeTool,
    saveStudioHomeTool,
    studioHomeBrowserUrl,
    studioHomeSessionLog,
    StudioHomeToolsPane,
    StudioHomeTrajectory,
    type StudioHomeTool,
} from './StudioHomeTools';
import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';

afterEach(() => vi.unstubAllGlobals());

function storage(values = new Map<string, string>()) {
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
    });
    return values;
}

function renderPane(tool: StudioHomeTool, rootPath = 'D:/workspace') {
    return renderToStaticMarkup(createElement(StudioHomeToolsPane, {
        tool, threadId: 'ls-current', rootPath, messages: [], isDark: true, initialUrl: '',
        onOpen: () => {}, onClose: () => {}, onPickWorkspace: () => {}, onPreview: () => {},
    }));
}

describe('homepage session tools', () => {
    it('normalizes credential-free http(s) addresses and bare hosts', () => {
        for (const [input, output] of [
            [' https://example.com/path?q=1#part ', 'https://example.com/path?q=1#part'],
            ['HTTP://localhost:5173', 'http://localhost:5173/'],
            ['example.com/path', 'https://example.com/path'],
            ['localhost:5173', 'https://localhost:5173/'],
            ['https://[::1]:5173', 'https://[::1]:5173/'],
        ]) expect(studioHomeBrowserUrl(input), input).toBe(output);
    });

    it('rejects credentials, unsupported protocols, malformed schemes and empty addresses', () => {
        for (const input of [
            '', '  ', 'https://', 'https://user:password@example.com', 'http://user@example.com',
            'https://%75ser:%70assword@example.com', 'javascript:alert(1)', 'data:text/html,hello',
            'file:///C:/secret.txt', 'about:blank', 'ftp://example.com', 'wss://example.com',
            'ftp:/example.com', 'wss:/example.com', 'mailto:/example.com', 'https:/example.com',
        ]) expect(studioHomeBrowserUrl(input), input).toBeNull();
    });

    it('keeps open-tool preferences isolated by mode and thread scope', () => {
        const values = storage();
        saveStudioHomeTool('local-skill:thread-a', 'terminal');
        saveStudioHomeTool('local-skill:thread-b', 'files');
        saveStudioHomeTool('chat:thread-a', 'browser');
        expect(readStudioHomeTool('local-skill:thread-a')).toBe('terminal');
        expect(readStudioHomeTool('local-skill:thread-b')).toBe('files');
        expect(readStudioHomeTool('chat:thread-a')).toBe('browser');
        expect(readStudioHomeTool('home')).toBeNull();
        saveStudioHomeTool('local-skill:thread-a', null);
        expect(readStudioHomeTool('local-skill:thread-a')).toBeNull();
        expect(readStudioHomeTool('local-skill:thread-b')).toBe('files');
        expect(values.size).toBe(2);
        values.set('qiaodoumayi_studio_home_tools:home', 'unknown-tool');
        expect(readStudioHomeTool('home')).toBeNull();
    });

    it('tolerates unavailable browser preference storage', () => {
        vi.stubGlobal('localStorage', {
            getItem: () => { throw new Error('blocked'); },
            setItem: () => { throw new Error('full'); },
            removeItem: () => { throw new Error('blocked'); },
        });
        expect(readStudioHomeTool('local-skill:thread-a')).toBeNull();
        expect(() => saveStudioHomeTool('local-skill:thread-a', 'files')).not.toThrow();
        expect(() => saveStudioHomeTool('local-skill:thread-a', null)).not.toThrow();
    });

    it('exports only the supplied thread transcript with model, tool and task records', () => {
        storage(new Map([
            ['api-settings', JSON.stringify({ apiKey: 'test-key-never-export', baseUrl: 'https://provider.invalid' })],
            ['other-thread', JSON.stringify({ content: 'other thread private text' })],
        ]));
        const messages: StudioHomeLocalSkillMessage[] = [
            { id: 'user-a', role: 'user', content: '创建页面', timestamp: 1000 },
            {
                id: 'assistant-a', role: 'assistant', content: '已创建', timestamp: 2000,
                modelCalls: [{ id: 'call-a', startedAt: 2000, endedAt: 2500, firstTokenAt: 2100, outputTokens: 50 }],
                plan: [{ text: '创建 index.html', status: 'done' }],
                toolSteps: [{
                    id: 'write-a', tool: 'write_file', summary: 'index.html', ok: true, status: 'done', preview: '写入完成',
                    taskSnapshot: { schema_version: 'agent_task_snapshot.v1', plan_ready: true, source: 'todowrite', tasks: [{ task_id: 'task-a', subject: '创建页面', status: 'completed' }] },
                }],
                taskResult: { status: 'completed', kind: 'artifact', summary: '完成', evidence: ['写入成功'], artifacts: ['index.html'], remaining: [] },
            },
        ];
        const text = studioHomeSessionLog('ls-current', 'D:/workspace', messages);
        const log = JSON.parse(text);
        expect(Object.keys(log).sort()).toEqual(['exportedAt', 'format', 'messages', 'rootPath', 'threadId', 'version']);
        expect(log).toMatchObject({ format: 'atelier-home-session', version: 1, threadId: 'ls-current', rootPath: 'D:/workspace' });
        expect(new Date(log.exportedAt).toISOString()).toBe(log.exportedAt);
        expect(log.messages).toEqual(messages);
        expect(text).not.toMatch(/test-key-never-export|provider\.invalid|other thread private text|api-settings/);
    });

    it('renders the start guide and workspace-required empty states without loading files', () => {
        const start = renderPane('start', '');
        expect(start).toContain('工作区文件');
        expect(start).toContain('命令终端');
        expect(start).toContain('浏览器');
        expect(start).toContain('Ctrl+P');
        expect(start).toContain('Ctrl+`');
        expect(start).toContain('Ctrl+T');
        for (const tool of ['files', 'terminal'] as const) {
            const html = renderPane(tool, '');
            expect(html).toContain('先为当前会话选择本地工作区。');
            expect(html).toContain('选择工作区');
            expect(html).not.toContain('<textarea');
        }
    });

    it('renders an empty terminal, browser and trajectory without creating a process or webpage', () => {
        const terminal = renderPane('terminal');
        expect(terminal).toContain('本会话还没有命令输出。');
        expect(terminal).toContain('aria-label="命令工作目录"');
        expect(terminal).toContain('aria-label="终端命令"');
        expect(terminal).toContain('type="submit" disabled=""');
        const browser = renderPane('browser', '');
        expect(browser).toContain('class="wsb-home"');
        expect(browser).toContain('placeholder="搜索一下或输入链接"');
        expect(browser).not.toContain('<iframe');
        expect(browser).not.toContain('选择工作区');
        expect(renderToStaticMarkup(createElement(StudioHomeTrajectory, { messages: [] }))).toContain('发送任务后，这里会显示本会话的执行记录。');
    });
});
