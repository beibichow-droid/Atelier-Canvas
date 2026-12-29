import type { EditImageLayerRecord as Layer } from '../inputImageEditImagePrimitives';
import { applyLayerChange } from './layerChange';
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** All-or-nothing for the touched records/order; unrelated layer additions are allowed. */
export function checkedLayerChange(current: Layer[], before: Layer[], after: Layer[]) {
  const actual = new Map(current.map(l => [l.id, l]));
  const expected = new Map(before.map(l => [l.id, l]));
  const target = new Map(after.map(l => [l.id, l]));
  for (const id of new Set([...expected.keys(), ...target.keys()])) {
    if (!equal(expected.get(id), target.get(id)) && !equal(actual.get(id), expected.get(id))) return { layers: current, conflict: true };
  }
  const common = new Set(before.filter(l => target.has(l.id)).map(l => l.id));
  const order = (layers: Layer[]) => layers.filter(l => common.has(l.id)).map(l => l.id);
  if (!equal(order(before), order(after)) && !equal(order(before), order(current))) return { layers: current, conflict: true };
  return { layers: applyLayerChange(current, before, after), conflict: false };
}
