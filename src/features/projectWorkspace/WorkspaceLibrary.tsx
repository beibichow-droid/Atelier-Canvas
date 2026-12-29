import { Cloud, CloudDownload, EllipsisVertical, FolderOpen, Pencil, Trash2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatStudioProjectTime, setStudioView } from '../../app/studioShell/studioShellStore';
import { isMediaHostingBackupConfigured } from '../../utils/mediaHostingBackupStorage';
import { privateProjectName, useProjectPrivacy } from '../../utils/projectPrivacy';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import {
    deleteWorkspaceCloudProject, downloadWorkspaceProject, listWorkspaceCloudProjects, readWorkspaceSyncMarks, uploadWorkspaceProject,
    WORKSPACE_CLOUD_CHANGED, workspaceProjectCover, type WorkspaceCloudProject,
} from './workspaceOssBackup';
import {
    adoptWorkspaceProject, deleteWorkspaceProject, loadWorkspaceProjects, renameWorkspaceProject, setActiveWorkspaceProject,
    useWorkspaceProjects, type WorkspaceProject,
} from './workspaceProjects';

type Row = WorkspaceProject & { local: boolean; cloud?: WorkspaceCloudProject };
type Progress = { key: string; percent: number; message: string; kind: 'upload' | 'download' | 'delete' };

/** 打开工作台项目：切到该项目再进入工作台视图。 */
export function openWorkspaceProject(key: string): void {
    setActiveWorkspaceProject(key);
    setStudioView('workspace');
}

function useCover(key: string, enabled: boolean, revision: number) {
    const [url, setUrl] = useState('');
    useEffect(() => {
        if (!enabled) { setUrl(''); return; }
        let active = true, objectUrl = '';
        void workspaceProjectCover(key).then(blob => {
            if (!active || !blob) return;
            objectUrl = URL.createObjectURL(blob);
            setUrl(objectUrl);
        }).catch(() => {});
        return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
    }, [key, enabled, revision]);
    return url;
}

function Cover({ row, privacy, revision }: { row: Row; privacy: boolean; revision: number }) {
    const url = useCover(row.key, row.local && !privacy, revision);
    return <span className="studio-project-tile-cover" aria-hidden="true"><span className="studio-project-tile-image">
        {url ? <img src={url} alt="" loading="lazy" /> : <span>{privacy ? '◇' : row.name.slice(0, 1) || tUi('台')}</span>}
    </span></span>;
}

/**
 * 项目库里的「工作台」：本地工作台项目和云端备份合在一张网格里，样式与画布项目卡相同。
 * 云端备份放在独立的 Workspace/ 文件夹，不和画布、PS 的云端目录混用。
 */
