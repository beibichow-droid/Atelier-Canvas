import { RoundedSelect } from '../../components/UI/RoundedSelect';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUp, Check, LoaderCircle, MoreHorizontal, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { renderStudioMarkdown } from '../../utils/studioMarkdown';
import { useProjectMemorySyncStatus } from '../../stores/projectMemoryStore';
import { useStudioContentTheme } from './studioContentTheme';
import { setStudioView } from './studioShellStore';
import { useStudioBots } from './studioBots';
import { askBotMemory, botMemoryView, changeBotMemory, reviewBotMemoryHistory, summarizeBotMemory, type BotMemoryEntry, type BotMemoryOwner } from './studioBotMemory';

const syncLabel = (status: ReturnType<typeof useProjectMemorySyncStatus>) => {
    if (status.error) return '已保留本地镜像，稍后重试同步';
    if (status.pending) return '正在自动保存…';
    if (status.storageMode === 'sqlite') return status.mirrorEnabled ? '已自动保存 · SQLite 与本地缓存对齐' : '已自动保存 · 本地 SQLite';
    if (status.storageMode === 'local-mirror') return '已自动保存 · 本地缓存目录';
    return '已自动保存 · 浏览器本地存储';
};

export function StudioBotMemoryDialog({ owner, onClose }: { owner: BotMemoryOwner; onClose: () => void }) {
    useStudioBots();
    const { vars } = useStudioContentTheme();
    const syncStatus = useProjectMemorySyncStatus();
    const stored = botMemoryView(owner), view = { ...stored, summary: stored.fresh ? stored.summary : undefined }, dialog = useRef<HTMLDialogElement>(null), controller = useRef<AbortController | null>(null);
    const [page, setPage] = useState<'summary' | 'entries'>('summary'), [menu, setMenu] = useState(false), [busy, setBusy] = useState(false), [summarizing, setSummarizing] = useState(false);
    const [error, setError] = useState(''), [query, setQuery] = useState(''), [answer, setAnswer] = useState(''), [confirm, setConfirm] = useState('');
    const [editing, setEditing] = useState<{ id?: string; text: string; topic: string; scope: string } | null>(null);
    const live = useRef(true), pending = useRef(false);
    const refresh = async (force = false, recover = false) => {
        controller.current?.abort(); const request = new AbortController(); controller.current = request;
        setSummarizing(true); setError('');
        try {
            if (recover) await reviewBotMemoryHistory(owner, request.signal);
            const current = botMemoryView(owner);
            // 条目较少且未手动请求重算时直接展示结构化内容，避免打开弹窗就长时间转圈。
            if (force || current.userEntries.length >= 2) {
                await summarizeBotMemory(owner, request.signal, force);
            }
        }
        catch (error) { if (live.current && !request.signal.aborted) setError(String(error)); }
        finally { if (live.current && controller.current === request) setSummarizing(false); }
    };
    useEffect(() => {
        live.current = true; dialog.current?.showModal(); void refresh(false, true);
        return () => { live.current = false; controller.current?.abort(); };
    }, [owner.id]);
    useEffect(() => { if (!confirm) return; const timer = setTimeout(() => setConfirm(''), 3000); return () => clearTimeout(timer); }, [confirm]);
    const act = async (work: () => Promise<void>) => {
        if (pending.current) return; pending.current = true; setBusy(true); setError('');
        try { await work(); } catch (error) { if (live.current) setError(String(error)); }
        finally { pending.current = false; if (live.current) setBusy(false); }
    };
    const forget = (entry: BotMemoryEntry) => {
        if (confirm !== entry.id) { setConfirm(entry.id); return; }
        void act(async () => { await changeBotMemory(owner, { op: 'remove', id: entry.id, scope: entry.owner === 'team' ? 'team' : owner.group ? 'group' : 'own' }); setConfirm(''); await refresh(); });
    };
    const ask = () => void act(async () => {
        const asked = query.trim(); if (!asked) return;
        controller.current?.abort(); const request = new AbortController(); controller.current = request;
        const result = await askBotMemory(owner, asked, request.signal);
        if (!live.current) return;
        setQuery(''); setAnswer(result.reply + (result.changes.length ? `\n${result.changes.map(change => `${change.saved ? change.op === 'remove' ? '已忘记' : change.op === 'edit' ? '已更新' : '已保存' : '未修改'}：${change.text}${change.error ? `（${change.error}）` : ''}`).join('\n')}` : ''));
        await refresh();
    });
    const openZhixu = () => { onClose(); setStudioView('memory'); };
    return createPortal(<dialog ref={dialog} style={vars as React.CSSProperties} className="studio-bot-memory-dialog" aria-label={`${owner.name}的记忆摘要`} onCancel={event => { event.preventDefault(); if (menu) setMenu(false); else onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
        <header>{page === 'entries' && <button type="button" aria-label="返回记忆摘要" onClick={() => { setPage('summary'); setEditing(null); }}><ArrowLeft size={18} /></button>}<strong>{page === 'summary' ? '记忆摘要' : '已保存的记忆'}</strong><span>{owner.name}{view.summary?.at ? ` · 更新于 ${new Date(view.summary.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` : ''}</span><div className="studio-bot-memory-menu"><button type="button" aria-label="记忆管理菜单" aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreHorizontal size={18} /></button>{menu && <div role="menu"><button type="button" role="menuitem" onClick={() => { setMenu(false); setPage('entries'); }}>查看和管理全部记忆</button><button type="button" role="menuitem" disabled={busy || summarizing} onClick={() => { setMenu(false); void refresh(true, true); }}>重新整理摘要</button><button type="button" role="menuitem" onClick={() => { setMenu(false); openZhixu(); }}>在知序中查看全部</button></div>}</div><button type="button" aria-label="关闭记忆摘要" onClick={onClose}><X size={18} /></button></header>
        <div className="studio-bot-memory-body">
            {view.pendingExperiences > 0 && <button type="button" className="studio-bot-memory-pending" onClick={openZhixu}><Sparkles size={14} /><span>发现 {view.pendingExperiences} 条重复纠正 / 新经验待确认</span><small>去知序确认</small></button>}
            {page === 'summary' ? !view.entries.length ? <div className="studio-bot-memory-empty"><strong>{summarizing ? '正在整理对话记忆…' : '还没有保存偏好或约定'}</strong><p>{owner.group ? '群里的长期约定和共同事实会自动保存在这里，供成员在本群中使用。' : `${owner.name} 会自动记住你的长期偏好、决定和明确要求记住的事情。你也可以在下面直接告诉它。`}</p></div> : <>
                {summarizing && <p className="studio-bot-memory-status"><LoaderCircle size={15} className="studio-bot-spin" />{view.summary ? '正在更新摘要…' : '正在整理记忆摘要…'}</p>}
                {view.summary ? <div className="studio-bot-memory-markdown" dangerouslySetInnerHTML={{ __html: renderStudioMarkdown(view.summary.text) }} /> : <>
                    <section className="studio-bot-memory-group">
                        <h3>已学到的偏好与约定<small>{view.userEntries.length} 条</small></h3>
                        {view.userEntries.length ? view.userEntries.map(entry => <div className="studio-bot-memory-entry" key={entry.id}><div>{entry.topic && <small>{entry.topic}</small>}<p>{entry.text}</p><small>{entry.by} · {entry.source}</small></div></div>) : <p className="studio-bot-memory-status">对话中提到的长期偏好、风格要求和约定会自动保存在这里。</p>}
                    </section>
                    {view.dutyEntries.length > 0 && <section className="studio-bot-memory-group is-duty">
                        <h3>当前职责<small>随设置自动同步</small></h3>
                        {view.dutyEntries.map(entry => <p key={entry.id} className="studio-bot-memory-duty">{entry.text}</p>)}
                    </section>}
                </>}
                {!view.fresh && !summarizing && view.userEntries.length >= 2 && <p className="studio-bot-memory-status">记忆已有更新，可从菜单重新整理摘要。</p>}
            </> : <>
                <button type="button" className="studio-bot-memory-add" disabled={busy} onClick={() => setEditing({ text: '', topic: '', scope: owner.group ? 'group' : 'own' })}><Plus size={16} />新增记忆</button>
                {editing && <form className="studio-bot-memory-editor" onSubmit={event => { event.preventDefault(); void act(async () => { await changeBotMemory(owner, { op: editing.id ? 'edit' : 'add', ...editing }); setEditing(null); await refresh(); }); }}><textarea aria-label="记忆内容" autoFocus maxLength={300} rows={3} value={editing.text} onChange={event => setEditing({ ...editing, text: event.target.value })} /><div><RoundedSelect aria-label="记忆范围" disabled={!!editing.id} value={editing.scope} onValueChange={selectedValue => setEditing({ ...editing, scope: selectedValue })}>{owner.group ? <option value="group">本群记忆</option> : <><option value="own">此 Bot 的记忆</option><option value="team">团队共享</option></>}</RoundedSelect><input aria-label="记忆分类" placeholder="分类（可选）" maxLength={48} value={editing.topic} onChange={event => setEditing({ ...editing, topic: event.target.value })} /></div><footer><button type="button" onClick={() => setEditing(null)}>取消</button><button type="submit" disabled={busy || !editing.text.trim()}>保存</button></footer></form>}
                {(owner.group ? [{ key: `group:${owner.id}`, label: '群记忆' }] : [{ key: `bot:${owner.id}`, label: `${owner.name} 的记忆` }, { key: 'team', label: '团队共享' }]).map(section => <section key={section.key}><h3>{section.label}<small>{view.entries.filter(entry => entry.owner === section.key).length} 条</small></h3>{view.entries.filter(entry => entry.owner === section.key).map(entry => <div className="studio-bot-memory-entry" key={entry.id}><div>{entry.source === 'Bot 职责设置' ? <small>职责同步</small> : entry.topic && <small>{entry.topic}</small>}<p>{entry.text}</p><small>{entry.by} · {entry.source}{entry.at ? ` · ${new Date(entry.at).toLocaleDateString('zh-CN')}` : ''}</small></div><button type="button" aria-label={`编辑记忆 ${entry.text}`} disabled={busy} onClick={() => setEditing({ id: entry.id, text: entry.text, topic: entry.topic || '', scope: entry.owner === 'team' ? 'team' : owner.group ? 'group' : 'own' })}><Pencil size={14} /></button><button type="button" aria-label={`删除记忆 ${entry.text}`} disabled={busy} onClick={() => forget(entry)}>{confirm === entry.id ? '确认删除' : <Trash2 size={14} />}</button></div>)}{!view.entries.some(entry => entry.owner === section.key) && <p className="studio-bot-memory-status">还没有保存内容</p>}</section>)}
            </>}
            {answer && <div className="studio-bot-memory-answer" role="status">{answer}</div>}{(error || view.error) && <div className="studio-bot-memory-error" role="alert">{error || view.error}<button type="button" disabled={busy || summarizing} onClick={() => void refresh(false, true)}>重试摘要</button></div>}
        </div>
        <div className="studio-bot-memory-sync" title={syncStatus.dbPath || undefined}>{syncStatus.pending ? <LoaderCircle size={12} className="studio-bot-spin" /> : <Check size={12} />}<span>{syncLabel(syncStatus)}</span></div>
        <form className="studio-bot-memory-ask" onSubmit={event => { event.preventDefault(); ask(); }}><textarea aria-label={`询问或更新${owner.name}的记忆`} placeholder="询问或更新（自动保存到知序与本地缓存）" value={query} rows={1} maxLength={2000} disabled={busy} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); ask(); } }} /><button type="submit" aria-label="发送记忆询问" disabled={busy || !query.trim()}>{busy ? <LoaderCircle className="studio-bot-spin" size={18} /> : <ArrowUp size={18} />}</button></form>
    </dialog>, document.body);
}
