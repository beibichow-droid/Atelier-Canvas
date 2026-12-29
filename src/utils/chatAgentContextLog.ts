/**
 * Chat Agent 会话上下文日志（自会话开始渐进累积）
 *
 * 把多轮对话里的关键事实（需求脉络、主体/角色锚点、风格/画面锚点、已确认选择、
 * 历代成品）沉淀成一份「从会话开头累积到现在」的紧凑 markdown，随聊天会话持久化，
 * 并在每一轮启动时注入系统提示。
 *
 * 为什么需要它：仅靠「回读 N 条历史」时，口语延续（如“再参考这个画面设计个类似的”）
 * 很容易丢失上一轮里哪个图是主体、哪个图是风格、成品在哪个节点。日志用结构化文本
 * 把这些锚点固定下来，AI 启动即读，比翻历史更可靠，也省 token。
 *
 * 与「只保留最新一段」的区别：需求脉络、已确认选择、历代成品是逐轮**累积**的——
 * 早期条目被压缩成概要保留（类似 checkpoint 的上下文提炼），最近几轮保留明细，
 * 而不是每轮覆盖丢弃，保证“从上累计到下”的连续性。
 */
import type {
    ChatAgentToolStep,
    ChatAgentGenerationReceipt,
    ChatAgentReferenceRoleLabel,
} from '../types';
import {
    mergeStandingBrief,
    parseStandingBriefFromLog,
    type ChatAgentStandingBrief,
} from './chatAgentStandingBrief';

export const CHAT_AGENT_CONTEXT_LOG_MAX_CHARS = 2600;
/** 需求脉络：保留最近 N 轮明细，更早的合并成一行概要 */
const MAX_DEMAND_DETAILS = 3;
/** 已确认选择累积上限 */
const MAX_CHOICE_LINES = 8;
/** 历代成品累积上限 */
const MAX_OUTPUT_LINES = 5;

export type ChatAgentContextLogInput = {
    /** 本轮用户原话 */
    userText: string;
    /** 本轮已执行的工具步骤（来自 runCanvasChatAgentLoop 返回值或消息） */
    toolSteps?: ChatAgentToolStep[];
    /** 已确认选择 */
    confirmedChoices?: Array<{ selectedId: string; label?: string }>;
    /** 本轮附件的名字，按图1..N 顺序 */
    attachmentNames?: string[];
    /** 上一个会话级日志，用于把旧轮次的关键事实累积到本轮 */
    previousLog?: string;
    /** 模型写下的主次标签；没有时从 previousLog 回读 */
    standingBrief?: ChatAgentStandingBrief | null;
};

const ROLE_LABEL: Record<ChatAgentReferenceRoleLabel, string> = {
    style: '风格',
    character: '角色/主体',
    primary: '共同参考',
    supplementary: '补充材质',
};

/** 生成回执里的参考角色：按 referenceIndexes + referenceRoles 拼「图N(角色)」 */
function referenceTag(receipt: ChatAgentGenerationReceipt): string {
    if (receipt.referenceBindings?.length) return receipt.referenceBindings.map((ref) =>
        `node ${ref.nodeId}(${ROLE_LABEL[ref.role] || ref.role})`).join('+');
    const parts: string[] = [];
    const roles = receipt.referenceRoles ?? [];
    const indexes = receipt.referenceIndexes ?? [];
    for (let i = 0; i < indexes.length; i += 1) {
        const idx = indexes[i];
        const role = roles[i] ?? 'primary';
        parts.push(`图${idx}(${ROLE_LABEL[role] || role})`);
    }
    return parts.length > 0 ? parts.join('+') : '';
}

function trimLine(text: string, max = 120): string {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    return t.length > max ? `${t.slice(0, max)}…` : t;
}

/**
 * 从上一份日志中解析出已累积的条目（时间序，旧在前）。
 */
type ParsedPreviousLog = {
    /** 历史需求正文（不含最近需求），旧在前 */
    demands: string[];
    /** 上一轮的「最近需求」正文 */
    recentDemand: string | null;
    /** 已确认选择正文，旧在前 */
    choices: string[];
    /** 历代成品行（node xx …），旧在前 */
    outputs: string[];
    /** 其余键行（锚点等）：保留原文按新覆盖旧合并 */
    others: Array<{ key: string | null; text: string }>;
};

