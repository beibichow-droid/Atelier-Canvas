import type { CanvasNode } from '../../types';
import { remapMaterialLibraryPath, type MaterialPathRemappedDetail } from '../../utils/materialLibraryPathSync';

export function hasMaterialLibraryReferences(nodes: readonly CanvasNode[]): boolean {
    return nodes.some(node => {
        const path = node.settings?._materialLibraryPath;
        return typeof path === 'string' && path.length > 0;
    });
}

/** Preserve structural sharing: unrelated file operations must not publish a new document. */
export function remapMaterialLibraryNodes(nodes: CanvasNode[], detail: MaterialPathRemappedDetail): CanvasNode[] {
    let changed = false;
    const next = nodes.map(node => {
        const path = node.settings?._materialLibraryPath;
        if (typeof path !== 'string') return node;
        const mapped = remapMaterialLibraryPath(path, detail.oldPath, detail.newPath, { directory: detail.isDirectory });
        if (mapped === path) return node;
        changed = true;
        return { ...node, settings: { ...node.settings, _materialLibraryPath: mapped } };
    });
    return changed ? next : nodes;
}
