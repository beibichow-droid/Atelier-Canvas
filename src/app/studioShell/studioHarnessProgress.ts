import { contextWindowForModel } from '../../utils/harnessModelCapabilities';
export { contextWindowForModel } from '../../utils/harnessModelCapabilities';
import type { ChatAgentToolStep, ChatLocalSkillFileEdit } from '../../types';
import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';
import type { CodexChatUsage } from '../../utils/codexChat';

export type HarnessUsageLedger = { uncachedInput: number; cacheRead: number; output: number; latestPrompt: number; cacheWrite?: number; cacheReported?: boolean; reasoning?: number };
export type HarnessModelCall = { id: string; startedAt: number; endedAt?: number; firstTokenAt?: number; outputTokens?: number; failed?: boolean; errorCode?: string; requestId?: string; errorPhase?: string; retry?: number; retryDelayMs?: number };

export type HarnessProgressRow = {
    id: string;
    verb: string;
    detail: string;
    content?: string;
    startedAt?: number;
    elapsedMs?: number;
    status?: 'running' | 'done' | 'error';
    ok?: boolean;
};

const VERB: Record<string, string> = {
    web_search: '搜索网页',
    web_fetch: '读取网页',
    write_file: '写入',
    edit_file: '写入',
    read_file: '读取',
    view_image: '读取',
    grep: '搜索文件内容',
    glob: '搜索文件',
    list_dir: '搜索文件',
    run_command: '运行命令',
    start_process: '运行命令',
    read_process: '读取任务输出',
    stop_process: '停止进程',
    run_code: '运行代码',
    delete_file: '删除',
    move_file: '移动',
    copy_file: '复制',
    mkdir: '创建目录',
    load_skill: '加载技能',
    list_skills: '查看技能',
};

const HIDDEN = new Set(['report_memory_usage', 'task_result', 'update_plan', 'todo_write']);

function clip(text: string, max = 110, showLatest = false): string {
    const flat = String(text || '').replace(/\s+/g, ' ').trim();
    if (flat.length <= max) return flat;
    return showLatest ? `…${flat.slice(-max)}` : `${flat.slice(0, max)}…`;
}

function stepDetail(step: ChatAgentToolStep, edit?: ChatLocalSkillFileEdit): string {
    if (edit) return `${edit.relPath} +${edit.added} -${edit.removed}`;
    if (step.tool === 'run_command' || step.tool === 'win_bash' || step.tool === 'start_process') {
        const command = clip((step.command || step.summary).replace(/^.*? > /, ''));
        if (!step.ok && step.preview) return `${command} — ${clip(step.preview, 80)}`;
        return command;
    }
    return clip(step.summary || step.command || step.tool);
}

export function harnessProgressRows(message: StudioHomeLocalSkillMessage): HarnessProgressRow[] {
    const steps = new Map((message.toolSteps || []).map((step) => [step.id, step]));
    const edits = new Map((message.localSkillEdits || []).filter((edit) => !edit.undone).map((edit) => [edit.toolCallId || '', edit]));
    const seen = new Set<string>();
    const rows: HarnessProgressRow[] = [];
    const pushStep = (step: ChatAgentToolStep) => {
        if (seen.has(step.id) || (HIDDEN.has(step.tool) && step.ok !== false && step.status !== 'error')) return;
        seen.add(step.id);
        const draft = message.codeDrafts?.find((item) => item.id === step.id);
        const edit = edits.get(step.id);
        rows.push({
            id: step.id,
            verb: VERB[step.tool] || '操作',
            detail: edit || !draft ? stepDetail(step, edit) : (draft.path || step.summary),
            status: step.status,
            ok: step.ok,
        });
    };
    for (const trace of message.agentMindTrace || []) {
        if (trace.kind === 'thought' && trace.preview?.trim()) {
            rows.push({
                id: trace.id,
                verb: trace.label === '进展' ? '进展' : '思考',
                detail: clip(trace.preview, 110, trace.status === 'running'),
                content: trace.preview,
                startedAt: trace.startedAt,
                elapsedMs: trace.startedAt && trace.endedAt ? Math.max(0, trace.endedAt - trace.startedAt) : undefined,
                status: trace.status,
                ok: trace.status !== 'error',
            });
            continue;
        }
        const step = steps.get(trace.id);
        if (step) pushStep(step);
    }
    for (const step of message.toolSteps || []) pushStep(step);
    // A provider may return no public reasoning. Its recorded model calls still form
    // real process history, without inventing a reasoning block or a tool operation.
    if (!rows.length) for (const [index, call] of (message.modelCalls || []).entries()) rows.push({
        id: call.id,
        verb: '模型调用',
        detail: `第 ${index + 1} 次响应${message.modelName ? ` · ${message.modelName}` : ''}`,
        startedAt: call.startedAt,
        elapsedMs: call.endedAt ? Math.max(0, call.endedAt - call.startedAt) : undefined,
        status: call.failed ? 'error' : call.endedAt ? 'done' : 'running',
        ok: !call.failed,
    });
    return rows;
}

