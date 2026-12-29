import { lazy, memo, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStudioShellValue } from '../../app/studioShell/studioShellStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { openWorkspaceProject } from './workspaceHarnessStore';
import { loadWorkspaceProjects, useWorkspaceProjects } from './workspaceProjects';
import type { ProjectWorkspaceProps } from './workspaceTypes';

const Workspace = lazy(() => import('./ProjectWorkspace'));

/**
 * 挂在画布应用里，把工作台渲染到侧栏「项目工作台」页面的宿主节点。
 * 只在页面可见时挂载界面；会话状态在模块 store 里，离开页面后正在进行的对话继续运行。
 */
export const ProjectWorkspacePortal = memo(function ProjectWorkspacePortal(props: ProjectWorkspaceProps) {
    useUiLanguage();
    const active = useStudioShellValue('view') === 'workspace';
    const [host, setHost] = useState<HTMLElement | null>(null);
    useEffect(() => { setHost(document.getElementById('studio-workspace-host')); }, [active]);
    // 工作台项目独立于画布项目：进入页面时读项目列表，打开上次的项目；切换项目时重新打开。
    const projects = useWorkspaceProjects();
    useEffect(() => { if (active && !projects.loaded) void loadWorkspaceProjects(); }, [active, projects.loaded]);
    useEffect(() => { if (active && projects.loaded && projects.activeKey) void openWorkspaceProject(projects.activeKey); }, [active, projects.loaded, projects.activeKey]);
    if (!active || !host) return null;
    return createPortal(
        <Suspense fallback={<div className="studio-materials-loading" role="status">{tUi('正在打开创作台…')}</div>}>
            <Workspace {...props} />
        </Suspense>,
        host,
    );
});
