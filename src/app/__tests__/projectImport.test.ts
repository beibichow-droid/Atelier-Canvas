import { describe, expect, it, vi } from 'vitest';
import { prepareProjectImport, validateImportedProject, type ImportPreparationPorts, type PreparedProjectImport } from '../projectLifecycle/projectImportPreparation';
import { createProjectImportRequests, StaleProjectImport } from '../projectLifecycle/projectImportRequest';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { commitProjectImport, type ProjectImportCommitPorts } from '../projectLifecycle/commitProjectImport';
import { createProjectIOProgress } from '../projectLifecycle/projectIOProgress';
import type { CanvasDocumentPorts } from '../projectLifecycle/clearCanvasDocument';

const node = (id: string) => ({ id, type: 'text', x: 0, y: 0, width: 200, height: 100, content: id } as any);
const empty = (): PreparedProjectImport => ({ nodes: [], connections: [], groups: [], canvasTextBoxes: [], canvasDoodleStrokes: [] });
const deferred = <T,>() => { let resolve!: (value: T) => void; return { promise: new Promise<T>(r => { resolve = r; }), resolve }; };
function preparation(overrides: Partial<ImportPreparationPorts> = {}): ImportPreparationPorts {
    return { assertCurrent: vi.fn(), hydrate: vi.fn(async d => d), processNode: vi.fn(async n => n),
        restoreHistory: vi.fn(async h => h), keepAllHistory: () => false, historyLimit: 200,
        yieldMain: vi.fn(async () => {}), progress: vi.fn(), ...overrides };
}

describe('project file preparation', () => {
    it.each([null, [], {}, { nodes: {} }, { nodes: [null] }, { nodes: [{}] },
        { nodes: [node('a'), node('a')] }, { nodes: [], connections: {} },
        { nodes: [], history: {} }, { nodes: [], view: { x: 0, y: 0, zoom: 0 } },
        { nodes: [], view: { x: Infinity, y: 0, zoom: 1 } }])('rejects invalid input before resource work: %j', async input => {
        const ports = preparation(); await expect(prepareProjectImport(input, ports)).rejects.toThrow('JSON');
        expect(ports.hydrate).not.toHaveBeenCalled(); expect(ports.processNode).not.toHaveBeenCalled();
    });
    it('defaults missing document collections but leaves global history and chats unspecified', async () => {
        const result = await prepareProjectImport({ nodes: [] }, preparation());
        expect(result).toMatchObject(empty()); expect(result.history).toBeUndefined(); expect(result.chatSessions).toBeUndefined();
    });
    it('yields during preparation without publishing partial nodes', async () => {
        const ports = preparation(), nodes = Array.from({ length: 51 }, (_, i) => node(String(i)));
        const result = await prepareProjectImport({ nodes }, ports);
        expect(result.nodes).toEqual(nodes); expect(ports.processNode).toHaveBeenCalledTimes(51);
        expect(ports.yieldMain).toHaveBeenCalledTimes(2);
    });
    it('restores history before returning the document snapshot', async () => {
        const pending = deferred<any[]>(), done = vi.fn();
        const job = prepareProjectImport({ nodes: [node('a')], history: [{ id: 'h' }] }, preparation({ restoreHistory: () => pending.promise })).then(done);
        await Promise.resolve(); await Promise.resolve(); expect(done).not.toHaveBeenCalled();
        pending.resolve([{ id: 'h', url: 'blob:restored' }]); await job;
        expect(done.mock.calls[0][0].history[0].url).toBe('blob:restored');
    });
    it.each([false, true])('preserves keepAllHistory=%s policy', async keep => {
        const history = Array.from({ length: 501 }, (_, i) => ({ id: String(i) }));
        const result = await prepareProjectImport({ nodes: [], history }, preparation({ historyLimit: 500, keepAllHistory: () => keep }));
        expect(result.history).toHaveLength(keep ? 501 : 500);
    });
    it('propagates node/history preparation failure before any commit can run', async () => {
        const commit = vi.fn();
        await expect(prepareProjectImport({ nodes: [node('a')] }, preparation({ processNode: async () => { throw Error('node failed'); } })).then(commit)).rejects.toThrow('node failed');
        await expect(prepareProjectImport({ nodes: [], history: [] }, preparation({ restoreHistory: async () => { throw Error('history failed'); } })).then(commit)).rejects.toThrow('history failed');
        expect(commit).not.toHaveBeenCalled();
    });
    it('stops a late hydration result after switching documents', async () => {
        const document = createGenerationDocumentSession(); document.commit(null, false);
        const request = createProjectImportRequests(document).begin(), pending = deferred<any>();
        const ports = preparation({ assertCurrent: request.assertCurrent, hydrate: () => pending.promise });
        const job = prepareProjectImport({ nodes: [] }, ports);
        document.replace(null, false); pending.resolve({ nodes: [node('late')] });
        await expect(job).rejects.toBeInstanceOf(StaleProjectImport); expect(ports.processNode).not.toHaveBeenCalled();
    });
});

