import { useEffect, useMemo, useState } from 'react';
import { Brain, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, Clock3, FileText, Fingerprint, List, LoaderCircle, Pencil, SlidersHorizontal, Sparkles, Users } from 'lucide-react';
import { LOCAL_SKILL_PERMISSION_OPTIONS } from '../../utils/localSkillPermission';
import { HARNESS_SCHEDULES_CHANGED, readHarnessSchedules, type HarnessSchedule } from '../../utils/studioHarnessSchedules';
import { renderStudioMarkdown } from '../../utils/studioMarkdown';
import { toastError } from '../../utils/toastStore';
import { sameLocalSkillRoot } from '../../utils/localSkillRoots';
import { botTaskChatId, botIsWorking, configureStudioBot, useStudioBots, type BotProfile, type BotRun, type BotTask } from './studioBots';
import { botRunScope } from './studioBotRuntime';
import { botScheduleScope } from './studioBotSchedules';
import { formatBotArtifactName, isInternalBotArtifact } from './studioBotPresentation';
import { StudioBotWorkspacePicker } from './StudioBotWorkspacePicker';
import { BOT_STATUS, useBotChildren } from './StudioBotTranscript';
import { BotAvatar } from './StudioBotAvatar';
import { botMemoryView } from './studioBotMemory';
import { StudioBotModelControls } from './StudioBotModelControls';

const PERMISSION_HINTS: Record<string, string> = {
    ask: '工作区内自动读写，越界或执行命令前询问你。',
    assist: '常规读写与命令自动通过，高风险操作仍询问。',
    full: '可直接读写工作区与本机用户目录，无需逐次确认。',
};

function artifactKindLabel(path: string): string {
    const ext = path.split('.').pop()?.toLowerCase() || '';
    if (/^(?:png|jpe?g|webp|gif|svg|avif|bmp)$/.test(ext)) return '图片';
    if (/^(?:mp4|webm|mov|m4v)$/.test(ext)) return '视频';
    if (/^(?:md|markdown)$/.test(ext)) return 'MARKDOWN';
    if (/^html?$/.test(ext)) return '网页';
    return ext ? ext.toUpperCase() : '文件';
}

function formatDayLabel(ts: number): string {
    return new Date(ts).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
}