function parsePreviousLog(previousLog?: string): ParsedPreviousLog {
    const parsed: ParsedPreviousLog = {
        demands: [],
        recentDemand: null,
        choices: [],
        outputs: [],
        others: [],
    };
    if (!previousLog) return parsed;
    const keyOf = (line: string): string | null => {
        const m = /^-\s*([^：:]{1,20})[：:]/.exec(line.trim());
        return m ? m[1].trim() : null;
    };
    const stripKey = (line: string, key: string): string =>
        line.trim().replace(new RegExp(`^-\\s*${key}\\s*[：:]\\s*`), '');
    for (const raw of previousLog.split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        if (!line.startsWith('- ')) continue;
        const key = keyOf(line);
        const text = line.replace(/^-\s+/, '');
        if (!key) {
            parsed.others.push({ key: null, text });
            continue;
        }
        if (key.includes('需求')) {
            const body = line.replace(/^-\s*[^：:]*[：:]\s*/, '');
            if (key === '最近需求') parsed.recentDemand = body || null;
            else parsed.demands.push(body);
        } else if (key.startsWith('已确认')) {
            parsed.choices.push(...line.replace(/^-\s*[^：:]*[：:]\s*/, '').split('；'));
        } else if (key === '最近成品' || key === '成品') {
            parsed.outputs.push(...line.replace(/^-\s*[^：:]*[：:]\s*/, '').split(/；(?=node\s)/u));
        } else {
            parsed.others.push({ key, text });
        }
    }
    return parsed;
}

/**
 * 把「全部需求」整理为需求脉络行：早期压缩成概要，最近 MAX_DEMAND_DETAILS 轮保留明细，
 * 最新一条单独标记为「最近需求」。
 */
function buildDemandLines(allDemands: string[]): string[] {
    const lines: string[] = [];
    const recent = allDemands[allDemands.length - 1];
    const rest = allDemands.slice(0, -1);
    if (rest.length > MAX_DEMAND_DETAILS) {
        const early = rest.slice(0, rest.length - MAX_DEMAND_DETAILS);
        const summary = early
            .map((d) => trimLine(d, 44))
            .join('｜');
        lines.push(`- 早期（第1~${early.length}轮）：${summary}`);
        const tail = rest.slice(rest.length - MAX_DEMAND_DETAILS);
        tail.forEach((d, i) => {
            const roundNo = early.length + i + 1;
            lines.push(`- 第${roundNo}轮需求：${trimLine(d, 90)}`);
        });
    } else {
        rest.forEach((d, i) => {
            lines.push(`- 第${i + 1}轮需求：${trimLine(d, 90)}`);
        });
    }
    if (recent) {
        lines.push(`- 最近需求：${trimLine(recent, 400)}`);
    }
    return lines;
}

/**
 * 从本轮运行结果构建（或累积合并）会话上下文日志。
 * 累积规则：
 * - 需求脉络：旧轮需求 + 本轮需求按时间序累积；太早的合并成一行概要，最近几轮保留明细；
 * - 已确认选择：去重累积（保留全部，最多 MAX_CHOICE_LINES 条）；
 * - 历代成品：旧成品 + 本轮成品累积（最多 MAX_OUTPUT_LINES 个）；
 * - 其余键行（主体/风格锚点等）：本轮出现则覆盖旧值，未出现则保留旧值。
 */