describe('file import request ownership', () => {
    it('supersedes old requests, including their error/progress/cache callbacks', () => {
        const requests = createProjectImportRequests(), old = requests.begin(), next = requests.begin();
        expect(old.isCurrent()).toBe(false); expect(next.isCurrent()).toBe(true);
        requests.cancel(); expect(next.isCurrent()).toBe(false);
    });
    it('adopts only its own synchronous replacement, not a superseding request', () => {
        const document = createGenerationDocumentSession(); document.commit('old', false);
        const requests = createProjectImportRequests(document), request = requests.begin();
        document.replace(null, false); expect(request.isCurrent()).toBe(false);
        request.adoptCommittedDocument(); expect(request.isCurrent()).toBe(true);
        requests.begin(); request.adoptCommittedDocument(); expect(request.isCurrent()).toBe(false);
    });
    it('refuses to start publishing into a loading or disposed document', () => {
        const document = createGenerationDocumentSession(), requests = createProjectImportRequests(document);
        expect(requests.begin().isCurrent()).toBe(false); document.commit(null, false);
        const request = requests.begin(); document.dispose(); expect(request.isCurrent()).toBe(false);
    });
});

function commitPorts() {
    const document = createGenerationDocumentSession(); document.commit('old', false);
    const collections = Object.fromEntries(Object.keys(empty()).map(key => [key, { ref: { current: [node('old')] }, set: vi.fn() }])) as unknown as CanvasDocumentPorts;
    const ports: ProjectImportCommitPorts = { document, collections,
        clear: vi.fn(() => document.replace(null, false)), commitView: vi.fn(), readView: () => ({ x: 4, y: 5, zoom: 2 }),
        setHistoryFromStorage: vi.fn(), setChatSessions: vi.fn(), setName: vi.fn(), dismissEmpty: vi.fn() };
    return ports;
}
describe('prepared document commit', () => {
    it('invalidates old leases, synchronizes all refs and publishes one snapshot per collection', () => {
        const ports = commitPorts(), old = ports.document.lease();
        const data = { ...empty(), nodes: [node('new')], history: [] };
        for (const port of Object.values(ports.collections)) vi.mocked(port.set).mockImplementation(() => {
            expect(old.isCurrent()).toBe(false);
            for (const [key, value] of Object.entries(ports.collections)) expect(value.ref.current).toBe((data as any)[key]);
        });
        commitProjectImport(data, ports);
        for (const port of Object.values(ports.collections)) expect(port.set).toHaveBeenCalledOnce();
        expect(ports.clear).toHaveBeenCalledWith({ toastMessage: null, preserveDisplayResources: true });
        expect(ports.setHistoryFromStorage).toHaveBeenCalledOnce(); expect(ports.setChatSessions).not.toHaveBeenCalled();
    });
    it('preserves the current view for legacy imports lacking view', () => {
        const ports = commitPorts(); commitProjectImport(empty(), ports);
        expect(ports.commitView).toHaveBeenCalledWith({ x: 4, y: 5, zoom: 2 });
    });
    it('restores explicit view, chats and name', () => {
        const ports = commitPorts(); commitProjectImport({ ...empty(), view: { x: 0, y: 0, zoom: 1 }, chatSessions: [], projectName: '导入验证' }, ports);
        expect(ports.commitView).toHaveBeenCalledWith({ x: 0, y: 0, zoom: 1 });
        expect(ports.setChatSessions).toHaveBeenCalledOnce(); expect(ports.setName).toHaveBeenCalledWith('导入验证');
    });
    it('rejects queued React setters if another project wins before evaluation', () => {
        const ports = commitPorts(); commitProjectImport({ ...empty(), nodes: [node('late')], history: [] }, ports);
        ports.document.replace('newer', false);
        const previous = [node('newer')];
        const write = vi.mocked(ports.collections.nodes.set).mock.calls[0][0] as Function;
        expect(write(previous)).toBe(previous);
        const historyWrite = vi.mocked(ports.setHistoryFromStorage).mock.calls[0][0] as Function;
        expect(historyWrite(previous)).toBe(previous);
    });
});

describe('project progress timer ownership', () => {
    it.each([-1, 100])('old completion %s cannot hide a newer progress report', progress => {
        const callbacks: Function[] = [], publish = vi.fn();
        const controller = createProjectIOProgress(publish, (cb => { callbacks.push(cb); return callbacks.length; }) as any, vi.fn());
        controller.report(progress, 'old', 'import'); controller.report(20, 'new', 'export'); callbacks[0]();
        expect(publish).toHaveBeenLastCalledWith({ visible: true, progress: 20, status: 'new', type: 'export' });
        expect(publish).toHaveBeenCalledTimes(2);
    });
    it('hides on completion but ignores extracted timer after dispose', () => {
        const callbacks: Function[] = [], publish = vi.fn();
        const controller = createProjectIOProgress(publish, (cb => { callbacks.push(cb); return callbacks.length; }) as any, vi.fn());
        controller.report(100, 'done'); callbacks[0](); expect(publish.mock.lastCall?.[0].visible).toBe(false);
        controller.report(-1, 'error'); controller.dispose(); callbacks[1](); expect(publish.mock.lastCall?.[0].visible).toBe(true);
    });
});
