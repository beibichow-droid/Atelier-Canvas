import { beforeEach, expect, it, vi } from 'vitest';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ProjectMeta } from '../../utils/projectStore';

const fixture = vi.hoisted(() => ({ root: 'D:/home', roots: ['D:/home', 'D:/home-two'] }));
// Expose the already open menu and its callbacks without a DOM library or browser event simulation.
vi.mock('react', async importOriginal => ({ ...await importOriginal<typeof import('react')>(),
    useState: () => [true, vi.fn()], useRef: () => ({ current: null }), useEffect: () => {},
}));
vi.mock('../workspaceBrowser/WorkspaceSwitcher', () => ({ WorkspaceSwitcher: ({ canvasTitle }: { canvasTitle: string }) => <span>{canvasTitle}</span> }));
vi.mock('./studioContentTheme', () => ({ useStudioContentTheme: () => ({ isDark: true }) }));
vi.mock('../../i18n/uiLanguage', async original => ({ ...await original<typeof import('../../i18n/uiLanguage')>(), useUiLanguage: () => {} }));
vi.mock('../../utils/projectPrivacy', () => ({ useProjectPrivacy: () => false, privateProjectName: (name: string) => name }));
vi.mock('./studioShellStore', () => ({ formatStudioProjectTime: () => '1 分钟前', openStudioBrowserFrom: vi.fn(), openStudioProject: vi.fn() }));
vi.mock('./studioHomeLocalSkill', () => ({ useStudioHomeLocalSkill: () => ({ rootPath: fixture.root }), listStudioHomeLocalSkillWorkspaces: () => fixture.roots,
    openStudioHomeLocalSkillRoot: vi.fn(), bindStudioHomeLocalSkillRoot: vi.fn(), studioHomeWorkspaceRoot: (path: string) => path,
}));
vi.mock('./studioConversationListState', () => ({ useConversationView: () => ({ workspaceNames: { 'd:/home': '首页工作区', 'd:/home-two': '首页第二个' } }),
    conversationWorkspaceTitle: (path: string, names: Record<string, string>) => names[path.toLowerCase()] || path,
}));
import { StudioHomeWorkspaceSwitch } from './StudioHomeWorkspaceSwitch';
import { openStudioBrowserFrom, openStudioProject } from './studioShellStore';
import { bindStudioHomeLocalSkillRoot, openStudioHomeLocalSkillRoot } from './studioHomeLocalSkill';

type ElementProps = { children?: ReactNode; onClick?: () => void; onBrowserClick?: () => void; canvasTitle?: string; role?: string };
function elements(node: ReactNode): Array<ReactElement<ElementProps>> {
    if (Array.isArray(node)) return node.flatMap(elements);
    if (!isValidElement<ElementProps>(node)) return [];
    return [node, ...elements(node.props.children)];
}
const projects = [{ id: 'canvas-only', name: '画布私有项目', updatedAt: 1 }] as ProjectMeta[];
beforeEach(() => { vi.clearAllMocks(); fixture.root = 'D:/home'; fixture.roots = ['D:/home', 'D:/home-two']; });

it('offers creation without replacing the existing workspace picker', () => {
    const onCreateWorkspace = vi.fn();
    const tree = StudioHomeWorkspaceSwitch({ projects, localSkill: true, onCreateWorkspace });
    const create = elements(tree).find(node => node.props.role === 'menuitem' && renderToStaticMarkup(node).includes('新建工作区'))!;
    create.props.onClick!();
    expect(onCreateWorkspace).toHaveBeenCalledOnce();
    expect(renderToStaticMarkup(tree)).toContain('添加工作区');
    expect(openStudioHomeLocalSkillRoot).not.toHaveBeenCalled();
});

it('uses only homepage workspaces and homepage switch/add/browser callbacks in Local Skill', () => {
    const onHomeBrowser = vi.fn();
    const tree = StudioHomeWorkspaceSwitch({ projects, localSkill: true, onHomeBrowser });
    const html = renderToStaticMarkup(tree);
    expect(html).toContain('首页工作区');
    expect(html).toContain('首页第二个');
    expect(html).toContain('添加工作区');
    expect(html).not.toContain('画布私有项目');
    const nodes = elements(tree);
    const menus = nodes.filter(node => node.props.role === 'menuitem');
    expect(menus).toHaveLength(3);
    menus[1].props.onClick!();
    expect(openStudioHomeLocalSkillRoot).toHaveBeenCalledExactlyOnceWith('D:/home-two');
    menus[2].props.onClick!();
    expect(bindStudioHomeLocalSkillRoot).toHaveBeenCalledExactlyOnceWith();
    nodes.find(node => node.props.onBrowserClick)!.props.onBrowserClick!();
    expect(onHomeBrowser).toHaveBeenCalledOnce();
    expect(openStudioProject).not.toHaveBeenCalled();
    expect(openStudioBrowserFrom).not.toHaveBeenCalled();
});

it('does not offer canvas projects as a fallback when the homepage workspace list is empty', () => {
    fixture.root = ''; fixture.roots = [];
    const tree = StudioHomeWorkspaceSwitch({ projects, localSkill: true });
    const html = renderToStaticMarkup(tree);
    expect(html).toContain('选择工作区');
    expect(html).toContain('添加工作区');
    expect(html).not.toContain('画布私有项目');
    elements(tree).find(node => node.props.onBrowserClick)!.props.onBrowserClick!();
    expect(openStudioBrowserFrom).not.toHaveBeenCalled();
});

it('preserves canvas selection and the originating canvas browser route in the ordinary branch', () => {
    const onHomeBrowser = vi.fn();
    const tree = StudioHomeWorkspaceSwitch({ projects, origin: 'generation', onHomeBrowser });
    const html = renderToStaticMarkup(tree);
    expect(html).toContain('选择画布');
    expect(html).toContain('画布私有项目');
    expect(html).toContain('1 分钟前');
    expect(html).not.toContain('首页工作区');
    expect(html).not.toContain('添加工作区');
    const nodes = elements(tree);
    nodes.find(node => node.props.role === 'menuitem')!.props.onClick!();
    expect(openStudioProject).toHaveBeenCalledExactlyOnceWith('canvas-only', '画布私有项目');
    nodes.find(node => node.props.onBrowserClick)!.props.onBrowserClick!();
    expect(openStudioBrowserFrom).toHaveBeenCalledExactlyOnceWith('generation');
    expect(onHomeBrowser).not.toHaveBeenCalled();
    expect(bindStudioHomeLocalSkillRoot).not.toHaveBeenCalled();
    expect(openStudioHomeLocalSkillRoot).not.toHaveBeenCalled();
});
