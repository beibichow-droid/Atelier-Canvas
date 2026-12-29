import { useRef, useState } from 'react';
import { Plus, Search, Users } from 'lucide-react';
import { BotAvatar } from './StudioBotAvatar';
import { BotFormFrame } from './StudioBotForms';
import { botConversationTime, botConversationTitle, botTaskChatId, recentBotConversations, useStudioBots } from './studioBots';

export function StudioBotChatPicker({ mode, onClose, onOpen, onCreate }: {
    mode: 'search' | 'new-chat' | 'reference'; onClose: () => void; onOpen: (id: string) => void; onCreate: (view: 'create-bot' | 'create-group') => void;
}) {
    const state = useStudioBots(), [query, setQuery] = useState('');
    const content = useRef<HTMLDivElement>(null);
    const matches = (text: string) => text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
    const chats = recentBotConversations().filter(chat => (mode !== 'reference' || chat.id !== state.selectedChatId) &&
        (matches(botConversationTitle(chat)) || state.tasks.some(task => botTaskChatId(task) === chat.id && (matches(task.prompt) || task.runs.some(run => matches(run.content))))));
    return <BotFormFrame title={mode === 'search' ? '搜索对话' : mode === 'reference' ? '引用对话' : '添加 Bot 或群聊'} onClose={onClose}><div ref={content} className="studio-bot-chat-picker" onKeyDown={event => {
        if (event.nativeEvent.isComposing || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        const rows = Array.from(content.current?.querySelectorAll<HTMLButtonElement>('[data-bot-chat-result]:not(:disabled)') || []);
        if (!rows.length) return;
        event.preventDefault(); const index = rows.indexOf(document.activeElement as HTMLButtonElement);
        rows[index < 0 ? 0 : (index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus();
    }}>
        <div className="studio-bot-chat-search"><Search size={17} /><input autoFocus aria-label="搜索团队与会话" placeholder="搜索 Bot、群聊或会话内容…" value={query} onChange={event => setQuery(event.target.value)} /></div>
        {mode === 'new-chat' && !query && <div className="studio-bot-picker-actions"><button type="button" data-bot-chat-result onClick={() => onCreate('create-bot')}><Plus size={18} />创建 Bot</button><button type="button" data-bot-chat-result onClick={() => onCreate('create-group')}><Users size={18} />创建群聊</button></div>}
        {mode === 'reference' && <p className="studio-bot-muted">选择要带入当前消息的对话，可在发送前移除。引用包含最近的消息和成果记录。</p>}
        <h3>{mode === 'reference' ? '选择对话' : '你的对话'}</h3>{chats.map(chat => {
            const bot = state.profiles.find(bot => bot.id === chat.adminId);
            return <button type="button" data-bot-chat-result className="studio-bot-picker-result" key={chat.id} aria-label={`${mode === 'reference' ? '引用' : '打开'} ${botConversationTitle(chat)}`} onClick={() => onOpen(chat.id)}>
                {chat.kind === 'direct' ? <BotAvatar look={bot?.avatar} size={34} /> : <span className="studio-bot-picker-chat-icon"><Users size={20} /></span>}
                <span><strong>{chat.kind === 'direct' ? bot?.name : botConversationTitle(chat)}</strong><small>{chat.kind === 'direct' ? bot?.role : `${chat.memberIds.length} 位成员`}</small></span><time>{new Date(botConversationTime(chat)).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}</time>
            </button>;
        })}
        {!chats.length && <p className="studio-bot-picker-empty">没有找到匹配的对话</p>}
    </div></BotFormFrame>;
}
