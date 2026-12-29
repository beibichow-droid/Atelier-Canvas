import { useProjectPrivacy, privateProjectName } from '../../utils/projectPrivacy';
import { CloudDownload, Download, EllipsisVertical, FolderOpen, Pencil, Trash2, Upload } from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';
import { StudioProjectPanelContext } from './StudioProjectPanelContext';
import { createPortal } from 'react-dom';
import type { ProjectMeta } from '../../utils/projectStore';
import { deleteStudioProject, renameStudioProject } from './studioProjectActions';
import { canOfferCloudMediaCleanup, type ProjectDeleteProgress } from '../../utils/projectCloudMediaCleanup';
import { openStudioCloudProject, openStudioProject } from './studioShellStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioProjectMenu({
    project,
    onChanged,
    source = 'local',
    hasLocal = true,
}: {
    project: ProjectMeta;
    onChanged: () => void;
    source?: 'local' | 'cloud';
    hasLocal?: boolean;
}) {
    useUiLanguage();
    const privacy = useProjectPrivacy();
    const slot = useContext(StudioProjectPanelContext);
    const upload = slot?.upload;
    const cloud = slot?.cloud;
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [menu, setMenu] = useState<{ left: number; top: number } | null>(null);
    const [mode, setMode] = useState<'rename' | 'delete' | 'delete-cloud' | null>(null);
    const [name, setName] = useState(project.name);
    const [deleteCloudMedia, setDeleteCloudMedia] = useState(false);
    const [cloudCleanupAvailable, setCloudCleanupAvailable] = useState(false);
    const [deleteProgress, setDeleteProgress] = useState<ProjectDeleteProgress | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const progress = cloud?.ossBusy && cloud.ossProgress.projectId === project.id ? cloud.ossProgress : null;
    const uploading = progress?.kind === 'upload';
    const ossBusy = Boolean(upload?.busy || cloud?.ossBusy);

    useEffect(() => {
        if (!menu) return;
        menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
        const dismiss = (event: PointerEvent) => {
            if (!menuRef.current?.contains(event.target as Node) && !triggerRef.current?.contains(event.target as Node)) setMenu(null);
        };
        const close = () => setMenu(null);
        document.addEventListener('pointerdown', dismiss);
        window.addEventListener('resize', close);
        window.addEventListener('scroll', close, true);
        return () => {
            document.removeEventListener('pointerdown', dismiss);
            window.removeEventListener('resize', close);
            window.removeEventListener('scroll', close, true);
        };
    }, [menu]);

    useEffect(() => {
        if (!mode) return;
        const dialog = dialogRef.current;
        dialog?.showModal();
        if (mode === 'rename') dialog?.querySelector('input')?.select();
        return () => {
            dialog?.close();
            triggerRef.current?.focus({ preventScroll: true });
        };
    }, [mode]);

    const closeDialog = () => {
        if (busy) return;
        setMode(null);
    };
    const edit = (next: 'rename' | 'delete' | 'delete-cloud') => {
        setMenu(null);
        setError('');
        setName(project.name);
        setDeleteCloudMedia(false);
        setDeleteProgress(null);
        setCloudCleanupAvailable(next === 'delete' ? canOfferCloudMediaCleanup() : false);
        setMode(next);
    };
    const submit = async () => {
        if (busy || !mode || (mode === 'rename' && !name.trim())) return;
        setBusy(true);
        setError('');
        try {
            if (mode === 'rename') await renameStudioProject(project.id, name);
            else if (mode === 'delete-cloud') {
                if (!cloud) throw new Error('云端删除功能尚未就绪');
                if (await cloud.deleteCloud(project.id) === false) throw new Error('删除云端项目失败');
            } else await deleteStudioProject(project.id, {
                deleteCloudMedia,
                onProgress: setDeleteProgress,
            });
            setMode(null);
            onChanged();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : '操作失败，请重试');
        } finally {
            setDeleteProgress(null);
            setBusy(false);
        }
    };

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                className={`studio-project-more${menu || mode || progress ? ' is-open' : ''}`}
                aria-label={tUi("管理 {0}", privateProjectName(project.name, privacy))}
                aria-haspopup="menu"
                aria-expanded={!!menu}
                title={tUi("项目操作")}
                onClick={() => {
                    if (menu) { setMenu(null); return; }
                    const rect = triggerRef.current!.getBoundingClientRect();
                    setMenu({ left: Math.max(8, Math.min(rect.right - 144, window.innerWidth - 152)), top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 168)) });
                }}
            >
                <EllipsisVertical size={16} />
            </button>
            {menu && createPortal(
                <div ref={menuRef} role="menu" aria-label={tUi("项目操作")} className="studio-project-menu" style={menu}
                    onKeyDown={(event) => {
                        if (event.key === 'Escape' || event.key === 'Tab') {
                            setMenu(null);
                            if (event.key === 'Escape') { event.preventDefault(); triggerRef.current?.focus(); }
                        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                            event.preventDefault();
                            const items = Array.from(menuRef.current!.querySelectorAll('button'));
                            const index = items.indexOf(document.activeElement as HTMLButtonElement);
                            items[(index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
                        }
                    }}
                >
                    {source === 'local' ? (
                        <>
                            <button type="button" role="menuitem" onClick={() => edit('rename')}><Pencil size={14} />{tUi("重命名")}</button>
                            <button type="button" role="menuitem" disabled={!upload?.available || ossBusy}
                                title={!upload ? tUi("正在准备上传功能") : !upload.available ? tUi("请先在全局设置中配置 OSS") : tUi("上传此项目到 OSS")}
                                onClick={() => {
                                    if (!upload || ossBusy) return;
                                    setMenu(null);
                                    void upload.upload(project.id);
                                }}><Upload size={14} />{uploading ? tUi("上传中 {0}%", Math.round(progress?.percent ?? 0)) : tUi("上传到 OSS")}</button>
                            <button type="button" role="menuitem" className="is-danger" onClick={() => edit('delete')}><Trash2 size={14} />{tUi("删除")}</button>
                        </>
                    ) : (
                        <>
                            {hasLocal ? (
                                <button type="button" role="menuitem" disabled={ossBusy} onClick={() => { setMenu(null); openStudioProject(project.id, project.name); }}>
                                    <FolderOpen size={14} />{tUi("本地打开")}</button>
                            ) : (
                                <button type="button" role="menuitem" disabled={ossBusy} onClick={() => { setMenu(null); openStudioCloudProject(project.id, project.name); }}>
                                    <CloudDownload size={14} />{progress?.kind === 'download' ? tUi("同步中 {0}%", Math.round(progress.percent)) : tUi("云端打开")}
                                </button>
                            )}
                            {hasLocal ? (
                                <button type="button" role="menuitem" disabled={!upload?.available || ossBusy}
                                    title={!upload ? tUi("正在准备上传功能") : !upload.available ? tUi("请先在全局设置中配置 OSS") : tUi("将本地项目重新上传到云端")}
                                    onClick={() => {
                                        if (!upload || ossBusy) return;
                                        setMenu(null);
                                        void upload.upload(project.id);
                                    }}><Upload size={14} />{uploading ? tUi("上传中 {0}%", Math.round(progress?.percent ?? 0)) : tUi("上传到 OSS")}</button>
                            ) : (
                                <button type="button" role="menuitem" disabled={ossBusy}
                                    title={tUi("下载到本地后，可在本地项目中显示")}
                                    onClick={() => {
                                        if (!cloud || ossBusy) return;
                                        setMenu(null);
                                        void cloud.download(project.id).then(onChanged);
                                    }}><Download size={14} />{progress?.kind === 'download' ? tUi("同步中 {0}%", Math.round(progress.percent)) : tUi("同步到本地")}</button>
                            )}
                            <button type="button" role="menuitem" className="is-danger" disabled={ossBusy} onClick={() => edit('delete-cloud')}><Trash2 size={14} />{tUi("删云端")}</button>
                        </>
                    )}
                </div>, document.body,
            )}
            {mode && createPortal(
                <dialog ref={dialogRef} className="studio-project-dialog" aria-labelledby={`studio-project-dialog-${project.id}`}
                    onCancel={(event) => { event.preventDefault(); closeDialog(); }}
                    onClick={(event) => { if (event.target === event.currentTarget) closeDialog(); }}
                >
                    <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
                        <h2 id={`studio-project-dialog-${project.id}`}>{mode === 'rename' ? tUi("重命名项目") : mode === 'delete-cloud' ? tUi("删除云端项目") : tUi("删除项目")}</h2>
                        {mode === 'rename' ? (
                            <label>{tUi("项目名称")}<input type={privacy ? 'password' : 'text'} autoFocus value={name} disabled={busy} onChange={(event) => setName(event.target.value)} /></label>
                        ) : mode === 'delete-cloud' ? (
                            <p>{tUi("确定从 OSS 永久删除「")}{privateProjectName(project.name, privacy)}{tUi("」？云端文件夹内的全部文件将被删除，无法撤销。本地副本不受影响。")}</p>
                        ) : (
                            <>
                                <p>
                                    {tUi("确定删除「")}
                                    {privateProjectName(project.name, privacy)}
                                    {deleteCloudMedia
                                        ? tUi("」？本地项目及仅被此项目引用的本人 OSS 云端素材将被永久删除，无法撤销。")
                                        : tUi("」？本地项目及其素材将被删除，无法撤销。云端副本不受影响。")}
                                </p>
                                {cloudCleanupAvailable && (
                                    <label className="studio-project-check">
                                        <input
                                            type="checkbox"
                                            checked={deleteCloudMedia}
                                            disabled={busy}
                                            onChange={(event) => setDeleteCloudMedia(event.target.checked)}
                                        />
                                        <span className="studio-project-check-copy">
                                            <strong>{tUi("同时删除云端 OSS 素材")}</strong>
                                            <small>{tUi("自动保留其他画布仍在引用的文件，以及已公开分享的快照")}</small>
                                        </span>
                                    </label>
                                )}
                            </>
                        )}
                        {mode === 'delete' && deleteProgress && (() => {
                            const pct = deleteProgress.total > 0
                                ? Math.min(100, Math.round((deleteProgress.current / deleteProgress.total) * 100))
                                : null;
                            return (
                                <div className="studio-project-progress" role="status" aria-live="polite">
                                    <div className="studio-project-progress-row">
                                        <span>{tUi(deleteProgress.message)}</span>
                                        {pct !== null && <em>{`${pct}%`}</em>}
                                    </div>
                                    <div className="studio-project-progress-track">
                                        <div
                                            className={`studio-project-progress-fill${pct === null ? ' is-indeterminate' : ''}`}
                                            style={pct !== null ? { width: `${pct}%` } : undefined}
                                        />
                                    </div>
                                </div>
                            );
                        })()}
                        {error && <p className="studio-project-error" role="alert">{error}</p>}
                        <div className="studio-project-dialog-actions">
                            <button type="button" onClick={closeDialog} disabled={busy} autoFocus={mode !== 'rename'}>{tUi("取消")}</button>
                            <button type="submit" className={mode === 'rename' ? 'is-primary' : 'is-danger'} disabled={busy || (mode === 'rename' && !name.trim())}>
                                {busy ? tUi("处理中…") : mode === 'rename' ? tUi("保存") : tUi("删除")}
                            </button>
                        </div>
                    </form>
                </dialog>, document.body,
            )}
        </>
    );
}
