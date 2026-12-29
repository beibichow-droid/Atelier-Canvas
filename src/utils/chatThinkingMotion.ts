/** qiaodomayi 思考行：满 5 秒才露出计时，避免首秒数字跳动。 */
export const CHAT_THINKING_ELAPSED_THRESHOLD = 5;

export const CHAT_THINKING_PHASES = ['thinking', 'working', 'processing', 'composing'] as const;

export type ChatThinkingPhase = (typeof CHAT_THINKING_PHASES)[number];
export type ChatThinkingTone = 'chat' | 'agent' | 'local-skill';

const PHASE_LABELS: Record<ChatThinkingPhase, string> = {
    thinking: '思考中…',
    working: '处理中…',
    processing: '运行中…',
    composing: '整理中…',
};

/** 普通 Chat 首 token 前的阶段文案；挂载时只抽一次。 */
export function pickChatThinkingPhase(
    keys: readonly ChatThinkingPhase[] = CHAT_THINKING_PHASES,
): ChatThinkingPhase {
    return keys[Math.floor(Math.random() * keys.length)] ?? 'thinking';
}

export function chatThinkingPhaseLabel(phase: ChatThinkingPhase): string {
    return PHASE_LABELS[phase];
}

/**
 * Agent / Local Skill 首 token 前用画布侧已有口吻；
 * 普通 Chat 用随机阶段，避免每轮都写死「思考中」。
 */
export function resolveChatPendingLabel(tone: ChatThinkingTone, phase: ChatThinkingPhase): string {
    if (tone === 'agent') return '理解任务意图与画布上下文…';
    if (tone === 'local-skill') return '正在阅读本地 Skill…';
    return chatThinkingPhaseLabel(phase);
}

/** 0–59 → 12s；60 → 1m；65 → 1m5s */
export function formatChatThinkingElapsed(seconds: number): string {
    const t = Math.max(0, Math.floor(seconds));
    if (t < 60) return `${t}s`;
    const m = Math.floor(t / 60);
    const s = t % 60;
    return s > 0 ? `${m}m${s}s` : `${m}m`;
}

export function chatThinkingElapsedText(seconds: number, threshold = CHAT_THINKING_ELAPSED_THRESHOLD): string {
    if (seconds < threshold) return '';
    return formatChatThinkingElapsed(seconds);
}