export function buildChatAgentContextLog(input: ChatAgentContextLogInput): string {
    const userText = String(input.userText || '').trim();
    const steps = input.toolSteps ?? [];
    const attachments = input.attachmentNames ?? [];

    // 1) 本轮创建过的 input-image 节点，按创建顺序对应图1..N（与附件顺序一致）
    const inputImageNodeIds: string[] = [];
    const boundNodeIds = new Map<number, string>();
    for (const step of steps) {
        if (!step.ok || step.tool !== 'execute_canvas_action') continue;
        if (step.action !== 'create_node') continue;
        const summary = String(step.summary || '');
        if (!summary.includes('插入图片')) continue;
        const nid = String(step.targetNodeId || '').trim();
        if (nid && !inputImageNodeIds.includes(nid)) inputImageNodeIds.push(nid);
    }
    const nodeLabelForIndex = (index: number): string | null => {
        const nid = boundNodeIds.get(index) || inputImageNodeIds[index - 1];
        return nid ? `node ${nid}` : null;
    };

    // 2) 本轮提交/准备的生成回执
    const receipts: ChatAgentGenerationReceipt[] = [];
    for (const step of steps) {
        if (!step.ok) continue;
        if (step.generations?.length) receipts.push(...step.generations);
        else if (step.generation) receipts.push(step.generation);
    }

    const newLines: string[] = [];
    const standing = mergeStandingBrief(
        parseStandingBriefFromLog(input.previousLog),
        input.standingBrief,
    ) || (
        !input.previousLog && userText
            ? { primaryTask: trimLine(userText, 200), primaryRefs: '', secondaryRefs: '' }
            : null
    );
    if (standing?.primaryTask) newLines.push(`- 主要任务：${trimLine(standing.primaryTask, 200)}`);
    if (standing?.primaryRefs) newLines.push(`- 主要参考：${trimLine(standing.primaryRefs, 180)}`);
    if (standing?.secondaryRefs && standing.secondaryRefs !== '无') {
        newLines.push(`- 次要参考：${trimLine(standing.secondaryRefs, 180)}`);
    }
    if (userText) newLines.push(`- 最近需求：${trimLine(userText, 400)}`);

    // 3) 锚点：从回执的参考角色反推「图N → 角色 → 节点」
    const anchorByIndex = new Map<number, ChatAgentReferenceRoleLabel>();
    for (const receipt of receipts) {
        if (receipt.referenceBindings) {
            for (const ref of receipt.referenceBindings) {
                if (!ref.refId || !/^R[1-9]\d*$/u.test(ref.refId)) continue;
                const index = Number(ref.refId.slice(1));
                boundNodeIds.set(index, ref.nodeId);
                anchorByIndex.set(index, ref.role);
            }
            continue;
        }
        const roles = receipt.referenceRoles ?? [];
        const indexes = receipt.referenceIndexes ?? [];
        for (let i = 0; i < indexes.length; i += 1) {
            const idx = indexes[i];
            const role = roles[i] ?? 'primary';
            if (role === 'character' || role === 'style') {
                if (!anchorByIndex.has(idx) || anchorByIndex.get(idx) === 'primary') {
                    anchorByIndex.set(idx, role);
                }
            }
        }
    }
    const characterAnchors: string[] = [];
    const styleAnchors: string[] = [];
    for (const [idx, role] of [...anchorByIndex.entries()].sort((a, b) => a[0] - b[0])) {
        // 本轮没有为该图创建真实节点时，不生成锚点行——让合并逻辑保留旧日志里的历史锚点，
        // 否则“本轮未建节点”的占位会覆盖上一轮真正的主体/风格 nodeId。
        const nodeLabel = nodeLabelForIndex(idx);
        if (!nodeLabel) continue;
        const name = attachments[idx - 1] ? `（${trimLine(attachments[idx - 1], 24)}）` : '';
        const line = `图${idx} ${name} → ${nodeLabel}`;
        if (role === 'character') characterAnchors.push(line);
        else styleAnchors.push(line);
    }
    if (characterAnchors.length) newLines.push(`- 主体/角色锚点：${characterAnchors.join('；')}`);
    if (styleAnchors.length) newLines.push(`- 风格/画面锚点：${styleAnchors.join('；')}`);

    // 4) 本轮成品
    const newOutputs = receipts
        .slice(-MAX_OUTPUT_LINES)
        .map((r) => {
            const tag = referenceTag(r);
            const design = r.design ? [...(r.design.texts || []), ...(r.design.mustKeep || [])].join('；') : '';
            return `node ${r.nodeId}（${trimLine(r.title, 40)}｜${trimLine(design || r.prompt, 90)}${r.revisionOf ? `｜修改自 node ${r.revisionOf.nodeId}` : ''}${tag ? `｜${tag}` : ''}）`;
        });

    // 5) 本轮已确认选择
    const newChoices = (input.confirmedChoices ?? [])
        .map((c) => c.label || c.selectedId)
        .filter(Boolean)
        .map((v) => String(v));

    // ===== 与旧日志累积合并 =====
    const prev = parsePreviousLog(input.previousLog);

    // 5.1) 需求脉络：全部需求（历史 + 最近 + 本轮），去重相邻
    const allDemands: string[] = [];
    for (const d of [...prev.demands, ...(prev.recentDemand ? [prev.recentDemand] : [])]) {
        if (allDemands[allDemands.length - 1] !== d) allDemands.push(d);
    }
    if (userText && allDemands[allDemands.length - 1] !== trimLine(userText, 400)) {
        allDemands.push(trimLine(userText, 400));
    }
    const demandLines = buildDemandLines(allDemands);

    // 5.2) 已确认选择：去重累积（保留旧在前）
    const choiceLines: string[] = [];
    for (const c of [...prev.choices, ...newChoices]) {
        if (!choiceLines.includes(c)) choiceLines.push(c);
    }
    while (choiceLines.length > MAX_CHOICE_LINES) choiceLines.shift();
    const keptChoices: string[] = [];
    for (const choice of [...choiceLines].reverse()) {
        const text = trimLine(choice, 450);
        if (keptChoices.join('；').length + text.length < 490) keptChoices.unshift(text);
    }
    const choiceSegment = keptChoices.length
        ? [`- 已确认：${keptChoices.join('；')}`]
        : [];

    // 5.3) 历代成品：旧在前 + 本轮去重 nodeId
    const outputLines: string[] = [];
    const seenOutput = new Set<string>();
    for (const o of [...prev.outputs, ...newOutputs].reverse()) {
        const nid = /^node\s+([^\s（]+)/u.exec(o)?.[1];
        if (nid && seenOutput.has(nid)) continue;
        if (nid) seenOutput.add(nid);
        outputLines.unshift(o);
    }
    while (outputLines.length > MAX_OUTPUT_LINES) outputLines.shift();
    const outputSegment = outputLines.length
        ? [`- 最近成品：${outputLines.map((line) => {
            const prefix = /^node\s+[^\s（]+/u.exec(line)?.[0] || '';
            return prefix + trimLine(line.slice(prefix.length), Math.max(30, Math.floor(780 / outputLines.length) - prefix.length));
        }).join('；')}`]
        : [];

    // 5.4) 其余键行：本轮出现覆盖旧值（旧值保留）
    const seenOtherKeys = new Set<string>();
    const otherLines: string[] = [];
    const keyOfLine = (line: string): string | null => {
        const m = /^-\s*([^：:]{1,20})[：:]/.exec(line.trim());
        return m ? m[1].trim() : null;
    };
    for (const line of newLines) {
        if (keyOfLine(line) === '最近需求') continue;
        otherLines.push(line);
        const k = keyOfLine(line);
        if (k) seenOtherKeys.add(k);
    }
    for (const item of prev.others) {
        if (item.key && seenOtherKeys.has(item.key)) continue;
        // 锚点、历史背景等键行保留（最多 12 行）
        if (otherLines.length >= 12) break;
        otherLines.push(item.text.startsWith('- ') ? item.text : `- ${item.text}`);
    }

    // ===== 组装 =====
    const header = '# 会话上下文日志（AI 启动必读）';
    const body: string[] = [header];
    const pushSection = (title: string, lines: string[]) => {
        if (!lines.length) return;
        const block = [`## ${title}`, ...lines].join('\n');
        if (body.join('\n').length + block.length + 1 <= CHAT_AGENT_CONTEXT_LOG_MAX_CHARS) body.push(block);
    };
    // Keep whole identities and confirmed requirements before spending the budget on older prose.
    const standingLines = otherLines.filter((line) => /主要任务|主要参考|次要参考/.test(line));
    const restAfterStanding = otherLines.filter((line) => !/主要任务|主要参考|次要参考/.test(line));
    pushSection('主次需求', standingLines);
    pushSection('当前需求', demandLines.slice(-1));
    pushSection('历代成品', outputSegment);
    // 锚点单列为一个段落（保证旧的「主体/风格锚点」被优先呈现）
    const anchorOnly = restAfterStanding.filter((l) => /锚点/.test(l));
    const restOther = restAfterStanding.filter((l) => !/锚点/.test(l));
    pushSection('已确认选择', choiceSegment.map((line) => trimLine(line, 500)));
    for (const line of anchorOnly) pushSection('锚点', [line]);
    const historyLines: string[] = [];
    for (const line of demandLines.slice(0, -1).reverse()) {
        if (body.join('\n').length + historyLines.join('\n').length + line.length + 40 <= CHAT_AGENT_CONTEXT_LOG_MAX_CHARS) historyLines.unshift(line);
    }
    pushSection('需求脉络（自会话开始累积）', historyLines);
    for (const line of restOther) pushSection('补充', [line]);

    const joined = body.join('\n');
    return joined;
}

/** 包装成系统提示里的【会话上下文日志】块；无内容时返回空串 */
export function buildSessionContextLogPrompt(log?: string): string {
    const body = String(log || '').trim();
    if (!body) return '';
    return [
        '【会话上下文日志｜启动必读｜从会话开头累积到现在的关键事实，优先于历史消息】',
        body,
        '这条日志是逐轮累积的：主次标签是跨轮锚点，本轮短句（再来两张/按这个风格）只是增量，不能覆盖主要任务和主要参考。延续口语指代（“这张/刚才的/图二这个角色”）时，先按主次标签和锚点核实，再决定主体与风格如何连线；日志与画布状态冲突时以画布为准。',
    ].join('\n');
}
