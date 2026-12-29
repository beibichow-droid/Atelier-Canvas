import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Archive, Cloud, Download, LoaderCircle, X } from 'lucide-react';
import { getLibraryDialog, showLibraryDialog, subscribeLibraryDialog } from './contentLibraryDialogStore';
import { deleteLocalLibrary, listLocalLibrary, readLibraryRecord } from './contentLibraryDb';
import { deleteCloudLibrary, downloadLibrary, saveLocalContent, uploadLibrary } from './contentLibraryStore';
import { unpackLibraryMedia } from './contentLibraryMedia';
import { CONTENT_LABELS, formatLibraryBytes, type LibraryRecord } from './contentLibraryTypes';
import { isMediaHostingBackupConfigured } from '../../utils/mediaHostingBackupStorage';
import { toastSuccess } from '../../utils/toastStore';
import { goStudioHome } from './studioShellStore';
import { setStudioHomeProductMode } from './studioHomeMode';
import './studioContentLibrary.css';

export function StudioContentLibraryDialog() {
    const request = useSyncExternalStore(subscribeLibraryDialog, getLibraryDialog, getLibraryDialog);
    return request ? <LibraryDialog key={request.mode === 'save' ? `save:${request.source.sourceId}` : `${request.mode}:${request.meta.id}`} request={request} /> : null;
}
function LibraryDialog({ request }: { request: NonNullable<ReturnType<typeof getLibraryDialog>> }) {
    const [name, setName] = useState(request.mode === 'save' ? request.source.name : request.meta.name);
    const [cloud, setCloud] = useState(isMediaHostingBackupConfigured);
    const [copy, setCopy] = useState(false);
    const [files, setFiles] = useState(false);
    const [existing, setExisting] = useState(false);
    const [record, setRecord] = useState<LibraryRecord | null>(null);
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState('');
    const [error, setError] = useState('');
    const [urls, setUrls] = useState<Record<string, string>>({});
    const dialog = useRef<HTMLDivElement>(null);
    const kind = request.mode === 'save' ? request.source.kind : request.meta.kind;
    useEffect(() => {
        const focus = document.activeElement as HTMLElement | null;
        dialog.current?.querySelector<HTMLElement>('input, button')?.focus();
        return () => { if (focus?.isConnected) focus.focus(); };
    }, []);
    useEffect(() => {
        let active = true;
        if (request.mode === 'save') void listLocalLibrary().then(items => {
            if (active) setExisting(items.some(item => item.kind === kind && item.sourceId === request.source.sourceId));
        }).catch(error => { if (active) setError(String(error)); });
        else if (request.mode === 'open') {
            setBusy(true); setProgress('读取存档');
            void (request.cloud ? downloadLibrary(request.meta, setProgress) : readLibraryRecord(request.meta.id))
                .then(value => { if (active) setRecord(value); })
                .catch(error => { if (active) setError(error instanceof Error ? error.message : String(error)); })
                .finally(() => { if (active) { setBusy(false); setProgress(''); } });
        }
        return () => { active = false; };
    }, [request, kind]);
    useEffect(() => {
        if (!record) return;
        const next: Record<string, string> = {};
        for (const asset of record.assets) if (record.blobs[asset.id]) next[`library-media:${asset.id}`] = URL.createObjectURL(record.blobs[asset.id]);
        setUrls(next);
        return () => Object.values(next).forEach(url => URL.revokeObjectURL(url));
    }, [record]);
    const close = () => { if (!busy) showLibraryDialog(null); };
    const perform = async (action: () => Promise<void>) => {
        if (busy) return;
        setBusy(true); setError('');
        try { await action(); }
        catch (error) { setError(error instanceof Error ? error.message : String(error)); }
        finally { setBusy(false); setProgress(''); }
    };
    const save = () => perform(async () => {
        if (request.mode !== 'save') return;
        setProgress('收集当前会话');
        const captured = await request.source.capture(files);
        let saved: LibraryRecord;
        try { saved = await saveLocalContent(captured.content, name, { copy, sourceStamp: captured.sourceStamp, progress: setProgress }); }
        finally { if (captured.content.kind === 'harness') captured.content.files.forEach(file => { if (file.url.startsWith('blob:')) URL.revokeObjectURL(file.url); }); }
        setRecord(saved);
        if (saved.meta.incomplete.length) throw new Error(`本地已保存，但有 ${saved.meta.incomplete.length} 项素材无法读取；请检查原素材后重新保存。此存档尚不能备份或恢复。`);
        if (cloud) {
            try { await uploadLibrary(saved.meta.id, setProgress); }
            catch (error) { throw new Error(`本地已保存，云端备份失败：${error instanceof Error ? error.message : String(error)}`); }
        }
        toastSuccess(cloud ? '已保存到项目库并完成云端备份' : '已保存到本地项目库');
        showLibraryDialog(null);
    });
    const restore = () => perform(async () => {
        if (!record) return;
        setProgress('恢复素材与会话');
        const content = await unpackLibraryMedia(record);
        if (content.kind === 'chat') {
            const { importStudioHomeChat } = await import('./studioHomeChat');
            importStudioHomeChat(content, record.meta.name); setStudioHomeProductMode('chat'); goStudioHome(false);
        } else if (content.kind === 'harness') {
            const { pickLocalSkillDirectory } = await import('../../utils/localSkillWorkspace');
            const root = await pickLocalSkillDirectory();
            if (!root) return;
            const { importStudioHomeHarness } = await import('./studioHomeLocalSkill');
            if (content.files.length) content.messages.push({ id: crypto.randomUUID(), role: 'assistant', timestamp: Date.now(), content: '此存档包含以下生成文件，可下载后放入当前工作区。原工作区路径仅作为历史记录保留。', files: content.files.map(file => ({ name: file.name, url: file.url, _documentAssetId: file.url.replace('local-asset://', '') })) });
            await importStudioHomeHarness(content, record.meta.name, root); goStudioHome(false);
        } else {
            const { openLibraryGeneration } = await import('./contentLibraryGenerationBridge');
            await openLibraryGeneration(content, record.meta.name);
        }
        toastSuccess('已恢复为新会话'); showLibraryDialog(null);
    });
    const remove = () => perform(async () => {
        if (request.mode !== 'delete') return;
        if (request.cloud) await deleteCloudLibrary(request.meta); else await deleteLocalLibrary(request.meta.id);
        toastSuccess(request.cloud ? '已删除云端存档' : '已删除本地存档'); showLibraryDialog(null);
    });
    const retry = () => perform(async () => {
        if (!record) return;
        await uploadLibrary(record.meta.id, setProgress); toastSuccess('云端备份完成'); showLibraryDialog(null);
    });
    const content = record?.content;
    const download = async (token: string, fileName: string) => {
        const blob = record?.blobs[token.slice('library-media:'.length)];
        if (!blob) { setError('此文件未包含在存档中'); return; }
        await perform(async () => {
            const { isTauriEnvironment } = await import('../../utils/tauriProxy');
            if (isTauriEnvironment()) {
                const { saveToDisk } = await import('../../utils/nativeStore');
                await saveToDisk(blob, fileName.split(/[\\/]/).pop() || '存档文件');
                toastSuccess('文件已保存到下载目录');
            } else {
                const link = document.createElement('a'); link.href = urls[token]; link.download = fileName.split(/[\\/]/).pop() || '存档文件'; link.click();
            }
        });
    };
    return <div className="scl-overlay" onPointerDown={event => { if (event.target === event.currentTarget) close(); }} onKeyDown={event => {
        if (event.key === 'Escape') { event.stopPropagation(); close(); }
        if (event.key === 'Tab') {
            const items = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href], summary, [tabindex="0"]') || [])];
            const first = items[0]; const last = items[items.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
    }}>
        <div className={`scl-dialog${request.mode === 'open' ? ' scl-dialog--preview' : ''}`} ref={dialog} role="dialog" aria-modal="true" aria-labelledby="scl-title" aria-busy={busy}>
            <header><span className="scl-symbol"><Archive size={20} /></span><div><small>{CONTENT_LABELS[kind]} · 项目库</small><h2 id="scl-title">{request.mode === 'save' ? existing ? '更新保存内容' : '保存到项目库' : request.mode === 'delete' ? `删除${request.cloud ? '云端' : '本地'}存档` : name}</h2></div><button type="button" className="scl-close" onClick={close} disabled={busy} aria-label="关闭"><X size={19} /></button></header>
            <div className="scl-dialog-body">
                {request.mode === 'save' ? <form id="scl-save" onSubmit={event => { event.preventDefault(); void save(); }}>
                    <label className="scl-field">内容名称<input value={name} maxLength={100} required onChange={event => setName(event.target.value)} disabled={busy} /></label>
                    <div className="scl-scope"><strong>保存范围</strong><p>{kind === 'generation' ? '当前选中的创作会话：全部轮次、图片与视频原文件、参考素材、生成参数和当前草稿。' : kind === 'harness' ? '当前会话：完整消息、附件、工具记录、生成结果和任务检查点。OSS 上的图片和视频只保存链接。' : '当前会话：完整消息、引用内容、附件和模型选择。'}</p></div>
                    <label className="scl-check"><input type="checkbox" checked={cloud} disabled={busy || !isMediaHostingBackupConfigured()} onChange={event => setCloud(event.target.checked)} /><span><strong>同时备份到云端</strong><small>{isMediaHostingBackupConfigured() ? '使用现有图床 / OSS 配置，按内容类型独立保存' : '请先在设置中配置图床 / OSS；当前可保存到本地'}</small></span><Cloud size={17} /></label>
                    {kind === 'harness' && <label className="scl-check"><input type="checkbox" checked={files} disabled={busy} onChange={event => setFiles(event.target.checked)} /><span><strong>包含本会话创建的文件</strong><small>仅收集有创建记录的文件；恢复后可单独下载</small></span></label>}
                    {existing && <label className="scl-check"><input type="checkbox" checked={copy} disabled={busy} onChange={event => setCopy(event.target.checked)} /><span>另存为副本，保留之前的存档</span></label>}
                    <p className="scl-hint">保存此刻的内容；后续新消息或生成结果可再次更新保存。</p>
                </form> : request.mode === 'delete' ? <p>删除「{name}」的{request.cloud ? '云端' : '本地'}存档？原会话、画布和{request.cloud ? '本地' : '云端'}内容会继续保留。</p> : <>
                    {record && <p className="scl-hint">{record.meta.count} {kind === 'generation' ? '轮创作' : '条消息'} · {record.meta.assetCount} 个素材 · {formatLibraryBytes(record.meta.bytes)}<br />恢复将创建新会话，运行中的任务不会自动重跑。</p>}
                    {content && content.kind !== 'generation' && <div className="scl-transcript">{content.messages.map((message, index) => <article key={`${message.id}:${index}`}><small>{message.role === 'user' ? '你' : '助手'}</small>{message.quotedFrom && <details><summary>引用内容</summary><pre>{JSON.stringify(message.quotedFrom, null, 2)}</pre></details>}<p>{message.content}</p>{message.files?.map((file, index) => file.url && urls[file.url] ? <a key={index} href={urls[file.url]} onClick={event => { event.preventDefault(); void download(file.url!, file.name); }}>{file.name}</a> : <span key={index}>{file.name}</span>)}{'toolSteps' in message && message.toolSteps && <details><summary>工具记录</summary><pre>{JSON.stringify(message.toolSteps, null, 2)}</pre></details>}</article>)}</div>}
                    {content?.kind === 'generation' && <div className="scl-scope"><strong>当前草稿</strong><p>{content.draft.prompt || '（空草稿）'}</p><small>{content.draft.model} · {content.draft.ratio} · {content.draft.resolution}</small></div>}
                    {record && <div className="scl-media-grid">{record.assets.map(asset => asset.mime.startsWith('image/') ? <img key={asset.id} src={urls[`library-media:${asset.id}`]} alt="存档图片" loading="lazy" /> : asset.mime.startsWith('video/') ? <video key={asset.id} src={urls[`library-media:${asset.id}`]} controls preload="metadata" /> : null)}</div>}
                    {content?.kind === 'harness' && content.files.map(file => <a className="scl-file" key={file.name} href={urls[file.url]} onClick={event => { event.preventDefault(); void download(file.url, file.name); }}><Download size={14} />{file.name}</a>)}
                    {content?.kind === 'harness' && Object.keys(content.executions).length > 0 && <details><summary>完整工具输出</summary>{Object.entries(content.executions).map(([id, text]) => <pre key={id}>{text}</pre>)}</details>}
                </>}
                {progress && <p className="scl-progress" role="status"><LoaderCircle size={15} className="studio-spin" />{progress}</p>}
                {error && <p className="scl-error" role="alert">{error}</p>}
            </div>
            <footer><button type="button" onClick={close} disabled={busy}>{request.mode === 'open' ? '关闭' : '取消'}</button>
                {request.mode === 'save' ? <>{record && error && !record.meta.incomplete.length && cloud && <button type="button" onClick={() => void retry()} disabled={busy}>重试备份</button>}<button className="scl-primary" type="submit" form="scl-save" disabled={busy || !name.trim()}>{busy ? '正在保存…' : existing && !copy ? '更新保存' : '保存内容'}</button></>
                    : request.mode === 'delete' ? <button type="button" className="scl-danger" disabled={busy} onClick={() => void remove()}>删除存档</button>
                    : <button type="button" className="scl-primary" disabled={busy || !record || !!record.meta.incomplete.length} onClick={() => void restore()}>{kind === 'harness' ? '选择工作区并恢复' : '恢复并打开'}</button>}
            </footer>
        </div>
    </div>;
}
