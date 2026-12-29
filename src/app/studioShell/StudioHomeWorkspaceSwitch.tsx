import { useEffect, useRef, useState } from 'react';
import { WorkspaceSwitcher } from '../workspaceBrowser/WorkspaceSwitcher';
import { useStudioContentTheme } from './studioContentTheme';
import type { ProjectMeta } from '../../utils/projectStore';
import { privateProjectName, useProjectPrivacy } from '../../utils/projectPrivacy';
import { formatStudioProjectTime, openStudioBrowserFrom, openStudioProject } from './studioShellStore';
import { bindStudioHomeLocalSkillRoot, listStudioHomeLocalSkillWorkspaces, openStudioHomeLocalSkillRoot, studioHomeWorkspaceRoot, useStudioHomeLocalSkill } from './studioHomeLocalSkill';
import { conversationWorkspaceTitle, useConversationView } from './studioConversationListState';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioHomeWorkspaceSwitch({ projects, origin = 'home', localSkill = false, onHomeBrowser, onCreateWorkspace }: { projects: ProjectMeta[]; origin?: 'home' | 'generation'; localSkill?: boolean; onHomeBrowser?: () => void; onCreateWorkspace?: () => void }) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const privacy = useProjectPrivacy();
    const homeSkill = useStudioHomeLocalSkill();
    const conversationView = useConversationView();
    const homeRoots = localSkill ? listStudioHomeLocalSkillWorkspaces() : [];
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const onDoc = (event: MouseEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onDoc);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onDoc);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    return (
        <div className="studio-home-switch" ref={rootRef}>
            <WorkspaceSwitcher
                isDark={isDark}
                surface="none"
                canvasTitle={localSkill ? homeSkill.rootPath ? conversationWorkspaceTitle(studioHomeWorkspaceRoot(homeSkill.rootPath), conversationView.workspaceNames) : '选择工作区' : '选择画布'}
                onCanvasClick={() => setOpen((value) => !value)}
                onBrowserClick={() => {
                    setOpen(false);
                    if (localSkill) onHomeBrowser?.();
                    else openStudioBrowserFrom(origin);
                }}
            />
            {open ? (
                <div className="studio-home-switch-menu" role="menu" aria-label={localSkill ? tUi("选择首页工作区") : tUi("选择画布")}>
                    {localSkill ? <>
                        {onCreateWorkspace && <button type="button" role="menuitem" onClick={() => { setOpen(false); onCreateWorkspace(); }}>{tUi('新建工作区')}</button>}
                        {homeRoots.map(path => <button key={path} type="button" role="menuitem" onClick={() => { setOpen(false); void openStudioHomeLocalSkillRoot(path); }}><span className="studio-home-switch-name">{conversationWorkspaceTitle(path, conversationView.workspaceNames)}</span></button>)}
                        <button type="button" role="menuitem" onClick={() => { setOpen(false); void bindStudioHomeLocalSkillRoot(); }}>{tUi("添加工作区")}</button>
                    </> : projects.length === 0 ? (
                        <div className="studio-home-switch-empty">{tUi("还没有画布")}</div>
                    ) : projects.map((project) => {
                        const name = privateProjectName(project.name, privacy);
                        return (
                            <button
                                key={project.id}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                    setOpen(false);
                                    openStudioProject(project.id, project.name);
                                }}
                            >
                                <span className="studio-home-switch-name">{name}</span>
                                <span className="studio-home-switch-time">{formatStudioProjectTime(project.updatedAt)}</span>
                            </button>
                        );
                    })}
                </div>
            ) : null}
        </div>
    );
}
