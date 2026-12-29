import { describe, expect, it } from 'vitest';
import { reorderPanelLayers, setPanelLayerOpacity } from './layerPanelCommands';
import type { Layer } from './types';
const layers: Layer[] = ['a', 'b', 'c'].map(id => ({ id, name: id, content: id, opacity: 100, bounds: { x: 1, y: 2, width: 20, height: 30 } }));
describe('layer panel commands', () => {
  it('moves top to bottom in display order without mutating input', () => {
    const next = reorderPanelLayers(layers, 'c', 'a');
    expect(next.map(l => l.id)).toEqual(['c', 'a', 'b']);
    expect(layers.map(l => l.id)).toEqual(['a', 'b', 'c']);
    expect(next[0]).toBe(layers[2]);
  });
  it('moves bottom to top', () => expect(reorderPanelLayers(layers, 'a', 'c').map(l => l.id)).toEqual(['b', 'c', 'a']));
  it.each([['a', 'a'], ['', 'a'], ['missing', 'a'], ['a', 'missing']])('ignores invalid drop %s -> %s', (a, b) => {
    expect(reorderPanelLayers(layers, a, b)).toBe(layers);
  });
  it('changes only the target opacity and preserves record metadata', () => {
    const next = setPanelLayerOpacity(layers, 'b', 25);
    expect(next[0]).toBe(layers[0]); expect(next[2]).toBe(layers[2]);
    expect(next[1]).toEqual({ ...layers[1], opacity: 25 }); expect(layers[1].opacity).toBe(100);
  });
  it('clamps finite opacity', () => {
    expect(setPanelLayerOpacity(layers, 'a', -10)[0].opacity).toBe(0);
    expect(setPanelLayerOpacity(layers, 'a', 150)).toBe(layers);
  });
  it('ignores absent, unchanged and nonfinite opacity updates', () => {
    expect(setPanelLayerOpacity(layers, 'missing', 40)).toBe(layers);
    expect(setPanelLayerOpacity(layers, 'a', 100)).toBe(layers);
    expect(setPanelLayerOpacity(layers, 'a', NaN)).toBe(layers);
    expect(setPanelLayerOpacity(layers, 'a', Infinity)).toBe(layers);
  });
});
