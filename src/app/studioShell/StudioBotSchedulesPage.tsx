import { useEffect, useRef, useState } from 'react';
import { Clock3, MessagesSquare, Plus, Trash2, X } from 'lucide-react';
import { HARNESS_SCHEDULES_CHANGED, nextHarnessCalendarTime, runHarnessScheduleTool, type HarnessSchedule } from '../../utils/studioHarnessSchedules';
import { saveHarnessPluginConfig } from '../../utils/studioHarnessPlugins';
import { BotFormFrame } from './StudioBotForms';
import { StudioBotSelect } from './StudioBotSelect';
import { StudioBotWorkspacePicker } from './StudioBotWorkspacePicker';
import { botScheduleRoot, botScheduleScope, readBotSchedules } from './studioBotSchedules';
import { botConversationTitle, botIsRunning, botTaskChatId, snapshotBotReferences, configureBotConversation, configureStudioBot, useStudioBots, type BotConversation } from './studioBots';
import { resumeBotTask } from './studioBotRuntime';

function localInputTime() {
    const date = new Date(Date.now() + 3600000); date.setMinutes(0, 0, 0);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
const days = [1, 2, 3, 4, 5, 6, 0], dayLabels = ['日', '一', '二', '三', '四', '五', '六'];
function timing(row: HarnessSchedule) {
    if (row.calendar) return `${row.calendar.weekdays.length === 7 ? '每天' : `每周${row.calendar.weekdays.map(day => dayLabels[day]).join('、')}`} ${row.calendar.time}`;
    if (!row.intervalMs) return '单次';
    const minutes = row.intervalMs / 60000;
    return minutes % 1440 === 0 ? `每 ${minutes / 1440} 天` : minutes % 60 === 0 ? `每 ${minutes / 60} 小时` : `每 ${minutes} 分钟`;
}
export function StudioBotSchedulesPage({ chat, onClose }: { chat: BotConversation; onClose: () => void }) {
    const state = useStudioBots();
    const profile = state.profiles.find(bot => bot.id === (chat.adminId || chat.memberIds[0]));
    const rootPath = chat.rootPath || profile?.rootPath || state.rootPath;
    const [rows, setRows] = useState<HarnessSchedule[]>([]), [adding, setAdding] = useState(true);
    const [title, setTitle] = useState(''), [prompt, setPrompt] = useState(''), [kind, setKind] = useState('daily');
    const [referenceIds, setReferenceIds] = useState(() => state.draftReferences[chat.id] || []);
    const [at, setAt] = useState(localInputTime), [time, setTime] = useState('09:00'), [weekdays, setWeekdays] = useState([1, 2, 3, 4, 5]);
    const [count, setCount] = useState(1), [unit, setUnit] = useState('60'), [error, setError] = useState(''), [busy, setBusy] = useState(false);
    const pending = useRef(false);
    useEffect(() => {
        let disposed = false;
        const refresh = () => { void readBotSchedules(chat.id).then(rows => { if (!disposed) setRows(rows); }).catch(error => { if (!disposed) setError(String(error)); }); };
        refresh(); window.addEventListener(HARNESS_SCHEDULES_CHANGED, refresh);
        return () => { disposed = true; window.removeEventListener(HARNESS_SCHEDULES_CHANGED, refresh); };
    }, [chat.id]);
    const act = async (action: () => Promise<unknown>) => {
        if (pending.current) return;
        pending.current = true; setBusy(true); setError('');
        try { await action(); } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
        finally { pending.current = false; setBusy(false); }
    };
    const create = () => act(async () => {
        if (!rootPath) throw new Error('请先选择或新建工作区');
        const scope = botScheduleScope(rootPath, chat.id);
        const calendar = kind === 'daily' || kind === 'weekly' ? { time, weekdays: kind === 'daily' ? days : weekdays } : undefined;
        const nextRun = calendar ? nextHarnessCalendarTime(calendar) : kind === 'every' ? Date.now() + count * Number(unit) * 60000 : new Date(at).getTime();
        await runHarnessScheduleTool(scope, 'schedule_create', { title, prompt, at: new Date(nextRun).toISOString(), intervalMinutes: kind === 'every' ? count * Number(unit) : 0, calendar }, snapshotBotReferences(referenceIds, chat.id));
        saveHarnessPluginConfig(scope, { scheduleEnabled: true }); setAdding(false); setTitle(''); setPrompt(''); setReferenceIds([]);
    });
    return <BotFormFrame title="定时任务" onClose={onClose}><div className="studio-bot-schedules">
        <div className="studio-bot-schedule-heading"><Clock3 size={20} /><div><strong>{botConversationTitle(chat)}</strong><p>到时间后，任务会发到这个对话，使用 Bot 的模型和 Skill。</p></div></div>
        {error && <p role="alert" className="studio-bot-form-error">{error}</p>}
        {adding ? <form className="studio-bot-form-card studio-bot-schedule-form" onSubmit={event => { event.preventDefault(); void create(); }}>
            <fieldset disabled={busy}><label className="studio-bot-field">名称<input required maxLength={120} aria-label="定时任务名称" autoFocus value={title} onChange={event => setTitle(event.target.value)} placeholder="例如：每天整理设计灵感" /></label>
                <label className="studio-bot-field">任务内容<textarea required maxLength={16000} aria-label="定时任务内容" rows={3} value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="告诉 Bot 到时间后要做什么…" /></label>
                {!!referenceIds.length && <div className="studio-bot-quoted-chats">{referenceIds.map(id => { const source = state.conversations.find(item => item.id === id); const label = source ? botConversationTitle(source) : '对话已不可用'; return <span key={id}><MessagesSquare size={14} /><span>{label}</span><button type="button" aria-label={`移除定时引用 ${label}`} onClick={() => setReferenceIds(ids => ids.filter(value => value !== id))}><X size={13} /></button></span>; })}</div>}
                {!!referenceIds.length && <p className="studio-bot-muted">引用内容在创建时保存；后续新消息不会自动加入这项任务。</p>}
                <div className="studio-bot-field">工作区<div className="studio-bot-schedule-workspace"><StudioBotWorkspacePicker rootPath={rootPath} onSelect={path => chat.kind === 'group' ? configureBotConversation(chat.id, { rootPath: path }) : configureStudioBot(chat.adminId, { rootPath: path })} disabled={busy || state.tasks.some(task => botIsRunning(task.status))} /><span title={rootPath}>{rootPath || '选择或新建工作区'}</span></div></div>
                <div className="studio-bot-schedule-kinds" role="group" aria-label="重复方式">{[['at', '单次'], ['daily', '每天'], ['weekly', '每周'], ['every', '按间隔']].map(([value, label]) => <button type="button" key={value} aria-pressed={kind === value} onClick={() => setKind(value)}>{label}</button>)}</div>
                {kind === 'at' && <label className="studio-bot-field">执行时间<input required type="datetime-local" aria-label="首次执行时间" value={at} onChange={event => setAt(event.target.value)} /></label>}
                {kind === 'weekly' && <div className="studio-bot-schedule-days" role="group" aria-label="执行星期">{days.map(day => <button type="button" key={day} aria-pressed={weekdays.includes(day)} aria-label={`星期${dayLabels[day]}`} onClick={() => setWeekdays(old => old.includes(day) ? old.filter(value => value !== day) : [...old, day])}>{dayLabels[day]}</button>)}</div>}
                {(kind === 'daily' || kind === 'weekly') && <div className="studio-bot-field">时间<div className="studio-bot-schedule-time" role="group" aria-label="执行时刻">
                    <StudioBotSelect label="小时" value={time.slice(0, 2)} onSelect={hour => setTime(`${hour}:${time.slice(3)}`)} disabled={busy} options={Array.from({ length: 24 }, (_, hour) => ({ value: String(hour).padStart(2, '0'), label: `${String(hour).padStart(2, '0')} 时` }))} />
                    <span aria-hidden="true">:</span>
                    <StudioBotSelect label="分钟" value={time.slice(3)} onSelect={minute => setTime(`${time.slice(0, 2)}:${minute}`)} disabled={busy} options={Array.from({ length: 60 }, (_, minute) => ({ value: String(minute).padStart(2, '0'), label: `${String(minute).padStart(2, '0')} 分` }))} />
                </div></div>}
                {kind === 'every' && <div className="studio-bot-schedule-interval"><span>每</span><input type="number" aria-label="重复数量" min={1} max={525600} required value={count} onChange={event => setCount(Number(event.target.value))} /><StudioBotSelect label="重复单位" value={unit} onSelect={setUnit} disabled={busy} options={[{ value: '1', label: '分钟' }, { value: '60', label: '小时' }, { value: '1440', label: '天' }]} /></div>}
            </fieldset><p className="studio-bot-muted">按本机时区执行。工作区在创建时固定；应用关闭期间错过的任务，下次打开只补跑一次。</p>
            <footer><button type="button" disabled={busy} onClick={() => setAdding(false)}>取消</button><button type="submit" className="is-primary" disabled={busy || !title.trim() || !prompt.trim() || !rootPath}>{busy ? '正在创建…' : '创建任务'}</button></footer>
        </form> : <button type="button" className="studio-bot-schedule-add" onClick={() => setAdding(true)}><Plus size={16} />新建定时任务</button>}
        <div className="studio-bot-schedule-list">{rows.map(row => {
            const latest = state.tasks.filter(task => task.scheduleId === row.id && task.createdAt >= (row.lastRun || 0)).at(-1);
            const done = !row.enabled && !!row.lastRun && (!row.error || !!latest) && !row.calendar && !row.intervalMs;
            const resumable = latest && ['failed', 'stopped'].includes(latest.status);
            const status = latest && botIsRunning(latest.status) ? '执行中' : done ? latest?.status === 'completed' ? '已完成' : latest ? '未完成 · 请查看对话' : '已触发' : row.enabled ? `下次 ${new Date(row.nextRun).toLocaleString('zh-CN')}` : '已暂停';
            return <article key={row.id}><Clock3 size={17} /><div><strong>{row.title || row.prompt}</strong><p>{row.prompt}</p><small>{timing(row)} · {status}</small><small title={botScheduleRoot(row)}>工作区：{botScheduleRoot(row).split(/[\\/]/).at(-1)}</small>{row.error && <p role="alert" className="studio-bot-form-error">{row.error}</p>}</div><div className="studio-bot-schedule-actions">{resumable && <button type="button" disabled={busy || state.tasks.some(task => botTaskChatId(task) === chat.id && botIsRunning(task.status))} onClick={() => void act(() => resumeBotTask(latest.id))}>继续任务</button>}{!done && <button type="button" disabled={busy} onClick={() => void act(() => runHarnessScheduleTool(row.scope, 'schedule_update', { id: row.id, enabled: !row.enabled }))}>{row.enabled ? '暂停' : '启用'}</button>}<button type="button" disabled={busy} aria-label={`删除定时任务 ${row.title || row.prompt}`} onClick={() => void act(() => runHarnessScheduleTool(row.scope, 'schedule_delete', { id: row.id }))}><Trash2 size={14} /></button></div></article>;
        })}{!adding && !rows.length && <p className="studio-bot-picker-empty">还没有定时任务</p>}</div>
    </div></BotFormFrame>;
}
