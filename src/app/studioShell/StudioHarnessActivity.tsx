import { useEffect, useState } from 'react';
import { HARNESS_AGENTS_CHANGED, readHarnessAgents, stopHarnessChild } from '../../utils/studioHarnessAgents';
import { HARNESS_SCHEDULES_CHANGED, readHarnessSchedules, runHarnessScheduleTool, type HarnessSchedule } from '../../utils/studioHarnessSchedules';
import { reviewStudioHomeLocalSkillFile } from './studioHomeLocalSkill';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioHarnessActivity({ scope, kind }: { scope: string; kind: 'team' | 'subagent' | 'schedule' }) {
    useUiLanguage();
    const [agents, setAgents] = useState<Awaited<ReturnType<typeof readHarnessAgents>>>({ children: [], tasks: [] });
    const [schedules, setSchedules] = useState<HarnessSchedule[]>([]);
    const [prompt, setPrompt] = useState(''), [at, setAt] = useState(''), [interval, setIntervalMinutes] = useState(0), [error, setError] = useState('');
    useEffect(() => {
        let disposed = false;
        const refresh = () => { void (kind === 'schedule' ? readHarnessSchedules(scope).then(rows => { if (!disposed) setSchedules(rows); }) : readHarnessAgents(scope).then(rows => { if (!disposed) setAgents(rows); })).catch(error => { if (!disposed) setError(String(error)); }); };
        refresh(); window.addEventListener(HARNESS_AGENTS_CHANGED, refresh); window.addEventListener(HARNESS_SCHEDULES_CHANGED, refresh);
        return () => { disposed = true; window.removeEventListener(HARNESS_AGENTS_CHANGED, refresh); window.removeEventListener(HARNESS_SCHEDULES_CHANGED, refresh); };
    }, [scope, kind]);
    const act = async (action: () => Promise<unknown>) => { try { await action(); setError(''); } catch (error) { setError(String(error)); } };
    return <div className="studio-plugin-activity">{error && <p role="alert" className="studio-plugin-error">{error}</p>}{kind === 'schedule' ? <>
        <p>{tUi("任务绑定当前对话，应用保持打开时执行；关闭期间错过的任务重新打开后补跑一次。失败会停用并显示原因。")}</p>
        <form onSubmit={event => { event.preventDefault(); void act(async () => { await runHarnessScheduleTool(scope, 'schedule_create', { prompt, at: new Date(at).toISOString(), intervalMinutes: interval }); setPrompt(''); }); }}>
            <textarea required aria-label={tUi("定时任务内容")} placeholder={tUi("要执行的任务")} value={prompt} onChange={event => setPrompt(event.target.value)} />
            <label>{tUi("首次执行")}<input required aria-label={tUi("首次执行时间")} type="datetime-local" value={at} onChange={event => setAt(event.target.value)} /></label>
            <label>{tUi("重复间隔（分钟，0 为单次）")}<input type="number" min="0" aria-label={tUi("重复间隔")} value={interval} onChange={event => setIntervalMinutes(Number(event.target.value))} /></label><button type="submit">{tUi("创建任务")}</button>
        </form>{schedules.map(row => <article key={row.id}><span><strong>{row.prompt}</strong><small>{new Date(row.nextRun).toLocaleString()} · {row.enabled ? tUi("已启用") : tUi("已停用")}{row.error && ` · ${row.error}`}</small></span><button type="button" onClick={() => void act(() => runHarnessScheduleTool(scope, 'schedule_update', { id: row.id, enabled: !row.enabled }))}>{row.enabled ? tUi("暂停") : tUi("启用")}</button><button type="button" onClick={() => void act(() => runHarnessScheduleTool(scope, 'schedule_delete', { id: row.id }))}>{tUi("删除")}</button></article>)}</> : <>
        <h3>{tUi("成员与结果")}</h3>{!agents.children.length && <p>{tUi("在对话中明确要求委派子任务后，成员及结果会显示在这里。")}</p>}{agents.children.map(child => <details key={child.id}><summary>{child.name} · {tUi(({ running: '运行中', completed: '已完成', failed: '失败', stopped: '已停止' })[child.status])}</summary><p>{child.task}</p><pre>{child.result || '等待结果…'}</pre>{child.edits?.map(edit => <button type="button" key={edit.undoId || edit.path} onClick={() => void act(() => reviewStudioHomeLocalSkillFile(edit))}>{edit.relPath}{tUi(" · 查看差异")}</button>)}{child.status === 'running' && <button type="button" onClick={() => void act(() => stopHarnessChild(scope, child.id))}>{tUi("停止成员")}</button>}</details>)}
        {kind === 'team' && <><h3>{tUi("共享任务板")}</h3>{!agents.tasks.length && <p>{tUi("尚无团队任务。")}</p>}{agents.tasks.map(task => <article key={task.id}>{task.title} · {task.owner || tUi("未分配")} · {tUi(({ pending: '待处理', running: '进行中', done: '已完成' })[task.status])}</article>)}</>}
    </>}</div>;
}
