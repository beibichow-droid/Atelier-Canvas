import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import type { HarnessImageContext } from './studioHarnessImages';

const f = vi.hoisted(() => ({ rows: new Map<string, HistoryItem>(), run: vi.fn(), prepare: vi.fn(), publish: vi.fn(), observe: vi.fn(), upsert: vi.fn(), created: vi.fn() }));
vi.mock('../../features/toolbox/toolboxService', async original => ({ ...await original<typeof import('../../features/toolbox/toolboxService')>(), prepareToolboxRun: f.prepare }));
vi.mock('../../utils/historySqlite', () => ({ historySqliteGetById: async (id: string) => f.rows.get(id), historySqliteUpsert: f.upsert }));
vi.mock('./studioHarnessImages', () => ({ ensureHarnessImageRuntime: vi.fn(), runHarnessEditImage: vi.fn(), dispatchHarnessGeneration: f.publish, observeHarnessImageHistory: f.observe, openHarnessImages: vi.fn() }));
let api: typeof import('./studioHarnessToolbox');
const ctx = (): HarnessImageContext => ({ scope: 'thread:a', messageId: 'reply:a', files: [], prefs: { auto: true }, onCreated: f.created, workspaceRoot: 'C:/work' });
const input = { tool_id: 'barcode', operation_id: 'barcode-1', parameters: { text: 'ABC' } };
beforeEach(async () => {
    vi.resetModules(); vi.clearAllMocks(); f.rows.clear();
    f.prepare.mockImplementation(async () => ({ tool: { label: '条形码', execution: 'local' }, modelId: 'local', prompt: 'ABC', run: f.run }));
    f.run.mockResolvedValue({ url: 'blob:real-result', _assetId: 'stored', id: 'provider-id' });
    f.upsert.mockImplementation(async (rows: HistoryItem[]) => { rows.forEach(row => f.rows.set(row.id, structuredClone(row))); return rows.length; });
    api = await import('./studioHarnessToolbox');
});

