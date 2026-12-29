/**
 * 同一对话跟进时的焦点与观察策略（对齐 DeepSeek Harness：
 * SKILL 钉住、已观察文件不再扫、产出目录不回读）。
 */

import type { ChatLocalSkillFileEdit, ChatMessage } from '../types';

const PINNED_INSTRUCTION = /^(skill|agents)(\.md)?$/i;
const KEEP_MARKDOWN = /^(skill|agents|readme)(\.md)?$/i;
const DELIVERABLE_SUFFIX =
    /(?:[._-]?(?:9x?16|seedance[\d.]*|pv脚本|文字资产|单张整合图|整片视频提示词|提示词|脚本))+$/i;

export function normalizeLocalSkillToolPath(path: string): string {
    return String(path || '')
        .replace(/\\/g, '/')
        .replace(/^\.\//, '')
        .replace(/\/+$/, '')
        .toLowerCase() || '.';
}

export function localSkillFileBaseName(path: string): string {
    const n = String(path || '').replace(/\\/g, '/');
    return n.split('/').filter(Boolean).pop() || n;
}

export function isPinnedLocalSkillInstructionPath(path: string): boolean {
    return PINNED_INSTRUCTION.test(localSkillFileBaseName(path));
}

export function isBroadLocalSkillGrep(pattern: string): boolean {
    const p = String(pattern || '').trim();
    if (!p) return true;
    return (
        p === '.' ||
        p === '*' ||
        p === '.*' ||
        p === '.+' ||
        p === '[\\s\\S]*' ||
        p === '[\\s\\S]+' ||
        p === '^' ||
        p.length < 2
    );
}

export function isLocalSkillSidecarMarkdown(name: string): boolean {
    const base = localSkillFileBaseName(name);
    return /\.(md|markdown)$/i.test(base) && !KEEP_MARKDOWN.test(base);
}

export function stemLocalSkillDeliverableName(fileName: string): string {
    const base = localSkillFileBaseName(fileName).replace(/\.[^.]+$/, '');
    return base.replace(DELIVERABLE_SUFFIX, '').replace(/[_./-]+$/, '').trim();
}

export function shouldOmitUnfocusedLocalSkillFile(
    name: string,
    kind: 'dir' | 'file',
    focusTokens: string[],
): boolean {
    if (kind !== 'file' || focusTokens.length === 0) return false;
    if (!isLocalSkillSidecarMarkdown(name)) return false;
    const hay = name.toLowerCase();
    return !focusTokens.some((token) => token && hay.includes(token.toLowerCase()));
}

function collectHistoryEdits(history: ChatMessage[]): ChatLocalSkillFileEdit[] {
    const out: ChatLocalSkillFileEdit[] = [];
    for (const message of history) {
        for (const edit of message.localSkillEdits || []) {
            if (edit?.undone) continue;
            out.push(edit);
        }
    }
    return out;
}

export function extractLocalSkillFocusTokens(userText: string, history: ChatMessage[] = []): string[] {
    const tokens: string[] = [];
    const push = (raw: string) => {
        const s = String(raw || '').trim();
        if (s.length < 2) return;
        if (!/[\u4e00-\u9fffA-Za-z]/.test(s)) return;
        if (tokens.some((item) => item.toLowerCase() === s.toLowerCase())) return;
        tokens.push(s);
    };

    for (const edit of collectHistoryEdits(history)) {
        const stem = stemLocalSkillDeliverableName(edit.relPath || edit.path);
        if (stem) push(stem);
    }

    const scanText = (text: string) => {
        for (const match of String(text || '').matchAll(
            /([\u4e00-\u9fff][^\s`'"<>|*?]{1,40})\.(?:md|markdown)/gi,
        )) {
            push(stemLocalSkillDeliverableName(match[1] || match[0]));
        }
    };
    for (const message of history) {
        if (message.role === 'assistant' || message.role === 'user') {
            scanText(String(message.content || ''));
        }
    }
    scanText(userText);
    return tokens;
}

export function buildLocalSkillFollowUpBrief(userText: string, history: ChatMessage[] = []): string {
    const hasPriorTurn = history.some(
        (message) =>
            (message.role === 'user' || message.role === 'assistant') &&
            String(message.content || '').trim(),
    );
    const tokens = extractLocalSkillFocusTokens(userText, history);
    const lastPaths = [
        ...new Set(
            collectHistoryEdits(history)
                .map((edit) => String(edit.relPath || '').replace(/\\/g, '/'))
                .filter(Boolean),
        ),
    ].slice(-8);

    const lines = [
        hasPriorTurn
            ? '【同一对话跟进】SKILL.md 与目录树已在系统消息中，视为已观察。禁止再 list_dir(".") / 禁止再读 SKILL.md / 禁止进入 outputs/。'
            : '【本轮任务】SKILL.md 与目录树已钉在系统消息中。不要先扫全库；直接读本轮需要的源脚本/参考图，产出写到 outputs/。',
    ];
    if (tokens.length > 0) {
        lines.push(
            `【本轮焦点】${tokens.join('、')}。只读文件名包含这些词的源脚本和参考资料，不要读其他角色的脚本或文字资产。`,
        );
    }
    if (lastPaths.length > 0) {
        lines.push(
            `【上一轮已落盘，不要当素材再读】${lastPaths.map((path) => `\`${path}\``).join('、')}`,
        );
    }
    if (hasPriorTurn) {
        lines.push(
            '用户是在上一轮结果上继续。按 SKILL 规则从源脚本和本轮附件/参考图重做，不要 grep .*，不要列 outputs。',
        );
    }
    return lines.join('\n');
}

export function stripLocalSkillAssistantNoise(content: string): string {
    return String(content || '')
        .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
        .replace(/<think\b[^>]*>[\s\S]*$/gi, '')
        .trim();
}
