import { nodeUpdateScope } from './nodeUpdateScope';
import { applyNodePatches, applyNodeSettings, isImmediateNodePatch, type NodePatch } from './nodePatchPlan';
import type { NodeCommandPorts } from './nodeCommandPorts';
import type { CanvasNode } from '../../types';

export function createNodePatchQueue(get: () => NodeCommandPorts) {
    let active = false, lifetime = {}, pending: Array<NodePatch & { valid: (nodes?: CanvasNode[]) => boolean }> = [];
    let frame: number | null = null;
    const versions = new Map<string, object>();
    const validFor = (id: string) => {
        const lease = get().document.lease(), scope = lifetime;
        if (!versions.has(id)) versions.set(id, {});
        const version = versions.get(id);
        return () => active && scope === lifetime && lease.isCurrent() && versions.get(id) === version;
    };
    const clear = () => {
        if (frame != null) get().io.cancel(frame);
        frame = null; pending = []; versions.clear(); lifetime = {};
    };
    const flush = () => {
        if (frame != null) get().io.cancel(frame);
        frame = null;
        const batch = pending; pending = [];
        if (!batch.length) return;
        const owned = new Set(batch.filter(patch => get().io.runtimeOwned(patch.nodeId)).map(patch => patch.nodeId));
        get().setNodes(previous => applyNodePatches(previous, batch.filter(patch => patch.valid(previous)), owned));
    };
    const enqueue = (nodeId: string, updates: Partial<CanvasNode>, captured?: (nodes?: CanvasNode[]) => boolean) => {
        const valid = captured ?? validFor(nodeId);
        if (!valid()) return;
        const io = get().io;
        if (updates.isGenerating === true || updates.settings?.isGenerating === true) io.generating(nodeId, true);
        else if (updates.isGenerating === false || updates.settings?.isGenerating === false) io.generating(nodeId, false);
        const progress = Number(updates.settings?.progress);
        if (Number.isFinite(progress)) io.progress(nodeId, progress);
        pending.push({ nodeId, updates, valid });
        // Drain older queued writes first: a late rAF must not overwrite a newer user edit.
        if (isImmediateNodePatch(updates)) flush();
        else if (frame == null) frame = io.schedule(flush);
    };
    return {
        activate() { active = true; },
        dispose() { active = false; clear(); },
        clear,
        cancel(ids: ReadonlySet<string>) {
            ids.forEach(id => versions.delete(id));
            pending = pending.filter(patch => !ids.has(patch.nodeId));
        },
        updateNode: Object.assign((nodeId: string, updates: Partial<CanvasNode>) => enqueue(nodeId, updates), {
            [nodeUpdateScope](nodeId: string, accept: (node: CanvasNode) => boolean) {
                const origin = validFor(nodeId);
                const valid = (nodes = get().nodesRef.current) => {
                    if (!origin()) return false;
                    const node = nodes.find(item => item.id === nodeId);
                    return !!node && accept(node);
                };
                return { isCurrent: () => valid(), update: (patch: Partial<CanvasNode>) => enqueue(nodeId, patch, valid) };
            },
        }),
        updateNodeSettings(nodeId: string, settings: Partial<CanvasNode['settings']>) {
            const valid = validFor(nodeId);
            if (!valid()) return;
            flush();
            get().setNodes(previous => valid() ? applyNodeSettings(previous, nodeId, settings) : previous);
        },
    };
}

