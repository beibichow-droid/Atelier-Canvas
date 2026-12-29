import { flushSync } from 'react-dom';
import type { RecipeImportRuntime } from './recipeImportTypes';
import type { RecipeRuntimeBindings } from './recipeRuntimeBindings';

/** Host I/O and React commits stay here, not in recipe policies or import planners. */
export function createRecipeImportRuntime(b: RecipeRuntimeBindings, assertCurrent: () => void): RecipeImportRuntime {
    const commitNodes: RecipeImportRuntime['commitNodes'] = (value) => {
        assertCurrent();
        flushSync(() => b.setNodes((previous) => {
            assertCurrent();
            const next = typeof value === 'function' ? value(previous) : value;
            b.nodesRef.current = next;
            return next;
        }));
    };
    return {
        assertCurrent, commitNodes, generateId: b.generateId,
        getOrigin: () => {
            const rect = b.canvasRef.current?.getBoundingClientRect();
            const view = b.viewRef.current;
            const zoom = view.zoom > 0 ? view.zoom : 1;
            return rect ? { x: (rect.width / 2 - view.x) / zoom, y: (rect.height / 2 - view.y) / zoom }
                : { x: 240, y: 240 };
        },
        readFile: async (path) => (await import('@tauri-apps/plugin-fs')).readFile(path),
        download: async (url, timeout) => (await import('../../utils/tauriDownloader'))
            .downloadWithFallback(url, timeout, { cacheResult: false }),
        readTriggerText: async (folder, name) => (await import('../../utils/localSkillWorkspace')).readLocalSkillText(folder, name),
        importMedia: async (file, x, y) => {
            const { importCanvasMediaFile } = await import('../../hooks/useFileDropHandler');
            assertCurrent();
            return importCanvasMediaFile({ file, x, y, setNodes: commitNodes, generateId: b.generateId });
        },
    };
}
