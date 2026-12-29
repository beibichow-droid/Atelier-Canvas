import { describe, expect, it, vi } from 'vitest';
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../../config/materialLibrary';
import { createMaterialDirectoryController } from './directoryController';
import { buildFolderIndex } from './folderIndex';

const folder = (path: string, children: MaterialLibraryFolder[] = [], assets: MaterialLibraryAsset[] = []): MaterialLibraryFolder =>
    ({ id: path, path, name: path, children, assets });
const tree = (root = 'A') => folder(root, [folder(`${root}/one`), folder(`${root}/two`)]);
function deferred<T>() {
    let resolve!: (value: T) => void, reject!: (error: Error) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
function setup(root: string | null = 'A') {
    const ports = { load: vi.fn(async (path: string) => tree(path)), clearPreviews: vi.fn(),
        afterScan: vi.fn(async (_folders: MaterialLibraryFolder[], _isCurrent: () => boolean) => {}) };
    const controller = createMaterialDirectoryController(root, ports);
    return { ports, controller };
}

describe('directory scan sessions and UI selection', () => {
    it('isolates document snapshots from selection, scan loading, failure and cancellation', async () => {
        const { controller, ports } = setup(); await controller.bindRefresh()();
        const document = controller.getDocumentSnapshot();
        controller.setSelectedFolderPath('A/two');
        expect(controller.getDocumentSnapshot()).toBe(document);
        expect(controller.getSnapshot().selectedFolderPath).toBe('A/two');
        const late = deferred<MaterialLibraryFolder>(); ports.load.mockReturnValueOnce(late.promise);
        const request = controller.bindRefresh()(); await Promise.resolve();
        expect(controller.getSnapshot().loading).toBe(true);
        expect(controller.getDocumentSnapshot()).toBe(document);
        late.reject(new Error('read failure')); await request;
        expect(controller.getSnapshot().error).toBe('read failure');
        expect(controller.getDocumentSnapshot()).toBe(document);
        controller.cancel(); expect(controller.getDocumentSnapshot()).toBe(document);
        await controller.bindRefresh()();
        expect(controller.getDocumentSnapshot()).not.toBe(document);
        const refreshed = controller.getDocumentSnapshot();
        expect(controller.getDocumentSnapshot()).toBe(refreshed);
        controller.setRootPath('B');
        expect(controller.getDocumentSnapshot()).toMatchObject({ rootPath: 'B', tree: null, index: null });
        expect(controller.getDocumentSnapshot()).not.toBe(refreshed);
    });
    it('publishes the matching document before notifying and isolates directory instances', async () => {
        const { controller } = setup(), other = setup().controller, initial = other.getDocumentSnapshot();
        const off = controller.subscribe(() => {
            const full = controller.getSnapshot(), document = controller.getDocumentSnapshot();
            expect(document.tree).toBe(full.tree); expect(document.index).toBe(full.index);
            expect(document.rootGeneration).toBe(full.rootGeneration);
        });
        await controller.bindRefresh()(); controller.setRootPath('B'); off();
        expect(other.getDocumentSnapshot()).toBe(initial);
    });
    it('publishes one indexed tree and defaults to the first child', async () => {
        const { controller, ports } = setup(); const folders = await controller.bindRefresh()();
        const state = controller.getSnapshot();
        expect(folders).toBe(state.index?.allFolders); expect(state.selectedFolderPath).toBe('A/one');
        expect(state.loading).toBe(false); expect(ports.load).toHaveBeenCalledExactlyOnceWith('A');
    });
    it('folder selection never scans, clears previews, or replaces the tree/index', async () => {
        const { controller, ports } = setup(); await controller.bindRefresh()();
        const before = controller.getSnapshot();
        controller.setSelectedFolderPath('A/two'); controller.setSelectedFolderPath(previous => previous);
        expect(controller.getSnapshot().index).toBe(before.index); expect(controller.getSnapshot().tree).toBe(before.tree);
        expect(ports.load).toHaveBeenCalledTimes(1); expect(ports.clearPreviews).toHaveBeenCalledTimes(1);
    });
    it('no-op setters do not notify subscribers', () => {
        const { controller } = setup(); const listener = vi.fn(); const unsubscribe = controller.subscribe(listener);
        controller.setRootPath('A'); controller.setSelectedFolderPath(null); expect(listener).not.toHaveBeenCalled();
        unsubscribe(); controller.setRootPath('B'); expect(listener).not.toHaveBeenCalled();
    });
    it('latest selection wins over a preferred folder from an in-flight scan', async () => {
        const { controller, ports } = setup(), late = deferred<MaterialLibraryFolder>();
        await controller.bindRefresh()(); ports.load.mockReturnValueOnce(late.promise);
        const request = controller.bindRefresh()('A/one'); await Promise.resolve();
        controller.setSelectedFolderPath('A/two'); late.resolve(tree()); await request;
        expect(controller.getSnapshot().selectedFolderPath).toBe('A/two');
    });
    it('uses explicit preferred folder when selection did not change', async () => {
        const { controller } = setup(); await controller.bindRefresh()('A/two');
        expect(controller.getSnapshot().selectedFolderPath).toBe('A/two');
    });
    it('falls back to a valid existing selection then first child then root', async () => {
        const { controller, ports } = setup(); await controller.bindRefresh()('A/two');
        await controller.bindRefresh()('missing'); expect(controller.getSnapshot().selectedFolderPath).toBe('A/two');
        ports.load.mockResolvedValueOnce(folder('A', [folder('A/three')])); await controller.bindRefresh()();
        expect(controller.getSnapshot().selectedFolderPath).toBe('A/three');
        ports.load.mockResolvedValueOnce(folder('A')); await controller.bindRefresh()();
        expect(controller.getSnapshot().selectedFolderPath).toBe('A');
    });
    it('root replacement immediately hides the old tree even before another scan', async () => {
        const { controller } = setup(); await controller.bindRefresh()(); controller.setRootPath(() => 'B');
        expect(controller.getSnapshot()).toMatchObject({ rootPath: 'B', tree: null, index: null, selectedFolderPath: null, loading: false });
    });
    it('old root commands cannot refresh even after A → B → A', async () => {
        const { controller, ports } = setup(); const old = controller.bindRefresh();
        controller.setRootPath('B'); controller.setRootPath('A'); expect(await old()).toBeUndefined();
        expect(ports.load).not.toHaveBeenCalled(); expect(await controller.bindRefresh()()).toBeDefined();
    });
    for (const outcome of ['resolve', 'reject'] as const) {
        it(`old root ${outcome} cannot overwrite new root state`, async () => {
            const { controller, ports } = setup(), old = deferred<MaterialLibraryFolder>();
            ports.load.mockReturnValueOnce(old.promise); const request = controller.bindRefresh()(); await Promise.resolve();
            controller.setRootPath('B'); await controller.bindRefresh()(); const snapshot = controller.getSnapshot();
            if (outcome === 'resolve') old.resolve(tree()); else old.reject(new Error('old error'));
            expect(await request).toBeUndefined(); expect(controller.getSnapshot()).toBe(snapshot);
            expect(ports.afterScan).toHaveBeenCalledTimes(1);
        });
    }
    it('overlapping scans are latest-started-wins; old finally cannot clear current loading', async () => {
        const { controller, ports } = setup(), one = deferred<MaterialLibraryFolder>(), two = deferred<MaterialLibraryFolder>();
        ports.load.mockReturnValueOnce(one.promise).mockReturnValueOnce(two.promise);
        const refresh = controller.bindRefresh(); const first = refresh(); await Promise.resolve(); const second = refresh(); await Promise.resolve();
        one.resolve(tree()); expect(await first).toBeUndefined(); expect(controller.getSnapshot().loading).toBe(true);
        two.resolve(tree()); expect(await second).toBeDefined(); expect(controller.getSnapshot().loading).toBe(false);
    });
    it('failure preserves the last good tree/selection and a retry clears error', async () => {
        const { controller, ports } = setup(); const refresh = controller.bindRefresh(); await refresh('A/two');
        const index = controller.getSnapshot().index; ports.load.mockRejectedValueOnce(new Error('disk error'));
        expect(await refresh()).toBeUndefined(); expect(controller.getSnapshot()).toMatchObject({ index, selectedFolderPath: 'A/two', loading: false, error: 'disk error' });
        await refresh(); expect(controller.getSnapshot().error).toBeNull();
    });
    it('no root means no IO; clearing a root invalidates pending work', async () => {
        const { controller, ports } = setup(null); expect(await controller.bindRefresh()()).toBeUndefined();
        expect(ports.load).not.toHaveBeenCalled(); controller.setRootPath('A'); const request = controller.bindRefresh()();
        controller.setRootPath(null); expect(await request).toBeUndefined(); expect(ports.load).not.toHaveBeenCalled();
    });
    it('cancel preserves tree, invalidates pending reads and allows explicit refresh', async () => {
        const { controller, ports } = setup(), late = deferred<MaterialLibraryFolder>(); await controller.bindRefresh()();
        const index = controller.getSnapshot().index; ports.load.mockReturnValueOnce(late.promise);
        const request = controller.bindRefresh()(); await Promise.resolve(); controller.cancel(); late.resolve(tree());
        expect(await request).toBeUndefined(); expect(controller.getSnapshot().index).toBe(index);
        expect(await controller.bindRefresh()()).toBeDefined();
    });
    it('StrictMode dispose/activate rejects old work and avoids the first deferred read', async () => {
        const { controller, ports } = setup(); const refresh = controller.bindRefresh(); const old = refresh();
        controller.dispose(); expect(await refresh()).toBeUndefined(); controller.activate(); const next = refresh();
        expect(await old).toBeUndefined(); expect(await next).toBeDefined(); expect(ports.load).toHaveBeenCalledTimes(1);
    });
    it('post-scan housekeeping observes root/session invalidation', async () => {
        const { controller, ports } = setup(); await controller.bindRefresh()();
        const check = ports.afterScan.mock.calls[0][1]; expect(check()).toBe(true);
        controller.setRootPath('B'); expect(check()).toBe(false);
    });
    it('validates consumed results independently of the original scan promise', async () => {
        const { controller } = setup(); const folders = (await controller.bindRefresh()())!;
        expect(controller.isCurrentScanResult(folders)).toBe(true);
        controller.setSelectedFolderPath('A/two'); expect(controller.isCurrentScanResult(folders)).toBe(true);
        controller.setRootPath('B'); expect(controller.isCurrentScanResult(folders)).toBe(false);
    });
    it('starting another scan invalidates the old result even while its tree is retained', async () => {
        const { controller, ports } = setup(); const folders = (await controller.bindRefresh()())!;
        const next = deferred<MaterialLibraryFolder>(); ports.load.mockReturnValueOnce(next.promise);
        const request = controller.bindRefresh()(); await Promise.resolve();
        expect(controller.getSnapshot().index?.allFolders).toBe(folders);
        expect(controller.isCurrentScanResult(folders)).toBe(false);
        next.resolve(tree()); const latest = (await request)!; expect(controller.isCurrentScanResult(latest)).toBe(true);
    });
});

describe('material asset path index', () => {
    it('indexes all levels in preorder and keeps parent and asset identity', () => {
        const asset: MaterialLibraryAsset = { id: 'a', path: 'A/one/a.png', name: 'a.png', kind: 'image' };
        const first = folder('A/one', [], [asset]), root = folder('A', [first, folder('A/two', [], [{ ...asset, id: 'duplicate' }])]);
        const index = buildFolderIndex(root);
        expect(index.allFolders).toEqual([root, ...root.children]); expect(index.parentByPath.get(first.path)).toBe(root);
        expect(index.parentByPath.get('A')).toBeNull(); expect(index.assetByPath.get(asset.path)).toBe(asset);
        expect(index.folderByPath.get('A/one')).toBe(first); expect(index.assetByPath.get('missing')).toBeUndefined();
    });
});
