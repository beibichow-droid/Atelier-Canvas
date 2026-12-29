export type HarnessGoal = {
    id: string;
    revision: number;
    objective: string;
    phase: 'active' | 'paused' | 'blocked' | 'complete';
    roundsStarted: number;
    maxGoalRounds: number;
    blockedReason?: string;
    blockedStreak?: number;
    lastBlockedRound?: number;
};

export function createHarnessGoal(objective: unknown, maxRounds: unknown = 8, previous?: HarnessGoal): HarnessGoal {
    const text = String(objective || '').trim();
    if (!text || text.length > 4000) throw new Error('目标需为 1 至 4000 字符');
    if (previous && previous.phase !== 'complete') throw new Error('当前已有未完成目标，请先读取并更新');
    const rounds = Number(maxRounds);
    if (!Number.isSafeInteger(rounds) || rounds < 1 || rounds > 64) throw new Error('持续目标轮数应为 1 至 64');
    return { id: `goal_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`, revision: 1, objective: text, phase: 'active', roundsStarted: 1, maxGoalRounds: rounds };
}

export function updateHarnessGoal(goal: HarnessGoal | undefined, input: Record<string, unknown>, human: boolean, verified: boolean): HarnessGoal {
    if (!goal || input.id !== goal.id || input.revision !== goal.revision) throw new Error('目标已更新，请用 get_goal 读取当前 id 和 revision');
    const action = String(input.action || '');
    if (goal.phase === 'complete' && action !== 'complete') throw new Error('已完成目标不能更新，请创建新目标');
    if (action === 'blocked' && goal.phase !== 'active') throw new Error('只有正在执行的目标可记录阻塞');
    if (['pause', 'resume', 'edit'].includes(action) && !human) throw new Error('此操作需要当前用户的直接指令');
    if (action === 'complete' && !verified) throw new Error('请先用 task_result 登记已验证完成的结果');
    if (action === 'edit') {
        const objective = String(input.objective || '').trim();
        if (!objective || objective.length > 4000) throw new Error('请填写目标正文');
        return { ...goal, objective, revision: goal.revision + 1 };
    }
    const phase = ({ pause: 'paused', resume: 'active', complete: 'complete' } as const)[action as 'pause' | 'resume' | 'complete'];
    if (phase) {
        if (action === 'resume' && goal.phase === 'complete') throw new Error('已完成目标不能继续，请创建新目标');
        return { ...goal, phase, revision: goal.revision + 1, ...(action === 'resume' ? { blockedReason: undefined, blockedStreak: 0, lastBlockedRound: undefined, roundsStarted: 0 } : {}) };
    }
    if (action !== 'blocked') throw new Error('目标操作应为 edit、pause、resume、complete 或 blocked');
    const reason = String(input.blocked_reason || '').trim();
    if (!reason) throw new Error('请说明重复出现的具体阻塞原因');
    const sameReason = goal.blockedReason === reason;
    const streak = sameReason && goal.lastBlockedRound === goal.roundsStarted ? goal.blockedStreak || 1
        : sameReason && goal.lastBlockedRound === goal.roundsStarted - 1 ? (goal.blockedStreak || 0) + 1 : 1;
    return { ...goal, revision: goal.revision + 1, blockedReason: reason, blockedStreak: streak, lastBlockedRound: goal.roundsStarted, phase: streak >= 3 ? 'blocked' : 'active' };
}

export function nextHarnessGoalRound(goal: HarnessGoal | undefined): HarnessGoal | undefined {
    if (!goal || goal.phase !== 'active') return goal;
    return goal.roundsStarted >= goal.maxGoalRounds
        ? { ...goal, revision: goal.revision + 1, phase: 'paused', blockedReason: '已达到自动继续轮数上限，请确认后继续' }
        : { ...goal, roundsStarted: goal.roundsStarted + 1 };
}
