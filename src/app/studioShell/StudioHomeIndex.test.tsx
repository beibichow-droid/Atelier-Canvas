import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { StudioHomeIndex } from './StudioHomeIndex';
import type { StudioHomeThread } from './studioHomeThreads';

const data = vi.hoisted(() => ({
    threads: [] as StudioHomeThread[],
    workspaces: [] as string[],
}));

vi.mock('./studioHomeThreads', async (original) => ({
    ...await original<typeof import('./studioHomeThreads')>(),
    useStudioHomeThreads: () => data.threads,
}));

vi.mock('./studioHomeLocalSkill', async (original) => ({
    ...await original<typeof import('./studioHomeLocalSkill')>(),
    useStudioHomeLocalSkillNavigation: () => ({ workspaces: data.workspaces }),
}));

describe('StudioHomeIndex', () => {
    it('renders empty state, all six workbench links, and shortcut keycaps without threads', () => {
        data.threads = [];
        data.workspaces = [];
        const html = renderToStaticMarkup(createElement(StudioHomeIndex));
        expect(html).toContain('最近对话');
        expect(html).toContain('暂无最近对话');
        expect(html).toContain('工作台');
        for (const label of ['言绘', '工具', 'Bot', '图片编辑', '创作台', '素材管理']) {
            expect(html).toContain(label);
        }
        expect(html).toContain('Ctrl K');
        expect(html).toContain('Ctrl P');
        expect(html).toContain('@');
    });

    it('renders at most three non-archived recent threads with padded indices', () => {
        const now = Date.now();
        data.workspaces = ['D:/ws'];
        data.threads = [
            { id: 't-archived', kind: 'local-skill', title: '已归档会话', rootPath: 'D:/ws', updatedAt: now - 1000, archived: true },
            { id: 't-canvas-leak', kind: 'chat', title: '未登记的画布会话', updatedAt: now - 2000 },
            { id: 't-1', kind: 'local-skill', title: '优化主页磨砂托盘', rootPath: 'D:/ws', updatedAt: now - 5 * 60000 },
            { id: 't-2', kind: 'local-skill', title: '润色主视觉提示词', rootPath: 'D:/ws', updatedAt: now - 2 * 3600000 },
            { id: 't-3', kind: 'local-skill', title: '角色设定整理', rootPath: 'D:/ws', updatedAt: now - 3 * 86400000 },
            { id: 't-4', kind: 'local-skill', title: '第四条不显示', rootPath: 'D:/ws', updatedAt: now - 4 * 86400000 },
        ];
        const html = renderToStaticMarkup(createElement(StudioHomeIndex));
        expect(html).not.toContain('已归档会话');
        expect(html).not.toContain('未登记的画布会话');
        expect(html).not.toContain('第四条不显示');
        expect(html).toContain('01');
        expect(html).toContain('02');
        expect(html).toContain('03');
        expect(html).toContain('优化主页磨砂托盘');
        expect(html).toContain('润色主视觉提示词');
        expect(html).toContain('角色设定整理');
        expect(html).toContain('5m');
        expect(html).toContain('2h');
        expect(html).toContain('3d');
    });
});
