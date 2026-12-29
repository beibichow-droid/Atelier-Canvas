import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, LayoutGrid, Search, X } from 'lucide-react';
import type { ScriptOutput, ScriptSendTarget } from './scriptWriterTransfer';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

const SEND_GROUPS = ['剧本', '设定', '镜头', '分镜图', '视频'] as const;
const PAINT = new Set(['角色', '场景', '道具', '分镜图', '概念图']);
function sendGroup(category: string) {
    if (category === '角色' || category === '场景' || category === '道具') return '设定';
    if (category === '分镜图') return '分镜图';
    if (category === '镜头' || category === '分镜表' || category === '概念图') return '镜头';
    if (category === '视频' || category === '音乐') return '视频';
    return '剧本';
}

export function ScriptWriterSendDialog({ outputs, onClose, onSend, onContinue, selectAll = false }: { onContinue?: () => void; outputs: ScriptOutput[]; onClose: () => void; onSend: (outputs: ScriptOutput[], target: ScriptSendTarget) => void | Promise<void>; selectAll?: boolean }) {
    useUiLanguage();
    const dialog = useRef<HTMLDialogElement>(null);
    const [selected, setSelected] = useState(() => new Set(selectAll ? outputs.map(item => item.id) : outputs.length === 1 ? [outputs[0].id] : []));
    const [focused, setFocused] = useState(outputs[0]?.id);
    const [query, setQuery] = useState('');
    const [group, setGroup] = useState('全部');
    const [target, setTarget] = useState<ScriptSendTarget>('canvas');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => { dialog.current?.showModal(); }, []);
    const visible = outputs.filter(item => (group === '全部' || sendGroup(item.category) === group) && `${item.title} ${item.text}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
    const preview = visible.find(item => item.id === focused) || visible[0];
    const send = async () => {
        const items = outputs.filter(item => selected.has(item.id));
        if (!items.length || busy) return;
        setBusy(true); setError('');
        try { await onSend(items, target); onClose(); }
        catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); }
    };
    return <dialog ref={dialog} className="sw-send-dialog" aria-labelledby="sw-send-title" onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}>
        <header><div><h2 id="sw-send-title">{tUi("选择要发送的内容")}</h2><p>{tUi("勾选剧本、镜头或设定，预览后发送。")}</p></div><button aria-label={tUi("关闭发送窗口")} disabled={busy} onClick={onClose}><X size={18} /></button></header>
        <div className="sw-send-groups" role="tablist" aria-label={tUi("发送分类")}>{[['全部', outputs.length] as const, ...SEND_GROUPS.map(name => [name, outputs.filter(item => sendGroup(item.category) === name).length] as const)].map(([name, count]) => <button key={name} role="tab" aria-selected={group === name} onClick={() => setGroup(name)}>{name}<small>{count}</small></button>)}</div>
        <div className="sw-send-tools"><label className="sw-search"><Search size={14} /><input autoFocus aria-label={tUi("搜索发送内容")} placeholder={tUi("搜索内容")} value={query} onChange={e => setQuery(e.target.value)} /></label><button onClick={() => setSelected(old => { const next = new Set(old); const all = visible.every(item => old.has(item.id)); visible.forEach(item => all ? next.delete(item.id) : next.add(item.id)); return next; })}>{visible.length > 0 && visible.every(item => selected.has(item.id)) ? tUi("取消当前全选") : tUi("全选当前内容")}</button></div>
        <div className="sw-send-body"><div className="sw-send-list">{visible.map(item => <div className={preview?.id === item.id ? 'is-focused' : ''} key={item.id}><label><input type="checkbox" aria-label={tUi("选择 {0}", item.title)} checked={selected.has(item.id)} onChange={() => setSelected(old => { const next = new Set(old); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next; })} /></label><button onClick={() => setFocused(item.id)}><small>{item.category}</small><strong>{item.title}</strong></button></div>)}{!visible.length && <p>{tUi("没有匹配的内容")}</p>}</div><div className="sw-send-preview"><small>{target === 'generation' || (preview && PAINT.has(preview.category)) ? tUi("言绘提示词预览") : tUi("画布文本预览")}</small><pre>{preview ? (target === 'generation' || PAINT.has(preview.category) ? preview.prompt : preview.text) : '选择一项查看内容'}</pre></div></div>
        <footer>{onContinue && <button disabled={busy} onClick={onContinue}>{tUi("以此版本新建剧本")}</button>}<div className="sw-send-target" aria-label={tUi("发送目标")}><button aria-pressed={target === 'canvas'} onClick={() => setTarget('canvas')}><LayoutGrid size={15} />{tUi("画布")}{target === 'canvas' && <Check size={13} />}</button><button aria-pressed={target === 'generation'} onClick={() => setTarget('generation')}><ArrowUpRight size={15} />{tUi("言绘")}{target === 'generation' && <Check size={13} />}</button></div><p>{target === 'canvas' ? tUi("设定和分镜图会建成绘画节点，只写入标签和生图提示词") : tUi("填入言绘新草稿，确认后再生成")}</p><button className="sw-primary" disabled={!selected.size || busy} onClick={() => void send()}>{busy ? tUi("正在发送…") : tUi("发送 {0} 项到{1}", selected.size, target === 'canvas' ? '画布' : '言绘')}</button></footer>
        {error && <p className="sw-send-error" role="alert">{error}</p>}
    </dialog>;
}
