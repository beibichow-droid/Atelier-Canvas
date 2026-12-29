import { describe, expect, it, vi } from 'vitest';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { createProjectPanelActions, type ProjectPanelRuntime } from './projectPanelActions';

function deferred<T>() {
    let resolve!: (value: T) => void, reject!: (error: unknown) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
function setup() {
    const document = createGenerationDocumentSession(); document.commit('a', false);
    const calls: string[] = [];
    let runtime: ProjectPanelRuntime = {
        projectId: 'a', projectName: '甲', projects: [], document,
        getSignature: vi.fn(() => 'snapshot-a'), markClean: vi.fn(),
        save: vi.fn(async () => 'a'), refreshList: vi.fn(async () => { calls.push('refresh'); return []; }),
        insert: vi.fn(async () => {}), deleteLocal: vi.fn(async () => { calls.push('deleteLocal'); }),
        clearSynced: vi.fn(async () => { calls.push('clearSynced'); }), cloudListFetched: false,
        refreshCloudList: vi.fn(async () => { calls.push('refreshCloud'); }),
        upload: vi.fn(async () => {}), download: vi.fn(async () => { calls.push('download'); }),
        deleteCloud: vi.fn(async () => {}), open: vi.fn(async () => {}),
        close: vi.fn(), success: vi.fn(), error: vi.fn(),
    };
    const actions = createProjectPanelActions(() => runtime);
    return { actions, calls, get runtime() { return runtime; }, update(patch: Partial<ProjectPanelRuntime>) { runtime = { ...runtime, ...patch }; } };
}

describe('project panel action boundary', () => {
    it.each([
        ['a', '甲', '画布名', '甲'], ['a', null, '画布名', '画布名'],
        [null, null, '画布名', '画布名'], [null, null, '', '未命名项目'],
    ])('shortcut preserves id=%s name=%s fallback=%s', async (id, name, fallback, expected) => {
        const f = setup(); f.runtime.document.commit(id, false); f.update({ projectId: id, projectName: name });
        expect(await f.actions.saveFromShortcut(fallback!)).toBe(true);
        expect(f.runtime.save).toHaveBeenCalledWith(expected, id || undefined, { saveMode: 'workflow+assets' });
        expect(f.runtime.success).toHaveBeenCalledWith('项目已保存');
    });
    it('receipt-aware owner needs no panel-side clean callback', async () => {
        const f = setup(); f.update({ getSignature: undefined, markClean: undefined });
        expect(await f.actions.saveAs('副本')).toBe(true);
    });
    it('coalesces overlapping refreshes and allows a later explicit refresh', async () => {
        const f = setup(), pending = deferred<[]>();
        f.update({ refreshList: vi.fn(() => pending.promise) });
        const one = f.actions.refresh(), two = f.actions.refresh();
        expect(one).toBe(two); await Promise.resolve();
        expect(f.runtime.refreshList).toHaveBeenCalledExactlyOnceWith({ force: true });
        pending.resolve([]); await one; await f.actions.refresh();
        expect(f.runtime.refreshList).toHaveBeenCalledTimes(2);
    });
    it('catches a mount refresh rejection, returns current data, and permits retry', async () => {
        const f = setup(), pending = deferred<[]>();
        f.update({ refreshList: vi.fn(() => pending.promise) });
        const run = f.actions.refresh(); await Promise.resolve();
        const projects = [{ id: 'new', name: '新', nodeCount: 0, createdAt: 1, updatedAt: 1 }];
        f.update({ projects }); pending.reject(new Error('磁盘不可读'));
        expect(await run).toBe(projects); expect(f.runtime.error).toHaveBeenCalledWith('磁盘不可读');
        f.update({ refreshList: vi.fn(async () => []) }); await f.actions.refresh();
        expect(f.runtime.refreshList).toHaveBeenCalledOnce();
    });
    it('reads latest committed identity and ports through the same action references', async () => {
        const f = setup(), save = f.actions.saveCurrent, close = vi.fn();
        f.runtime.document.commit('b', false); f.update({ projectId: 'b', projectName: '乙', close });
        await save('workflow-only'); f.actions.close();
        expect(f.runtime.save).toHaveBeenCalledWith('乙', 'b', { saveMode: 'workflow-only' });
        expect(close).toHaveBeenCalledOnce(); expect(f.actions.saveCurrent).toBe(save);
    });
    it.each(['workflow-only', 'workflow+assets', 'workflow+assets+video', undefined] as const)('preserves current save mode %s', async mode => {
        const f = setup(); expect(await f.actions.saveCurrent(mode)).toBe(true);
        expect(f.runtime.save).toHaveBeenCalledWith('甲', 'a', { saveMode: mode });
        expect(f.runtime.markClean).toHaveBeenCalledOnce();
        expect(f.runtime.success).toHaveBeenCalledWith('项目已保存');
    });
    it('save-as passes no id and preserves the supplied name/mode', async () => {
        const f = setup(); expect(await f.actions.saveAs('副本', 'workflow+assets')).toBe(true);
        expect(f.runtime.save).toHaveBeenCalledWith('副本', undefined, { saveMode: 'workflow+assets' });
        expect(f.runtime.success).toHaveBeenCalledWith('已另存为新项目');
    });
    it('allows save-as from an unnamed but ready canvas', async () => {
        const f = setup(); f.runtime.document.commit(null, false); f.update({ projectId: null, projectName: null });
        expect(await f.actions.saveAs('首次保存', 'workflow+assets')).toBe(true);
        expect(f.runtime.save).toHaveBeenCalledWith('首次保存', undefined, { saveMode: 'workflow+assets' });
    });
    it.each([{ projectId: null }, { projectName: null }])('rejects current-save without an identity %j', async patch => {
        const f = setup(); f.update(patch); expect(await f.actions.saveCurrent()).toBe(false);
        expect(f.runtime.save).not.toHaveBeenCalled(); expect(f.runtime.markClean).not.toHaveBeenCalled();
    });
    it.each(['loading', 'mismatched', 'disposed'])('does not save an unavailable document: %s', async state => {
        const f = setup();
        if (state === 'loading') f.runtime.document.commit('a', true);
        if (state === 'mismatched') f.runtime.document.commit('b', false);
        if (state === 'disposed') f.runtime.document.dispose();
        expect(await f.actions.saveAs('副本')).toBe(false); expect(f.runtime.save).not.toHaveBeenCalled();
    });
    it.each(['edits', 'replacement', 'loading', 'dispose', 'save-as-identity'])('never marks unrelated/newer data clean after %s', async change => {
        const f = setup(), pending = deferred<string | null>(); f.update({ save: () => pending.promise });
        const run = change === 'save-as-identity' ? f.actions.saveAs('副本') : f.actions.saveCurrent();
        if (change === 'edits') vi.mocked(f.runtime.getSignature!).mockReturnValue('new edits');
        if (change === 'replacement') f.runtime.document.replace('a', false);
        if (change === 'loading') f.runtime.document.commit('a', true);
        if (change === 'dispose') f.runtime.document.dispose();
        if (change === 'save-as-identity') f.runtime.document.commit('copy', false);
        pending.resolve('copy'); expect(await run).toBe(true);
        expect(f.runtime.markClean).not.toHaveBeenCalled();
    });
    it.each(['null', 'rejection'])('does not report success for failed save: %s', async failure => {
        const f = setup(); f.update({ save: failure === 'null' ? async () => null : async () => { throw new Error('满盘'); } });
        expect(await f.actions.saveAs('重试名称')).toBe(false);
        expect(f.runtime.markClean).not.toHaveBeenCalled(); expect(f.runtime.success).not.toHaveBeenCalled();
        expect(f.runtime.error).toHaveBeenCalledOnce();
    });
    it('routes local/cloud opens through the existing replacement controller', async () => {
        const f = setup(); await f.actions.open('a', '本地'); await f.actions.openCloud('b', '云端');
        expect(f.runtime.open).toHaveBeenNthCalledWith(1, 'a', '本地', 'panel');
        expect(f.runtime.open).toHaveBeenNthCalledWith(2, 'b', '云端', 'cloud');
        expect(f.runtime.download).not.toHaveBeenCalled(); expect(f.runtime.markClean).not.toHaveBeenCalled();
    });
    it.each([false, true])('orders local delete, sync marker and refresh (cloud fetched=%s)', async fetched => {
        const f = setup(); f.update({ cloudListFetched: fetched });
        expect(await f.actions.deleteLocal('delete-id')).toBe(true);
        expect(f.calls).toEqual(['deleteLocal', 'clearSynced', 'refresh', ...(fetched ? ['refreshCloud'] : [])]);
        expect(f.runtime.deleteLocal).toHaveBeenCalledWith('delete-id');
        expect(f.runtime.clearSynced).toHaveBeenCalledWith('delete-id');
        expect(f.runtime.deleteCloud).not.toHaveBeenCalled();
    });
    it.each([false, true])('download then refreshes without implicitly opening (cloud fetched=%s)', async fetched => {
        const f = setup(); f.update({ cloudListFetched: fetched }); await f.actions.download('download-id');
        expect(f.calls).toEqual(['download', 'refresh', ...(fetched ? ['refreshCloud'] : [])]);
        expect(f.runtime.open).not.toHaveBeenCalled();
    });
    it('uses the latest cloud refresh policy after an asynchronous local operation', async () => {
        const f = setup(), pending = deferred<void>(), refresh = vi.fn(async () => []);
        f.update({ download: () => pending.promise }); const run = f.actions.download('a');
        f.update({ cloudListFetched: true, refreshCloudList: refresh }); pending.resolve(); await run;
        expect(refresh).toHaveBeenCalledOnce();
    });
    it.each(['deleteLocal', 'clearSynced', 'refreshList', 'refreshCloudList'] as const)('local delete stops on %s failure', async port => {
        const f = setup(); f.update({ cloudListFetched: true, [port]: vi.fn(async () => { throw new Error('磁盘/网络失败'); }) });
        expect(await f.actions.deleteLocal('a')).toBe(false);
        expect(f.runtime.success).not.toHaveBeenCalled(); expect(f.runtime.error).toHaveBeenCalledWith('磁盘/网络失败');
        if (port === 'deleteLocal') expect(f.runtime.clearSynced).not.toHaveBeenCalled();
        if (port === 'clearSynced') expect(f.runtime.refreshList).not.toHaveBeenCalled();
        if (port === 'refreshList') expect(f.runtime.refreshCloudList).not.toHaveBeenCalled();
    });
    it.each(['insert', 'upload', 'deleteCloud'] as const)('preserves %s target and success reporting', async operation => {
        const f = setup(); await f.actions[operation]('target');
        expect(f.runtime[operation]).toHaveBeenCalledWith('target'); expect(f.runtime.success).toHaveBeenCalledOnce();
        expect(f.runtime.markClean).not.toHaveBeenCalled(); expect(f.runtime.refreshList).not.toHaveBeenCalled();
    });
    it.each(['insert', 'upload', 'download', 'deleteCloud'] as const)('handles %s rejection without an unhandled UI promise', async operation => {
        const f = setup(); f.update({ [operation]: async () => { throw new Error('服务失败'); } });
        await expect(f.actions[operation]('target')).resolves.not.toThrow();
        expect(f.runtime.success).not.toHaveBeenCalled(); expect(f.runtime.error).toHaveBeenCalledWith('服务失败');
        expect(f.runtime.refreshList).not.toHaveBeenCalled();
    });
});
