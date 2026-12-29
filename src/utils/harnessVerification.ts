/** A check is evidence for the current task. Tool output and model prose cannot mark it passed. */
export type HarnessCheck = {
    command: string;
    cwd?: string;
    status: 'pending' | 'passed' | 'failed';
    exitCode?: number | null;
    stepId?: string;
};

// Quoted custom scripts can be designated explicitly. Ordinary navigation and setup commands are not acceptance tests.
const checkRunner = /\b(?:(?:npm|pnpm|yarn|bun)(?:\s+run)?\s+(?:test|typecheck|lint|build|check)(?::[\w-]+)*|node\s+--test|(?:cargo|go|dotnet)\s+test|(?:npx\s+)?vitest(?:\s+run)?|(?:python\s+-m\s+)?pytest)\b/i;
const plainArgs = /(?:[ \t]+(?!and\b|then\b|until\b|must\b|passes?\b|succeeds?\b|before\b|after\b|to\b|in\b|on\b|with\b)[\w.\-/:\\=]+)*/i;

export function requestedHarnessChecks(text: string): Map<string, 'require' | 'skip'> {
    const checks = new Map<string, 'require' | 'skip'>();
    const candidates = new RegExp('`([^`\\n]+)`|' + checkRunner.source + plainArgs.source, 'gi');
    let previousEnd = -1;
    let previousAction: 'require' | 'skip' = 'require';
    for (const match of text.matchAll(candidates)) {
        const command = (match[1] || match[0].replace(/[.,;:!?]+$/, '')).trim();
        const before = text.slice(0, match.index).split(/[。！？；，,;\n]/).pop() || '';
        const end = match.index! + match[0].length;
        const after = text.slice(end).split(/[。！？；，,;\n]/)[0];
        const acceptance = /(?:验收|验证|测试)命令(?:是|为)?\s*[:：]?\s*$/i.test(before) || /^\s*(?:必须|需要|应当|要|must\s+)?\s*(?:通过|全绿|成功|pass\b|succeed\b)/i.test(after);
        if (/(?:为什么|为何|如何|怎么|解释|举例|\bwhy\b|\bhow (?:do|can|to)\b)/i.test(before)) continue;
        const skip = /(?:不要|不用|无需|跳过|不必|\bdo not\b|\bdon't\b|\bskip\b)\s*(?:再|运行|跑|执行|run|\s)*$/i.test(before);
        if (!checkRunner.test(command) && !acceptance && !skip) continue;
        const request = /(?:运行|跑通|跑完|跑|执行|确保|通过|验收|\b(?:run|pass|execute)\b)\s*(?:一下|一遍|以下|这个|these|the)?\s*[:：]?\s*$/i.test(before);
        const joined = previousEnd >= 0 && /^\s*(?:、|和|及|以及|并|and|&&)\s*$/i.test(text.slice(previousEnd, match.index));
        if (!skip && !request && !acceptance && !joined) continue;
        previousAction = skip ? 'skip' : joined ? previousAction : 'require';
        checks.set(command, previousAction);
        previousEnd = end;
    }
    return checks;
}
