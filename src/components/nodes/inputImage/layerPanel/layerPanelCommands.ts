import type { Layer } from './types';

/** Storage order is bottom to top; panel order is the reverse. */
export function reorderPanelLayers(layers: Layer[], dragId: string, targetId: string): Layer[] {
  if (!dragId || !targetId || dragId === targetId) return layers;
  const display = [...layers].reverse();
  const from = display.findIndex(layer => layer.id === dragId);
  const to = display.findIndex(layer => layer.id === targetId);
  if (from < 0 || to < 0) return layers;
  const [item] = display.splice(from, 1);
  display.splice(to, 0, item);
  return display.reverse();
}

export function setPanelLayerOpacity(layers: Layer[], id: string, opacity: number): Layer[] {
  if (!Number.isFinite(opacity)) return layers;
  const value = Math.min(100, Math.max(0, opacity));
  const index = layers.findIndex(layer => layer.id === id);
  if (index < 0 || layers[index].opacity === value) return layers;
  const next = layers.slice(); next[index] = { ...layers[index], opacity: value }; return next;
}
