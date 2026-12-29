import type { CanvasNode, ChatMessage, HistoryItem } from '../../types';
import { botTaskChatId, getStudioBots } from '../studioShell/studioBots';
import { botMemoryOwnerName } from '../studioShell/studioBotMemoryArchive';
import { confirmProjectMemoryCandidate, getProjectMemoryState, upsertProjectMemoryCandidate, type ProjectMemoryEvidence, type ProjectMemoryExperience, type ProjectBotMemory } from '../../stores/projectMemoryStore';
import { projectMemoryChatEvidence, type MemoryChatSource } from '../../utils/projectMemoryChatEvidence';

export type MemoryFeedbackResult = {
    label: string;
    task: string;
    projectId?: string;
    signalId: string;
    evidence: ProjectMemoryEvidence[];
    sourcePrompt?: string;
    botMemory?: ProjectBotMemory;
};

export function feedbackKey(value: string): string {
    let hash = 2166136261;
    for (const char of value) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    return (hash >>> 0).toString(16);
}

/** Capture the clicked output, never infer approval from selection, saving or generation success. */
export function memoryFeedbackResult(input: {
    url: string; node?: CanvasNode; history?: HistoryItem; projectId?: string | null; assetId?: string;
}): MemoryFeedbackResult | null {
    const { node, history } = input;
    if (!input.url || (!node && !history) || (history && history.status !== 'completed')) return null;
    const sourceId = history?.id ?? node!.id;
    const type = history ? 'history' : 'canvas_node';
    const label = node?.nodeName?.trim() || (history ? `${history.modelName} · 创作结果` : '画布结果');
    const sourcePrompt = history?.prompt?.trim().slice(0, 1200);
    const botRunId = history?.harnessImage?.scope.match(/^studio-home:.*:bot-([^:]+)$/)?.[1];
    const bots = botRunId ? getStudioBots() : undefined;
    const botTask = bots?.tasks.find(task => task.runs.some(run => run.id === botRunId));
    if (botRunId && !botTask) return null;
    const chat = botTask ? bots?.conversations.find(chat => chat.id === botTaskChatId(botTask)) : undefined;
    if (botRunId && !chat) return null;
    const owner = chat ? chat.kind === 'group' ? `group:${chat.id}` : `bot:${chat.adminId}` : undefined;
    const botMemory = owner ? { owner, name: botMemoryOwnerName(bots!, owner) } : undefined;
    const resultId = input.assetId || input.url;
    const imageIndex = history?.mjImages?.indexOf(input.url) ?? -1;
    return {
        label, task: (node?.nodeName?.trim() || sourcePrompt || '').slice(0, 160),
        projectId: botMemory ? undefined : input.projectId || undefined, botMemory,
        signalId: `${type}:${sourceId}:${feedbackKey(resultId)}`,
        sourcePrompt,
        evidence: [{ id: `feedback-${type}-${sourceId}-${feedbackKey(resultId)}`, type, sourceId,
            label: `${label}${imageIndex >= 0 ? ` · 第 ${imageIndex + 1} 张` : ''} · 已反馈的结果`,
            assetId: input.assetId,
            thumbnailUrl: imageIndex >= 0 ? history?.mjThumbnails?.[imageIndex] || input.url : history?.thumbnailUrl || node?.thumbnailUrl || input.url },
            ...(botTask ? [{ id: `bot-chat:${botTask.id}`, type: 'bot_chat' as const, sourceId: botTask.id, sessionId: botTaskChatId(botTask), label: botTask.prompt.slice(0, 180) }] : [])],
    };
}

export function saveProjectMemoryFeedback(input: {
    result: MemoryFeedbackResult;
    kind: 'approved' | 'correction';
    task: string;
    rule: string;
    reuse: 'project' | 'similar';
}) {
    const task = input.task.trim().slice(0, 160), rule = input.rule.trim().slice(0, 1200);
    if (task.length < 2 || rule.length < 6 || (input.reuse === 'project' && !input.result.projectId)) return null;
    const experience: ProjectMemoryExperience = { kind: input.kind, task,
        projectId: input.reuse === 'project' ? input.result.projectId : undefined,
        sourceProjectId: input.result.projectId,
        signals: [input.result.signalId], sourcePrompt: input.result.sourcePrompt };
    const item = upsertProjectMemoryCandidate({ scope: 'personal', category: input.kind === 'correction' ? 'corrections' : 'workflow',
        content: rule, evidence: input.result.evidence, experience, botMemory: input.result.botMemory,
        originKey: `feedback:${input.kind}:${feedbackKey(JSON.stringify([...(input.result.botMemory ? [input.result.botMemory.owner] : []), experience.projectId, task, rule.replace(/\s+/g, '')]))}` });
    if (item && (item.status === 'candidate' || item.status === 'conflict')) confirmProjectMemoryCandidate(item.id);
    return item ? getProjectMemoryState().items.find(current => current.id === item.id)! : null;
}

const CORRECTION_RULE_HINT = /不要|(?<![分个区识])别再?|不能|改回|改成|保留|又.*(?:错|改)|还是.*(?:错|变)/;
const CORRECTION_DOMAIN_HINT = /参考|角色|怪物|幻兽|美术|画风|风格|服装|衣服|配色|颜色|背景|文字|字体|字幕|比例|分镜|镜头|构图|布局|素材|导出/;

