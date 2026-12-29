import { describe, expect, it, vi } from 'vitest';
import { createProjectOpenActions, type ProjectOpenRuntime } from '../projectLifecycle/projectOpenActions';
import { guardProjectOpenWrite } from '../projectLifecycle/projectOpenWriteGuard';

function setup() {
    const frames: Array<() => void> = [];
    const r: ProjectOpenRuntime = { open: vi.fn(async () => true), download: vi.fn(async () => {}),
        refreshList: vi.fn(async () => {}), cloudListFetched: true, refreshCloudList: vi.fn(async () => {}),
        resetInteraction: vi.fn(), syncName: vi.fn(), dismissEmpty: vi.fn(), closePanel: vi.fn(),
        markClean: vi.fn(), success: vi.fn(), error: vi.fn(), cancelFrame: vi.fn(),
        frame: (fn) => { frames.push(fn); return frames.length; } };
    return { r, frames, actions: createProjectOpenActions(() => r) };
}
describe('shared project-open actions', () => {
    it.each(['switcher', 'panel', 'cloud'] as const)('preserves %s route completion behavior', async (source) => {
        const s = setup(); await s.actions.open('a', 'name', source);
        expect(s.r.open).toHaveBeenCalledExactlyOnceWith('a', 'name');
        expect(s.r.resetInteraction).toHaveBeenCalledOnce(); expect(s.r.syncName).toHaveBeenCalledWith('name');
        expect(source === 'switcher' ? s.r.dismissEmpty : s.r.closePanel).toHaveBeenCalledOnce();
        expect(s.r.markClean).not.toHaveBeenCalled(); s.frames[0](); s.frames[1](); expect(s.r.markClean).toHaveBeenCalledOnce();
        if (source === 'cloud') {
            expect(s.r.download).toHaveBeenCalledWith('a'); expect(s.r.refreshList).toHaveBeenCalledOnce();
            expect(s.r.refreshCloudList).not.toHaveBeenCalled(); expect(s.r.success).toHaveBeenCalledWith('已从 OSS 同步最新版并打开');
        } else expect(s.r.download).not.toHaveBeenCalled();
    });
    it('does not treat a superseded manager request as a successful open', async () => {
        const s = setup(); vi.mocked(s.r.open).mockResolvedValue(false); await s.actions.open('a');
        expect(s.r.success).not.toHaveBeenCalled(); expect(s.r.resetInteraction).not.toHaveBeenCalled(); expect(s.frames).toHaveLength(0);
    });
    it('ignores late completion of an older open', async () => {
        const s = setup(); let release!: (value: boolean) => void;
        vi.mocked(s.r.open).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
        const first = s.actions.open('a', 'old'); await s.actions.open('b', 'new'); release(true); await first;
        expect(s.r.syncName).toHaveBeenCalledExactlyOnceWith('new'); expect(s.r.success).toHaveBeenCalledOnce();
    });
    it('clear cancels cloud-open intent even while the download is pending', async () => {
        const s = setup(); let release!: () => void;
        vi.mocked(s.r.download).mockImplementation(() => new Promise((resolve) => { release = resolve; }));
        const job = s.actions.open('a', 'name', 'cloud'); s.actions.cancel(); release(); await job;
        expect(s.r.open).not.toHaveBeenCalled(); expect(s.r.refreshList).not.toHaveBeenCalled();
    });
    it('cancel invalidates both delayed clean frames even if cancellation cannot remove an extracted callback', async () => {
        const s = setup(); await s.actions.open('a'); s.frames[0](); s.actions.cancel(); s.frames[1]();
        expect(s.r.markClean).not.toHaveBeenCalled(); expect(s.r.cancelFrame).toHaveBeenCalled();
    });
    it('keeps the current failure message and does not close panels on failure', async () => {
        const s = setup(); vi.mocked(s.r.open).mockRejectedValue(new Error('missing project')); await s.actions.open('a');
        expect(s.r.error).toHaveBeenCalledWith('missing project'); expect(s.r.closePanel).not.toHaveBeenCalled();
    });
    it('flushes the outgoing canvas before opening and still opens if flush throws', async () => {
        const s = setup();
        s.r.flush = vi.fn(async () => { throw new Error('disk'); });
        await s.actions.open('b', 'B');
        expect(s.r.flush).toHaveBeenCalledOnce();
        expect(s.r.open).toHaveBeenCalledExactlyOnceWith('b', 'B');
        expect(s.r.success).toHaveBeenCalledOnce();
    });
    it('does not open if a newer switch starts during flush', async () => {
        const s = setup();
        const releases: Array<(value: boolean) => void> = [];
        s.r.flush = vi.fn(() => new Promise<boolean>((resolve) => { releases.push(resolve); }));
        const first = s.actions.open('a', 'A');
        const second = s.actions.open('b', 'B');
        expect(releases).toHaveLength(2);
        releases[0](true);
        await first;
        expect(s.r.open).not.toHaveBeenCalled();
        releases[1](true);
        await second;
        expect(s.r.open).toHaveBeenCalledExactlyOnceWith('b', 'B');
    });
    it('flushes before a cloud download so the outgoing canvas cannot overwrite the pulled files', async () => {
        const s = setup();
        const order: string[] = [];
        s.r.flush = vi.fn(async () => { order.push('flush'); return true; });
        vi.mocked(s.r.download).mockImplementation(async () => { order.push('download'); });
        vi.mocked(s.r.open).mockImplementation(async () => { order.push('open'); return true; });
        await s.actions.open('b', 'B', 'cloud');
        expect(order).toEqual(['flush', 'download', 'open']);
    });
});
describe('project-open React publication guard', () => {
    it('prevents an old open from overwriting a cleared/reopened document at React evaluation time', () => {
        let request = 1, evaluate!: (value: string[]) => string[];
        const setter = vi.fn((updater) => { evaluate = updater; });
        const guarded = guardProjectOpenWrite<string[]>(setter, () => request === 1);
        guarded(['old']); request++; const empty: string[] = [];
        expect(evaluate(empty)).toBe(empty);
        guarded(['late']); expect(setter).toHaveBeenCalledOnce();
    });
    it('supports functional publication and preserves normal same-request updates', () => {
        let evaluate!: (value: number) => number;
        guardProjectOpenWrite<number>((updater) => { evaluate = updater as typeof evaluate; }, () => true)((value) => value + 1);
        expect(evaluate(4)).toBe(5);
    });
});
