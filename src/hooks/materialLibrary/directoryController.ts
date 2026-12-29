import type { MaterialLibraryFolder } from '../../config/materialLibrary';
import { buildFolderIndex, type FolderIndex } from './folderIndex';

type Update<T> = T | ((previous: T) => T);
export type MaterialDirectorySnapshot = {
    rootPath: string | null;
    rootGeneration: number;
    tree: MaterialLibraryFolder | null;
    index: FolderIndex | null;
    selectedFolderPath: string | null;
    loading: boolean;
    error: string | null;
};
export type MaterialDirectoryPorts = {
    load: (root: string) => Promise<MaterialLibraryFolder>;
    clearPreviews: () => void;
    afterScan?: (folders: MaterialLibraryFolder[], isCurrent: () => boolean) => Promise<void>;
};

export type MaterialDirectoryDocumentSnapshot = Pick<MaterialDirectorySnapshot, 'rootPath' | 'rootGeneration' | 'tree' | 'index'>;
export type MaterialDirectoryStore = {
    getSnapshot: () => MaterialDirectorySnapshot;
    subscribe: (listener: () => void) => () => void;
};
const documentSnapshot = ({ rootPath, rootGeneration, tree, index }: MaterialDirectorySnapshot): MaterialDirectoryDocumentSnapshot =>
    ({ rootPath, rootGeneration, tree, index });

/** Selection is synchronous UI state, not a trigger for filesystem IO.
 * Root generation protects delayed commands; request identity protects scan results.
 */
export function createMaterialDirectoryController(rootPath: string | null, ports: MaterialDirectoryPorts) {
    let state: MaterialDirectorySnapshot = { rootPath, rootGeneration: 0, tree: null, index: null,
        selectedFolderPath: null, loading: false, error: null };
    let documentState = documentSnapshot(state);
    let active = true, requestId = 0, acceptedRequestId = -1, selectionRevision = 0;
    const listeners = new Set<() => void>();
    const publish = (patch: Partial<MaterialDirectorySnapshot>) => {
        state = { ...state, ...patch };
        if (state.rootPath !== documentState.rootPath || state.rootGeneration !== documentState.rootGeneration ||
            state.tree !== documentState.tree || state.index !== documentState.index) documentState = documentSnapshot(state);
        listeners.forEach(listener => listener());
    };
    const cancel = () => {
        requestId++;
        if (state.loading) publish({ loading: false });
    };
    const setRootPath = (update: Update<string | null>) => {
        const next = typeof update === 'function' ? update(state.rootPath) : update;
        if (next === state.rootPath) return;
        requestId++;
        selectionRevision++;
        ports.clearPreviews();
        publish({ rootPath: next, rootGeneration: state.rootGeneration + 1, tree: null, index: null,
            selectedFolderPath: null, loading: false, error: null });
    };
    const setSelectedFolderPath = (update: Update<string | null>) => {
        const next = typeof update === 'function' ? update(state.selectedFolderPath) : update;
        if (next === state.selectedFolderPath) return;
        selectionRevision++;
        publish({ selectedFolderPath: next });
    };
    const bindRefresh = () => {
        const root = state.rootPath, generation = state.rootGeneration;
        return async (preferredFolderPath?: string | null): Promise<MaterialLibraryFolder[] | undefined> => {
            if (!active || !root || generation !== state.rootGeneration) return undefined;
            const request = ++requestId, selectionAtStart = selectionRevision;
            const isCurrent = () => active && request === requestId && generation === state.rootGeneration;
            ports.clearPreviews();
            publish({ loading: true, error: null });
            try {
                // StrictMode cleanup or a same-tick root switch can invalidate before IO starts.
                await Promise.resolve();
                if (!isCurrent()) return undefined;
                const tree = await ports.load(root);
                if (!isCurrent()) return undefined;
                const index = buildFolderIndex(tree);
                const selected = state.selectedFolderPath;
                const valid = (path: string | null | undefined) => path && index.folderByPath.has(path) ? path : null;
                const nextSelected =
                    (selectionRevision !== selectionAtStart ? valid(selected) : null) ||
                    valid(preferredFolderPath) || valid(selected) || tree.children[0]?.path || tree.path;
                acceptedRequestId = request;
                publish({ tree, index, selectedFolderPath: nextSelected, loading: false, error: null });
                if (!isCurrent()) return undefined;
                // Optional index housekeeping cannot turn a successful directory read into a failure.
                if (ports.afterScan) void Promise.resolve().then(() => {
                    if (isCurrent()) return ports.afterScan!(index.allFolders, isCurrent);
                }).catch(() => {});
                return index.allFolders;
            } catch (error) {
                if (isCurrent()) publish({ loading: false, error: error instanceof Error ? error.message : '加载素材库失败' });
                return undefined;
            }
        };
    };
    return {
        getSnapshot: () => state,
        getDocumentSnapshot: () => documentState,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        setRootPath, setSelectedFolderPath, bindRefresh, cancel,
        isCurrentScanResult: (folders: MaterialLibraryFolder[]) =>
            active && acceptedRequestId === requestId && state.index?.allFolders === folders,
        activate: () => { active = true; },
        dispose: () => { active = false; cancel(); },
    };
}
