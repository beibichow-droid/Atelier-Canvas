import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BellDot, CheckCheck, Copy, CopyPlus, EyeOff, Pencil, Pin, PinOff, Settings2, Star, Trash2 } from 'lucide-react';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import { toastError, toastSuccess } from '../../utils/toastStore';
import { StudioConversationMenu, type ConversationMenuHandle, type ConversationMenuItem } from './StudioConversationMenu';
import { botConversationTitle, botNameProblem, configureBotConversation, configureBotSidebar, configureStudioBot, deleteBotConversation, duplicateStudioBot, primaryStudioBotId, setPrimaryStudioBot, type BotConversation, type BotProfile } from './studioBots';

export function StudioBotConversationMenu({ chat, bot, busy, className = '', children, onEdit, onDuplicated }: {
    chat: BotConversation; bot?: BotProfile; busy: boolean; className?: string; children: ReactNode;
    onEdit: () => void; onDuplicated: (id: string) => void;
}) {
    const menu = useRef<ConversationMenuHandle>(null), dialog = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null);
    const [edit, setEdit] = useState<'rename' | 'delete' | null>(null), [name, setName] = useState(''), [error, setError] = useState(''), [saving, setSaving] = useState(false);
    const title = bot?.name || botConversationTitle(chat), primary = bot?.id === primaryStudioBotId();
    useEffect(() => { if (edit) { dialog.current?.showModal(); if (edit === 'rename') input.current?.select(); } }, [edit]);
    const items: ConversationMenuItem[] = [
        { id: 'pin', label: chat.pinned ? '取消置顶' : '置顶', icon: chat.pinned ? <PinOff size={15} /> : <Pin size={15} /> },
        { id: 'unread', label: chat.unread ? '标为已读' : '标为未读', icon: chat.unread ? <CheckCheck size={15} /> : <BellDot size={15} /> },
        { id: 'sep1', label: '', separator: true },
        { id: 'rename', label: bot ? '重命名 Bot' : '重命名群聊', icon: <Pencil size={15} />, disabled: busy },
        { id: 'edit', label: bot ? '编辑 Bot' : '编辑群聊', icon: <Settings2 size={15} /> },
        ...(bot ? [
            { id: 'duplicate', label: '复制一份', icon: <CopyPlus size={15} />, disabled: saving },
            { id: 'primary', label: primary ? '当前主 Bot' : '设为主 Bot', icon: <Star size={15} />, disabled: busy || primary },
        ] : []),
        { id: 'sep2', label: '', separator: true },
        { id: 'copy-id', label: '复制对话 ID', icon: <Copy size={15} /> },
        { id: 'sep3', label: '', separator: true },
        { id: 'hide', label: '从侧栏隐藏', icon: <EyeOff size={15} />, disabled: primary },
        { id: 'delete', label: '删除', icon: <Trash2 size={15} />, disabled: busy || primary, danger: true },
    ];
    const choose = async (action: string) => {
        try {
            if (action === 'pin') configureBotSidebar(chat.id, { pinned: !chat.pinned });
            else if (action === 'unread') configureBotSidebar(chat.id, { unread: !chat.unread });
            else if (action === 'hide') { configureBotSidebar(chat.id, { hidden: true }); toastSuccess('已隐藏，可通过搜索重新打开'); }
            else if (action === 'primary' && bot) setPrimaryStudioBot(bot.id);
            else if (action === 'copy-id') { await copyTextToClipboard(chat.id); toastSuccess('已复制对话 ID'); }
            else if (action === 'edit') onEdit();
            else if (action === 'duplicate' && bot) { setSaving(true); onDuplicated(await duplicateStudioBot(bot.id)); }
            else if (action === 'rename' || action === 'delete') { setName(title); setError(''); setEdit(action); }
        } catch (error) { toastError(error instanceof Error ? error.message : String(error)); }
        finally { setSaving(false); }
    };
    const submit = async () => {
        if (saving || busy) return;
        setSaving(true); setError('');
        try {
            if (edit === 'delete') await deleteBotConversation(chat.id);
            else if (bot) { const problem = botNameProblem(name, bot.id); if (problem) throw new Error(problem); configureStudioBot(bot.id, { name }); }
            else configureBotConversation(chat.id, { title: name });
            setEdit(null);
        } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
        finally { setSaving(false); }
    };
    return <div className={`studio-bot-roster-entry ${className}`} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); menu.current?.openAt(event.clientX, event.clientY); }} onKeyDown={event => {
        if (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey) { event.preventDefault(); event.stopPropagation(); const rect = event.currentTarget.getBoundingClientRect(); menu.current?.openAt(rect.left + 24, rect.bottom); }
    }}>
        {children}
        <span className="studio-bot-row-flags">{chat.pinned && <Pin size={11} aria-label="已置顶" />}{chat.unread && <i aria-label="未读" />}</span>
        <StudioConversationMenu ref={menu} label={`${title}对话操作`} className="studio-bot-row-menu" items={items} onChoose={action => void choose(action)} />
        {edit && <dialog ref={dialog} className="studio-bot-manage-dialog" aria-label={edit === 'rename' ? '重命名对话' : '删除对话'} onCancel={event => { event.preventDefault(); if (!saving) setEdit(null); }}>
            <form onSubmit={event => { event.preventDefault(); void submit(); }}>
                <h3>{edit === 'rename' ? '重命名' : `删除${bot ? ' Bot' : '群聊'}`}</h3>
                {edit === 'rename' ? <input ref={input} autoFocus aria-label="新名称" value={name} maxLength={40} onChange={event => setName(event.target.value)} /> : <p>删除“{title}”及此对话的消息、草稿和定时任务。工作区里的图片和文件会保留。</p>}
                {error && <p role="alert" className="studio-bot-form-error">{error}</p>}
                <footer><button type="button" disabled={saving} onClick={() => setEdit(null)}>取消</button><button type="submit" className={edit === 'delete' ? 'is-danger' : 'is-primary'} disabled={saving || busy || edit === 'rename' && !name.trim()}>{saving ? '保存中…' : edit === 'delete' ? '确认删除' : '保存'}</button></footer>
            </form>
        </dialog>}
    </div>;
}
