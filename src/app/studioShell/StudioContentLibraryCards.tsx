import { Cloud, Download, MessageSquare, Sparkles, Terminal, Trash2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { listLocalLibrary, readLibraryRecord } from './contentLibraryDb';
import { libraryCloudScope, listCloudLibrary, uploadLibrary } from './contentLibraryStore';
import { CONTENT_LABELS, LIBRARY_CHANGED, formatLibraryBytes, type ContentKind, type LibraryMeta } from './contentLibraryTypes';
import { librarySourceStamp } from './contentLibrarySource';
import { showLibraryDialog } from './contentLibraryDialogStore';
import { isMediaHostingBackupConfigured } from '../../utils/mediaHostingBackupStorage';
import { privateProjectName, useProjectPrivacy } from '../../utils/projectPrivacy';
import { getUiLocale, tUi } from '../../i18n/uiLanguage';
import './studioContentLibrary.css';

export type LibraryFilter = 'canvas' | 'photocraft' | 'workspace' | ContentKind;
export function useContentLibrary(isCloud: boolean) {
    const [local, setLocal] = useState<LibraryMeta[]>([]);
    const [remote, setRemote] = useState<LibraryMeta[]>([]);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const refresh = async () => {
        if (busy) return;
        setBusy(true); setError('');
        try { setLocal(await listLocalLibrary()); if (isCloud) setRemote(await listCloudLibrary()); }
        catch (error) { setError(error instanceof Error ? error.message : String(error)); }
        finally { setBusy(false); }
    };
    useEffect(() => {
        let active = true;
        setError('');
        const reload = () => { void listLocalLibrary().then(rows => { if (active) setLocal(rows); }).catch(error => { if (active) setError(String(error)); }); };
        const cloudReload = () => { if (isCloud) void listCloudLibrary().then(rows => { if (active) setRemote(rows); }).catch(error => { if (active) setError(String(error)); }); };
        reload(); window.addEventListener(LIBRARY_CHANGED, reload); window.addEventListener('studio-content-library-cloud-changed', cloudReload);
        return () => { active = false; window.removeEventListener(LIBRARY_CHANGED, reload); window.removeEventListener('studio-content-library-cloud-changed', cloudReload); };
    }, [isCloud]);
    useEffect(() => { if (isCloud) void refresh(); }, [isCloud]);
    return { rows: isCloud ? remote : local, busy, error, refresh };
}
export function StudioLibraryFilters({ value, onChange }: { value: LibraryFilter | null; onChange: (value: LibraryFilter) => void }) {
    return <div className="studio-library-filters" role="group" aria-label={tUi('内容类型')}>{(['canvas', 'chat', 'harness', 'generation', 'photocraft', 'workspace'] as const).map(kind => <button key={kind} type="button" aria-pressed={value === kind} className={value === kind ? 'is-active' : ''} onClick={() => onChange(kind)}>{tUi(kind === 'canvas' ? '画布' : kind === 'photocraft' ? 'PS' : kind === 'workspace' ? '创作台' : CONTENT_LABELS[kind])}</button>)}</div>;
}
export function StudioContentLibraryCard({ meta, cloud, onChanged }: { meta: LibraryMeta; cloud: boolean; onChanged: () => void }) {
    const privacy = useProjectPrivacy();
    const [covers, setCovers] = useState<string[]>([]);
    const [progress, setProgress] = useState('');
    const [error, setError] = useState('');
    const Icon = meta.kind === 'chat' ? MessageSquare : meta.kind === 'harness' ? Terminal : Sparkles;
    const backed = meta.cloudScope === libraryCloudScope() && meta.cloudRevision === meta.revision;
    const changed = !!meta.sourceStamp && meta.sourceStamp !== librarySourceStamp(meta.kind, meta.sourceId);
    const status = cloud ? '云端存档' : meta.incomplete.length ? '素材不完整' : error || meta.cloudError ? '备份失败' : changed ? '有更新待保存' : backed ? '云端已备份' : meta.cloudRevision ? '待更新备份' : '仅本地';
    useEffect(() => {
        if (cloud || privacy || meta.kind !== 'generation') return;
        let active = true; const urls: string[] = [];
        void readLibraryRecord(meta.id).then(record => {
            if (!active) return;
            record.assets.filter(asset => asset.mime.startsWith('image/') && record.blobs[asset.id]).slice(0, 3).forEach(asset => urls.push(URL.createObjectURL(record.blobs[asset.id])));
            setCovers(urls);
        }).catch(() => {});
        return () => { active = false; urls.forEach(url => URL.revokeObjectURL(url)); };
    }, [meta.id, meta.revision, meta.kind, cloud, privacy]);
    const upload = async () => {
        if (progress) return;
        setError(''); setProgress('准备上传');
        try { await uploadLibrary(meta.id, setProgress); onChanged(); }
        catch (error) { setError(error instanceof Error ? error.message : String(error)); }
        finally { setProgress(''); }
    };
    return <div className={`scl-card scl-card--${meta.kind}`}>
        <button className="scl-card-open" type="button" onClick={() => showLibraryDialog({ mode: 'open', meta, cloud })} disabled={!!progress} aria-label={`查看${CONTENT_LABELS[meta.kind]}存档 ${privateProjectName(meta.name, privacy)}`}>
            <div className="scl-card-top"><span><Icon size={14} />{CONTENT_LABELS[meta.kind]}</span><small><Cloud size={11} />{status}</small></div>
            <div className={`scl-card-preview${covers.length ? ' has-images' : ''}`}>{privacy ? <Icon size={30} /> : covers.length ? covers.map(url => <img key={url} src={url} alt="" loading="lazy" />) : <><Icon size={24} /><p>{meta.summary || (cloud ? '下载后查看完整内容' : CONTENT_LABELS[meta.kind])}</p></>}</div>
            <strong title={privateProjectName(meta.name, privacy)}>{privateProjectName(meta.name, privacy)}</strong><span className="scl-card-detail">{meta.count} {meta.kind === 'generation' ? '轮创作' : '条消息'} · {meta.assetCount} 个素材</span><span className="scl-card-time" title={new Date(meta.updatedAt).toLocaleString(getUiLocale())}>{new Date(meta.updatedAt).toLocaleDateString(getUiLocale())} · {formatLibraryBytes(meta.bytes)}</span>
        </button>
        <div className="scl-card-actions"><button type="button" disabled={!!progress} onClick={() => showLibraryDialog({ mode: 'open', meta, cloud })}>{cloud ? <Download size={13} /> : <Icon size={13} />}{cloud ? '下载并查看' : '查看存档'}</button>{!cloud && isMediaHostingBackupConfigured() && <button type="button" disabled={!!progress || !!meta.incomplete.length} onClick={() => void upload()} title="备份已保存的版本"><Upload size={13} />备份</button>}<button type="button" className="scl-card-delete" disabled={!!progress} onClick={() => showLibraryDialog({ mode: 'delete', meta, cloud })} aria-label={`删除${cloud ? '云端' : '本地'}存档 ${meta.name}`}><Trash2 size={13} /></button></div>
        {progress && <div className="scl-card-message" role="status">{progress}</div>}{error && <div className="scl-card-message scl-error" role="alert">{error}</div>}
    </div>;
}