// Only explicit, concrete correction sentences. Quoted examples, vague dissatisfaction, and rambling task briefs are not lessons.
export function correctionSentences(content: string): string[] {
    const direct = content.replace(/```[\s\S]*?```/g, '').split('\n').filter(line => !/^\s*>/.test(line)).join('\n');
    const isTaskBrief = (line: string) =>
        /^(?:请)?(?:继续|再)?帮我/.test(line)
        && /设计|生成|制作|画|做一/.test(line)
        && line.split(/[，,；;]+/).length >= 3;
    const picked: string[] = [];
    for (const line of direct.split(/[。！？!?\n]+/).map(part => part.trim())) {
        if (line.length < 6 || line.length > 240 || /记住|以后|长期|“|”|「|」|"|比如|例如|假如|如果/.test(line)) continue;
        if (!CORRECTION_RULE_HINT.test(line) || !CORRECTION_DOMAIN_HINT.test(line)) continue;
        if (!isTaskBrief(line)) {
            picked.push(line);
            continue;
        }
        // Long multi-clause task prompts should never be dumped verbatim as a correction rule; only pull clean standalone clauses.
        for (const clause of line.split(/[，,；;]+/).map(part => part.replace(/^(?:但是|但|不过|而且|另外|然后)\s*/, '').trim())) {
            if (clause.length >= 6 && clause.length <= 60 && CORRECTION_RULE_HINT.test(clause) && CORRECTION_DOMAIN_HINT.test(clause)) {
                picked.push(clause);
            }
        }
    }
    return picked;
}

function normalizeTaskLabel(rawTask: string): string {
    return rawTask.split(/[：:，,。！？!?]/)[0]
        .replace(/^【[^】]*】\s*/, '')
        .replace(/^(?:请)?(?:帮我)?(?:继续|再|直接|先)?(?:生成|制作|设计|做|画)(?:一张|一个|一套|一组)?/, '')
        .replace(/(?:创作|设计|构图)?方案$/, '').trim();
}

function correctionIdentity(value: string): string {
    return value.replace(/我(?:都|已经)?说过(?:了)?|怎么|请|还是|再次|又|再|的|[\s，,：:]/g, '')
        .replace(/别|不能/g, '不要').replace(/修改|更改|改变/g, '改').replace(/衣服/g, '服装').replace(/颜色/g, '配色');
}

/** Two independent user messages propose a scoped lesson; confirming it is required before reuse. */
export function captureRepeatedProjectCorrections(messages: ChatMessage[], sessionId: string, projectId: string | null, botMemory?: ProjectBotMemory, sourceType: MemoryChatSource = botMemory ? 'bot_chat' : 'chat'): number {
    if ((!projectId && !botMemory && sourceType !== 'harness_chat') || !getProjectMemoryState().learning.workflowEvolution) return 0;
    const groups = new Map<string, { content: string; task: string; evidence: ProjectMemoryEvidence[]; signals: Set<string> }>();
    let task = '';
    let taskMessage: ChatMessage | undefined;
    for (const message of messages.filter(item => item.role === 'user').slice(-120)) {
        const corrections = correctionSentences(message.content || '');
        const leading = (message.content || '').replace(/```[\s\S]*?```/g, '').split(/[。！？!?\n]/)[0]?.trim() || '';
        const brief = leading.split(/[，,]/)[0];
        // A correction can carry its own task; do not inherit an earlier complaint as its retrieval subject.
        if (corrections.includes(leading) && brief !== leading && /^(?:请)?(?:再|在)?帮我/.test(brief) && /生成|制作|设计|画/.test(brief)) { task = brief.slice(0, 160); taskMessage = message; }
        if (corrections.length && !corrections.includes(leading) && /复刻|提示词|海报|角色|分镜|视频|素材|界面|场景|设计|封面|出场/.test(leading)) { task = leading.slice(0, 160); taskMessage = message; }
        if (!corrections.length && !/^(好|可以|继续|重做|不对|再来|嗯|谢谢)/.test(message.content.trim())) {
            task = message.content.replace(/```[\s\S]*?```/g, '').split('\n').find(line => line.trim() && !/^\s*>/.test(line))?.trim().slice(0, 160) || task;
            taskMessage = message;
        }
        for (const content of corrections) {
            const taskLabel = normalizeTaskLabel(task || content) || task || content;
            const key = `${taskLabel}:${correctionIdentity(content)}`;
            const group = groups.get(key) ?? { content, task: taskLabel, evidence: [], signals: new Set<string>() };
            const signal = `${sourceType}:${sessionId}:${message.id}`;
            if (!group.signals.has(signal)) {
                group.signals.add(signal);
                group.evidence.push(...projectMemoryChatEvidence(message, sessionId, sourceType, content));
                if (taskMessage && taskMessage.id !== message.id && taskMessage.files?.some(file => file.isImage || file.type?.startsWith('image/'))) {
                    group.evidence.push(...projectMemoryChatEvidence(taskMessage, sessionId, sourceType));
                }
            }
            groups.set(key, group);
        }
    }
    let created = 0;
    for (const [key, group] of groups) {
        if (group.signals.size < 2) continue;
        const originKey = `feedback:repeated:${feedbackKey(`${botMemory?.owner || projectId || sessionId}:${key}`)}`;
        const known = getProjectMemoryState().items.some(item => item.originKey === originKey);
        const taskLabel = group.task;
        const item = upsertProjectMemoryCandidate({ scope: 'personal', category: 'corrections', originKey, botMemory,
            content: group.content, evidence: group.evidence,
            experience: { kind: 'correction', task: taskLabel.length >= 2 ? taskLabel : group.task, projectId: projectId || undefined, signals: [...group.signals] } });
        if (item && !known) created++;
    }
    return created;
}
