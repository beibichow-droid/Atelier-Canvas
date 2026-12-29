import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProjectIOProgress } from './projectIOProgress';

afterEach(() => vi.useRealTimers());
describe('项目 IO 进度独立订阅', () => {
    it('相同快照不唤醒订阅，退订后不再收到通知', () => {
        const source = createProjectIOProgress(), listener = vi.fn();
        const off = source.subscribe(listener);
        source.report(20, '读取', 'import'); const snapshot = source.getSnapshot();
        source.report(20, '读取', 'import');
        expect(source.getSnapshot()).toBe(snapshot); expect(listener).toHaveBeenCalledTimes(1);
        off(); source.report(30, '转换', 'import'); expect(listener).toHaveBeenCalledTimes(1);
    });
    it('相同完成事件仍重新计时，保持原关闭时序', () => {
        vi.useFakeTimers(); const source = createProjectIOProgress();
        source.report(100, '完成'); vi.advanceTimersByTime(400);
        source.report(100, '完成'); vi.advanceTimersByTime(100);
        expect(source.getSnapshot().visible).toBe(true);
        vi.advanceTimersByTime(400); expect(source.getSnapshot().visible).toBe(false);
    });
    it('新进度覆盖旧终态计时，失败仍展示三秒', () => {
        vi.useFakeTimers(); const source = createProjectIOProgress();
        source.report(100, '完成'); source.report(10, '新任务', 'import');
        vi.advanceTimersByTime(500); expect(source.getSnapshot().visible).toBe(true);
        source.report(-1, '失败', 'import'); vi.advanceTimersByTime(2999);
        expect(source.getSnapshot()).toMatchObject({ visible: true, progress: 0, status: '失败' });
        vi.advanceTimersByTime(1); expect(source.getSnapshot().visible).toBe(false);
    });
    it('工作区互不影响，销毁取消延迟通知', () => {
        vi.useFakeTimers(); const first = createProjectIOProgress(), second = createProjectIOProgress();
        const listener = vi.fn(); first.subscribe(listener);
        first.report(100, '完成'); first.dispose(); listener.mockClear(); vi.runAllTimers();
        expect(listener).not.toHaveBeenCalled(); expect(second.getSnapshot().visible).toBe(false);
    });
});
