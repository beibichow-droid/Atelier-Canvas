import type { ScriptRevision } from './scriptWriterRevisions';
import { useEffect, useState } from 'react';
import { ArrowLeft, Cloud, Download, LayoutGrid, List, MoreHorizontal, Plus, RefreshCw, Search, Trash2, Upload, X } from 'lucide-react';
import type { ScriptProjectMeta } from '../../hooks/useScriptWriter';
import { useScreenwritingOssBackup } from '../../hooks/useScreenwritingOssBackup';
import { useMediaHostingBackupUi } from '../../hooks/useMediaHostingBackupUi';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { deleteScriptFromFilesystem } from '../../utils/screenwritingFileStore';
import { formatStudioProjectTime } from '../../app/studioShell/studioShellStore';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';
import '../../app/studioShell/studioProjects.css';

export function ScriptWriterHistory({ projects, currentId, busy, onNew, onSwitch, onDelete, onBack, revisions, onOpenRevision }: {
    revisions: ScriptRevision[]; onOpenRevision: (revision: ScriptRevision) => void;
    projects: ScriptProjectMeta[]; currentId: string; busy: boolean; onNew: () => void; onSwitch: (id: string) => void; onDelete: (id: string) => void; onBack: () => void;
}) {
    useUiLanguage();
    const [query, setQuery] = useState('');
    const [menu, setMenu] = useState<string | null>(null);
    const [settings, setSettings] = useState(false);
    const [view, setView] = useState<'grid' | 'list'>(() => {
        try { return localStorage.getItem('script-writer-library-view') === 'list' ? 'list' : 'grid'; }
        catch { return 'grid'; }
    });
    const [localReady, setLocalReady] = useState(() => localCacheManager.isAvailable());
    const [error, setError] = useState('');
    const oss = useScreenwritingOssBackup(projects);
    const backup = useMediaHostingBackupUi();
    const isCloud = oss.listTab === 'cloud';
    useEffect(() => {
        const refresh = () => setLocalReady(localCacheManager.isAvailable());
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, refresh);
        window.addEventListener('focus', refresh);
        return () => { window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, refresh); window.removeEventListener('focus', refresh); };
    }, []);
    useEffect(() => {
        if (isCloud && oss.ossAvailable && !oss.cloudListFetched) void oss.refreshCloudList();
    }, [isCloud, oss.ossAvailable, oss.cloudListFetched, oss.refreshCloudList]);
    const run = async (operation: () => Promise<unknown>) => {
        setError('');
        try { await operation(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    };
    const changeView = (next: 'grid' | 'list') => {
        setView(next);
        try { localStorage.setItem('script-writer-library-view', next); } catch { /* Keep the session preference when storage is unavailable. */ }
    };
    const openCloud = () => {
        if (!oss.settings.enabled) {
            oss.updateSettings({ enabled: true });
            setSettings(true);
        }
        oss.setListTab('cloud');
    };
    const rows = (isCloud ? oss.cloudScripts : projects).filter(p => p.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
    const openScript = (id: string, hasLocal = true) => {
        if (isCloud && !hasLocal) void run(async () => { await oss.downloadFromCloud(id); onSwitch(id); });
        else onSwitch(id);
    };
    return <section className="sw-history" aria-label={tUi("创作历史")}>
        <header className="sw-header">
            <button aria-label={tUi("返回工具箱")} title={tUi("返回工具箱")} onClick={onBack}><ArrowLeft size={18} /></button>
            <div><span>{tUi("工具箱 / 剧本创作")}</span><strong>{tUi("创作历史")}</strong></div>
        </header>
        <div className="studio-projects">
            <header className="studio-library-toolbar" aria-label={tUi("创作历史")}>
                <div className="studio-library-sources" role="group" aria-label={tUi("剧本来源")}>
                    <button type="button" className={isCloud ? '' : 'is-active'} aria-pressed={!isCloud} onClick={() => oss.setListTab('local')}>{tUi("本地")}</button>
                    <button type="button" className={isCloud ? 'is-active' : ''} aria-pressed={isCloud} onClick={openCloud}>{tUi("云端备份")}</button>
                    <button type="button" aria-pressed={settings} aria-label={tUi("备份设置")} title={tUi("备份设置")} onClick={() => setSettings(!settings)}><Cloud size={16} /></button>
                </div>
                <div className="studio-library-tools">
                    <label className="studio-library-search">
                        <Search size={16} aria-hidden="true" />
                        <input type="search" aria-label={tUi("搜索剧本历史")} placeholder={tUi("搜索剧本")} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery(''); }} />
                        {query ? <button type="button" aria-label={tUi("清空搜索")} onClick={() => setQuery('')}><X size={14} /></button> : null}
                    </label>
                    <div className="studio-library-views" role="group" aria-label={tUi("显示方式")}>
                        <button type="button" aria-label={tUi("网格视图")} title={tUi("网格视图")} aria-pressed={view === 'grid'} onClick={() => changeView('grid')}><LayoutGrid size={18} /></button>
                        <button type="button" aria-label={tUi("列表视图")} title={tUi("列表视图")} aria-pressed={view === 'list'} onClick={() => changeView('list')}><List size={19} /></button>
                    </div>
                    {isCloud ? <button type="button" className="studio-library-refresh" title={tUi("刷新云端历史")} aria-label={tUi("刷新云端历史")} disabled={oss.ossBusy || !oss.ossAvailable} onClick={() => void oss.refreshCloudList()}><RefreshCw size={14} className={oss.ossBusy && oss.ossProgress.kind === 'refresh' ? 'studio-spin' : undefined} /></button> : null}
                    <button type="button" className="studio-library-create" disabled={busy} onClick={onNew}><Plus size={18} strokeWidth={1.75} />{tUi("新建剧本")}</button>
                </div>
            </header>
            {settings && <div className="sw-backup"><label><input type="checkbox" checked={oss.settings.enabled} onChange={e => oss.updateSettings({ enabled: e.target.checked })} />{backup.getEnableLabel('剧本')}</label>{!oss.ossAvailable && <p>{backup.configHint}</p>}{!localReady && <p>{tUi("启用资源缓存目录后，可将剧本同步到本地文件并进行云端备份。")}</p>}</div>}
            {(error || oss.ossMessage) && <p className="sw-history-message" role="status">{error || oss.ossMessage}{oss.ossBusy ? ` ${Math.round(oss.ossProgress.percent)}%` : ''}</p>}
            <div className={`studio-projects-grid${view === 'list' ? ' is-list' : ''}`}>
                {view === 'list' ? <div className="studio-library-list-head" aria-hidden="true"><span>{tUi("预览")}</span><span>{tUi("名称")}</span><span>{tUi("类型")}</span><span>{tUi("内容")}</span><span>{tUi("最近更新")}</span><span>{tUi("状态")}</span><span /></div> : null}
                {isCloud || query || view === 'list' ? null : <button type="button" className="studio-project-tile studio-project-tile--new" disabled={busy} onClick={onNew}><span className="studio-library-plus"><Plus size={24} strokeWidth={2} /></span><span>{tUi("新建剧本")}</span></button>}
                {!rows.length ? <div className="studio-empty" role="status">{query ? tUi("没有匹配的剧本") : isCloud ? tUi("暂无云端剧本") : tUi("还没有创作记录")}</div> : null}
                {rows.map(meta => {
                    const hasLocal = !isCloud || Boolean('hasLocal' in meta && meta.hasLocal);
                    const backedUp = !isCloud && oss.isBackedUpOnOss(meta.id);
                    const tag = isCloud ? (hasLocal ? '本地+云' : '仅云端') : (backedUp ? '云端已备份' : '');
                    const progress = oss.ossBusy && oss.ossProgress.scriptId === meta.id ? oss.ossProgress : null;
                    return <div className={`studio-project-tile-wrap${meta.id === currentId ? ' is-current' : ''}`} key={`${isCloud ? 'cloud' : 'local'}-${meta.id}`}>
                        <button type="button" className="studio-project-tile" disabled={busy || oss.ossBusy} onClick={() => { if (!progress) openScript(meta.id, hasLocal); }} aria-current={meta.id === currentId ? 'page' : undefined} aria-label={`${hasLocal ? tUi('打开') : tUi('从云端打开')} ${meta.name}`}>
                            <span className="studio-project-tile-cover" aria-hidden="true"><span className="studio-project-tile-image sw-history-cover"><span>{meta.name.slice(0, 1) || tUi("剧")}</span></span></span>
                            <span className="scl-canvas-kind">{tUi("剧本")}</span>
                            {tag || view === 'list' ? <span className={`studio-project-cloud-tag${isCloud && !hasLocal ? ' is-cloud-only' : isCloud ? ' is-local-cloud' : ''}`}>{tag ? <Cloud size={10} strokeWidth={2} /> : null}{tUi(tag || '仅本地')}</span> : null}
                            {progress?.kind ? <span className="studio-project-oss-progress"><span className="studio-project-oss-progress-row"><span>{progress.kind === 'upload' ? tUi("上传中") : progress.kind === 'delete' ? tUi("删除云端") : progress.kind === 'download' ? tUi("同步中") : tUi("处理中")}</span><span>{Math.round(progress.percent)}%</span></span><span className="studio-project-oss-progress-bar"><span style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }} /></span></span> : null}
                            <span className="studio-project-tile-info">
                                <span className="studio-project-tile-title">{meta.name}</span>
                                <span className="studio-project-tile-time">{tUi("编辑于 ")}{formatStudioProjectTime(meta.updatedAt)} · {meta.episodeCount}{tUi(" 集")}</span>
                            </span>
                            {view === 'list' ? <><span className="studio-library-count">{meta.episodeCount}{tUi(" 集")}</span><time className="studio-library-updated" dateTime={new Date(meta.updatedAt).toISOString()}>{formatStudioProjectTime(meta.updatedAt)}</time></> : null}
                        </button>
                        <button type="button" className={`studio-project-more${menu === meta.id ? ' is-open' : ''}`} title={tUi("{0}的更多操作", meta.name)} aria-label={tUi("{0}的更多操作", meta.name)} aria-expanded={menu === meta.id} onClick={() => setMenu(menu === meta.id ? null : meta.id)}><MoreHorizontal size={16} /></button>
                        {menu === meta.id && <div className="sw-history-actions">
                            {isCloud ? <><button disabled={oss.ossBusy || busy} onClick={() => void run(() => oss.downloadFromCloud(meta.id))}><Download size={12} />{tUi("下载到本地")}</button><button disabled={oss.ossBusy || busy} onClick={() => { if (confirm(tUi("删除「{0}」的云端备份？", meta.name))) void run(() => oss.deleteFromOss(meta.id)); }}><Trash2 size={12} />{tUi("删除云端备份")}</button></>
                                : <><button disabled={!oss.ossAvailable || !localReady || oss.ossBusy || busy} onClick={() => void run(() => oss.uploadToCloud(meta.id))}><Upload size={12} />{tUi("备份到云端")}</button>
                                    <button disabled={!localReady || busy} onClick={() => { if (confirm(tUi("仅删除本地文件副本，保留创作历史？"))) void run(() => deleteScriptFromFilesystem(meta.id)); }}>{tUi("删除文件副本")}</button>
                                    <button disabled={busy} onClick={() => { if (confirm(tUi("删除剧本「{0}」及其本地历史？云端备份会保留。", meta.name))) onDelete(meta.id); }}><Trash2 size={12} />{tUi("删除剧本")}</button></>}
                        </div>}
                        {meta.id === currentId && !isCloud && revisions.length > 0 && <details className="sw-revisions"><summary>{revisions.length}{tUi(" 条生成记录")}</summary>{revisions.map(revision => <button key={revision.id} disabled={busy} onClick={() => onOpenRevision(revision)}><span>{revision.label}</span><small>{new Date(revision.createdAt).toLocaleString(getUiLocale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small></button>)}</details>}
                    </div>;
                })}
            </div>
            <p className="sw-history-footnote">{tUi("剧本自动保存 · ")}{projects.length}{tUi(" 个创作")}</p>
        </div>
    </section>;
}
