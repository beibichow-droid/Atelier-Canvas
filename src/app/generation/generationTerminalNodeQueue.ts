import type { CanvasNode } from '../../types';
import { mergeGenerationTerminalNode } from './generationNodePatch';
import type { GenerationNodeWriteRuntime, GenerationWriteGuard } from './generationNodeWriteTypes';
import { generationNodeIndex } from './generationNodeWriteTypes';

export type GenerationTerminalReceipt = (applied: boolean, patch: Partial<CanvasNode>, node?: CanvasNode) => void;

export function createGenerationTerminalNodeQueue(runtime: GenerationNodeWriteRuntime) {
    // A target version also invalidates setters already released to React, not just queued patches.
    const key = {}, versions = new Map<string, object>();
    const pending = new Map<string, { patch: Partial<CanvasNode>; valid: GenerationWriteGuard; receive?: GenerationTerminalReceipt }>();
    let active = true;
    const capture = (id: string, guard: GenerationWriteGuard) => {
        let version = versions.get(id);
        if (!version) { version = {}; versions.set(id, version); }
        const token = version;
        return (nodes?: CanvasNode[]) => active && versions.get(id) === token && guard(nodes);
    };
    const schedule = () => runtime.schedule(key, flush);
    const flush = () => {
        if (!active) return;
        // Keep the existing media-decoding budget: one target per interacting frame, two otherwise.
        const batch = [...pending].slice(0, runtime.interacting() ? 1 : 2);
        for (const [id] of batch) pending.delete(id);
        const reduce = (previous: CanvasNode[]) => {
            const applied = new Map<string, CanvasNode>();
            let next: CanvasNode[] | null = null;
            for (const [id, entry] of batch) {
                if (!entry.valid(next ?? previous)) continue;
                const source = next ?? previous, index = generationNodeIndex(runtime, source, id);
                if (index < 0) continue;
                const merged = mergeGenerationTerminalNode(source[index], entry.patch);
                applied.set(id, merged);
                if (merged === source[index]) continue;
                next ??= previous.slice(); next[index] = merged;
            }
            return { nodes: next ?? previous, result: applied };
        };
        const receive = (applied: Map<string, CanvasNode | undefined>) => {
            for (const [id, entry] of batch) entry.receive?.(applied.has(id), entry.patch, applied.get(id));
        };
        const writable = batch.filter(([, entry]) => entry.valid());
        if (!writable.length) receive(new Map());
        else if (!batch.some(([, entry]) => entry.receive) || !runtime.commitNodes?.(reduce, receive)) {
            runtime.setNodes(previous => reduce(previous).nodes);
            receive(new Map(writable.map(([id]) => [id, undefined])));
        }
        for (const [id] of writable) runtime.visual(id, false);
        if (pending.size) schedule();
    };
    return {
        capture,
        invalidate(id: string, preserveReceipt = false) {
            if (!preserveReceipt) pending.delete(id);
            versions.delete(id);
        },
        enqueue(id: string, patch: Partial<CanvasNode>, guard: GenerationWriteGuard, receive?: GenerationTerminalReceipt) {
            const previous = pending.get(id);
            const kept = previous?.valid() ? previous.patch : undefined;
            pending.set(id, { valid: capture(id, guard), receive, patch: { ...kept, ...patch, isGenerating: false,
                ...((kept?.settings || patch.settings) ? { settings: { ...kept?.settings, ...patch.settings } } : {}) } });
            schedule();
        },
        activate() { active = true; },
        dispose() { active = false; pending.clear(); versions.clear(); },
    };
}
