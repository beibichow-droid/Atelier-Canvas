/**
 * Qiaodoumayi 式主次标签：模型写出「主要任务 / 主要参考 / 次要参考」，
 * 系统只负责跨轮保存和回灌，不替模型改写用户需求。
 */
export type ChatAgentStandingBrief = {
    primaryTask: string;
    primaryRefs: string;
    secondaryRefs: string;
    /** 模型明确说用户改口时，才允许覆盖上一轮主要任务 */
    replacesPrimary?: boolean;
};

const TASK_RE = /主要任务\s*[：:]\s*([^\n\r]+)/;
const PRIMARY_RE = /主要参考\s*[：:]\s*([^\n\r]+)/;
const SECONDARY_RE = /次要参考\s*[：:]\s*([^\n\r]+)/;

function cleanField(value: string): string {
    return String(value || '')
        .replace(/^[（(]\s*(?:沿用|改口)\s*[)）]\s*/, '')
        .replace(/\s+/g, ' ')
        .trim();
}

export function extractStandingBrief(text: string): ChatAgentStandingBrief | null {
    const source = String(text || '');
    const primaryTask = cleanField(TASK_RE.exec(source)?.[1] || '');
    const primaryRefs = cleanField(PRIMARY_RE.exec(source)?.[1] || '');
    const secondaryRefs = cleanField(SECONDARY_RE.exec(source)?.[1] || '');
    if (!primaryTask && !primaryRefs && !secondaryRefs) return null;
    const replacesPrimary =
        /主要任务沿用\s*[：:]\s*否/.test(source) ||
        /主要任务\s*[：:]\s*[（(]\s*改口\s*[)）]/.test(source);
    return {
        primaryTask,
        primaryRefs,
        secondaryRefs,
        replacesPrimary,
    };
}

export function parseStandingBriefFromLog(log?: string): ChatAgentStandingBrief | null {
    return extractStandingBrief(String(log || ''));
}

export function mergeStandingBrief(
    previous?: ChatAgentStandingBrief | null,
    next?: ChatAgentStandingBrief | null,
): ChatAgentStandingBrief | null {
    if (!previous && !next) return null;
    if (!previous) return next ? { ...next, replacesPrimary: false } : null;
    if (!next) return previous;
    const keepTask = !next.replacesPrimary || !next.primaryTask;
    return {
        primaryTask: keepTask ? previous.primaryTask || next.primaryTask : next.primaryTask,
        primaryRefs: next.primaryRefs && next.primaryRefs !== '无' ? next.primaryRefs : previous.primaryRefs,
        secondaryRefs: next.secondaryRefs || previous.secondaryRefs,
        replacesPrimary: false,
    };
}

export function formatStandingBriefBlock(
    brief?: ChatAgentStandingBrief | null,
    opts?: { forLookahead?: boolean },
): string {
    if (!brief?.primaryTask && !brief?.primaryRefs) return '';
    const lines = [
        opts?.forLookahead ? '已有主次标签（跨轮必读，用户没改口就沿用）：' : '【主次需求｜跨轮必读】',
        brief.primaryTask ? `主要任务：${brief.primaryTask}` : '',
        brief.primaryRefs ? `主要参考：${brief.primaryRefs}` : '',
        brief.secondaryRefs ? `次要参考：${brief.secondaryRefs}` : '',
        opts?.forLookahead
            ? '本轮新附件先判主要还是次要。不要把附件里碰巧看到的标题当成新项目。用户没改口时写「主要任务沿用：是」。'
            : '本轮短句只改它点名的部分。没改口的主体、品类、文案沿用主要任务；新附件默认是次要参考，不能覆盖主要参考里的角色/主体。',
    ];
    return lines.filter(Boolean).join('\n');
}
