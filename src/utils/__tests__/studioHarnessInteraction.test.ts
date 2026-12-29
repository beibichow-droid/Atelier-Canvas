import { describe, expect, it } from 'vitest';
import { normalizeHarnessPlan, normalizeHarnessQuestions, validateHarnessAnswers } from '../studioHarnessInteraction';
import { createHarnessGoal, nextHarnessGoalRound, updateHarnessGoal } from '../studioHarnessGoal';

describe('Harness task and question contracts', () => {
    it('replaces a todo list, normalizes statuses and rejects duplicates or unknown fields', () => {
        expect(normalizeHarnessPlan([{ content: '读取', status: 'in_progress' }, { content: '验证', status: 'completed' }], true)).toEqual([{ text: '读取', status: 'running' }, { text: '验证', status: 'done' }]);
        expect(normalizeHarnessPlan([], true)).toEqual([]);
        expect(() => normalizeHarnessPlan([{ content: '读取', status: 'pending', extra: 1 }], true)).toThrow();
        expect(() => normalizeHarnessPlan([{ text: '读取', status: 'done' }, { text: '读取', status: 'pending' }])).toThrow(/重复/);
        expect(() => normalizeHarnessPlan([{ content: '', status: 'completed' }], true)).toThrow();
    });
    it('requires real answers rather than accepting a displayed option by default', () => {
        const questions = normalizeHarnessQuestions([{ id: 'mode', question: '选什么？', options: [{ label: 'A' }, { label: 'B' }] }]);
        expect(() => validateHarnessAnswers(questions, [{ id: 'mode', selected: [] }])).toThrow();
        expect(() => validateHarnessAnswers(questions, [{ id: 'mode', selected: ['C'] }])).toThrow();
        expect(() => validateHarnessAnswers(questions, [{ id: 'mode', selected: ['A', 'B'] }])).toThrow();
        expect(validateHarnessAnswers(questions, [{ id: 'mode', selected: [], custom: ' 自定义答案 ' }])).toEqual([{ id: 'mode', selected: [], custom: '自定义答案' }]);
        expect(validateHarnessAnswers(normalizeHarnessQuestions([{ id: 'mode', question: '选什么？', multi_select: true, options: [{ label: 'A' }, { label: 'B' }] }]), [{ id: 'mode', selected: ['A', 'B'] }])[0].selected).toEqual(['A', 'B']);
    });
    it('rejects duplicate question IDs and more than three questions', () => {
        expect(() => normalizeHarnessQuestions([{ id: 'a', question: 'A' }, { id: 'a', question: 'B' }])).toThrow();
        expect(() => normalizeHarnessQuestions(Array.from({ length: 4 }, (_, i) => ({ id: String(i), question: 'A' })))).toThrow();
    });
});

describe('persistent Harness goals', () => {
    it('checks revision, human authority and verified completion', () => {
        const goal = createHarnessGoal('交付', 2);
        expect(() => createHarnessGoal('另一项', 2, goal)).toThrow(/未完成/);
        expect(() => updateHarnessGoal(goal, { id: goal.id, revision: 0, action: 'pause' }, true, false)).toThrow(/已更新/);
        expect(() => updateHarnessGoal(goal, { ...goal, action: 'pause' }, false, false)).toThrow(/直接指令/);
        expect(() => updateHarnessGoal(goal, { ...goal, action: 'complete' }, false, false)).toThrow(/验证/);
        expect(updateHarnessGoal(goal, { ...goal, action: 'complete' }, false, true).phase).toBe('complete');
    });
    it('blocks only after the same reason occurs in three consecutive goal rounds', () => {
        let goal = createHarnessGoal('交付', 8);
        const block = () => { goal = updateHarnessGoal(goal, { id: goal.id, revision: goal.revision, action: 'blocked', blocked_reason: '缺少文件' }, false, false); };
        block(); block();
        expect(goal.blockedStreak).toBe(1);
        goal = nextHarnessGoalRound(goal)!; block();
        expect(goal.phase).toBe('active');
        goal = nextHarnessGoalRound(goal)!; block();
        expect(goal.phase).toBe('blocked');
    });
    it('resets the blocked streak after a gap and pauses at the visible round budget', () => {
        let goal = createHarnessGoal('交付', 4);
        goal = updateHarnessGoal(goal, { ...goal, action: 'blocked', blocked_reason: '缺少文件' }, false, false);
        goal = nextHarnessGoalRound(nextHarnessGoalRound(goal))!;
        goal = updateHarnessGoal(goal, { ...goal, action: 'blocked', blocked_reason: '缺少文件' }, false, false);
        expect(goal.blockedStreak).toBe(1);
        goal = nextHarnessGoalRound(goal)!;
        expect(nextHarnessGoalRound(goal)?.phase).toBe('paused');
        const resumed = updateHarnessGoal(goal, { ...goal, action: 'resume' }, true, false);
        expect(resumed).toMatchObject({ phase: 'active', roundsStarted: 0, blockedStreak: 0 });
    });
});


it('cannot revive a paused or completed goal by reporting a blocked result', () => {
    const goal = createHarnessGoal('交付', 4);
    const paused = updateHarnessGoal(goal, { ...goal, action: 'pause' }, true, false);
    expect(() => updateHarnessGoal(paused, { ...paused, action: 'blocked', blocked_reason: '缺文件' }, false, false)).toThrow();
    const complete = updateHarnessGoal(goal, { ...goal, action: 'complete' }, false, true);
    expect(() => updateHarnessGoal(complete, { ...complete, action: 'blocked', blocked_reason: '缺文件' }, false, false)).toThrow();
});