describe('Harness toolbox receipts', () => {
    it('publishes real output to the original reply and deduplicates concurrent calls and restart', async () => {
        let finish!: (result: Partial<HistoryItem>) => void;
        f.run.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        const context = ctx();
        const [a, b] = await Promise.all([api.submitHarnessToolbox(context, input), api.submitHarnessToolbox(context, input)]);
        expect(a).toEqual(b); expect(f.run).toHaveBeenCalledTimes(1);
        await expect(api.submitHarnessToolbox(context, { ...input, tool_id: 'rays' })).rejects.toThrow('另一工具');
        expect(f.rows.get(a.historyIds[0])?.status).toBe('generating');
        context.scope = 'thread:other';
        finish({ url: 'blob:result', _assetId: 'real-asset', id: 'wrong-id' });
        await vi.waitFor(() => expect(f.rows.get(a.historyIds[0])?.status).toBe('completed'));
        expect(f.rows.get(a.historyIds[0])).toMatchObject({ id: a.historyIds[0], url: 'blob:result', _assetId: 'real-asset', harnessImage: { scope: 'thread:a', messageId: 'reply:a', toolbox: { id: 'barcode' }, workspaceRoot: 'C:/work', workspaceSaveState: 'pending' } });
        vi.resetModules(); api = await import('./studioHarnessToolbox');
        expect(await api.submitHarnessToolbox(ctx(), { ...input, parameters: { text: 'changed' } })).toEqual(a);
        expect(f.run).toHaveBeenCalledTimes(1);
    });
    it('never runs a provider after checkpoint failure, callback failure or cancellation', async () => {
        f.upsert.mockResolvedValueOnce(0);
        await expect(api.submitHarnessToolbox(ctx(), input)).rejects.toThrow('保存失败'); expect(f.run).not.toHaveBeenCalled();
        f.created.mockRejectedValueOnce(new Error('checkpoint callback'));
        await expect(api.submitHarnessToolbox(ctx(), input)).rejects.toThrow('checkpoint callback'); expect(f.run).not.toHaveBeenCalled();
        const controller = new AbortController(); controller.abort();
        await expect(api.submitHarnessToolbox(ctx(), { ...input, operation_id: 'another' }, controller.signal)).rejects.toThrow(); expect(f.run).not.toHaveBeenCalled();
    });
    it('retains failures without retrying and keeps conversation scopes isolated', async () => {
        f.run.mockRejectedValueOnce(new Error('provider timeout'));
        const a = await api.submitHarnessToolbox(ctx(), input);
        await vi.waitFor(() => expect(f.rows.get(a.historyIds[0])?.status).toBe('failed'));
        vi.resetModules(); api = await import('./studioHarnessToolbox');
        expect(await api.submitHarnessToolbox(ctx(), input)).toEqual(a); expect(f.run).toHaveBeenCalledTimes(1);
        const b = await api.submitHarnessToolbox({ ...ctx(), scope: 'thread:b' }, input);
        expect(b.requestId).not.toBe(a.requestId); expect(f.run).toHaveBeenCalledTimes(2);
    });
    it('keeps an accepted output in memory if final SQL storage fails', async () => {
        f.upsert.mockImplementationOnce(async rows => { rows.forEach((row: HistoryItem) => f.rows.set(row.id, structuredClone(row))); return 1; }).mockResolvedValueOnce(0);
        await api.submitHarnessToolbox(ctx(), input);
        await vi.waitFor(() => expect(f.observe).toHaveBeenCalledWith([expect.objectContaining({ status: 'completed', url: 'blob:real-result', errorMsg: expect.stringContaining('结果保存失败') })]));
        expect(f.run).toHaveBeenCalledTimes(1);
    });
    it('paginates the full catalog within the normal result budget', async () => {
        const seen: string[] = []; let offset = 0;
        do {
            const page = await api.harnessToolboxInfo(ctx(), undefined, '', offset);
            if (!('tools' in page)) throw new Error('missing catalog');
            expect(JSON.stringify(page).length).toBeLessThan(4000); seen.push(...page.tools.map(tool => tool.id));
            offset = page.nextOffset ?? -1;
        } while (offset >= 0);
        expect(new Set(seen).size).toBe(62);
    });
    it('submits a queue-backed tool exactly once and lets the existing host own completion', async () => {
        f.prepare.mockResolvedValueOnce({ tool: { label: '场景生成', execution: 'image' }, modelId: 'image', prompt: 'forest', node: { id: 'scene-node', settings: { model: 'image' } }, run: f.run });
        const reference = await api.submitHarnessToolbox(ctx(), { ...input, tool_id: 'scene-generation' });
        expect(f.run).not.toHaveBeenCalled();
        expect(f.publish).toHaveBeenCalledWith(expect.objectContaining({ nodes: [{ id: 'scene-node', settings: { model: 'image', harnessImageHistoryId: reference.historyIds[0] } }], history: [expect.objectContaining({ sourceNodeId: 'scene-node', status: 'generating' })] }), undefined);
    });
    it('retains the real output type and every additional file in the durable receipt', async () => {
        const files = [{ name: 'model.glb', assetId: 'asset', url: '', bytes: 123, mimeType: 'model/gltf-binary' }];
        f.run.mockResolvedValueOnce({ url: 'blob:model', type: '3d', toolboxFiles: files, details: { triangles: 12 } });
        const reference = await api.submitHarnessToolbox(ctx(), { ...input, tool_id: 'hd2d-optimize' });
        await vi.waitFor(() => expect(f.rows.get(reference.historyIds[0])).toMatchObject({ status: 'completed', type: '3d', harnessImage: { toolbox: { files, details: { triangles: 12 } } } }));
    });
    it('preserves partial files and the failure instead of rerunning a paid tool', async () => {
        const { ToolboxPartialError } = await import('../../features/toolbox/toolboxArtifacts');
        const files = [{ name: 'layer.png', assetId: 'layer', url: '', bytes: 12, mimeType: 'image/png' }];
        f.run.mockRejectedValueOnce(new ToolboxPartialError('PSD 未完成', { url: 'blob:layer', _assetId: 'layer', toolboxFiles: files }));
        const reference = await api.submitHarnessToolbox(ctx(), { ...input, tool_id: 'layers' });
        await vi.waitFor(() => expect(f.rows.get(reference.historyIds[0])).toMatchObject({ status: 'failed', url: 'blob:layer', errorMsg: expect.stringContaining('PSD 未完成'), harnessImage: { toolbox: { files } } }));
        await api.submitHarnessToolbox(ctx(), { ...input, tool_id: 'layers' });
        expect(f.run).toHaveBeenCalledTimes(1);
    });
    it('flushes remote checkpoints before recording failure so a slow write cannot resurrect the task', async () => {
        let release!: () => void;
        f.upsert.mockImplementationOnce(async rows => { rows.forEach((row: HistoryItem) => f.rows.set(row.id, structuredClone(row))); return rows.length; });
        f.upsert.mockImplementationOnce((rows: HistoryItem[]) => new Promise(resolve => { release = () => { rows.forEach(row => f.rows.set(row.id, structuredClone(row))); resolve(rows.length); }; }));
        f.prepare.mockImplementationOnce(async (_id, _input, context) => ({ tool: { label: '分层', execution: 'image' }, modelId: 'image', prompt: 'layers', run: async () => { context.remoteTask('remote-task'); throw new Error('provider failed'); } }));
        const reference = await api.submitHarnessToolbox(ctx(), { ...input, tool_id: 'layers' });
        await vi.waitFor(() => expect(release).toBeTypeOf('function'));
        expect(f.rows.get(reference.historyIds[0])?.status).toBe('generating');
        release();
        await vi.waitFor(() => expect(f.rows.get(reference.historyIds[0])).toMatchObject({ status: 'failed', remoteTaskId: 'remote-task' }));
    });
});