export function harnessRoundCount(message: StudioHomeLocalSkillMessage): number {
    if (message.modelCalls?.length) return message.modelCalls.length;
    const rounds = (message.agentMindTrace || []).filter((trace) => trace.id.startsWith('plan-round-')).length;
    return Math.max(rounds, message.toolSteps?.length || message.agentMindTrace?.length ? 1 : 0);
}

export function formatHarnessElapsed(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    if (minutes <= 0) return `${seconds}秒`;
    return `${minutes}分${String(seconds).padStart(2, '0')}秒`;
}

export function harnessActionSummary(rows: HarnessProgressRow[]): string {
    const verbs = new Set(rows.filter(row => row.ok !== false && row.status !== 'error' && row.status !== 'running').map((row) => row.verb));
    const bits: string[] = [];
    if (verbs.has('运行命令') || verbs.has('运行代码')) bits.push('执行了命令');
    if (verbs.has('写入')) bits.push('已写入文件');
    if (verbs.has('搜索网页')) bits.push('已搜索网页');
    if (verbs.has('读取网页')) bits.push('已读取网页');
    if ([...verbs].some((verb) => verb.startsWith('搜索文件'))) bits.push('已搜索代码');
    else if (verbs.has('读取')) bits.push('已读取文件');
    if (!bits.length && verbs.has('思考')) return '思考已结束';
    return bits.length ? `${bits.join('，')}等` : '';
}

export function accumulateHarnessUsage(previous: HarnessUsageLedger | undefined, sample: CodexChatUsage): HarnessUsageLedger {
    const safe = (value: number | undefined) => Number.isSafeInteger(value) && value! >= 0 ? value! : 0;
    const input = safe(sample.inputTokens), read = safe(sample.cachedInputTokens), write = safe(sample.cacheWriteTokens);
    const totalInput = Math.max(input, read + write);
    return {
        uncachedInput: (previous?.uncachedInput || 0) + Math.max(0, totalInput - read - write),
        cacheRead: (previous?.cacheRead || 0) + read,
        cacheWrite: (previous?.cacheWrite || 0) + write,
        cacheReported: previous?.cacheReported !== false && sample.cacheReported !== false,
        output: (previous?.output || 0) + safe(sample.outputTokens),
        reasoning: sample.reasoningOutputTokens === undefined ? previous?.reasoning : (previous?.reasoning || 0) + safe(sample.reasoningOutputTokens),
        latestPrompt: totalInput,
    };
}

export function harnessCacheHit(ledger?: Pick<HarnessUsageLedger, 'uncachedInput' | 'cacheRead' | 'cacheWrite' | 'cacheReported'>): number | null {
    if (!ledger || ledger.cacheReported === false) return null;
    const total = ledger.uncachedInput + ledger.cacheRead + (ledger.cacheWrite || 0);
    return total > 0 ? ledger.cacheRead / total : null;
}


export function harnessDurations(message: StudioHomeLocalSkillMessage, now = Date.now()) {
    const spans = (message.agentMindTrace || []).filter(trace => trace.kind !== 'thought' && trace.kind !== 'plan' && trace.startedAt && trace.endedAt && trace.endedAt >= trace.startedAt);
    const toolMs = spans.reduce((sum, trace) => sum + trace.endedAt! - trace.startedAt!, 0);
    const started = message.timestamp || 0;
    const totalMs = started ? Math.max(0, (message.endedAt || now) - started) : 0;
    const calls = message.modelCalls || [];
    const modelMs = calls.length ? calls.reduce((sum, call) => sum + Math.max(0, (call.endedAt || now) - call.startedAt), 0) : Math.max(0, totalMs - toolMs);
    const timed = calls.filter(call => call.firstTokenAt && call.firstTokenAt >= call.startedAt);
    const ttftSum = timed.reduce((sum, call) => sum + call.firstTokenAt! - call.startedAt, 0);
    const ttftCount = timed.length || (!calls.length && message.firstTokenAt && started ? 1 : 0);
    const ttftMs = timed.length ? ttftSum / timed.length : (!calls.length && message.firstTokenAt && started ? Math.max(0, message.firstTokenAt - started) : null);
    const decoded = timed.filter(call => call.endedAt && call.outputTokens !== undefined && call.endedAt > call.firstTokenAt!);
    const decodeMs = decoded.reduce((sum, call) => sum + call.endedAt! - call.firstTokenAt!, 0);
    const decodeTokens = decoded.reduce((sum, call) => sum + call.outputTokens!, 0);
    const output = message.usageLedger?.output ?? message.usage?.outputTokens ?? 0;
    const tps = decodeMs > 0 ? Math.round(decodeTokens * 1000 / decodeMs) : (!calls.length && modelMs >= 500 && output > 0 ? Math.round(output * 1000 / modelMs) : 0);
    return { toolMs, modelMs, totalMs, tps, ttftMs, ttftCount, decodeMs, decodeTokens };
}

