import { afterEach, describe, expect, it, vi } from 'vitest';
import { useWorkflowImport } from './useWorkflowImport';
import { createProjectImportRequests } from './projectImportRequest';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';

vi.mock('react', () => ({ useCallback: (fn: unknown) => fn }));
vi.mock('../../utils/helpers', () => ({ generateId: () => crypto.randomUUID() }));
const media = vi.hoisted(() => ({ count: 0, convert: vi.fn() }));
vi.mock('../../utils/urlConverter', () => ({ countUrls: () => media.count, convertUrlsToDataURLs: media.convert }));
vi.mock('../../utils/saveLocalCacheFallback', () => ({ createSaveLocalCacheFallback: vi.fn() }));
vi.mock('../../utils/characterLibrary', () => ({ mergeCharacterLibrary: vi.fn() }));
const payload = JSON.stringify({ nodes: [{ id: 'a', type: 'text', x: 0, y: 0, content: 'test', settings: { _executeTrigger: 1 } }], connections: [{ id: 'c', from: 'a', to: 'a' }], groups: [{ id: 'g', name: '组', nodeIds: ['a'] }] });
function fixture() {
    const session = createGenerationDocumentSession(); session.replace('one', false);
    const inputs: Array<{ onchange?: (event: unknown) => Promise<void>; click(): void }> = [];
    vi.stubGlobal('document', { createElement: () => { const input = { click() {} }; inputs.push(input); return input; } });
    const setNodes = vi.fn(), setConnections = vi.fn(), setGroups = vi.fn(), onProgress = vi.fn();
    const run = useWorkflowImport({ setNodes, setConnections, setGroups, setCharacterLibrary: vi.fn(), onProgress, importRequests: createProjectImportRequests(session) });
    const choose = (text: Promise<string> = Promise.resolve(payload)) => {
        run(); return inputs.at(-1)!.onchange!({ target: { files: [{ text: () => text }] } });
    };
    return { session, choose, setNodes, setConnections, setGroups, onProgress };
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.clearAllMocks(); media.count = 0; });
describe('工作流导入归属', () => {
    it('正常导入保留 ID 映射、坐标偏移并清除执行标记', async () => {
        vi.useFakeTimers(); const f = fixture(); await f.choose();
        const nodes = f.setNodes.mock.calls[0][0]([]), edges = f.setConnections.mock.calls[0][0]([]), groups = f.setGroups.mock.calls[0][0]([]);
        expect(nodes[0]).toMatchObject({ x: 20, y: 20, settings: {} });
        expect(edges[0].from).toBe(nodes[0].id); expect(groups[0].nodeIds).toEqual([nodes[0].id]);
    });
    it('读文件期间切换文档，不追加旧工作流', async () => {
        const f = fixture(); let release!: (text: string) => void;
        const pending = f.choose(new Promise(resolve => { release = resolve; }));
        f.session.replace('two', false); release(payload); await pending;
        expect(f.setNodes).not.toHaveBeenCalled(); expect(f.setGroups).not.toHaveBeenCalled();
    });
    it('延迟 updater 与完成清理不能影响替换后的文档', async () => {
        vi.useFakeTimers(); const f = fixture(); await f.choose();
        f.session.replace('two', false); const current = [{ id: 'new' }];
        for (const writer of [f.setNodes, f.setConnections, f.setGroups]) expect(writer.mock.calls[0][0](current)).toBe(current);
        f.onProgress.mockClear(); await vi.runAllTimersAsync(); expect(f.onProgress).not.toHaveBeenCalled();
    });
    it('后一次导入开始后，前一次迟到读取不追加', async () => {
        vi.useFakeTimers(); const f = fixture(); let release!: (text: string) => void;
        const first = f.choose(new Promise(resolve => { release = resolve; }));
        await f.choose(); release(payload); await first;
        expect(f.setNodes).toHaveBeenCalledTimes(1);
    });
    it('追加不替换当前文档身份，生成租约保持有效', async () => {
        vi.useFakeTimers(); const f = fixture(); const before = f.session.current();
        await f.choose();
        expect(f.session.current().token).toBe(before.token);
        expect(f.session.current().projectId).toBe('one');
    });
    it('资源转换期间切项目，迟到进度与转换结果均不发布', async () => {
        const f = fixture(); media.count = 1;
        let release!: (nodes: unknown[]) => void;
        media.convert.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
        const pending = f.choose(); await vi.waitFor(() => expect(release).toBeDefined());
        f.session.replace('two', false); f.onProgress.mockClear();
        media.convert.mock.calls[0][2](50, '转换中'); release([]); await pending;
        expect(f.onProgress).not.toHaveBeenCalled(); expect(f.setNodes).not.toHaveBeenCalled();
    });
    it('装配层走追加提交，不接入文件导入替换事务', async () => {
        const { readFileSync } = await import('node:fs');
        const { resolve } = await import('node:path');
        const source = readFileSync(resolve(__dirname, 'useWorkflowImport.ts'), 'utf8');
        expect(source).toContain('commitWorkflowAppend');
        expect(source).toContain('prepareWorkflowAppend');
        expect(source).not.toContain('commitProjectImport');
        expect(source).not.toContain('document.replace');
        expect(source).not.toContain('ports.clear');
    });
});
