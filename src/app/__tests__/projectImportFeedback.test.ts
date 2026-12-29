import { describe, expect, it, vi } from 'vitest';
import { createProjectImportFeedback } from '../projectLifecycle/projectImportFeedback';
import { prepareFolderImport } from '../projectLifecycle/prepareFolderImport';
import { mergeImportedChatSessions } from '../projectLifecycle/mergeImportedChatSessions';

function feedback() {
    const timers: Function[] = [];
    const ports = { loading: vi.fn(), progress: vi.fn(), close: vi.fn(), cancelWork: vi.fn(), cancelTimer: vi.fn(),
        schedule: ((cb: Function) => { timers.push(cb); return timers.length; }) as any };
    return { ports, timers, controller: createProjectImportFeedback(ports) };
}
describe('visible import result feedback', () => {
    it.each([null, { success: false }, { success: false, cancelled: true, message: '导入已取消' }])('never reports a cancelled/failed result as success: %j', async result => {
        const s = feedback(); await s.controller.run(async () => result);
        expect(s.ports.progress).toHaveBeenLastCalledWith(0, '导入已取消'); expect(s.timers).toHaveLength(0);
        expect(s.ports.close).not.toHaveBeenCalled(); expect(s.ports.loading).toHaveBeenLastCalledWith(false);
    });
    it('shows the real error without closing the dialog', async () => {
        const s = feedback(); await s.controller.run(async () => { throw Error('read failed'); });
        expect(s.ports.progress).toHaveBeenLastCalledWith(0, '导入失败: Error: read failed'); expect(s.timers).toHaveLength(0);
    });
    it('closes only after a verified success and delay', async () => {
        const s = feedback(); await s.controller.run(async progress => { progress(50, 'working'); return { success: true }; });
        expect(s.ports.progress).toHaveBeenLastCalledWith(100, '导入完成！'); expect(s.ports.close).not.toHaveBeenCalled();
        s.timers[0](); expect(s.ports.close).toHaveBeenCalledOnce();
    });
    it.each(['cancel', 'dispose'] as const)('%s rejects a late successful callback and progress', async method => {
        const s = feedback(); let finish!: (v: { success: boolean }) => void, report!: Function;
        const job = s.controller.run(progress => { report = progress; return new Promise(resolve => { finish = resolve; }); });
        s.controller[method](); const count = s.ports.progress.mock.calls.length;
        report(100, 'late'); finish({ success: true }); await job;
        expect(s.ports.progress).toHaveBeenCalledTimes(count); expect(s.timers).toHaveLength(0); expect(s.ports.cancelWork).toHaveBeenCalledOnce();
    });
    it('an old timer cannot close a newly started import', async () => {
        const s = feedback(); await s.controller.run(async () => ({ success: true }));
        await s.controller.run(async () => null); s.timers[0](); expect(s.ports.close).not.toHaveBeenCalled();
    });
});

const source = () => ({ nodes: [{ id: 'n', type: 'text' }] as any[], connections: [], history: [] as any[], groups: [] });
const metadata = { projectName: 'folder', chatSessions: [{ id: 'chat', messages: [] }], canvasTextBoxes: [{ id: 'text' }], canvasDoodleStrokes: [{ id: 'ink' }] };
function ports() { return { assertCurrent: vi.fn(), hasBase64: () => false, hydrate: vi.fn(async data => ({ data })), finalizeNodes: vi.fn(async n => n), progress: vi.fn() }; }
describe('folder finalization without changing resource-copy policies', () => {
    it('preserves annotations/chat merge and empty-global-history behavior while clearing stale groups', async () => {
        const data = await prepareFolderImport(source(), metadata, ports());
        expect(data).toMatchObject({ groups: [], history: undefined, chatMode: 'merge', projectName: 'folder', canvasTextBoxes: metadata.canvasTextBoxes, canvasDoodleStrokes: metadata.canvasDoodleStrokes });
    });
    it('uses hydrated nodes and histories', async () => {
        const p = ports(); p.hasBase64 = () => true;
        p.hydrate.mockResolvedValue({ data: { ...source(), nodes: [{ id: 'hydrated' }], history: [{ id: 'h' }] } });
        const data = await prepareFolderImport(source(), metadata, p);
        expect(data.nodes[0].id).toBe('hydrated'); expect(data.history).toHaveLength(1);
    });
    it('preserves original assets when hydration fails', async () => {
        const p = ports(); p.hasBase64 = () => true; p.hydrate.mockRejectedValue(Error('decode failed'));
        const data = await prepareFolderImport(source(), metadata, p); expect(data.nodes[0].id).toBe('n');
    });
    it('checks cancellation after final media preview preparation resolves', async () => {
        const p = ports(); let active = true;
        p.assertCurrent.mockImplementation(() => { if (!active) throw Error('cancelled'); });
        p.finalizeNodes.mockImplementation(async nodes => { active = false; return nodes; });
        await expect(prepareFolderImport(source(), metadata, p)).rejects.toThrow('cancelled');
    });
    it('does not turn cancellation during hydration into a fallback commit', async () => {
        const p = ports(); p.hasBase64 = () => true; let active = true;
        p.assertCurrent.mockImplementation(() => { if (!active) throw Error('cancelled'); });
        p.hydrate.mockImplementation(async () => { active = false; throw Error('decode failed'); });
        await expect(prepareFolderImport(source(), metadata, p)).rejects.toThrow('cancelled');
        expect(p.finalizeNodes).not.toHaveBeenCalled();
    });
    it('merges existing chat messages without overwriting titles or duplicating known messages', () => {
        const old = [{ id: 'c', title: 'keep', messages: [{ id: 'm' }] }];
        const result = mergeImportedChatSessions(old, [{ id: 'c', title: 'replace', messages: [{ id: 'm' }, { id: 'n' }] }]);
        expect(result[0].title).toBe('keep'); expect(result[0].messages.map((m: any) => m.id)).toEqual(['m', 'n']);
        expect(old[0].messages).toHaveLength(1);
    });
});
