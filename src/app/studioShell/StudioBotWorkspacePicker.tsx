import { useEffect, useRef, useState } from 'react';
import { FolderOpen, Plus } from 'lucide-react';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import { createHarnessWorkspaceDirectory } from '../../utils/harnessWorkspace';
import { ensureLocalSkillWorkspaceDirectory, pickLocalSkillDirectory } from '../../utils/localSkillWorkspace';
import { sameLocalSkillRoot } from '../../utils/localSkillRoots';
import { toastError } from '../../utils/toastStore';
import { StudioHarnessWorkspaceDialog } from './StudioHarnessWorkspaceDialog';
import { conversationWorkspaceTitle, useConversationView } from './studioConversationListState';
import { getStudioHomeThreads } from './studioHomeThreads';
import { useStudioHomeLocalSkillNavigation } from './studioHomeLocalSkill';
import { botIsRunning, getStudioBots, registerStudioBotWorkspace, studioBotWorkspaceRoots, updateStudioBots, useStudioBots } from './studioBots';
import { formatStudioProjectTime } from './studioShellStore';
import { useStudioContentTheme } from './studioContentTheme';

export function StudioBotWorkspacePicker({ rootPath, disabled, showLabel = false, onSelect }: { rootPath: string; disabled: boolean; showLabel?: boolean; onSelect?: (path: string) => void }) {
    const [open, setOpen] = useState(false), [creating, setCreating] = useState(false), [picking, setPicking] = useState(false);
    const anchor = useRef<HTMLButtonElement>(null), { isDark } = useStudioContentTheme();
    const { workspaces } = useStudioHomeLocalSkillNavigation(), { workspaceNames } = useConversationView();
    const bots = useStudioBots();
    const roots = [rootPath, ...studioBotWorkspaceRoots(bots), ...workspaces].filter(Boolean).filter((path, index, all) => all.findIndex(other => sameLocalSkillRoot(other, path)) === index);
    const title = rootPath ? `${conversationWorkspaceTitle(rootPath, workspaceNames)} · ${rootPath}` : '选择或新建工作区';
    useEffect(() => {
        if (!open) return;
        const outside = (event: PointerEvent) => { if (!anchor.current?.contains(event.target as Node) && !(event.target as Element)?.closest('[data-bot-workspace-menu]')) setOpen(false); };
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); anchor.current?.focus(); } };
        document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape); };
    }, [open]);
    useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
    const select = async (path: string) => {
        setOpen(false); setPicking(true);
        try {
            await ensureLocalSkillWorkspaceDirectory(path);
            if (getStudioBots().tasks.some(task => botIsRunning(task.status))) throw new Error('请先完成或停止当前任务，再切换工作区');
            registerStudioBotWorkspace(path);
            if (onSelect) onSelect(path); else updateStudioBots({ rootPath: path });
        } finally { setPicking(false); }
    };
    const pick = async () => {
        setOpen(false); setPicking(true);
        try { const path = await pickLocalSkillDirectory(); if (path) await select(path); }
        catch (error) { toastError(String(error)); } finally { setPicking(false); }
    };
    return <>
        <button ref={anchor} type="button" className={showLabel ? 'studio-bot-detail-row' : 'studio-bot-icon-button'} aria-label="选择 Bot 工作区" title={title} aria-haspopup="menu" aria-expanded={open} disabled={disabled || picking} onClick={() => setOpen(!open)}><FolderOpen size={17} />{showLabel && <span>{rootPath ? conversationWorkspaceTitle(rootPath, workspaceNames) : '选择或新建工作区'}</span>}</button>
        <FloatingPortalMenu open={open} anchorRef={anchor} isDark={isDark} placement="below" align="right" className="studio-workspace-menu studio-content-menu" dataPortalAttr="data-bot-workspace-menu">
            <div role="menu" aria-label="Bot 工作区">
                <button type="button" role="menuitem" onClick={() => { setOpen(false); setCreating(true); }}><Plus size={15} /><span>新建工作区</span></button>
                {roots.map(path => { const updatedAt = getStudioHomeThreads().find(thread => thread.kind === 'local-skill' && sameLocalSkillRoot(thread.rootPath, path))?.updatedAt; return <button key={path} type="button" role="menuitem" className={sameLocalSkillRoot(path, rootPath) ? 'is-active' : ''} title={path} onClick={() => void select(path).catch(error => toastError(String(error)))}><FolderOpen size={15} /><span>{conversationWorkspaceTitle(path, workspaceNames)}</span>{updatedAt && <em className="studio-workspace-menu__time">{formatStudioProjectTime(updatedAt)}</em>}</button>; })}
                <div role="separator" /><button type="button" role="menuitem" onClick={() => void pick()}><Plus size={15} /><span>添加本机工作区</span></button>
            </div>
        </FloatingPortalMenu>
        {creating && <StudioHarnessWorkspaceDialog onClose={() => setCreating(false)} onCreate={async name => { const path = await createHarnessWorkspaceDirectory(name); await select(path); }} />}
    </>;
}
