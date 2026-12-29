import type { EditImageLayerRecord as Layer } from '../inputImageEditImagePrimitives';
export const cloneLayers = (layers: Layer[]) => layers.map(layer => ({ ...layer, bounds: { ...layer.bounds } }));
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Conditional layer delta: never replace the entire list and erase concurrent, unrelated additions. */
export function applyLayerChange(current: Layer[], before: Layer[], after: Layer[]): Layer[] {
    const expected = new Map(before.map(layer => [layer.id, layer]));
    const target = new Map(after.map(layer => [layer.id, layer]));
    let changed = false;
    const next: Layer[] = [];
    for (const layer of current) {
        const previous = expected.get(layer.id), replacement = target.get(layer.id);
        if (previous && equal(layer, previous) && !equal(previous, replacement)) {
            changed = true;
            if (replacement) next.push(...cloneLayers([replacement]));
        } else next.push(layer);
    }
    for (let i = 0; i < after.length; i++) {
        const layer = after[i];
        if (expected.has(layer.id) || next.some(item => item.id === layer.id)) continue;
        const following = after.slice(i + 1).find(item => next.some(n => n.id === item.id));
        const index = following ? next.findIndex(item => item.id === following.id) : next.length;
        next.splice(index, 0, ...cloneLayers([layer])); changed = true;
    }
    // Reorder only if another writer has not already changed the common layers' relative order.
    const common = new Set(before.filter(layer => target.has(layer.id)).map(layer => layer.id));
    const previousOrder = before.filter(layer => common.has(layer.id)).map(layer => layer.id);
    const currentOrder = current.filter(layer => common.has(layer.id)).map(layer => layer.id);
    if (equal(previousOrder, currentOrder)) {
        const available = new Map(next.map(layer => [layer.id, layer]));
        const ordered = after.filter(layer => available.has(layer.id)).map(layer => available.get(layer.id)!);
        let cursor = 0;
        for (let i = 0; i < next.length; i++) if (target.has(next[i].id)) {
            const layer = ordered[cursor++]; if (next[i] !== layer) { next[i] = layer; changed = true; }
        }
    }
    return changed ? next : current;
}