function formatClock(ts: number): string {
    return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function BotChildList({ task, run }: { task: BotTask; run: BotRun }) {
    const children = useBotChildren(botRunScope(task, run));
    return <>{children.map(child => <details className="studio-bot-child-result" key={child.id}><summary><span className={`studio-bot-step-dot is-${child.status}`} />{child.name}<small>{BOT_STATUS[child.status]}</small></summary><p>{child.task}</p><div className="studio-bot-markdown" dangerouslySetInnerHTML={{ __html: renderStudioMarkdown(child.result || '正在执行…') }} /></details>)}</>;
}

export function BotDetailsSections({ bot, busy, section, onSection, onSchedule, onPreview, onOpenIdentity }: {
    bot: BotProfile; busy: boolean; section: 'details' | 'activity' | 'identity' | 'agents';
    onSection: (section: 'details' | 'activity' | 'identity' | 'settings' | 'memory' | 'agents' | 'skills') => void;
    onSchedule: () => void; onPreview: (root: string, path: string) => void; onOpenIdentity?: () => void;
}) {
    const state = useStudioBots();
    const [schedules, setSchedules] = useState<HarnessSchedule[]>([]);
    const [collapsedDays, setCollapsedDays] = useState<Record<string, boolean>>({});
    const scope = botScheduleScope(bot.rootPath || state.rootPath, state.selectedChatId);
    useEffect(() => {
        let live = true;
        const refresh = () => void readHarnessSchedules(scope).then(rows => { if (live) setSchedules(rows); }).catch(error => toastError(String(error)));
        refresh(); window.addEventListener(HARNESS_SCHEDULES_CHANGED, refresh);
        return () => { live = false; window.removeEventListener(HARNESS_SCHEDULES_CHANGED, refresh); };
    }, [scope]);
    const tasks = state.tasks.filter(task => botTaskChatId(task) === state.selectedChatId && task.runs.some(run => run.botId === bot.id && sameLocalSkillRoot(run.rootPath || task.rootPath, bot.rootPath || state.rootPath)));
    const runs = tasks.flatMap(task => task.runs.filter(run => run.botId === bot.id).map(run => ({ task, run })));
    const last = runs.at(-1);
    const calls = runs.flatMap(({ run }) => run.modelCalls || []), outputTokens = calls.reduce((total, call) => total + (call.outputTokens || 0), 0);
    const assigned = tasks.flatMap(task => task.runs.filter(run => task.runs.some(parent => parent.id === run.parentRunId && parent.botId === bot.id)).map(run => ({ task, run })));
    const permission = bot.permission || state.permission;
    const memoryCount = botMemoryView({ id: bot.id, name: bot.name }).entries.length;
    const enabledSchedules = schedules.filter(row => row.enabled).length;
    const deliverables = (last?.run.artifacts || []).filter(path => !isInternalBotArtifact(path) && !/\.json$/i.test(path)).slice(0, 6);
    const timelineGroups = useMemo(() => {
        const grouped = new Map<string, Array<{ task: BotTask; run: BotRun }>>();
        for (const item of [...runs].reverse().slice(0, 24)) {
            const label = formatDayLabel(item.run.startedAt || item.task.createdAt);
            const bucket = grouped.get(label) || [];
            bucket.push(item);
            grouped.set(label, bucket);
        }
        return Array.from(grouped.entries());
    }, [runs]);

    const tabBar = <div className="studio-bot-detail-tabs" role="tablist" aria-label="Bot 信息分页">
        <button type="button" role="tab" aria-selected={section === 'details'} aria-current={section === 'details' ? 'page' : undefined} title="配置与快捷功能" onClick={() => onSection('details')}><SlidersHorizontal size={14} /><span>概览</span></button>
        <button type="button" role="tab" aria-selected={section === 'activity'} aria-current={section === 'activity' ? 'page' : undefined} title="执行记录与成果" onClick={() => onSection('activity')}><List size={14} /><span>动态</span></button>
        <button type="button" role="tab" aria-selected={section === 'identity'} aria-current={section === 'identity' ? 'page' : undefined} title="人设、技能与记忆" onClick={() => onSection('identity')}><Fingerprint size={14} /><span>身份</span></button>
    </div>;

    if (section === 'agents') return <div className="studio-bot-detail-sections">
        <section><h3>独立子智能体</h3><label className="studio-bot-toggle-row"><span><strong>允许委派子任务</strong><small>沿用此 Bot 的模型、Skill、权限和工作区。</small></span><input type="checkbox" role="switch" aria-label="允许子智能体" checked={bot.subagentEnabled === true} disabled={busy} onChange={event => configureStudioBot(bot.id, { subagentEnabled: event.target.checked })} /></label></section>
        <section><h3>团队分工</h3>{assigned.slice(-8).map(({ run }) => { const member = state.profiles.find(profile => profile.id === run.botId); return <details className="studio-bot-child-result" key={run.id}><summary><BotAvatar look={member?.avatar} size={25} active={botIsWorking(run.status)} /><span>{member?.name || run.botId}</span><small>{BOT_STATUS[run.status]}</small></summary><p>{run.input}</p><p>{run.result?.summary || run.detail}</p></details>; })}{!assigned.length && <p className="studio-bot-muted">总管分配任务后，这里会显示实际参与的 Bot。</p>}</section>
        <section><h3>最近的子任务</h3>{last ? <BotChildList task={last.task} run={last.run} /> : null}<p className="studio-bot-muted">子任务完成后会将结果交回当前 Bot。</p></section>
    </div>;

    if (section === 'activity') return <div className="studio-bot-detail-sections">
        {tabBar}
        {deliverables.length > 0 && <section><h3>最近成果</h3><div className="studio-bot-group-surface">{deliverables.map(path => <button type="button" className="studio-bot-detail-row" title={path} key={path} onClick={() => onPreview(last!.run.rootPath || last!.task.rootPath, path)}><span className="studio-bot-file-badge"><FileText size={14} /></span><span className="studio-bot-row-stack"><strong>{formatBotArtifactName(path)}</strong><small>{artifactKindLabel(path)}</small></span><ChevronRight size={14} /></button>)}</div></section>}
        {timelineGroups.length > 0 ? timelineGroups.map(([day, items]) => {
            const collapsed = !!collapsedDays[day];
            return <section className="studio-bot-timeline-group" key={day}>
                <button type="button" className="studio-bot-timeline-day" aria-expanded={!collapsed} onClick={() => setCollapsedDays(prev => ({ ...prev, [day]: !collapsed }))}><span>{day}</span><ChevronDown size={14} className={collapsed ? 'is-collapsed' : ''} /></button>
                {!collapsed && <div className="studio-bot-timeline-list">{items.map(({ task, run }) => {
                    const working = botIsWorking(run.status);
                    const failed = run.status === 'failed';
                    const summary = run.result?.summary || run.detail || BOT_STATUS[run.status];
                    return <div className="studio-bot-timeline-row" key={run.id}>
                        <span className={`studio-bot-timeline-icon is-${run.status}`}>{working ? <LoaderCircle size={14} className="studio-bot-spin" /> : failed ? <CircleAlert size={14} /> : <CheckCircle2 size={14} />}</span>
                        <div className="studio-bot-timeline-body">
                            <strong>{task.prompt.trim().replace(/\s+/g, ' ').slice(0, 42) || '任务执行'}</strong>
                            <small>{summary.replace(/\s+/g, ' ').slice(0, 48)}</small>
                            <time>{formatClock(run.startedAt || task.createdAt)}</time>
                        </div>
                    </div>;
                })}</div>}
            </section>;
        }) : <p className="studio-bot-empty-note">当前会话还没有执行记录，发送一条消息即可开始。</p>}
        {!!calls.length && <p className="studio-bot-usage-line">{calls.filter(call => call.endedAt).length} 次模型调用{outputTokens > 0 && ` · 输出 ${outputTokens.toLocaleString()} tok`}</p>}
    </div>;

    if (section === 'identity') return <div className="studio-bot-detail-sections">
        {tabBar}
        <div className="studio-bot-identity-grid">
            <button type="button" className="studio-bot-identity-card is-persona" onClick={() => onOpenIdentity ? onOpenIdentity() : onSection('settings')}>
                <strong>人设</strong>
                <small>IDENTITY.md</small>
                <span className="studio-bot-identity-badge" aria-hidden="true"><FileText size={14} /></span>
            </button>
            <button type="button" className="studio-bot-identity-card is-memory" onClick={() => onSection('memory')}>
                <strong>记忆</strong>
                <small>{memoryCount ? `已保存 ${memoryCount} 条` : '还没有保存内容'}</small>
                <span className="studio-bot-identity-badge" aria-hidden="true"><Brain size={14} /></span>
            </button>
        </div>
        <div className="studio-bot-group-surface" style={{ marginTop: 12 }}>
            <button type="button" className="studio-bot-detail-row" onClick={() => onSection('skills')}><Sparkles size={15} /><span>技能</span><small>{bot.skills.length ? `${bot.skills.length} 个` : '去绑定'}</small><ChevronRight size={14} /></button>
            <button type="button" className="studio-bot-detail-row" disabled={busy} onClick={() => onSection('settings')}><Pencil size={15} /><span>编辑头像与资料</span><ChevronRight size={14} /></button>
        </div>
    </div>;

    return <div className="studio-bot-detail-sections">
        {tabBar}
        <section className="studio-bot-group-surface is-config">
            <div className="studio-bot-config-block"><span className="studio-bot-config-label">模型</span><StudioBotModelControls bot={bot} disabled={busy} /></div>
            <div className="studio-bot-config-block"><span className="studio-bot-config-label">权限</span><div className="studio-bot-permissions" role="group" aria-label="Bot 权限">{LOCAL_SKILL_PERMISSION_OPTIONS.map(option => <button type="button" key={option.value} disabled={busy} aria-pressed={permission === option.value} onClick={() => configureStudioBot(bot.id, { permission: option.value })}>{option.title}</button>)}</div>{PERMISSION_HINTS[permission] && <p className="studio-bot-permission-hint">{PERMISSION_HINTS[permission]}</p>}</div>
            <div className="studio-bot-config-block"><span className="studio-bot-config-label">工作文件夹</span><StudioBotWorkspacePicker rootPath={bot.rootPath || state.rootPath} disabled={busy} showLabel onSelect={rootPath => configureStudioBot(bot.id, { rootPath })} /></div>
        </section>
        <section><h3>协作与计划</h3><div className="studio-bot-group-surface">
            <button type="button" className="studio-bot-detail-row" onClick={() => onSection('agents')}><Users size={15} /><span>子智能体</span><small>{assigned.length ? `${assigned.length} 项` : '分工'}</small><ChevronRight size={14} /></button>
            <button type="button" className="studio-bot-detail-row" onClick={onSchedule}><Clock3 size={15} /><span>定时任务</span><small>{schedules.length ? `${enabledSchedules} 启用` : '新建'}</small><ChevronRight size={14} /></button>
        </div></section>
        {!!calls.length && <p className="studio-bot-usage-line">{calls.filter(call => call.endedAt).length} 次调用{outputTokens > 0 && ` · 输出 ${outputTokens.toLocaleString()} tok`}</p>}
    </div>;
}
