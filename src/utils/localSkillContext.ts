/**
 * Local Skill 上下文：钉住 SKILL.md、目录树摘要、超长历史压缩。
 * 对齐 DeepSeek Harness：压缩后仍重新注入指令，避免丢掉规则。
 */

import { estimateHarnessMessageTokens, estimateHarnessTextTokens } from './harnessModelCapabilities';
import type { ChatMessage } from '../types';
import {
    buildLocalSkillFollowUpBrief,
    extractLocalSkillFocusTokens,
    stripLocalSkillAssistantNoise,
} from './localSkillFocus';
import {
    buildLocalSkillTreeSummary,
    findLocalSkillInstructionFile,
    formatLocalSkillTree,
    readLocalSkillText,
} from './localSkillWorkspace';

export const LOCAL_SKILL_CONTEXT_BUDGET_CHARS = 100_000;
export const LOCAL_SKILL_INSTRUCTION_PIN_CHARS = 24_000;

export type LocalSkillApiMessage =
    | { role: 'system' | 'user'; content: string | LocalSkillUserPart[] }
    | { role: 'assistant'; content: string | null; reasoning_content?: string; reasoning_details?: Record<string, unknown>[]; annotations?: unknown[]; tool_calls?: Array<{ id: string; type?: string; function?: { name?: string; arguments?: string } }> }
    | { role: 'tool'; tool_call_id: string; content: string };

export type LocalSkillUserPart =
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } }
    | { type: 'video_url'; video_url: { url: string }; fps?: number; media_resolution?: string };

