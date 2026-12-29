import { Children, createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPortal } from 'react-dom';
import { StudioSearch } from './StudioSearch';
import { openStudioHomeChat } from './studioHomeChat';
import { openStudioHomeLocalSkillRoot } from './studioHomeLocalSkill';
import { goStudioHome, openStudioProject, setStudioView } from './studioShellStore';
import { openStudioToolboxTool } from './studioToolboxSession';

const state = vi.hoisted(() => ({ first: true, tab: '全部', query: '' }));
vi.mock('react', async original => {
    const react = await original<typeof import('react')>();
    return { ...react, useState: (initial: unknown) => {
        const value = state.first ? (state.first = false, true) : initial === '全部' ? state.tab : initial === '' ? state.query : initial;
        return react.useState(value);
    } };
});
vi.mock('react-dom', async original => ({ ...await original<typeof import('react-dom')>(), createPortal: vi.fn(node => node) }));
vi.mock('./studioHomeChat', () => ({ beginNewStudioHomeChat: vi.fn(), openStudioHomeChat: vi.fn() }));
vi.mock('./studioHomeLocalSkill', () => ({ bindStudioHomeLocalSkillRoot: vi.fn(), openStudioHomeLocalSkillRoot: vi.fn(), useStudioHomeLocalSkillNavigation: () => ({ workspaces: ['D:/游戏'] }) }));
vi.mock('./studioHomeMode', () => ({ setStudioHomeProductMode: vi.fn() }));
vi.mock('./studioHomeThreads', () => ({ useStudioHomeThreads: () => [
    { id: 'chat-a', kind: 'chat', title: '绘图对话', updatedAt: 2 },
    { id: 'harness-a', kind: 'local-skill', title: '角色工作', rootPath: 'D:/游戏', updatedAt: 1 },
    { id: 'archived', kind: 'chat', title: '归档记录', archived: true },
] }));
vi.mock('./studioConversationListState', () => ({ selectHomeSidebarThreads: (threads: unknown[]) => threads, useConversationView: () => ({ workspaceNames: {} }), conversationWorkspaceTitle: () => '游戏' }));
vi.mock('./studioShellStore', () => ({ createStudioCanvas: vi.fn(), goStudioCanvas: vi.fn(), goStudioHome: vi.fn(), goStudioProjects: vi.fn(), openStudioProject: vi.fn(), setStudioView: vi.fn() }));
vi.mock('./studioToolboxSession', () => ({ openStudioToolboxHome: vi.fn(), openStudioToolboxTool: vi.fn() }));

beforeEach(() => { vi.clearAllMocks(); state.first = true; state.tab = '全部'; state.query = ''; vi.stubGlobal('document', { body: {} }); vi.stubGlobal('requestAnimationFrame', vi.fn()); });
afterEach(() => vi.unstubAllGlobals());

function find(node: unknown, predicate: (element: ReactElement<any>) => boolean): ReactElement<any> | undefined {
    if (!isValidElement<any>(node)) return undefined;
    if (predicate(node)) return node;
    for (const child of Children.toArray(node.props.children)) {
        const match = find(child, predicate);
        if (match) return match;
    }
}
function render() {
    const html = renderToStaticMarkup(createElement(StudioSearch, { projects: [{ id: 'canvas-a', name: '银松镇', updatedAt: 3, nodeCount: 4 }] }));
    return { html, dialog: vi.mocked(createPortal).mock.calls[0][0] as ReactElement<any> };
}

it('removes the Tab badge and keeps all six categories and recent records', () => {
    const { html } = render();
    expect(html).not.toContain('<kbd>Tab</kbd>');
    expect(html.match(/role="tab"/g)).toHaveLength(6);
    expect(html).toContain('绘图对话');
    expect(html).toContain('银松镇');
    expect(html).not.toContain('归档记录');
});

it.each([
    ['对话', '绘图对话', () => expect(openStudioHomeChat).toHaveBeenCalledWith('chat-a')],
    ['对话', '角色工作', () => expect(openStudioHomeLocalSkillRoot).toHaveBeenCalledWith('D:/游戏', 'harness-a')],
    ['画布', '银松镇', () => expect(openStudioProject).toHaveBeenCalledWith('canvas-a', '银松镇')],
    ['工作区', '游戏', () => expect(openStudioHomeLocalSkillRoot).toHaveBeenCalledWith('D:/游戏')],
    ['工具', '图片平铺', () => expect(openStudioToolboxTool).toHaveBeenCalledWith('tile', '图片平铺')],
    ['操作', '打开素材管理', () => expect(setStudioView).toHaveBeenCalledWith('materials')],
] as const)('routes the %s result through the existing action: %s', async (tab, query, verify) => {
    state.tab = tab; state.query = query;
    const { dialog } = render();
    find(dialog, element => element.props.role === 'option')!.props.onClick();
    expect(requestAnimationFrame).toHaveBeenCalledOnce();
    expect(openStudioProject).not.toHaveBeenCalled();
    expect(openStudioToolboxTool).not.toHaveBeenCalled();
    vi.mocked(requestAnimationFrame).mock.calls[0][0](0);
    await new Promise(resolve => setTimeout(resolve, 0));
    verify();
    if (tab === '对话' || tab === '工作区') expect(goStudioHome).toHaveBeenCalledWith(false);
});

it('allows normal Tab focus, limits result navigation to the input, and ignores IME confirmation', () => {
    const { dialog } = render();
    const field = find(dialog, element => element.props.role === 'combobox')!;
    const input = {};
    (field as any).ref.current = input;
    const event = { key: 'Tab', target: input, nativeEvent: { isComposing: false }, preventDefault: vi.fn() };
    dialog.props.onKeyDown(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
    dialog.props.onKeyDown({ ...event, key: 'ArrowDown', target: {} });
    expect(event.preventDefault).not.toHaveBeenCalled();
    dialog.props.onKeyDown({ ...event, key: 'Enter', nativeEvent: { isComposing: true } });
    expect(event.preventDefault).not.toHaveBeenCalled();
    dialog.props.onKeyDown({ ...event, key: 'ArrowDown' });
    expect(event.preventDefault).toHaveBeenCalledOnce();
});

it('shows an empty state for an unmatched category query', () => {
    state.tab = '工具'; state.query = '没有此工具';
    const { html } = render();
    expect(html).toContain('没有找到匹配结果');
    expect(html).not.toContain('role="option"');
});

it('moves keyboard focus between category tabs with arrow keys', () => {
    const { dialog } = render();
    const tabs = find(dialog, element => element.props.role === 'tablist')!;
    const buttons = Array.from({ length: 6 }, () => ({ focus: vi.fn() }));
    const event = { key: 'ArrowRight', preventDefault: vi.fn(), currentTarget: { querySelectorAll: () => buttons } };
    tabs.props.onKeyDown(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(buttons[1].focus).toHaveBeenCalledOnce();
    tabs.props.onKeyDown({ ...event, key: 'End' });
    expect(buttons[5].focus).toHaveBeenCalledOnce();
});
