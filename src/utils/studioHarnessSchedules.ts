import { readLocalSkillRecord, writeLocalSkillRecord } from './localSkillSessionDb';
import { harnessTool } from './studioHarnessAgents';
import { readHarnessPluginConfig } from './studioHarnessPlugins';
import { SESSION_PRESETS_CHANGED } from './sessionHarness';

export type HarnessSchedule = { id: string; scope: string; prompt: string; nextRun: number; intervalMs: number; enabled: boolean; lastRun?: number; error?: string; title?: string; calendar?: { time: string; weekdays: number[] }; references?: Array<{ conversationId: string; title: string; excerpt: string }> };
export function nextHarnessCalendarTime(calendar: NonNullable<HarnessSchedule['calendar']>, now = Date.now()): number {
    if (!calendar || !/^([01]\d|2[0-3]):[0-5]\d$/.test(calendar.time) || !Array.isArray(calendar.weekdays) || !calendar.weekdays.length || calendar.weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) throw new Error('请选择执行时间和星期');
    const [hour, minute] = calendar.time.split(':').map(Number);
    for (let offset = 0; offset <= 7; offset++) {
        const date = new Date(now); date.setDate(date.getDate() + offset); date.setHours(hour, minute, 0, 0);
        if (date.getTime() > now && calendar.weekdays.includes(date.getDay())) return date.getTime();
    }
    throw new Error('无法计算下次执行时间');
}
const KEY = 'studio-harness-schedules';
export const HARNESS_SCHEDULES_CHANGED = 'studio-harness-schedules-changed';
let pending = Promise.resolve();
async function change<T>(action: (rows: HarnessSchedule[]) => T): Promise<T> {
    let result!: T;
    const update = async () => {
        const rows = await readLocalSkillRecord<HarnessSchedule[]>(KEY) || [];
        result = action(rows);
        await writeLocalSkillRecord(KEY, rows);
        if (typeof window !== 'undefined') window.dispatchEvent(new Event(HARNESS_SCHEDULES_CHANGED));
    };
    const work = pending.catch(() => {}).then(async () => {
        if (typeof navigator !== 'undefined' && navigator.locks) await navigator.locks.request(KEY, update);
        else await update();
    });
    pending = work;
    await work; return result;
}
export async function readHarnessSchedules(scope?: string) { await pending.catch(() => {}); return (await readLocalSkillRecord<HarnessSchedule[]>(KEY) || []).filter(row => scope === undefined || row.scope === scope); }
export async function clearHarnessScheduleError(scope: string, id: string) {
    await change(rows => { const row = rows.find(item => item.scope === scope && item.id === id); if (row) delete row.error; });
}
export const harnessScheduleTools = [
    harnessTool('schedule_create', '仅在用户明确要求定时执行时创建任务。绑定当前对话；应用打开时执行，离线错过只补跑一次。', { prompt: { type: 'string' }, at: { type: 'string', description: '含时区的 ISO 时间' }, intervalMinutes: { type: 'number', description: '0 为单次，循环至少 1 分钟' } }, ['prompt', 'at']),
    harnessTool('schedule_list', '列出当前对话的定时任务和执行错误。', {}),
    harnessTool('schedule_update', '更新当前对话的定时任务。', { id: { type: 'string' }, prompt: { type: 'string' }, at: { type: 'string' }, intervalMinutes: { type: 'number' }, enabled: { type: 'boolean' } }, ['id']),
    harnessTool('schedule_delete', '删除当前对话的定时任务。', { id: { type: 'string' } }, ['id']),
];
export async function runHarnessScheduleTool(scope: string, name: string, args: Record<string, unknown>, references?: HarnessSchedule['references']) {
    if (!scope) throw new Error('定时任务需要明确的会话归属');
    if (name === 'schedule_list') return readHarnessSchedules(scope);
    return change(rows => {
        const found = rows.find(row => row.id === args.id && row.scope === scope);
        if (name !== 'schedule_create' && !found) throw new Error('任务不存在或不属于当前对话');
        if (name === 'schedule_delete') { rows.splice(rows.indexOf(found!), 1); return { deleted: args.id }; }
        const row: HarnessSchedule = found ? { ...found } : { id: crypto.randomUUID(), scope, prompt: '', nextRun: 0, intervalMs: 0, enabled: true };
        if (!found && references?.length) row.references = structuredClone(references);
        if (args.prompt !== undefined) row.prompt = String(args.prompt).trim();
        if (args.title !== undefined) row.title = String(args.title).trim().slice(0, 120);
        if (args.calendar !== undefined) {
            const calendar = args.calendar as HarnessSchedule['calendar'];
            if (calendar) nextHarnessCalendarTime(calendar);
            row.calendar = calendar || undefined;
        }
        if (args.at !== undefined) {
            if (!/(Z|[+-]\d{2}:\d{2})$/i.test(String(args.at))) throw new Error('执行时间需要包含时区');
            row.nextRun = Date.parse(String(args.at));
            if (!Number.isFinite(row.nextRun) || row.nextRun <= Date.now()) throw new Error('执行时间必须晚于现在');
        }
        if (args.intervalMinutes !== undefined) {
            const minutes = Number(args.intervalMinutes);
            if (!Number.isFinite(minutes) || minutes < 0 || (minutes > 0 && minutes < 1) || minutes > 525600) throw new Error('周期必须为 0 或 1 至 525600 分钟');
            row.intervalMs = minutes * 60000;
        }
        if (typeof args.enabled === 'boolean') row.enabled = args.enabled;
        if (!row.prompt || row.prompt.length > 16000 || !row.nextRun) throw new Error('请填写任务内容和执行时间');
        if (!found && rows.filter(item => item.scope === scope).length >= 32) throw new Error('当前对话最多保留 32 个定时任务');
        if (found) Object.assign(found, row); else rows.push(row);
        return { ...row };
    });
}
let ticking = false;
export async function tickHarnessSchedules(dispatch: (schedule: HarnessSchedule) => Promise<void | 'busy'>, now = Date.now()) {
    if (ticking) return;
    ticking = true;
    try {
        await pending.catch(() => {});
        const rows = await readLocalSkillRecord<HarnessSchedule[]>(KEY) || [];
        if (!rows.some(row => row.enabled && row.nextRun <= now && readHarnessPluginConfig(row.scope).scheduleEnabled)) return;
        const due = await change(rows => rows.filter(row => row.enabled && row.nextRun <= now && readHarnessPluginConfig(row.scope).scheduleEnabled).map(row => {
            row.lastRun = now; row.error = undefined;
            if (row.calendar) row.nextRun = nextHarnessCalendarTime(row.calendar, now);
            else if (row.intervalMs) row.nextRun = now + row.intervalMs; else row.enabled = false;
            return { ...row };
        }));
        for (const row of due) {
            try {
                if (await dispatch(row) === 'busy') await change(rows => { const current = rows.find(item => item.id === row.id); if (current) { current.enabled = true; current.nextRun = now + 15000; current.error = '等待当前对话空闲后执行'; } });
            }
            catch (error) { await change(rows => { const current = rows.find(item => item.id === row.id); if (current) { current.enabled = false; current.error = String(error); } }); }
        }
    } finally { ticking = false; }
}