export function formatHarnessDuration(ms: number): string {
    if (ms < 60_000) {
        const seconds = Math.round((ms / 1000) * 10) / 10;
        return Number.isInteger(seconds) ? `${seconds}秒` : `${seconds.toFixed(1)}秒`;
    }
    return formatHarnessElapsed(ms);
}

export function formatHarnessPercent(ratio: number): string {
    const rounded = Math.round(ratio * 1000) / 10;
    return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export function harnessMeterFacts(message: StudioHomeLocalSkillMessage, now = Date.now()) {
    const usage = message.usage;
    const ledger = message.usageLedger || (usage ? accumulateHarnessUsage(undefined, usage) : null);
    const hit = harnessCacheHit(ledger || undefined);
    const total = ledger ? ledger.uncachedInput + ledger.cacheRead + (ledger.cacheWrite || 0) + ledger.output : 0;
    const windowTokens = message.contextWindow || contextWindowForModel(message.modelName);
    const latestCall = message.modelCalls?.[message.modelCalls.length - 1];
    const usageIncomplete = !!message.modelCalls?.some(call => call.endedAt && call.outputTokens === undefined);
    const estimated = Boolean((!ledger || (latestCall && latestCall.outputTokens === undefined)) && message.contextParts);
    const pressure = (!estimated && ledger?.latestPrompt) || (message.contextParts ? message.contextParts.system + message.contextParts.tools + message.contextParts.messages : 0);
    const ratio = windowTokens && pressure > 0 ? Math.min(1, pressure / windowTokens) : null;
    return {
        ledger,
        hit,
        total,
        windowTokens,
        estimated,
        usageIncomplete,
        pressure,
        ratio,
        durations: harnessDurations(message, now),
        steps: harnessProgressRows(message).length,
        rounds: harnessRoundCount(message),
        parts: message.contextParts,
    };
}

export function formatHarnessTokens(tokens: number): string {
    if (tokens >= 1_000_000) {
        const value = tokens / 1_000_000;
        return `${value >= 100 ? Math.round(value) : value.toFixed(value >= 10 ? 0 : 1)}M`;
    }
    if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`;
    return String(Math.round(tokens));
}

export function harnessSessionFacts(messages: readonly StudioHomeLocalSkillMessage[], now = Date.now()) {
    const assistants = messages.filter(message => message.role === 'assistant');
    const latest = assistants[assistants.length - 1];
    const lastMetered = [...assistants].reverse().find(message => message.usageLedger || message.usage);
    let ledger: HarnessUsageLedger | undefined;
    let modelMs = 0, toolMs = 0, decodeMs = 0, decodeTokens = 0, ttftSum = 0, ttftCount = 0, steps = 0, turns = 0, usageIncomplete = false;
    for (const message of assistants) {
        const facts = harnessMeterFacts(message, now), time = facts.durations;
        if (facts.rounds > 0 || message.outcome === 'running') turns++;
        steps += facts.rounds;
        usageIncomplete = usageIncomplete || facts.usageIncomplete;
        modelMs += time.modelMs; toolMs += time.toolMs;
        decodeMs += time.decodeMs; decodeTokens += time.decodeTokens;
        if (time.ttftMs !== null) { ttftSum += time.ttftMs * time.ttftCount; ttftCount += time.ttftCount; }
        if (facts.ledger) {
            const sample = facts.ledger;
            ledger = {
                uncachedInput: (ledger?.uncachedInput || 0) + sample.uncachedInput,
                cacheRead: (ledger?.cacheRead || 0) + sample.cacheRead,
                cacheWrite: (ledger?.cacheWrite || 0) + (sample.cacheWrite || 0),
                output: (ledger?.output || 0) + sample.output,
                latestPrompt: sample.latestPrompt,
                cacheReported: ledger?.cacheReported !== false && sample.cacheReported !== false,
                reasoning: (ledger?.reasoning || 0) + (sample.reasoning || 0),
            };
        }
    }
    const latestFacts = latest ? harnessMeterFacts(latest, now) : null;
    const context = latest && lastMetered && latest.modelName === lastMetered.modelName && !latest.usageLedger && !latest.contextParts
        ? harnessMeterFacts(lastMetered, now) : latestFacts;
    return {
        ...context,
        ledger, hit: usageIncomplete ? null : harnessCacheHit(ledger), usageIncomplete,
        total: ledger ? ledger.uncachedInput + ledger.cacheRead + (ledger.cacheWrite || 0) + ledger.output : 0,
        rounds: turns, steps,
        durations: { modelMs, toolMs, ttftMs: ttftCount ? ttftSum / ttftCount : null, tps: decodeMs > 0 ? Math.round(decodeTokens * 1000 / decodeMs) : latestFacts?.durations.tps || 0 },
    };
}
