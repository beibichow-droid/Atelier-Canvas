import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createMaterialDirectoryController, type MaterialDirectoryPorts, type MaterialDirectoryStore } from './directoryController';

/** React adapter for directory state. No scan effect depends on the selected folder. */
export function useMaterialDirectoryRuntime(initialRoot: () => string | null, enabled: boolean, ports: MaterialDirectoryPorts) {
    // IO ports are instance dependencies; production callers supply stable functions.
    const [controller] = useState(() => createMaterialDirectoryController(initialRoot(), ports));
    const snapshot = useSyncExternalStore(controller.subscribe, controller.getDocumentSnapshot, controller.getDocumentSnapshot);
    const refresh = useMemo(() => controller.bindRefresh(), [controller, snapshot.rootGeneration]);
    useLayoutEffect(() => {
        controller.activate();
        return controller.dispose;
    }, [controller]);
    useLayoutEffect(() => {
        if (!enabled) controller.cancel();
    }, [controller, enabled]);
    useEffect(() => {
        if (enabled) void refresh();
    }, [enabled, refresh]);
    const directoryState: MaterialDirectoryStore = controller;
    return { ...snapshot, directoryState, refresh, setRootPath: controller.setRootPath,
        setSelectedFolderPath: controller.setSelectedFolderPath, isCurrentScanResult: controller.isCurrentScanResult };
}

/** Subscribe inside mounted panels, not in App's canvas/document composition. */
export function useMaterialDirectoryPanelState(store: MaterialDirectoryStore) {
    return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

/** Full-state adapter retained for standalone consumers and existing directory regressions. */
export function useMaterialDirectory(initialRoot: () => string | null, enabled: boolean, ports: MaterialDirectoryPorts) {
    const runtime = useMaterialDirectoryRuntime(initialRoot, enabled, ports);
    const state = useMaterialDirectoryPanelState(runtime.directoryState);
    return { ...runtime, ...state };
}
