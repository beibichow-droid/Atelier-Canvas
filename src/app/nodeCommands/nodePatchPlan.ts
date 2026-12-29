import type { CanvasNode } from '../../types';
import { isGeneratingUiOnlyNodeDiff } from '../../utils/nodesStructuralVersion';

export type NodePatch = { nodeId: string; updates: Partial<CanvasNode> };
export function isImmediateNodePatch(updates: Partial<CanvasNode>): boolean {
    const geometry = updates.x != null || updates.y != null || updates.width != null || updates.height != null;
    return updates.prompt != null ||
        (updates.settings as Record<string, unknown> | undefined)?.isCollapsed != null ||
        (updates.settings != null && !geometry && !updates.prompt && !updates.content);
}

/** One index and at most one array copy per batch; unaffected nodes retain identity. */
export function applyNodePatches(
    previous: CanvasNode[], patches: readonly NodePatch[], runtimeOwned: ReadonlySet<string>,
): CanvasNode[] {
    let next = previous;
    const indices = new Map(previous.map((node, index) => [node.id, index]));
    for (const { nodeId, updates } of patches) {
        const index = indices.get(nodeId);
        if (index == null) continue;
        const current = next[index];
        const node = { ...current, ...updates };
        if (updates.settings != null) {
            node.settings = { ...current.settings, ...updates.settings };
            for (const [key, value] of Object.entries(updates.settings)) {
                if (value === undefined) delete (node.settings as Record<string, unknown>)[key];
            }
        }
        if (isGeneratingUiOnlyNodeDiff(current, node)) {
            const progressChanged = !Object.is(current.settings?.progress, node.settings?.progress);
            if (!progressChanged || runtimeOwned.has(nodeId)) continue;
        }
        if (next === previous) next = previous.slice();
        next[index] = node;
        if (current.type === 'custom-agent' && current.settings?.isCollapsed &&
            updates.settings?.isCollapsed === false && index < next.length - 1) {
            next.splice(index, 1);
            next.push(node);
            for (let i = index; i < next.length; i++) indices.set(next[i].id, i);
        }
    }
    return next;
}

/** Compatibility: this endpoint shallow-merges settings, including explicit undefined. */
export function applyNodeSettings(previous: CanvasNode[], id: string, settings: Partial<CanvasNode['settings']>) {
    const index = previous.findIndex(node => node.id === id);
    if (index < 0) return previous;
    const current = previous[index].settings;
    // Explicit undefined still creates an own property, as the existing shallow merge does.
    if (current && Object.keys(settings ?? {}).every(key =>
        Object.prototype.hasOwnProperty.call(current, key) &&
        Object.is(current[key], settings?.[key]))) return previous;
    const next = previous.slice();
    next[index] = { ...previous[index], settings: { ...previous[index].settings, ...settings } };
    return next;
}