export function WorkspaceLibrary({ search, view }: { search: string; view: 'grid' | 'list' }) {
    useUiLanguage();
    const privacy = useProjectPrivacy();
    const projects = useWorkspaceProjects();
    const ossReady = isMediaHostingBackupConfigured();
    const [cloud, setCloud] = useState<WorkspaceCloudProject[]>([]);
    const [cloudFetched, setCloudFetched] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [progress, setProgress] = useState<Progress | null>(null);
    const [marks, setMarks] = useState(readWorkspaceSyncMarks);
    const [revision, setRevision] = useState(0);
    const [menu, setMenu] = useState<{ row: Row; left: number; top: number } | null>(null);
    const [dialog, setDialog] = useState<{ row: Row; mode: 'rename' | 'delete' | 'delete-cloud' } | null>(null);
    const [name, setName] = useState('');
    const trigger = useRef<HTMLButtonElement | null>(null), menuRef = useRef<HTMLDivElement>(null), dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => { if (!projects.loaded) void loadWorkspaceProjects().catch(cause => setError(String(cause))); }, [projects.loaded]);
    const refreshCloud = async () => {
        if (!ossReady) return;
        setBusy(true); setError('');
        try { setCloud(await listWorkspaceCloudProjects()); setCloudFetched(true); setMarks(readWorkspaceSyncMarks()); }
        catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
        finally { setBusy(false); }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { void refreshCloud(); }, [ossReady]);
    useEffect(() => {
        const changed = () => { void loadWorkspaceProjects().catch(() => {}); setRevision(value => value + 1); void refreshCloud(); };
        window.addEventListener(WORKSPACE_CLOUD_CHANGED, changed);
        return () => window.removeEventListener(WORKSPACE_CLOUD_CHANGED, changed);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ossReady]);

    useEffect(() => {
        if (!menu) return;
        menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
        const dismiss = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setMenu(null); };
        const close = () => setMenu(null);
        document.addEventListener('pointerdown', dismiss); window.addEventListener('resize', close); window.addEventListener('scroll', close, true);
        return () => { document.removeEventListener('pointerdown', dismiss); window.removeEventListener('resize', close); window.removeEventListener('scroll', close, true); };
    }, [menu]);
    useEffect(() => {
        if (!dialog) return;
        const element = dialogRef.current; element?.showModal();
        if (dialog.mode === 'rename') element?.querySelector('input')?.select();
        return () => { element?.close(); trigger.current?.focus({ preventScroll: true }); };
    }, [dialog]);

    const rows = useMemo<Row[]>(() => {
        const byKey = new Map(cloud.map(item => [item.key, item]));
        const local: Row[] = projects.projects.map(project => ({ ...project, local: true, cloud: byKey.get(project.key) }));
        const cloudOnly: Row[] = cloud.filter(item => !projects.projects.some(project => project.key === item.key)).map(item => ({ ...item, local: false, cloud: item }));
        const query = search.trim().toLocaleLowerCase();
        return [...local, ...cloudOnly].filter(row => privateProjectName(row.name, privacy).toLocaleLowerCase().includes(query)).sort((a, b) => b.updatedAt - a.updatedAt);
    }, [projects.projects, cloud, search, privacy]);

    const run = async (row: Row, kind: Progress['kind'], task: (report: (value: { percent: number; message: string }) => void) => Promise<void>) => {
        if (progress) return;
        setError(''); setProgress({ key: row.key, kind, percent: 0, message: '' });
        try { await task(value => setProgress({ key: row.key, kind, ...value })); setMarks(readWorkspaceSyncMarks()); }
        catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
        finally { setProgress(null); }
    };
    const upload = (row: Row) => run(row, 'upload', report => uploadWorkspaceProject(row, report));
    const download = (row: Row, open = false) => run(row, 'download', async report => {
        const record = await downloadWorkspaceProject(row.key, report);
        await adoptWorkspaceProject(record);
        setRevision(value => value + 1);
        if (open) openWorkspaceProject(row.key);
    });
    const open = (row: Row) => { if (row.local) openWorkspaceProject(row.key); else void download(row, true); };

    const submit = async () => {
        if (!dialog) return;
        const { row, mode } = dialog;
        if (mode === 'rename') { if (!name.trim()) return; await renameWorkspaceProject(row.key, name).catch(cause => setError(String(cause))); setDialog(null); return; }
        setDialog(null);
        if (mode === 'delete') await deleteWorkspaceProject(row.key).catch(cause => setError(cause instanceof Error ? cause.message : String(cause)));
        else await run(row, 'delete', async () => { await deleteWorkspaceCloudProject(row.key); setCloud(current => current.filter(item => item.key !== row.key)); });
    };

    const status = (row: Row) => {
        if (!row.local) return { tag: '仅云端', cls: ' is-cloud-only' };
        if (!row.cloud) return { tag: view === 'list' ? '仅本地' : '', cls: '' };
        return (marks[row.key] ?? 0) >= row.updatedAt ? { tag: '云端已备份', cls: '' } : { tag: '待更新备份', cls: ' is-local-cloud' };
    };

    return <section aria-label={tUi('创作台项目库')}>
        {error && !dialog ? <p className="scl-error" role="alert">{error}</p> : null}
        {!rows.length ? <p className="studio-empty">{search ? tUi('没有找到匹配的项目') : !projects.loaded || (ossReady && !cloudFetched && busy) ? tUi('正在读取创作台项目…') : tUi('还没有创作台项目。从侧边栏打开「创作台」开始。')}</p> : null}
        <div className={`studio-projects-grid${view === 'list' ? ' is-list' : ''}`}>
            {view === 'list' && rows.length ? <div className="studio-library-list-head" aria-hidden="true"><span>{tUi('预览')}</span><span>{tUi('名称')}</span><span>{tUi('类型')}</span><span>{tUi('内容')}</span><span>{tUi('最近更新')}</span><span>{tUi('状态')}</span><span /></div> : null}
            {rows.map(row => {
                const label = privateProjectName(row.name, privacy);
                const current = progress?.key === row.key ? progress : null;
                const { tag, cls } = status(row);
                return <div className="studio-project-tile-wrap" key={`${row.local ? 'local' : 'cloud'}-${row.key}`}>
                    <button type="button" className="studio-project-tile" aria-busy={current ? true : undefined}
                        aria-label={`${row.local ? tUi('打开') : tUi('从云端打开')} ${label}`} onClick={() => { if (!current) open(row); }}>
                        <Cover row={row} privacy={privacy} revision={revision} />
                        <span className="scl-canvas-kind">{tUi('创作台')}</span>
                        {tag ? <span className={`studio-project-cloud-tag${cls}`} title={tUi(tag)}>{row.cloud ? <Cloud size={10} strokeWidth={2} /> : null}{tUi(tag)}</span> : null}
                        {current ? <span className="studio-project-oss-progress">
                            <span className="studio-project-oss-progress-row">
                                <span>{tUi(current.kind === 'upload' ? '上传中' : current.kind === 'delete' ? '删除云端' : '同步中')}</span><span>{Math.round(current.percent)}%</span>
                            </span>
                            <span className="studio-project-oss-progress-bar"><span style={{ width: `${Math.min(100, Math.max(0, current.percent))}%` }} /></span>
                            {current.message ? <span className="studio-project-oss-progress-msg">{current.message}</span> : null}
                        </span> : null}
                        <span className="studio-project-tile-info">
                            <span className="studio-project-tile-title" title={label}>{label}</span>
                            <span className="studio-project-tile-time">{tUi('编辑于 ')}{formatStudioProjectTime(row.updatedAt)}{row.cloud ? ` · ${row.cloud.fileCount}${tUi(' 个文件')}` : ''}</span>
                        </span>
                        {view === 'list' ? <><span className="studio-library-count">{row.cloud ? `${row.cloud.fileCount}${tUi(' 个文件')}` : tUi('创作台项目')}</span><time className="studio-library-updated">{formatStudioProjectTime(row.updatedAt)}</time></> : null}
                    </button>
                    <button type="button" className={`studio-project-more${menu?.row.key === row.key || dialog?.row.key === row.key || current ? ' is-open' : ''}`}
                        aria-label={tUi('管理 {0}', label)} title={tUi('项目操作')} aria-haspopup="menu" aria-expanded={menu?.row.key === row.key}
                        onClick={event => {
                            if (menu?.row.key === row.key) { setMenu(null); return; }
                            trigger.current = event.currentTarget;
                            const rect = event.currentTarget.getBoundingClientRect();
                            setMenu({ row, left: Math.max(8, Math.min(rect.right - 144, window.innerWidth - 152)), top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 200)) });
                        }}><EllipsisVertical size={16} /></button>
                </div>;
            })}
        </div>
        {menu && createPortal(<div ref={menuRef} className="studio-project-menu" role="menu" aria-label={tUi('创作台项目操作')} style={{ left: menu.left, top: menu.top }}
            onKeyDown={event => {
                if (event.key === 'Escape' || event.key === 'Tab') { setMenu(null); if (event.key === 'Escape') { event.preventDefault(); trigger.current?.focus(); } }
                else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    const buttons = Array.from(menuRef.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
                    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                    buttons[(index + (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus();
                }
            }}>
            {(() => {
                const row = menu.row, close = () => setMenu(null), locked = !!progress;
                return row.local ? <>
                    <button type="button" role="menuitem" onClick={() => { close(); openWorkspaceProject(row.key); }}><FolderOpen size={14} />{tUi('打开')}</button>
                    <button type="button" role="menuitem" onClick={() => { close(); setName(row.name); setError(''); setDialog({ row, mode: 'rename' }); }}><Pencil size={14} />{tUi('重命名')}</button>
                    <button type="button" role="menuitem" disabled={!ossReady || locked} title={ossReady ? tUi('上传此项目到 OSS') : tUi('请先在全局设置中配置 OSS')}
                        onClick={() => { close(); void upload(row); }}><Upload size={14} />{tUi('上传到 OSS')}</button>
                    {row.cloud ? <button type="button" role="menuitem" disabled={locked} onClick={() => { close(); setError(''); setDialog({ row, mode: 'delete-cloud' }); }}><Trash2 size={14} />{tUi('删云端')}</button> : null}
                    <button type="button" role="menuitem" className="is-danger" disabled={locked} onClick={() => { close(); setError(''); setDialog({ row, mode: 'delete' }); }}><Trash2 size={14} />{tUi('删除')}</button>
                </> : <>
                    <button type="button" role="menuitem" disabled={locked} onClick={() => { close(); void download(row, true); }}><CloudDownload size={14} />{tUi('云端打开')}</button>
                    <button type="button" role="menuitem" disabled={locked} onClick={() => { close(); void download(row); }}><CloudDownload size={14} />{tUi('同步到本地')}</button>
                    <button type="button" role="menuitem" className="is-danger" disabled={locked} onClick={() => { close(); setError(''); setDialog({ row, mode: 'delete-cloud' }); }}><Trash2 size={14} />{tUi('删云端')}</button>
                </>;
            })()}
        </div>, document.body)}
        {dialog && createPortal(<dialog ref={dialogRef} className="studio-project-dialog" aria-labelledby="ws-library-dialog"
            onCancel={event => { event.preventDefault(); setDialog(null); }} onClick={event => { if (event.target === event.currentTarget) setDialog(null); }}>
            <form onSubmit={event => { event.preventDefault(); void submit(); }}>
                <h2 id="ws-library-dialog">{tUi(dialog.mode === 'rename' ? '重命名项目' : dialog.mode === 'delete-cloud' ? '删除云端项目' : '删除项目')}</h2>
                {dialog.mode === 'rename' ? <label>{tUi('项目名称')}<input type={privacy ? 'password' : 'text'} autoFocus value={name} onChange={event => setName(event.target.value)} /></label>
                    : dialog.mode === 'delete-cloud' ? <p>{tUi('确定从 OSS 永久删除「{0}」？云端 Workspace 文件夹里这个项目的全部文件会被删除，无法撤销。本地副本不受影响。', privateProjectName(dialog.row.name, privacy))}</p>
                        : <p>{tUi('确定删除「{0}」？本地的项目文件、对话和画板布局会被删除，无法撤销。云端备份和画布上的节点不受影响。', privateProjectName(dialog.row.name, privacy))}</p>}
                <div className="studio-project-dialog-actions">
                    <button type="button" onClick={() => setDialog(null)} autoFocus={dialog.mode !== 'rename'}>{tUi('取消')}</button>
                    <button type="submit" className={dialog.mode === 'rename' ? 'is-primary' : 'is-danger'} disabled={dialog.mode === 'rename' && !name.trim()}>{tUi(dialog.mode === 'rename' ? '保存' : '删除')}</button>
                </div>
            </form>
        </dialog>, document.body)}
    </section>;
}
