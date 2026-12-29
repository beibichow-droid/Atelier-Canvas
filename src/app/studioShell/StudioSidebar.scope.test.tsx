import { expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { StudioView } from './studioShellStore';

const unifiedList = vi.hoisted(() => vi.fn());
vi.mock('./StudioConversationList', () => ({ StudioConversationList: (props: unknown) => { unifiedList(props); return <div data-test="unified-project-list" />; } }));
vi.mock('./StudioSidebarThemeControl', () => ({ StudioSidebarThemeControl: () => null }));
vi.mock('./studioSidebarResize', () => ({ startStudioSidebarResize: vi.fn() }));
vi.mock('./studioSidebarTheme', () => ({ useStudioSidebarTheme: () => ({ mode: 'dark' }), resolveStudioSidebarSurface: () => '#111', studioSidebarTone: () => 'dark', studioSidebarCssVars: () => ({}) }));
vi.mock('./studioToolboxSession', () => ({ openStudioToolboxHome: vi.fn() }));
vi.mock('./studioShellStore', () => ({ STUDIO_SIDEBAR_W_DEFAULT: 256, useStudioShell: () => ({ homeLanding: false }), useStudioShellValue: () => false, goStudioCanvas: vi.fn(), goStudioHome: vi.fn(), goStudioProjects: vi.fn(), setStudioSidebarWidth: vi.fn(), setStudioView: vi.fn() }));
import { StudioSidebar } from './StudioSidebar';

it.each(['home', 'plugins', 'canvas', 'projects', 'generation', 'toolbox', 'materials', 'bots'] as StudioView[])('keeps one project list with canvas data visible in %s', view => {
    const projects = [{ id: 'canvas', name: '画布', updatedAt: 1, nodeCount: 0 }];
    const onProjectsChanged = vi.fn();
    const html = renderToStaticMarkup(createElement(StudioSidebar, { view, projects, sidebarOpen: true, onToggleSidebar: vi.fn(), onProjectsChanged, onOpenSettings: vi.fn(), onOpenLogs: vi.fn() }));
    expect(html.match(/data-test="unified-project-list"/g)).toHaveLength(1);
    expect(unifiedList).toHaveBeenLastCalledWith(expect.objectContaining({ canvases: projects, onChanged: onProjectsChanged }));
    expect(html).not.toContain('data-nav="plugins"');
    expect(html.indexOf('data-nav="materials"')).toBeGreaterThan(html.indexOf('data-nav="bots"'));
    expect(html.indexOf('data-nav="photocraft"')).toBeGreaterThan(html.indexOf('data-nav="bots"'));
    expect(html.indexOf('data-nav="photocraft"')).toBeLessThan(html.indexOf('data-nav="materials"'));
    if (view === 'bots') expect(html.match(/<button[^>]*data-nav="bots"[^>]*>/)?.[0]).toContain('aria-current="page"');
    if (view === 'plugins') expect(html.match(/<button[^>]*data-nav="toolbox"[^>]*>/)?.[0]).toContain('aria-current="page"');
});
