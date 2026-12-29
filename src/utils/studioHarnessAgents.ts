import { readLocalSkillRecord, writeLocalSkillRecord } from './localSkillSessionDb';
import type { SessionToolDef } from './sessionHarness';
import type { StudioHarnessPluginConfig } from './studioHarnessPlugins';
import type { ChatAgentToolStep, ChatLocalSkillFileEdit } from '../types';

type ChildCommand = Pick<ChatAgentToolStep, 'command' | 'ok' | 'exitCode'>;
export type HarnessChild = { id: string; name: string; task: string; status: 'running' | 'completed' | 'failed' | 'stopped'; result: string; depth: number; updatedAt: number; edits?: ChatLocalSkillFileEdit[]; recentCommands?: ChildCommand[] };
export type HarnessTeamTask = { id: string; title: string; owner: string; status: 'pending' | 'running' | 'done'; revision: number };
type Ledger = { children: HarnessChild[]; tasks: HarnessTeamTask[] };
type Pool = { ledger: Ledger; jobs: Map<string, { abort: AbortController; result: Promise<void> }>; saving: Promise<void> };
const pools = new Map<string, Promise<Pool>>();
export const HARNESS_AGENTS_CHANGED = 'studio-harness-agents-changed';
const announce = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(HARNESS_AGENTS_CHANGED)); };
async function poolFor(scope: string): Promise<Pool> {
    if (!scope) throw new Error('子智能体需要明确的对话归属');
    if (!pools.has(scope)) pools.set(scope, readLocalSkillRecord<Ledger>(`harness-agents:${scope}`).then(saved => ({
        ledger: { children: (saved?.children || []).map(child => child.status === 'running' ? { ...child, status: 'stopped', result: '应用关闭或重载后任务已停止，可发送消息继续。' } : child), tasks: saved?.tasks || [] },
        jobs: new Map(), saving: Promise.resolve(),
    })));
    return pools.get(scope)!;
}
async function save(scope: string, pool: Pool) {
    const snapshot = structuredClone(pool.ledger);
    pool.saving = pool.saving.catch(() => {}).then(() => writeLocalSkillRecord(`harness-agents:${scope}`, snapshot));
    await pool.saving; announce();
}
export async function readHarnessAgents(scope: string): Promise<Ledger> { return structuredClone((await poolFor(scope)).ledger); }
export async function hasRunningHarnessAgents(scope: string) { return pools.has(scope) && (await pools.get(scope)!).jobs.size > 0; }
export async function stopHarnessAgents(scope: string) {
    if (!pools.has(scope)) return;
    const pool = await pools.get(scope)!;
    const jobs = [...pool.jobs.values()];
    jobs.forEach(job => job.abort.abort());
    await Promise.all(jobs.map(job => job.result));
}
export async function stopHarnessChild(scope: string, id: string) {
    const pool = await poolFor(scope);
    const job = pool.jobs.get(id);
    if (!pool.ledger.children.some(child => child.id === id)) throw new Error('子智能体不属于当前对话');
    job?.abort.abort();
    if (job) await job.result;
}
export function harnessTool(name: string, description: string, properties: Record<string, unknown>, required: string[] = []): SessionToolDef {
    return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } } };
}
const string = { type: 'string' };
export function harnessAgentTools(config: StudioHarnessPluginConfig): SessionToolDef[] {
    if (!config.subagentEnabled && !config.teamEnabled) return [];
    return [
        harnessTool('subagent', '委派一个明确任务到独立子对话，继承当前工作区、模型路由和权限。默认等待结果；background 可后台运行。', { task: string, name: string, background: { type: 'boolean' } }, ['task']),
        harnessTool('list_agents', '列出当前父对话的子智能体及真实结果。', {}),
        harnessTool('wait_agent', '等待指定子智能体最多 30 秒，随后返回当前状态。', { id: string }, ['id']),
        harnessTool('send_message', '给当前父对话已有子智能体发送后续任务。运行中的成员请先等待或中断。', { id: string, message: string }, ['id', 'message']),
        harnessTool('interrupt_agent', '停止当前父对话的指定子智能体，保留结果。', { id: string }, ['id']),
        ...(config.teamEnabled ? [harnessTool('team_task', '共享任务板。list 列表，create 新建，update 需携带当前 revision 防止覆盖其他成员修改。任务不会自动启动成员。', { action: { type: 'string', enum: ['list', 'create', 'update'] }, id: string, title: string, owner: string, status: { type: 'string', enum: ['pending', 'running', 'done'] }, revision: { type: 'integer' } }, ['action'])] : []),
    ];
}
export type HarnessChildRunner = (input: { id: string; task: string; prior: string; depth: number; signal: AbortSignal }) => Promise<string | { content: string; failed: boolean; edits: ChatLocalSkillFileEdit[]; recentCommands?: ChildCommand[] }>;
export async function runHarnessAgentTool(scope: string, name: string, args: Record<string, unknown>, config: StudioHarnessPluginConfig, depth: number, parentSignal: AbortSignal | undefined, run: HarnessChildRunner): Promise<unknown> {
    parentSignal?.throwIfAborted();
    const pool = await poolFor(scope);
    if (name === 'list_agents') return structuredClone(pool.ledger.children);
    if (name === 'team_task') {
        if (!config.teamEnabled) throw new Error('团队插件未启用');
        if (args.action === 'list') return structuredClone(pool.ledger.tasks);
        if (args.action === 'create') {
            const title = String(args.title || '').trim();
            if (!title || title.length > 2000 || pool.ledger.tasks.length >= 256) throw new Error('任务标题为空、过长或任务数达到上限');
            pool.ledger.tasks.push({ id: crypto.randomUUID(), title, owner: String(args.owner || ''), status: 'pending', revision: 1 });
        } else if (args.action === 'update') {
            const task = pool.ledger.tasks.find(row => row.id === args.id);
            if (!task || task.revision !== args.revision) throw new Error('任务已变化，请重新读取任务板后更新');
            if (args.status && !['pending', 'running', 'done'].includes(String(args.status))) throw new Error('任务状态无效');
            if (args.status) task.status = args.status as HarnessTeamTask['status'];
            if (typeof args.owner === 'string') task.owner = args.owner;
            task.revision++;
        } else throw new Error('未知任务板操作');
        await save(scope, pool); return structuredClone(pool.ledger.tasks);
    }
    let child = pool.ledger.children.find(row => row.id === args.id);
    if (name === 'interrupt_agent') { await stopHarnessChild(scope, String(args.id)); return structuredClone(child); }
    if (name === 'wait_agent') {
        if (!child) throw new Error('子智能体不属于当前对话');
        const job = pool.jobs.get(child.id);
        if (job) {
            let timer: ReturnType<typeof setTimeout> | undefined;
            try { await Promise.race([job.result, new Promise(resolve => { timer = setTimeout(resolve, 30_000); })]); }
            finally { clearTimeout(timer); }
        }
        parentSignal?.throwIfAborted(); return structuredClone(child);
    }
    const task = String(name === 'send_message' ? args.message || '' : args.task || '').trim();
    if (!task || task.length > 32000) throw new Error('请提供 1 至 32000 字符的子任务');
    if (pool.jobs.size >= config.subagentMaxCount) throw new Error('当前并发子智能体已达到配置上限，请先等待成员完成');
    if (name === 'send_message') {
        if (!child) throw new Error('子智能体不属于当前对话');
        if (pool.jobs.has(child.id)) throw new Error('该成员正在运行，请先等待或中断后发送');
    } else {
        if (depth >= config.subagentMaxDepth) throw new Error('已达到子智能体递归深度上限');
        if (pool.ledger.children.length >= 64) throw new Error('当前对话最多保留 64 个子智能体，请复用已有成员');
        child = { id: crypto.randomUUID(), name: String(args.name || `成员 ${pool.ledger.children.length + 1}`).slice(0, 80), task, result: '', status: 'running', depth: depth + 1, updatedAt: Date.now() };
        pool.ledger.children.push(child);
    }
    const current = child;
    const changedFiles = [...new Set(child.edits?.map(edit => edit.relPath))];
    const prior = [child.result, changedFiles.length && `已修改文件：${changedFiles.join('、')}`, child.recentCommands?.length && `最近命令记录：${JSON.stringify(child.recentCommands)}`].filter(Boolean).join('\n');
    current.task = task; current.status = 'running'; current.updatedAt = Date.now();
    const abort = new AbortController();
    const cancel = () => abort.abort();
    parentSignal?.addEventListener('abort', cancel, { once: true });
    if (parentSignal?.aborted) cancel();
    const result = (async () => {
        try {
            await save(scope, pool); abort.signal.throwIfAborted();
            const result = await run({ id: current.id, task, prior, depth: current.depth, signal: abort.signal });
            current.result = typeof result === 'string' ? result : result.content;
            if (typeof result !== 'string') {
                current.edits = [...(current.edits || []), ...result.edits];
                if (result.recentCommands?.length) current.recentCommands = [...(current.recentCommands || []), ...result.recentCommands].slice(-8);
            }
            current.status = abort.signal.aborted ? 'stopped' : typeof result !== 'string' && result.failed ? 'failed' : 'completed';
        }
        catch (error) { current.status = abort.signal.aborted ? 'stopped' : 'failed'; current.result = error instanceof Error ? error.message : String(error); }
        finally {
            current.updatedAt = Date.now(); pool.jobs.delete(current.id); parentSignal?.removeEventListener('abort', cancel);
            try { await save(scope, pool); } catch (error) { current.status = 'failed'; current.result += `\n无法保存成员结果：${String(error)}`; announce(); }
        }
    })();
    pool.jobs.set(current.id, { abort, result });
    if (args.background !== true && name !== 'send_message') await result;
    return structuredClone(current);
}
