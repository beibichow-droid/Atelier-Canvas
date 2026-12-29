import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const records = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../localSkillSessionDb', () => ({ readLocalSkillRecord: async (key: string) => structuredClone(records.get(key)), writeLocalSkillRecord: async (key: string, value: unknown) => { records.set(key, structuredClone(value)); } }));
import { DEFAULT_HARNESS_PLUGIN_CONFIG as defaults, saveHarnessPluginConfig } from '../studioHarnessPlugins';
import { harnessAgentTools, readHarnessAgents, runHarnessAgentTool } from '../studioHarnessAgents';
import { clearHarnessScheduleError, nextHarnessScheduleDelay, nextHarnessCalendarTime, readHarnessSchedules, runHarnessScheduleTool, tickHarnessSchedules, type HarnessSchedule } from '../studioHarnessSchedules';
import { reviewHarnessCall } from '../studioHarnessReview';
import { harnessExecutionArchive } from '../harnessExecutionArchive';
import { requestedHarnessChecks } from '../harnessVerification';

beforeEach(() => {
    records.clear(); const storage = new Map();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) });
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());
describe('adapted Harness execution boundaries', () => {
    it('registers requested checks and leaves explanatory questions and ordinary commands alone', () => {
        expect([...requestedHarnessChecks('先运行 npm test 和 npm run build。再运行 `git status`。')]).toEqual([['npm test', 'require'], ['npm run build', 'require']]);
        expect([...requestedHarnessChecks('验收命令是 `node scripts/check-design.js`。跳过 npm run lint。')]).toEqual([['node scripts/check-design.js', 'require'], ['npm run lint', 'skip']]);
        expect([...requestedHarnessChecks('解释为什么运行 npm test 会报错。请读 `README.md`。')]).toEqual([]);
    });
    it('recalls paged tool output across turns only inside the owning project and conversation', async () => {
        const ref = await harnessExecutionArchive('project-a/thread-1', 'turn-1').onToolResult('step-1', '0123456789');
        expect(await harnessExecutionArchive('project-a/thread-1', 'turn-2').onReadExecution(ref, 3, 4)).toBe('3456\n[3–7 / 10 字符]');
        for (const scope of ['project-b/thread-1', 'project-a/thread-2']) {
            await expect(harnessExecutionArchive(scope, 'turn-2').onReadExecution(ref, 0, 4)).rejects.toThrow('本会话');
        }
    });
    it('keeps daily and weekly wall-clock times after missed runs and rejects empty weekdays', async () => {
        const now = new Date(2026, 9, 26, 10, 0).getTime(); // Monday, after the 09:00 run.
        const calendar = { time: '09:00', weekdays: [1, 2, 3, 4, 5] };
        expect(new Date(nextHarnessCalendarTime(calendar, now))).toEqual(new Date(2026, 9, 27, 9, 0));
        expect(new Date(nextHarnessCalendarTime({ time: '09:00', weekdays: [1] }, now))).toEqual(new Date(2026, 10, 2, 9, 0));
        expect(() => nextHarnessCalendarTime({ time: '09:00', weekdays: [] })).toThrow('星期');
        const at = Date.now() + 60000; saveHarnessPluginConfig('daily', { scheduleEnabled: true });
        await runHarnessScheduleTool('daily', 'schedule_create', { title: '早报', prompt: '检查', calendar, at: new Date(at).toISOString() });
        const dispatch = vi.fn(async () => {}); await tickHarnessSchedules(dispatch, at + 86400000); await tickHarnessSchedules(dispatch, at + 86400001);
        expect(dispatch).toHaveBeenCalledOnce();
        const next = (await readHarnessSchedules('daily'))[0]; expect(next.enabled).toBe(true); expect(new Date(next.nextRun).getHours()).toBe(9);
    });
    it('isolates child results, enforces concurrency/depth and cancels actual child work', async () => {
        const config = { ...defaults, teamEnabled: true, subagentMaxCount: 1 };
        expect(harnessAgentTools(defaults)).toEqual([]);
        const parent = new AbortController(), scope = crypto.randomUUID();
        const run = vi.fn(({ signal }: { signal: AbortSignal }) => new Promise<string>((resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('cancelled'))); }));
        const child = await runHarnessAgentTool(scope, 'subagent', { task: 'inspect', background: true }, config, 0, parent.signal, run) as { id: string };
        await expect(runHarnessAgentTool(scope, 'subagent', { task: 'extra' }, config, 0, undefined, run)).rejects.toThrow('上限');
        expect((await readHarnessAgents('foreign')).children).toEqual([]);
        await expect(runHarnessAgentTool('foreign', 'interrupt_agent', { id: child.id }, config, 0, undefined, run)).rejects.toThrow('不属于');
        parent.abort(); await runHarnessAgentTool(scope, 'wait_agent', { id: child.id }, config, 0, undefined, run);
        expect((await readHarnessAgents(scope)).children[0].status).toBe('stopped');
        await expect(runHarnessAgentTool(scope, 'subagent', { task: 'nested' }, config, 1, undefined, run)).rejects.toThrow('深度');
    });
    it('continues an existing child with its result and rejects stale shared task updates', async () => {
        const config = { ...defaults, teamEnabled: true }, scope = crypto.randomUUID();
        const edit = { undoId: 'one-edit', path: 'C:/project/card.ts', relPath: 'card.ts', added: 1, removed: 1 };
        const recentCommands = [{ command: '. > npm test', ok: false, exitCode: 1 }];
        const run = vi.fn(async () => ({ content: 'first result', failed: true, edits: [edit], recentCommands }));
        const child = await runHarnessAgentTool(scope, 'subagent', { task: 'one' }, config, 0, undefined, run) as { id: string };
        expect(child).toMatchObject({ status: 'failed', edits: [edit], recentCommands });
        await runHarnessAgentTool(scope, 'send_message', { id: child.id, message: 'two' }, config, 0, undefined, run);
        await runHarnessAgentTool(scope, 'wait_agent', { id: child.id }, config, 0, undefined, run);
        expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ prior: `first result\n已修改文件：card.ts\n最近命令记录：${JSON.stringify(recentCommands)}`, task: 'two' }));
        const tasks = await runHarnessAgentTool(scope, 'team_task', { action: 'create', title: 'Task' }, config, 0, undefined, run) as Array<{ id: string }>;
        await runHarnessAgentTool(scope, 'team_task', { action: 'update', id: tasks[0].id, revision: 1, status: 'done' }, config, 0, undefined, run);
        await expect(runHarnessAgentTool(scope, 'team_task', { action: 'update', id: tasks[0].id, revision: 1, status: 'pending' }, config, 0, undefined, run)).rejects.toThrow('已变化');
    });
    it('arms the schedule timer at the nearest due row and stays idle without schedules', () => {
        const now = 1_000_000;
        const row = (scope: string, nextRun: number, enabled = true): HarnessSchedule => ({ id: scope + nextRun, scope, prompt: 'p', nextRun, intervalMs: 0, enabled });
        saveHarnessPluginConfig('on', { scheduleEnabled: true });
        expect(nextHarnessScheduleDelay([], now)).toBeNull();
        expect(nextHarnessScheduleDelay([row('on', now + 5000, false)], now)).toBeNull();
        expect(nextHarnessScheduleDelay([row('on', now + 90_000), row('on', now + 5000)], now)).toBe(5000);
        expect(nextHarnessScheduleDelay([row('on', now - 10_000)], now)).toBe(1000);
        expect(nextHarnessScheduleDelay([row('on', now + 24 * 3600_000)], now)).toBe(3600_000);
        // A due row whose plugin is off must not spin the timer.
        expect(nextHarnessScheduleDelay([row('off', now - 10_000)], now)).toBe(60_000);
    });
    it('dispatches due schedules once, respects disabled scopes and persists failures', async () => {
        const at = Date.now() + 60000;
        saveHarnessPluginConfig('A', { scheduleEnabled: true });
        for (const scope of ['A', 'B']) await runHarnessScheduleTool(scope, 'schedule_create', { prompt: 'task', at: new Date(at).toISOString() });
        const dispatch = vi.fn(async () => {});
        await tickHarnessSchedules(dispatch, at + 1000); await tickHarnessSchedules(dispatch, at + 2000);
        expect(dispatch).toHaveBeenCalledTimes(1); expect(dispatch.mock.calls[0][0]).toMatchObject({ scope: 'A' });
        expect((await readHarnessSchedules('B'))[0].enabled).toBe(true);
        await expect(runHarnessScheduleTool('B', 'schedule_delete', { id: (await readHarnessSchedules('A'))[0].id })).rejects.toThrow('不属于');
        await runHarnessScheduleTool('A', 'schedule_create', { prompt: 'fail', at: new Date(at).toISOString(), intervalMinutes: 1 });
        await tickHarnessSchedules(async () => { throw new Error('archived'); }, at + 3000);
        expect((await readHarnessSchedules('A'))[1]).toMatchObject({ enabled: false, error: 'Error: archived' });
    });
    it('keeps reference snapshots through edits and dispatches them only once', async () => {
        const at = Date.now() + 60000, scope = 'quoted-bot';
        saveHarnessPluginConfig(scope, { scheduleEnabled: true });
        const references = [{ conversationId: 'direct:ui', title: 'UI 设计师', excerpt: '原始品牌要求' }];
        await runHarnessScheduleTool(scope, 'schedule_create', { prompt: '引用品牌要求执行', at: new Date(at).toISOString() }, references);
        references[0].excerpt = '后来新增的内容';
        const row = (await readHarnessSchedules(scope))[0];
        await runHarnessScheduleTool(scope, 'schedule_update', { id: row.id, title: '调整标题' }, references);
        const dispatch = vi.fn(async () => {});
        await tickHarnessSchedules(dispatch, at); await tickHarnessSchedules(dispatch, at + 1000);
        expect(dispatch).toHaveBeenCalledOnce();
        expect(dispatch.mock.calls[0][0]).toMatchObject({ title: '调整标题', references: [{ conversationId: 'direct:ui', title: 'UI 设计师', excerpt: '原始品牌要求' }] });
        expect((await readHarnessSchedules(scope))[0].enabled).toBe(false);
    });
    it('fails closed on malformed model review and returns human-review decisions', async () => {
        const input = { userText: 'read files', tool: 'run_command', args: {}, root: 'D:/test' };
        await expect(reviewHarnessCall(input, async () => 'sure')).rejects.toThrow('未执行');
        await expect(reviewHarnessCall(input, async () => '{"allow":"true"}')).rejects.toThrow('未执行');
        expect(await reviewHarnessCall(input, async () => '{"allow":false,"reason":"not requested"}')).toEqual({ allow: false, reason: 'not requested' });
    });
    it('clears a recovered task error without rearming its schedule or changing the due time', async () => {
        const at = Date.now() + 60000, scope = 'recovered';
        saveHarnessPluginConfig(scope, { scheduleEnabled: true });
        await runHarnessScheduleTool(scope, 'schedule_create', { prompt: '制作页面', at: new Date(at).toISOString() });
        await tickHarnessSchedules(async () => { throw new Error('缺少依赖'); }, at);
        const row = (await readHarnessSchedules(scope))[0];
        await clearHarnessScheduleError('another-workspace', row.id);
        expect((await readHarnessSchedules(scope))[0].error).toContain('缺少依赖');
        await clearHarnessScheduleError(scope, row.id);
        const { error: _error, ...expected } = row;
        expect((await readHarnessSchedules(scope))[0]).toEqual(expected);
        const dispatch = vi.fn(async () => {}); await tickHarnessSchedules(dispatch, at + 60000);
        expect(dispatch).not.toHaveBeenCalled();
    });
    it('defers busy conversations and retries without losing a one-time schedule', async () => {
        const at = Date.now() + 60000;
        saveHarnessPluginConfig('busy', { scheduleEnabled: true });
        await runHarnessScheduleTool('busy', 'schedule_create', { prompt: 'run later', at: new Date(at).toISOString() });
        await tickHarnessSchedules(async () => 'busy', at);
        expect((await readHarnessSchedules('busy'))[0]).toMatchObject({ enabled: true, nextRun: at + 15000 });
        const dispatch = vi.fn(async () => {});
        await tickHarnessSchedules(dispatch, at + 15001);
        expect(dispatch).toHaveBeenCalledOnce();
        expect((await readHarnessSchedules('busy'))[0].enabled).toBe(false);
    });
});
