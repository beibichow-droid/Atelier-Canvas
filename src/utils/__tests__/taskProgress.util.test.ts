import { describe, expect, it } from 'vitest';
import {
    capsuleFromSnapshot,
    computeProgress,
    normalizeStatus,
    snapshotToRows,
    todosToSnapshot,
    viewFromSnapshot,
} from '../taskProgress.util';

describe('taskProgress.util', () => {
    it('illegal status falls to unknown and counts as pending', () => {
        expect(normalizeStatus('weird')).toBe('unknown');
        expect(normalizeStatus(undefined)).toBe('unknown');
        expect(normalizeStatus('in_progress')).toBe('in_progress');
        expect(
            computeProgress([
                { content: 'a', status: 'completed' },
                { content: 'b', status: 'in_progress' },
                { content: 'c' },
                { content: 'd', status: 'bogus' },
            ]),
        ).toEqual({ total: 4, completed: 1, inProgress: 1, pending: 2 });
    });

    it('plan_ready missing or false hides the view', () => {
        const tasks = [{ task_id: 't1', subject: '分析原图', status: 'pending' as const }];
        expect(viewFromSnapshot({ schema_version: 'agent_task_snapshot.v1', plan_ready: false, tasks })).toBeNull();
        expect(viewFromSnapshot({ schema_version: 'agent_task_snapshot.v1', plan_ready: true, tasks: [] })).toBeNull();
        expect(viewFromSnapshot({ schema_version: 'agent_task_snapshot.v1', plan_ready: true, tasks })?.progress.total).toBe(1);
    });

    it('capsule hides when every task is completed', () => {
        const snapshot = todosToSnapshot([
            { content: '提交图片生成', status: 'completed' },
            { content: '提交视频生成', status: 'completed' },
        ]);
        expect(viewFromSnapshot(snapshot)?.allCompleted).toBe(true);
        expect(capsuleFromSnapshot(snapshot)).toBeNull();
        expect(snapshotToRows(snapshot).map((row) => row.content)).toEqual(['提交图片生成', '提交视频生成']);
    });
});
