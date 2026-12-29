import { expect, it, vi } from 'vitest';
import { createApiTestProgress } from './apiTestProgress';

it('保留函数更新的最新提示，清除单个模型不会丢掉其他模型', () => {
    const progress = createApiTestProgress();
    const initial = progress.getSnapshot();
    progress.setApiTestHints(previous => ({ ...previous, a: '失败' }));
    progress.setApiTestHints(previous => ({ ...previous, b: '通过' }));
    progress.setApiTestHints(previous => { const next = { ...previous }; delete next.a; return next; });
    expect(progress.getSnapshot().apiTestHints).toEqual({ b: '通过' });
    expect(initial.apiTestHints).toEqual({});
});

it('测试目标和提示分别更新，重复目标保持快照，取消订阅后不通知', () => {
    const progress = createApiTestProgress(), listener = vi.fn();
    const unsubscribe = progress.subscribe(listener);
    progress.setApiTesting('a');
    const snapshot = progress.getSnapshot();
    progress.setApiTesting('a');
    expect(progress.getSnapshot()).toBe(snapshot);
    expect(listener).toHaveBeenCalledTimes(1);
    progress.setApiTestHints(previous => ({ ...previous, a: '说明' }));
    expect(progress.getSnapshot().apiTesting).toBe('a');
    unsubscribe();
    progress.setApiTesting(null);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(progress.getSnapshot().apiTestHints.a).toBe('说明');
});

it('不同 App 实例的进度互不共享，关闭订阅不丢失最新快照', () => {
    const first = createApiTestProgress(), second = createApiTestProgress();
    first.setApiTesting('a');
    expect(second.getSnapshot().apiTesting).toBeNull();
    expect(first.getSnapshot().apiTesting).toBe('a');
});
