import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Cloud, EllipsisVertical, Trash2, Upload } from 'lucide-react';
import type { HistoryItem } from '../../types';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { formatStudioProjectTime } from '../../app/studioShell/studioShellStore';
import { privateProjectName, useProjectPrivacy } from '../../utils/projectPrivacy';
import { isMediaHostingBackupConfigured } from '../../utils/mediaHostingBackupStorage';
import { backUpLocalPhotoCraftRecord, deletePhotoCraftRecord, loadPhotoCraftRecords, PHOTOCRAFT_RECORDS_CHANGED, photoCraftCloudScope } from './cloudStorage';
import { openPhotoCraftHistory } from './session';
import './photocraftLibrary.css';

export function PhotoCraftLibrary({ search, view }: { search: string; view: 'grid' | 'list' }) {
    const privacy = useProjectPrivacy();
    const [rows, setRows] = useState<HistoryItem[]>([]);
    const [busy, setBusy] = useState(false);
    const [uploading, setUploading] = useState('');
    const [removing, setRemoving] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState<HistoryItem | null>(null);
    const [menu, setMenu] = useState<{ item: HistoryItem; left: number; top: number } | null>(null);
    const trigger = useRef<HTMLButtonElement | null>(null), menuRef = useRef<HTMLDivElement>(null), dialog = useRef<HTMLDialogElement>(null);
    const [error, setError] = useState('');
    const [refresh, setRefresh] = useState(0);
    useEffect(() => {
        if (!menu) return;
        menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
        const dismiss = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setMenu(null); };
        const close = () => setMenu(null);
        document.addEventListener('pointerdown', dismiss); window.addEventListener('resize', close); window.addEventListener('scroll', close, true);
        return () => { document.removeEventListener('pointerdown', dismiss); window.removeEventListener('resize', close); window.removeEventListener('scroll', close, true); };
    }, [menu]);
    useEffect(() => {
        if (!confirmDelete) return;
        const element = dialog.current; element?.showModal();
        return () => { element?.close(); trigger.current?.focus({ preventScroll: true }); };
    }, [confirmDelete]);
    useEffect(() => {
        let active = true;
        setBusy(true); setError('');
        void loadPhotoCraftRecords().then(result => {
            if (active) { setRows(result.items); setError(result.error || ''); }
        }).catch(error => { if (active) setError(String(error)); }).finally(() => { if (active) setBusy(false); });
        return () => { active = false; };
    }, [refresh]);
    useEffect(() => {
        const changed = () => setRefresh(value => value + 1);
        window.addEventListener(PHOTOCRAFT_RECORDS_CHANGED, changed);
        return () => window.removeEventListener(PHOTOCRAFT_RECORDS_CHANGED, changed);
    }, []);
    const upload = async (item: HistoryItem) => {
        setUploading(item.id); setError('');
        try { await backUpLocalPhotoCraftRecord(item); }
        catch (error) { setError(error instanceof Error ? error.message : String(error)); }
        finally { setUploading(''); }
    };
    const remove = async () => {
        if (!confirmDelete || removing) return;
        setRemoving(true); setError('');
        try { await deletePhotoCraftRecord(confirmDelete); setRows(current => current.filter(item => item.id !== confirmDelete.id)); setConfirmDelete(null); }
        catch (error) { setError(error instanceof Error ? error.message : String(error)); }
        finally { setRemoving(false); }
    };
    const items = rows.filter(item => privateProjectName(item.prompt || 'PS 工程', privacy).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    const scope = photoCraftCloudScope();
    return <section aria-label="PS 工程库">
        {error && !confirmDelete && <p className="scl-error" role="alert">{error}</p>}
        {busy && <p role="status">正在读取 PS 工程…</p>}
        {!busy && !items.length && <p className="studio-empty">{search ? '没有找到匹配的 PS 工程' : '在 PS 中保存图片后，图层工程会显示在这里。'}</p>}
        <div className={`studio-projects-grid pc-library-grid${view === 'list' ? ' is-list' : ''}`}>
            {items.map(item => {
                const backed = item.photoCraftCloudProject?.scope === scope;
                const name = privateProjectName(item.prompt || 'PS 工程', privacy);
                return <div className="studio-project-tile-wrap" key={item.id}>
                    <button type="button" className="studio-project-tile" disabled={removing} onClick={() => openPhotoCraftHistory(item)} aria-label={`继续编辑 PS：${name}`}>
                        <span className="studio-project-tile-cover"><span className="studio-project-tile-image">{privacy ? '◇' : <StudioGenerationMedia entry={studioHistoryImageEntry(item)} />}</span></span>
                        <span className="scl-canvas-kind">PS</span>
                        <span className="studio-project-cloud-tag">{backed && <Cloud size={10} />}{backed ? '图层已备份' : '仅本地图层'}</span>
                        <span className="studio-project-tile-info"><span className="studio-project-tile-title">{name}</span><span className="studio-project-tile-time">{item.width} × {item.height} · {formatStudioProjectTime(item.timestamp || 0)}</span></span>
                        {view === 'list' && <><span className="studio-library-count">图层工程</span><time className="studio-library-updated">{formatStudioProjectTime(item.timestamp || 0)}</time></>}
                    </button>
                    <button type="button" className={`studio-project-more${menu?.item.id === item.id || confirmDelete?.id === item.id || uploading === item.id ? ' is-open' : ''}`}
                        disabled={busy || !!uploading || removing} aria-label={`管理 PS 工程：${name}`} title="项目操作" aria-haspopup="menu" aria-expanded={menu?.item.id === item.id}
                        onClick={event => {
                            if (menu?.item.id === item.id) { setMenu(null); return; }
                            trigger.current = event.currentTarget;
                            const rect = event.currentTarget.getBoundingClientRect();
                            setMenu({ item, left: Math.max(8, Math.min(rect.right - 144, window.innerWidth - 152)), top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 168)) });
                        }}><EllipsisVertical size={16} /></button>
                </div>;
            })}
        </div>
        {menu && createPortal(<div ref={menuRef} className="studio-project-menu" role="menu" aria-label="PS 项目操作" style={{ left: menu.left, top: menu.top }}
            onKeyDown={event => {
                if (event.key === 'Escape' || event.key === 'Tab') { setMenu(null); if (event.key === 'Escape') { event.preventDefault(); trigger.current?.focus(); } }
                else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault(); const buttons = Array.from(menuRef.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
                    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                    buttons[(index + (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus();
                }
            }}>
            <button type="button" role="menuitem" disabled={!isMediaHostingBackupConfigured() || menu.item.photoCraftCloudProject?.scope === scope}
                title={menu.item.photoCraftCloudProject?.scope === scope ? '图层已备份到云端' : '上传此 PS 工程到云端'}
                onClick={() => { const item = menu.item; setMenu(null); void upload(item); }}><Upload size={14} />上传到 OSS</button>
            <button type="button" role="menuitem" className="is-danger" onClick={() => { setError(''); setConfirmDelete(menu.item); setMenu(null); }}><Trash2 size={14} />删除</button>
        </div>, document.body)}
        {confirmDelete && createPortal(<dialog ref={dialog} className="studio-project-dialog" aria-labelledby="pc-delete-title"
            onCancel={event => { event.preventDefault(); if (!removing) setConfirmDelete(null); }} onClick={event => { if (event.target === event.currentTarget && !removing) setConfirmDelete(null); }}>
            <form onSubmit={event => { event.preventDefault(); void remove(); }}>
                <h2 id="pc-delete-title">删除 PS 工程记录</h2>
                <p>确定删除「{privateProjectName(confirmDelete.prompt || 'PS 工程', privacy)}」？将从工程库、编辑记录及素材历史移除{confirmDelete.photoCraftCloudProject ? '，并同步删除云端记录' : ''}。已放到画布的图片与图层文件保留。</p>
                {error && <p className="studio-project-error" role="alert">{error}</p>}
                <div className="studio-project-dialog-actions"><button type="button" autoFocus disabled={removing} onClick={() => setConfirmDelete(null)}>取消</button>
                    <button type="submit" className="is-danger" disabled={removing}>{removing ? '删除中…' : '删除'}</button></div>
            </form>
        </dialog>, document.body)}
    </section>;
}
