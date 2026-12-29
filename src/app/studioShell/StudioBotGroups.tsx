import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUp, Brain, ChevronRight, Plus, Settings2, Users, X } from 'lucide-react';
import { BotAvatar } from './StudioBotAvatar';
import { CreateBotForm } from './StudioBotForms';
import { botConversationTitle, botTaskChatId, configureBotConversation, configureBotSidebar, createBotConversation, deleteBotConversation, directBotChatId, getStudioBots, updateStudioBots, useStudioBots, type BotConversation } from './studioBots';
import { sendBotTask } from './studioBotRuntime';
import { StudioBotMemoryDialog } from './StudioBotMemoryDialog';
import { botMemoryView } from './studioBotMemory';
import { StudioBotWorkspacePicker } from './StudioBotWorkspacePicker';
import { StudioBotSelect } from './StudioBotSelect';
import { LOCAL_SKILL_PERMISSION_OPTIONS } from '../../utils/localSkillPermission';
import { toastError } from '../../utils/toastStore';

export function StudioBotRecipients({ group: startGroup, onClose, onOpen, onCreatedBot }: { group: boolean; onClose: () => void; onOpen: (id: string) => void; onCreatedBot?: (id: string) => void }) {
    const state = useStudioBots(), input = useRef<HTMLInputElement>(null), created = useRef('');
    const [group, setGroup] = useState(startGroup), [members, setMembers] = useState<string[]>([]), [admin, setAdmin] = useState('');
    const [query, setQuery] = useState(''), [message, setMessage] = useState(''), [index, setIndex] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState(''), [newBot, setNewBot] = useState<string | null>(null);
    const pending = useRef(false);
    const pick = (id: string) => {
        if (!group) { onOpen(directBotChatId(id)); return; }
        setMembers(ids => [...ids, id]); if (!admin) setAdmin(id); setQuery(''); setIndex(0); input.current?.focus();
    };
    const remove = (id: string) => { setMembers(ids => ids.filter(member => member !== id)); if (id === admin) setAdmin(''); input.current?.focus(); };
    const choices = [
        ...(!group && !query ? [{ id: 'new', name: '新建 Bot', action: () => setNewBot(''), icon: <Plus size={19} /> }, { id: 'group', name: '新建群聊', action: () => { setGroup(true); setIndex(0); input.current?.focus(); }, icon: <Users size={19} /> }] : []),
        ...state.profiles.filter(bot => !members.includes(bot.id) && `${bot.name} ${bot.role}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map(bot => ({ id: bot.id, name: bot.name, action: () => pick(bot.id), icon: <BotAvatar look={bot.avatar} size={26} /> })),
        ...(query.trim() && !state.profiles.some(bot => bot.name.toLocaleLowerCase() === query.trim().toLocaleLowerCase()) ? [{ id: 'new-named', name: `新建 Bot「${query.trim()}」`, action: () => setNewBot(query.trim()), icon: <Plus size={19} /> }] : []),
    ];
    const active = Math.min(index, Math.max(0, choices.length - 1));
    useEffect(() => { const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented && newBot === null) onClose(); }; document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key); }, [onClose, newBot]);
    const create = async () => {
        if (pending.current || members.length < 2 || !admin) return;
        pending.current = true; setBusy(true); setError('');
        try {
            const id = created.current || await createBotConversation([admin, ...members.filter(id => id !== admin)], admin); created.current = id;
            if (message.trim()) {
                updateStudioBots({ drafts: { ...getStudioBots().drafts, [id]: message } });
                await sendBotTask(admin, message, [], id);
            }
            onOpen(id);
        } catch (failure) { setError(String(failure)); }
        finally { pending.current = false; setBusy(false); }
    };
    if (newBot !== null) return <CreateBotForm initialName={newBot} onClose={() => setNewBot(null)} onCreated={id => { setNewBot(null); if (group) pick(id); else if (onCreatedBot) onCreatedBot(id); else onOpen(directBotChatId(id)); }} />;
    return <main className="studio-bot-recipient-page" aria-label="新建对话">
        <div className="studio-bot-recipient-bar"><span>发给：</span>{members.map(id => { const bot = state.profiles.find(bot => bot.id === id)!; return <span className="studio-bot-recipient-chip" key={id}><button type="button" title="设为管理员" disabled={busy || !!created.current} onClick={() => setAdmin(id)}><BotAvatar look={bot.avatar} size={22} chief={id === admin} />{bot.name}</button><button type="button" aria-label={`移除收件人 ${bot.name}`} disabled={busy || !!created.current} onClick={() => remove(id)}><X size={12} /></button></span>; })}
            <input ref={input} autoFocus aria-label="群聊收件人" placeholder={group && !admin ? '选择群管理员…' : '和谁聊…'} disabled={busy || !!created.current} value={query} onChange={event => { setQuery(event.target.value); setIndex(0); }} onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setIndex((active + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % Math.max(choices.length, 1)); }
                if (event.key === 'Enter' && choices[active]) { event.preventDefault(); choices[active].action(); }
                if (event.key === 'Backspace' && !query && members.length) remove(members.at(-1)!);
            }} />{group && <button type="button" className="is-primary" disabled={busy || members.length < 2 || !admin} onClick={() => void create()}>{busy ? '正在创建…' : created.current ? '继续打开群聊' : '新建群聊'}</button>}<button type="button" className="studio-bot-icon-button" aria-label="关闭新建对话" onClick={onClose}><X size={17} /></button>
        </div>
        {!created.current && <div className="studio-bot-recipient-options" role="listbox" aria-label="选择收件人">{choices.map((choice, i) => <button type="button" role="option" aria-selected={active === i} key={choice.id} disabled={busy} onMouseDown={event => event.preventDefault()} onPointerMove={() => setIndex(i)} onClick={choice.action}>{choice.icon}<span>{choice.name}</span>{group && !choice.id.startsWith('new') && <small>{admin ? '加入群聊' : '设为管理员'}</small>}</button>)}{!choices.length && <p>输入名字来新建 Bot</p>}</div>}
        <div className="studio-bot-recipient-spacer" />
        {error && <p role="alert" className="studio-bot-form-error">{error}</p>}
        {group && <form className="studio-bot-new-message" onSubmit={event => { event.preventDefault(); void create(); }}><textarea aria-label="新群聊的第一条消息" rows={2} placeholder="写下共同目标，也可以先创建群聊…" value={message} disabled={busy} onChange={event => setMessage(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void create(); } }} /><button type="submit" className="studio-bot-send" aria-label="创建群聊并发送" disabled={busy || !message.trim() || members.length < 2 || !admin}><ArrowUp size={17} /></button></form>}
    </main>;
}

function GroupToggle({ label, hint, checked, onChange, disabled }: { label: string; hint: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
    return <button type="button" className="studio-bot-group-toggle" role="switch" aria-label={label} aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}><span>{label}<small>{hint}</small></span><i /></button>;
}

export function StudioBotGroupPanel({ chat, initialSection, busy, onClose, onBot }: { chat: BotConversation; initialSection: 'details' | 'settings'; busy: boolean; onClose: () => void; onBot: (id: string) => void }) {
    const state = useStudioBots(), panel = useRef<HTMLElement>(null);
    const [section, setSection] = useState<'details' | 'settings'>(initialSection), [adding, setAdding] = useState(false), [confirm, setConfirm] = useState(false);
    const [memoryOpen, setMemoryOpen] = useState(false);
    const [name, setName] = useState(chat.customTitle === false ? '' : chat.title);
    const members = chat.memberIds.map(id => state.profiles.find(bot => bot.id === id)).filter((bot): bot is NonNullable<typeof bot> => !!bot), admin = members.find(bot => bot.id === chat.adminId);
    const update = (patch: Parameters<typeof configureBotConversation>[1]) => { try { configureBotConversation(chat.id, patch); } catch (error) { toastError(String(error)); } };
    const sidebar = (patch: Parameters<typeof configureBotSidebar>[1]) => { try { configureBotSidebar(chat.id, patch); if (patch.hidden) onClose(); } catch (error) { toastError(String(error)); } };
    const runs = state.tasks.filter(task => botTaskChatId(task) === chat.id).flatMap(task => task.runs), calls = runs.flatMap(run => run.modelCalls || []), tokens = calls.reduce((total, call) => total + (call.outputTokens || 0), 0);
    useEffect(() => {
        const previous = document.activeElement as HTMLElement; panel.current?.focus({ preventScroll: true });
        const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[data-bot-workspace-menu], .studio-bot-select-menu, dialog[open]')) onClose(); };
        document.addEventListener('keydown', key); return () => { document.removeEventListener('keydown', key); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
    }, [onClose]);
    useEffect(() => { if (!confirm) return; const timer = setTimeout(() => setConfirm(false), 5000); return () => clearTimeout(timer); }, [confirm]);
    return <aside ref={panel} tabIndex={-1} className="studio-bot-settings studio-bot-group-panel" aria-label="群聊详情面板"><header>{section !== 'details' ? <button type="button" className="studio-bot-icon-button" aria-label="返回群聊详情" onClick={() => setSection('details')}><ArrowLeft size={17} /></button> : <span />}<strong>{section === 'settings' ? '群设置' : ''}</strong><div>{section === 'details' && <button type="button" className="studio-bot-icon-button" aria-label="编辑群设置" onClick={() => setSection('settings')}><Settings2 size={16} /></button>}<button type="button" className="studio-bot-icon-button" aria-label="关闭群聊详情" onClick={onClose}><X size={17} /></button></div></header>
        <div className="studio-bot-settings-scroll"><div className="studio-bot-settings-avatar"><div className="studio-bot-group-preview">{members.slice(0, 4).map(bot => <BotAvatar key={bot.id} look={bot.avatar} size={45} chief={bot.id === chat.adminId} />)}</div><strong>{botConversationTitle(chat)}</strong><span>{members.length} 位成员 · {admin ? `管理员 ${admin.name}` : '无管理员'}</span></div>
            <div className="studio-bot-detail-sections">{section === 'details' ? <>
                <p className="studio-bot-group-notice">{chat.announcement || '在群设置里添加群公告'}</p><section><h3>成员 · {members.length}</h3><div className="studio-bot-group-card">{members.map(bot => <button type="button" className="studio-bot-group-person" key={bot.id} onClick={() => onBot(bot.id)}><BotAvatar look={bot.avatar} size={30} /><span>{bot.name}<small>{bot.role}</small></span>{bot.id === chat.adminId && <small>管理员</small>}</button>)}</div></section>
                <section><h3>谁来回答</h3><p>{chat.replyMode === 'everyone' || !admin ? '所有人' : '管理员主持'}</p></section>
                <section><h3>记忆</h3><button type="button" className="studio-bot-detail-row" onClick={() => setMemoryOpen(true)}><Brain size={15} /><span>{botMemoryView({ id: chat.id, name: botConversationTitle(chat), group: true }).entries.length ? `${botMemoryView({ id: chat.id, name: botConversationTitle(chat), group: true }).entries.length} 条记忆` : '还没有保存内容'}</span><small>管理</small><ChevronRight size={14} /></button></section>
                <section><h3>用量</h3><p className="studio-bot-muted">{calls.length ? `${calls.filter(call => call.endedAt).length} 次模型调用${tokens ? ` · 已报告输出 ${tokens.toLocaleString()} tok` : ' · 暂无 token 报告'}` : '尚未产生模型用量'}</p></section>
            </> : <>
                <fieldset disabled={busy}><section><h3>资料</h3><div className="studio-bot-group-card"><label>名字<input aria-label="群聊名称" maxLength={60} value={name} placeholder="按成员命名" onChange={event => setName(event.target.value)} onBlur={() => update({ title: name })} /></label><small>留空就按成员命名。</small><label>群公告<textarea aria-label="群公告" rows={4} maxLength={2000} placeholder="每位成员发言前都会读到的共同说明…" value={chat.announcement || ''} onChange={event => update({ announcement: event.target.value })} /></label></div></section>
                <section><h3>谁来回答</h3><div className="studio-bot-group-card"><div className="studio-bot-permissions" role="group" aria-label="群聊回答方式">{(['admin', 'everyone'] as const).map(mode => <button type="button" key={mode} disabled={mode === 'admin' && !admin} aria-pressed={(admin ? chat.replyMode || 'admin' : 'everyone') === mode} onClick={() => update({ replyMode: mode })}>{mode === 'admin' ? '管理员主持' : '所有人'}</button>)}</div><small>{chat.replyMode === 'everyone' || !admin ? '成员依次回答，管理员优先。' : '普通消息先给管理员，由管理员安排其他成员。'}@ 提及始终指定由谁回答。</small></div></section>
                <section><h3>工作文件夹</h3><div className="studio-bot-group-card"><StudioBotSelect label="群聊文件夹模式" value={chat.rootPath ? 'shared' : 'own'} onSelect={value => update({ rootPath: value === 'own' ? undefined : state.rootPath || members.find(bot => bot.rootPath)?.rootPath })} options={[{ value: 'own', label: '各 Bot 自己的文件夹' }, ...(state.rootPath || members.some(bot => bot.rootPath) ? [{ value: 'shared', label: '共用工作文件夹' }] : [])]} /><StudioBotWorkspacePicker rootPath={chat.rootPath || ''} showLabel disabled={busy} onSelect={rootPath => update({ rootPath })} /></div></section>
                <section><h3>权限</h3><div className="studio-bot-group-card"><GroupToggle label="全员统一" hint="在这个群里代替各成员自己的权限。" checked={!!chat.permission} onChange={checked => update({ permission: checked ? state.permission : undefined })} />{chat.permission && <StudioBotSelect label="群聊统一权限" value={chat.permission} onSelect={permission => update({ permission: permission as typeof state.permission })} options={LOCAL_SKILL_PERMISSION_OPTIONS.map(option => ({ value: option.value, label: option.title }))} />}</div></section>
                <section><h3>成员 · {members.length}</h3><div className="studio-bot-group-card">{members.map(bot => <div className="studio-bot-group-person" key={bot.id}><button type="button" onClick={() => onBot(bot.id)}><BotAvatar look={bot.avatar} size={26} />{bot.name}</button>{bot.id === chat.adminId && <small>管理员</small>}<button type="button" className="studio-bot-text-button" onClick={() => update({ adminId: bot.id === chat.adminId ? '' : bot.id })}>{bot.id === chat.adminId ? '取消' : '设为管理员'}</button>{members.length > 2 && <button type="button" className="studio-bot-icon-button" aria-label={`移出群聊 ${bot.name}`} onClick={() => update({ memberIds: chat.memberIds.filter(id => id !== bot.id), adminId: bot.id === chat.adminId ? '' : chat.adminId })}><X size={12} /></button>}</div>)}
                    {adding ? <>{state.profiles.filter(bot => !chat.memberIds.includes(bot.id)).map(bot => <button type="button" className="studio-bot-group-person" key={bot.id} onClick={() => { update({ memberIds: [...chat.memberIds, bot.id] }); setAdding(false); }}><BotAvatar look={bot.avatar} size={24} /><span>{bot.name}</span><Plus size={14} /></button>)}<button type="button" className="studio-bot-text-button" onClick={() => setAdding(false)}>取消添加</button></> : state.profiles.some(bot => !chat.memberIds.includes(bot.id)) && <button type="button" className="studio-bot-text-button" onClick={() => setAdding(true)}><Plus size={15} />添加成员</button>}
                </div></section></fieldset>
                <section><h3>侧栏</h3><div className="studio-bot-group-card"><GroupToggle label="群聊置顶" hint="排在其他对话上面。" checked={!!chat.pinned} onChange={pinned => sidebar({ pinned })} /><GroupToggle label="从侧栏隐藏群聊" hint="仍然可以搜索到。" checked={!!chat.hidden} onChange={hidden => sidebar({ hidden })} /></div></section>
                <section><h3>管理</h3><button type="button" disabled={busy} className="studio-bot-group-delete" onClick={() => { if (!confirm) { setConfirm(true); return; } void deleteBotConversation(chat.id).then(onClose).catch(error => toastError(String(error))); }}>{confirm ? '再次点击，删除此群聊' : '删除群聊'}<small>删除群聊及其聊天记录，成员仍留在团队里。</small></button></section>
            </>}</div>
        </div><footer>{busy ? '任务运行中，完成后可修改配置' : '设置自动保存，下次消息生效'}</footer>
        {memoryOpen && <StudioBotMemoryDialog owner={{ id: chat.id, name: botConversationTitle(chat), group: true }} onClose={() => setMemoryOpen(false)} />}
    </aside>;
}