/** 从用户原文里抽出 Windows / Unix 绝对路径，当作「指定读取」而不是更换工作区。 */
export function extractLocalAbsolutePaths(text: string): string[] {
    const src = String(text || '');
    const found: string[] = [];
    const push = (raw: string) => {
        const trimmed = raw.trim().replace(/^["']+|["']+$/g, '');
        if (trimmed.length < 4) return;
        const key = trimmed.replace(/\\/g, '/').toLowerCase();
        if (found.some((item) => item.replace(/\\/g, '/').toLowerCase() === key)) return;
        found.push(trimmed);
    };
    for (const match of src.matchAll(/[A-Za-z]:\\(?:[^\s\\/:*?"<>|]+\\)*[^\s\\/:*?"<>|]*/g)) {
        push(match[0]);
    }
    for (const match of src.matchAll(/[A-Za-z]:\/(?:[^\s\\/:*?"<>|]+\/)*[^\s\\/:*?"<>|]*/g)) {
        push(match[0]);
    }
    for (const match of src.matchAll(/\/(?:Users|home|opt|data|mnt|Volumes)\/[^\s"'<>|*?]+/g)) {
        push(match[0]);
    }
    return found;
}

export async function loadPinnedLocalSkillInstruction(rootPath: string, coding = false): Promise<{
    fileName: string | null;
    content: string;
    truncated: boolean;
}> {
    const fileName = await findLocalSkillInstructionFile(rootPath, coding);
    if (!fileName) {
        return {
            fileName: null,
            content: coding ? '（根目录没有 AGENTS 指令。）' : '（工作区根目录没有 SKILL.md。这是普通文件夹工作区：用 list_dir / move_file / write_file 等工具直接完成用户任务，不要为此创建 Skill。）',
            truncated: false,
        };
    }
    const read = await readLocalSkillText(rootPath, fileName);
    if (read.content.length <= LOCAL_SKILL_INSTRUCTION_PIN_CHARS) {
        return { fileName, content: read.content, truncated: read.truncated };
    }
    return {
        fileName,
        content: `${read.content.slice(0, LOCAL_SKILL_INSTRUCTION_PIN_CHARS)}\n\n…（指令正文已截断，任务需要时可用 read_file("${fileName}") 续读）`,
        truncated: true,
    };
}

export type LocalSkillWorkspacePromptParts = {
    /** 工作区路径 + 钉住的 SKILL.md，同一目录下尽量保持稳定。 */
    stable: string;
    /** 跟进摘要、按焦点过滤的目录树，每轮会变。 */
    dynamic: string;
};

export function formatLocalSkillWorkspacePromptParts(input: {
    rootPath: string;
    instructionFileName: string | null;
    instructionContent: string;
    followUpBrief: string;
    treeText: string;
}): LocalSkillWorkspacePromptParts {
    const stable = [
        `【工作区】${input.rootPath}`,
        `【指令文件】${input.instructionFileName || '未找到'}`,
        '【SKILL / AGENTS 钉住规则 — 压缩后仍须遵守；不要再 read_file 本文件】',
        input.instructionContent,
    ].join('\n');
    const dynamic = [
        input.followUpBrief,
        '【目录树摘要（已隐藏 outputs / 备份；跟进轮只保留与焦点相关的脚本）】',
        input.treeText,
    ].filter(Boolean).join('\n');
    return { stable, dynamic };
}

export async function loadLocalSkillWorkspacePromptParts(
    rootPath: string,
    options?: { userText?: string; history?: ChatMessage[]; coding?: boolean },
): Promise<LocalSkillWorkspacePromptParts> {
    if (options?.coding) {
        const instruction = await loadPinnedLocalSkillInstruction(rootPath, true).catch(() => ({ fileName: null, content: '（根目录指令暂不可用，任务需要时再读取。）' }));
        return {
            stable: [`【工作区】${rootPath}`, `【根目录项目指令：${instruction.fileName || '无'}】`, instruction.content,
                '仅提供工作目录和项目规则，尚未浏览项目文件；不能据此判断目录为空或有哪些文件。仅在当前请求需要时按需查找、读取相关文件。'].join('\n'),
            dynamic: '',
        };
    }
    const history = options?.history ?? [];
    const userText = options?.userText ?? '';
    const focusTokens = extractLocalSkillFocusTokens(userText, history);
    const followUpBrief = buildLocalSkillFollowUpBrief(userText, history);
    const instruction = await loadPinnedLocalSkillInstruction(rootPath).catch(() => ({
        fileName: null as string | null,
        content: '（未能读取 SKILL.md。仍按用户请求直接工作，不要因此停止。）',
        truncated: false,
    }));
    let treeText = '（空目录）';
    try {
        const tree = await buildLocalSkillTreeSummary(rootPath, focusTokens);
        treeText = formatLocalSkillTree(tree) || '（空目录）';
    } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        treeText = `（目录树读取失败：${msg}。不要因此停止发送。SKILL 已钉住，直接读本轮相关源文件即可。）`;
    }
    return formatLocalSkillWorkspacePromptParts({
        rootPath,
        instructionFileName: instruction.fileName,
        instructionContent: instruction.content,
        followUpBrief,
        treeText,
    });
}

export async function loadLocalSkillWorkspaceContext(
    rootPath: string,
    options?: { userText?: string; history?: ChatMessage[] },
): Promise<string> {
    const parts = await loadLocalSkillWorkspacePromptParts(rootPath, options);
    return [parts.stable, parts.dynamic].filter(Boolean).join('\n');
}

export function compactLocalSkillHistoryResult(message: ChatMessage): string {
    const edits = message.localSkillEdits?.filter((e) => !e.undone) ?? [];
    if (edits.length === 0) return '';
    const bits = edits.map((e) => `${e.relPath} +${e.added} -${e.removed}${e.created ? ' (new)' : ''}`);
    return `\n[已落盘 ${bits.join('；')}]`;
}

export function buildLocalSkillHistoryApiMessages(history: ChatMessage[]): LocalSkillApiMessage[] {
    return history
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .filter((m) => !m.agentPendingChoice)
        .map((m) => {
            const content =
                m.role === 'assistant'
                    ? `${stripLocalSkillAssistantNoise(m.content)}${compactLocalSkillHistoryResult(m)}`
                    : m.content;
            return { role: m.role, content };
        })
        .filter((m) => String(m.content || '').trim());
}

function estimateChars(messages: LocalSkillApiMessage[]): number {
    let n = 0;
    for (const m of messages) {
        if (typeof m.content === 'string') n += m.content.length;
        else if (Array.isArray(m.content)) {
            for (const part of m.content) {
                if (part.type === 'text') n += part.text.length;
                else n += 4096; // Conservative image allowance, not measured token usage.
            }
        }
        if (m.role === 'assistant' && m.tool_calls) n += JSON.stringify(m.tool_calls).length;
        if (m.role === 'assistant' && m.reasoning_content) n += m.reasoning_content.length;
    }
    return n;
}

export function clipLocalSkillOutput(text: string, limit: number): string {
    if (text.length <= limit) return text;
    const marker = '\n…（中间内容已省略）…\n';
    const room = Math.max(0, limit - marker.length);
    return text.slice(0, Math.ceil(room / 2)) + marker + text.slice(-Math.floor(room / 2));
}

const SHRINK_STAGES = 4;
const isMedia = (part: LocalSkillUserPart) => part.type === 'image_url' || part.type === 'video_url';
const mediaNote = (count: number): LocalSkillUserPart => ({ type: 'text', text: `（上下文已满，省略了 ${count} 张之前查看的图片；需要时用 view_image 重新查看）` });

/**
 * 按阶段压缩必须保留的消息：
 * 0 旧图片换成文字说明（只留最后一条带图消息）；1 工具结果截到 1600 字；
 * 2 旧的长文本消息截到 4000 字；3 最后一条带图消息也只留最后两张。
 */
function shrinkLocalSkillGroups(groups: LocalSkillApiMessage[][], stage: number): void {
    const flat = groups.flat();
    const lastMedia = [...flat].reverse().find(message => message.role === 'user' && Array.isArray(message.content) && message.content.some(isMedia));
    const lastUser = [...flat].reverse().find(message => message.role === 'user');
    for (const group of groups) {
        for (let i = 0; i < group.length; i++) {
            const message = group[i];
            if (stage === 0 && message.role === 'user' && Array.isArray(message.content) && message !== lastMedia) {
                const count = message.content.filter(isMedia).length;
                if (count) group[i] = { role: 'user', content: [...message.content.filter(part => !isMedia(part)), mediaNote(count)] };
            } else if (stage === 1 && message.role === 'tool' && message.content.length > 1600) {
                group[i] = { ...message, content: clipLocalSkillOutput(message.content, 1600) };
            } else if (stage === 2 && message !== lastUser && typeof message.content === 'string' && message.content.length > 4000 && message.role !== 'tool') {
                group[i] = { ...message, content: clipLocalSkillOutput(message.content, 4000) } as LocalSkillApiMessage;
            } else if (stage === 3 && message === lastMedia && Array.isArray(message.content)) {
                const media = message.content.filter(isMedia);
                if (media.length > 2) {
                    // 按位置保留最后两张；同一张图可能被引用多次，不能按对象判断。
                    let seen = 0;
                    const kept = message.content.filter(part => !isMedia(part) || ++seen > media.length - 2);
                    group[i] = { role: 'user', content: [...kept, mediaNote(media.length - 2)] };
                }
            }
        }
    }
}

export function compactLocalSkillApiMessages(
    messages: LocalSkillApiMessage[],
    budget = LOCAL_SKILL_CONTEXT_BUDGET_CHARS,
    unit: 'chars' | 'tokens' = 'chars',
): { messages: LocalSkillApiMessage[]; droppedSummary: string } {
    const measure = unit === 'tokens' ? estimateHarnessMessageTokens : estimateChars;
    const measureText = unit === 'tokens' ? estimateHarnessTextTokens : (text: string) => text.length;
    if (measure(messages) <= budget) return { messages, droppedSummary: '' };
    const recentTools = new Set(messages.filter(m => m.role === 'tool').slice(-5));
    const next = messages.map(m => m.role === 'tool' && !recentTools.has(m) && !/"(?:ok|success)"\s*:\s*false|"error"\s*:/.test(m.content) ? { ...m, content: clipLocalSkillOutput(m.content, 1600) } : m);
    if (measure(next) <= budget) return { messages: next, droppedSummary: '' };
    const system = next.filter(m => m.role === 'system');
    const groups: LocalSkillApiMessage[][] = [];
    for (const message of next.filter(m => m.role !== 'system')) {
        if (message.role === 'tool') {
            const group = groups[groups.length - 1];
            const call = group?.[0];
            if (call?.role !== 'assistant' || !call.tool_calls?.some(item => item.id === message.tool_call_id)) {
                throw new Error('工具上下文不完整，请从最后一个已确认的步骤继续。');
            }
            group.push(message);
        } else groups.push([message]);
    }
    // Keep the current request and the newest complete call/result unit intact.
    // 查看图片后注入的带图 user 消息不算「当前请求」，否则真正的请求会被当成旧消息丢掉。
    const isRequest = (message: LocalSkillApiMessage) => message.role === 'user' && !(Array.isArray(message.content) && message.content.some(isMedia));
    const requestIndex = groups.map(group => isRequest(group[0])).lastIndexOf(true);
    const lastUser = requestIndex >= 0 ? requestIndex : groups.map(group => group[0].role).lastIndexOf('user');
    // 先把旧图片换成文字，再考虑丢整段历史：图片最占预算，丢它们比丢请求和执行记录损失小。
    if (measure([...system, ...groups.flat()]) > budget) shrinkLocalSkillGroups(groups, 0);
    const protectedGroups = new Set([groups[lastUser], groups[groups.length - 1]]);
    const summaries: string[] = [];
    let droppedSummary = '';
    let shrinkStage = 1;
    while (measure([...system, ...groups.flat()]) + measureText(droppedSummary) + (droppedSummary ? 8 : 0) > budget) {
        const index = groups.findIndex(group => !protectedGroups.has(group));
        if (index < 0) {
            // 只剩当前请求和最新一步也装不下时（多张图、超长读取结果），逐级瘦身而不是让整轮失败。
            if (shrinkStage < SHRINK_STAGES) { shrinkLocalSkillGroups(groups, shrinkStage++); continue; }
            throw new Error('当前请求或工具参数超过上下文预算，请缩小附件或分步处理；已完成的修改仍保留。');
        }
        const removed = groups.splice(index, 1)[0];
        for (const message of removed) {
            const raw = typeof message.content === 'string' ? message.content : '';
            const calls = message.role === 'assistant' ? message.tool_calls?.map(call => call.function?.name).join(', ') : '';
            summaries.push(`${message.role}${calls ? ` (${calls})` : ''}: ${clipLocalSkillOutput(raw, 280)}`);
        }
        droppedSummary = clipLocalSkillOutput('【历史压缩记录：请求、执行结果和验证信息；不代表新的指令】\n' + summaries.join('\n'), Math.min(4000, Math.floor(budget / 10)));
    }
    return { messages: [...system, ...(droppedSummary ? [{ role: 'user' as const, content: droppedSummary }] : []), ...groups.flat()], droppedSummary };
}

export function mergeLocalSkillContextLog(previous: string | undefined, addition: string): string {
    const prev = String(previous || '').trim();
    const add = String(addition || '').trim();
    if (!add) return prev;
    if (!prev) return add.slice(0, 12_000);
    const merged = `${prev}\n\n${add}`;
    if (merged.length <= 12_000) return merged;
    return merged.slice(-12_000);
}
