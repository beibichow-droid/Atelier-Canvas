import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { StudioRoot } from './StudioRoot';
import type { StudioView } from './studioShellStore';

const shell = vi.hoisted(() => ({ view: 'home' as StudioView, sidebarCollapsed: false }));
vi.mock('./studioShellStore', async (original) => ({
    ...await original<typeof import('./studioShellStore')>(),
    useStudioShell: () => shell,
    useStudioShellValue: (key: string) => (shell as Record<string, unknown>)[key],
}));
vi.mock('./StudioHomePage', () => ({ StudioHomePage: () => null }));
vi.mock('./StudioHarnessPluginsPage', () => ({ StudioHarnessPluginsPage: () => createElement('div', { 'data-plugin-page': true }) }));
vi.mock('./StudioProjectsPage', () => ({ StudioProjectsPage: () => null }));
vi.mock('./StudioSidebar', () => ({ StudioSidebar: () => null }));
vi.mock('./StudioHomeWorkspaceSwitch', () => ({ StudioHomeWorkspaceSwitch: () => null }));
vi.mock('../../App', () => ({ default: () => null }));
vi.mock('../../components/Header/DesktopTitlebar', () => ({ DesktopTitlebar: () => null }));
vi.mock('../../components/Header/TitlebarHelpMenu', () => ({ TitlebarHelpMenu: () => null }));
vi.mock('../../components/Canvas/CanvasAgentRuntimeApproval', () => ({ CanvasAgentRuntimeApproval: () => null }));
vi.mock('../../components/UI/Toast', () => ({ ToastContainer: () => null }));

describe('StudioRoot portal hosts', () => {
    it.each<StudioView>(['home', 'projects', 'canvas', 'generation', 'toolbox', 'materials', 'plugins', 'photocraft'])(
        'has workspace portal hosts before effects run in %s', (view) => {
            shell.view = view;
            const html = renderToStaticMarkup(createElement(StudioRoot));
            const host = html.match(/<div\b[^>]*\bid="studio-toolbox-host"[^>]*>/g);
            expect(host).toHaveLength(1);
            expect(host![0].includes('hidden=""')).toBe(view !== 'toolbox');
            const materials = html.match(/<div\b[^>]*\bid="studio-materials-host"[^>]*>/g);
            expect(materials).toHaveLength(1);
            expect(materials![0].includes('hidden=""')).toBe(view !== 'materials');
            const editor = html.match(/<div\b[^>]*\bid="studio-photocraft-host"[^>]*>/g);
            expect(editor).toHaveLength(1);
            expect(editor![0].includes('hidden=""')).toBe(view !== 'photocraft');
        },
    );
});

it('keeps home harness approvals out of the studio chrome', () => {
    const root = readFileSync(new URL('./StudioRoot.tsx', import.meta.url), 'utf8');
    const home = readFileSync(new URL('./StudioHomePage.tsx', import.meta.url), 'utf8');
    expect(root).toContain("view !== 'home' && view !== 'workspace' ? <CanvasAgentRuntimeApproval");
    expect(home).toContain('placement="inline"');
});

it('places plugins inside the tools switch while keeping the toolbox portal mounted', () => {
    shell.view = 'plugins';
    const html = renderToStaticMarkup(createElement(StudioRoot));
    expect(html).toContain('data-plugin-page');
    expect(html).toContain('aria-label="工具、插件、连接器与灵感"');
    expect(html).toContain('id="studio-connectors-tab"');
    expect(html).toContain('id="studio-plugins-tab" aria-selected="true"');
    expect(html).toContain('id="studio-tools-tab" aria-selected="false"');
    expect(html).toContain('id="studio-plugins-panel" role="tabpanel"');
    shell.view = 'canvas';
    expect(renderToStaticMarkup(createElement(StudioRoot))).not.toContain('data-plugin-page');
});
