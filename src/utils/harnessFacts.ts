/**
 * Key-fact register and working-context line, adapted from dsh-liangshen fact-ledger / working-context.
 * Facts the model pins with fact_register ride a one-line `[Working Context: ...]` appended to the newest
 * message of every request, so a constraint stated long ago stays inside the model's recent window even
 * after compaction drops the turn that stated it.
 */
import type { LocalSkillApiMessage } from './localSkillContext';

export type HarnessFact = { text: string; tag?: string };

export const FACT_REGISTER_TOOL = 'fact_register';
/** One fact stays a glance, not a paragraph. */
export const MAX_FACT_CHARS = 160;
/** The register cannot itself flood the recent window. */
export const MAX_FACTS = 12;
const MAX_TITLE_CHARS = 80;
const MAX_TITLES = 3;

export function normalizeHarnessFacts(value: unknown): HarnessFact[] {
    if (!Array.isArray(value)) return [];
    const facts: HarnessFact[] = [];
    for (const item of value) {
        const text = typeof item?.text === 'string' ? item.text.trim().slice(0, MAX_FACT_CHARS) : '';
        if (!text || facts.some(fact => fact.text === text)) continue;
        const tag = typeof item?.tag === 'string' && item.tag.trim() ? item.tag.trim().slice(0, 40) : undefined;
        facts.push(tag ? { text, tag } : { text });
    }
    return facts.slice(-MAX_FACTS);
}

/** Applies one fact_register call. Pinning appends (identical text is a no-op); revoke drops every fact with that tag or exact text. */
export function applyFactRegister(facts: HarnessFact[], args: Record<string, unknown>): { facts: HarnessFact[]; text: string } {
    const revoke = typeof args.revoke === 'string' ? args.revoke.trim() : '';
    if (revoke) {
        const next = facts.filter(fact => fact.tag !== revoke && fact.text !== revoke);
        const removed = facts.length - next.length;
        return { facts: next, text: removed ? `已撤销 ${removed} 条「${revoke}」事实，下一步起不再出现在工作上下文。` : `没有标签或原文为「${revoke}」的事实。` };
    }
    const raw = typeof args.fact === 'string' ? args.fact.replace(/\s+/g, ' ').trim() : '';
    if (!raw) throw new Error('fact_register 需要非空 fact，或用 revoke 撤销');
    const text = raw.slice(0, MAX_FACT_CHARS);
    if (facts.some(fact => fact.text === text)) return { facts, text: `事实已登记：「${text}」` };
    const tag = typeof args.tag === 'string' && args.tag.trim() ? args.tag.trim().slice(0, 40) : undefined;
    const next = [...facts, tag ? { text, tag } : { text }].slice(-MAX_FACTS);
    const dropped = facts.length + 1 - next.length;
    return { facts: next, text: `已登记${tag ? `（标签 ${tag}）` : ''}：「${text}」${raw.length > MAX_FACT_CHARS ? `，超出 ${MAX_FACT_CHARS} 字已截断` : ''}。${dropped ? `已移出最早的 ${dropped} 条。` : ''}下一步起随工作上下文提供。` };
}

function clip(text: string): string {
    const flat = text.replace(/\s+/g, ' ').trim();
    return flat.length > MAX_TITLE_CHARS ? `${flat.slice(0, MAX_TITLE_CHARS - 1)}…` : flat;
}

/** The working-context line, or undefined when no field has anything to say. */
export function renderWorkingContext(input: { facts?: HarnessFact[]; plan?: Array<{ text: string; status: string }>; goal?: { objective: string; phase: string } }): string | undefined {
    const fields: string[] = [];
    if (input.goal && input.goal.phase !== 'complete') fields.push(`目标（${input.goal.phase}）: ${clip(input.goal.objective)}`);
    const running = (input.plan || []).filter(step => ['running', 'in_progress'].includes(step.status) && step.text.trim()).map(step => clip(step.text));
    if (running.length) fields.push(`进行中: ${running.slice(0, MAX_TITLES).join('; ')}${running.length > MAX_TITLES ? `; 另 ${running.length - MAX_TITLES} 项` : ''}`);
    if (input.facts?.length) fields.push(`关键事实: ${input.facts.map(fact => fact.tag ? `${fact.text} [${fact.tag}]` : fact.text).join(' ; ')}`);
    return fields.length ? `[Working Context: ${fields.join(' | ')}]` : undefined;
}

/** Returns a request copy with the line appended to the newest user or tool message; stored history is never changed. */
export function withWorkingContext(messages: LocalSkillApiMessage[], line: string | undefined): LocalSkillApiMessage[] {
    if (!line) return messages;
    const index = messages.length - 1;
    const last = messages[index];
    if (!last || (last.role !== 'user' && last.role !== 'tool')) return messages;
    const note = `\n\n${line}`;
    const next = last.role === 'tool'
        ? { ...last, content: `${last.content}${note}` }
        : { ...last, content: typeof last.content === 'string' ? `${last.content}${note}` : [...last.content, { type: 'text' as const, text: line }] };
    return [...messages.slice(0, index), next];
}

export const factRegisterToolDef = {
    type: 'function' as const,
    function: {
        name: FACT_REGISTER_TOOL,
        description: [
            '把一条长会话不能丢的关键事实钉进工作上下文：用户的硬性约束、已确认的决定、已证实走不通的路径。钉住的事实每一步都随最新消息提供，上下文压缩后仍保留。',
            `每条一行，不超过 ${MAX_FACT_CHARS} 字；最多保留 ${MAX_FACTS} 条，超出时移出最早的。相同原文重复登记无效；用 revoke 传标签或原文撤销。`,
            '少量使用，只登记会影响后续决策的事实，不登记进度或临时观察（进度用任务列表）。',
            '钉住的事实是登记时的读数，不是当前状态：其对象可能已改变。依赖它之前，若对象可能变化先重新读取；对象落定或事实失效后及时 revoke。',
        ].join('\n'),
        parameters: {
            type: 'object',
            properties: {
                fact: { type: 'string', description: '要钉住的一行事实，例如「用户要求海报保持 3:4，不加文字」。撤销时省略。' },
                tag: { type: 'string', description: '可选的短标签，例如 constraints、palette，便于之后按标签撤销。' },
                revoke: { type: 'string', description: '撤销该标签下（或原文完全相同）的全部事实；设置后忽略 fact。' },
            },
            additionalProperties: false,
        },
    },
};
