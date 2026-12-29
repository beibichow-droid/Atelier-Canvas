import { Check, ChevronDown, FolderPlus, PencilLine, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { toastError } from '../../utils/toastStore';
import { WorkspaceConfirmDialog } from './WorkspaceConfirmDialog';
import { formatDateTime } from './workspaceFileInfo';
import {
    createWorkspaceProject, deleteWorkspaceProject, renameWorkspaceProject, setActiveWorkspaceProject, useWorkspaceProjects,
    type WorkspaceProject,
} from './workspaceProjects';

/**
 * 顶栏的工作台项目切换（与画布项目互相独立）：列出全部工作台项目，可新建、重命名、删除。
 * 每个项目的文件、对话和画板布局各存一份，切换不会串内容。
 */
export function WorkspaceProjectSwitcher() {
    useUiLanguage();
    const { projects, activeKey } = useWorkspaceProjects();
    const [open, setOpen] = useState(false);
    const [renaming, setRenaming] = useState<string | null>(null);
    const [draft, setDraft] = useState('');
    const [deleting, setDeleting] = useState<WorkspaceProject | null>(null);
    const root = useRef<HTMLDivElement>(null);
    const active = projects.find(project => project.key === activeKey);
    useEffect(() => {
        if (!open) return;
        const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); setRenaming(null); } };
        const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); setRenaming(null); } };
        document.addEventListener('pointerdown', close, true);
        document.addEventListener('keydown', key);
        return () => { document.removeEventListener('pointerdown', close, true); document.removeEventListener('keydown', key); };
    }, [open]);

    const commitRename = (key: string) => {
        void renameWorkspaceProject(key, draft).catch(error => toastError(error instanceof Error ? error.message : String(error)));
        setRenaming(null);
    };

    return (
        <div ref={root} className="pw-project">
            <button type="button" className="pw-project__trigger" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(value => !value)}>
                <strong>{active?.name || tUi('创作台')}</strong><ChevronDown size={13} aria-hidden />
            </button>
            {open ? (
                <div className="pw-project__menu" role="menu" aria-label={tUi('创作台项目')}>
                    <button type="button" className="pw-project__new" onClick={() => {
                        setOpen(false);
                        void createWorkspaceProject(tUi('未命名项目')).catch(error => toastError(error instanceof Error ? error.message : String(error)));
                    }}><FolderPlus size={15} aria-hidden />{tUi('新建项目')}</button>
                    <div className="pw-project__list">
                        {[...projects].sort((a, b) => b.updatedAt - a.updatedAt).map(project => (
                            <div key={project.key} className={`pw-project__row${project.key === activeKey ? ' is-active' : ''}`}>
                                {renaming === project.key ? (
                                    <input autoFocus value={draft} aria-label={tUi('项目名称')} onChange={event => setDraft(event.target.value)}
                                        onKeyDown={event => { if (event.key === 'Enter') commitRename(project.key); if (event.key === 'Escape') { event.stopPropagation(); setRenaming(null); } }}
                                        onBlur={() => commitRename(project.key)} />
                                ) : (
                                    <button type="button" role="menuitemradio" aria-checked={project.key === activeKey} className="pw-project__pick"
                                        onClick={() => { setActiveWorkspaceProject(project.key); setOpen(false); }}>
                                        <span>{project.name}</span>
                                        <small>{tUi('最后编辑于 {0}', formatDateTime(project.updatedAt))}</small>
                                    </button>
                                )}
                                {project.key === activeKey && renaming !== project.key ? <Check size={14} className="pw-project__check" aria-hidden /> : null}
                                <button type="button" className="pw-icon-btn" aria-label={tUi('重命名')} onClick={() => { setRenaming(project.key); setDraft(project.name); }}><PencilLine size={13} /></button>
                                <button type="button" className="pw-icon-btn" aria-label={tUi('删除项目')} onClick={() => setDeleting(project)}><Trash2 size={13} /></button>
                            </div>
                        ))}
                    </div>
                </div>
            ) : null}
            {deleting ? (
                <WorkspaceConfirmDialog title={tUi('删除这个创作台项目？')} description={tUi('「{0}」的文件、对话和画板布局会一起删除，不能恢复。画布上已放置的节点不受影响。', deleting.name)}
                    confirmText={tUi('删除')} onCancel={() => setDeleting(null)}
                    onConfirm={() => {
                        const target = deleting;
                        setDeleting(null);
                        void deleteWorkspaceProject(target.key).catch(error => toastError(error instanceof Error ? error.message : String(error)));
                    }} />
            ) : null}
        </div>
    );
}