const SCHEDULE_MIN_DELAY_MS = 1000;
// Clock jumps and sleep raise no event, so long waits are re-checked at this cap.
const SCHEDULE_MAX_DELAY_MS = 60 * 60000;
const SCHEDULE_DISABLED_RECHECK_MS = 60000;

/** Delay until the next schedule is due, or null when nothing is enabled. */
export function nextHarnessScheduleDelay(rows: HarnessSchedule[], now = Date.now()): number | null {
    let next = Infinity;
    for (const row of rows) {
        if (!row.enabled) continue;
        // A due row whose plugin is off would fire immediately forever; poll it slowly instead.
        const at = readHarnessPluginConfig(row.scope).scheduleEnabled ? row.nextRun : Math.max(row.nextRun, now + SCHEDULE_DISABLED_RECHECK_MS);
        next = Math.min(next, at);
    }
    if (next === Infinity) return null;
    return Math.min(SCHEDULE_MAX_DELAY_MS, Math.max(SCHEDULE_MIN_DELAY_MS, next - now));
}

/** Arms one timer at the nearest due schedule instead of polling; idle when there are no schedules. */
export function startHarnessScheduleTimer(dispatch: (schedule: HarnessSchedule) => Promise<void | 'busy'>): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let revision = 0;
    const arm = async () => {
        const current = ++revision;
        await pending.catch(() => {});
        const rows = await readLocalSkillRecord<HarnessSchedule[]>(KEY).catch(() => undefined) || [];
        if (stopped || current !== revision) return;
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
        const delay = nextHarnessScheduleDelay(rows);
        if (delay === null) return;
        timer = setTimeout(() => {
            timer = undefined;
            void tickHarnessSchedules(dispatch).catch(console.error).finally(() => { if (!stopped) void arm(); });
        }, delay);
    };
    const rearm = () => { if (!ticking) void arm(); };
    const onVisible = () => { if (document.visibilityState === 'visible') rearm(); };
    window.addEventListener(HARNESS_SCHEDULES_CHANGED, rearm);
    // Toggling a conversation's schedule plugin changes which rows are due.
    window.addEventListener(SESSION_PRESETS_CHANGED, rearm);
    document.addEventListener('visibilitychange', onVisible);
    void arm();
    return () => {
        stopped = true;
        if (timer !== undefined) clearTimeout(timer);
        window.removeEventListener(HARNESS_SCHEDULES_CHANGED, rearm);
        window.removeEventListener(SESSION_PRESETS_CHANGED, rearm);
        document.removeEventListener('visibilitychange', onVisible);
    };
}
