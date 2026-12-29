import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { StudioHomePage } from './StudioHomePage';
import { StudioHomeModeToggle } from './StudioHomeModeToggle';

const view = vi.hoisted(() => ({ landing: false, mode: 'local-skill' as 'chat' | 'local-skill' }));
vi.mock('./studioShellStore', async (original) => ({
    ...await original<typeof import('./studioShellStore')>(),
    useStudioShell: () => ({ homeLanding: view.landing }),
    useStudioShellValue: (key: string) => ({ homeLanding: view.landing } as Record<string, unknown>)[key],
}));
vi.mock('./studioHomeMode', async (original) => ({
    ...await original<typeof import('./studioHomeMode')>(),
    useStudioHomeProductMode: () => view.mode,
}));
vi.mock('./studioHomeChat', async (original) => ({
    ...await original<typeof import('./studioHomeChat')>(),
    useStudioHomeChat: () => ({ threadId: 'chat-new', messages: [], sending: false }),
}));
vi.mock('./studioHomeLocalSkill', async (original) => ({
    ...await original<typeof import('./studioHomeLocalSkill')>(),
    useStudioHomeLocalSkill: () => ({ threadId: 'ls-new', rootPath: 'C:/workspace', messages: [], sending: false }),
}));
vi.mock('./useStudioProjectCovers', () => ({ useStudioProjectCovers: () => ({}) }));
vi.mock('./HomeDotBackground', () => ({ HomeDotBackground: () => null }));
vi.mock('./StudioCenterNav', () => ({ StudioCenterNav: () => null }));
vi.mock('./StudioHomeProcesses', () => ({ StudioHomeProcesses: () => null, StudioHomeProcessPreview: () => null }));
vi.mock('./StudioHomeChatThread', () => ({
    StudioHomeChatThread: ({ hideImageDetail }: { hideImageDetail?: boolean }) => createElement('div', { 'data-thread': true, 'data-hide-image-detail': hideImageDetail ? 'true' : 'false' }),
}));
vi.mock('./StudioHomeComposer', () => ({
    StudioHomeComposer: ({ placement, productMode }: { placement: string; productMode: 'chat' | 'local-skill' }) =>
        createElement('div', { 'data-placement': placement }, createElement(StudioHomeModeToggle, { mode: productMode, locked: placement === 'thread' })),
}));
vi.mock('../../components/Canvas/CanvasAgentRuntimeApproval', () => ({
    CanvasAgentRuntimeApproval: ({ placement }: { placement?: string }) =>
        createElement('div', { 'data-harness-approval': placement || 'overlay' }),
}));

describe('home and conversation navigation', () => {
    it.each(['local-skill', 'chat'] as const)('opens an empty %s conversation without returning to the homepage', (mode) => {
        view.landing = false;
        view.mode = mode;
        const html = renderToStaticMarkup(createElement(StudioHomePage, { projects: [] }));
        expect(html).toContain('data-thread="true"');
        expect(html).toContain('data-placement="thread"');
        if (mode === 'local-skill') {
            expect(html).not.toContain('Harness');
            expect(html).not.toContain('aria-label="当前会话类型"');
        } else {
            expect(html).toContain('对话');
            expect(html).toContain('aria-label="当前会话类型"');
        }
        expect(html).not.toContain('aria-label="会话类型"');
        expect(html).toContain(mode === 'local-skill' ? 'data-hide-image-detail="true"' : 'data-hide-image-detail="false"');
        if (mode === 'local-skill') {
            expect(html).toContain('aria-label="展开侧边工具"');
            expect(html).toContain('aria-label="会话更多操作"');
            expect(html).toContain('aria-label="会话视图"');
            expect(html).toContain('data-harness-approval="inline"');
        } else {
            expect(html).not.toContain('studio-home-tools-header');
            expect(html).not.toContain('data-harness-approval');
        }
        expect(html).toContain('aria-label="工作区"');
        expect(html).toContain('浏览器');
        if (mode === 'chat') expect(html).toContain('studio-pill');
        expect(html).not.toContain('studio-recent');
    });

    it('keeps both mode choices and project cards on the homepage', () => {
        view.landing = true;
        view.mode = 'local-skill';
        const html = renderToStaticMarkup(createElement(StudioHomePage, { projects: [] }));
        expect(html).toContain('data-placement="home"');
        expect(html).not.toContain('aria-label="工作区"');
        expect(html.match(/role="tab"/g)).toHaveLength(2);
        expect(html).toContain('studio-recent');
        expect(html).not.toContain('data-thread');
    });
});
