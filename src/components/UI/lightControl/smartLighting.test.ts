import { describe, expect, it } from 'vitest';
import { DEFAULT_LIGHTING_SETTINGS } from './utils';
import { getLightingPrompt } from './relightPrompt';
import {
  addSceneLight,
  applyLayoutPreset,
  intensityToSlider,
  removeSceneLight,
} from './smartLighting';

describe('smartLighting', () => {
  it('applies three-point layout to key/fill/rim', () => {
    const next = applyLayoutPreset(DEFAULT_LIGHTING_SETTINGS, 'three_point');
    expect(next.layoutPreset).toBe('three_point');
    expect(next.sceneLights?.map((light) => light.role)).toEqual(['key', 'fill', 'rim']);
    expect(next.rimLight).toBe(true);
    expect(next.direction).toBe('custom');
  });

  it('applies campfire color and intensity', () => {
    const next = applyLayoutPreset(DEFAULT_LIGHTING_SETTINGS, 'campfire');
    expect(next.color.toUpperCase()).toBe('#FF6B35');
    expect(intensityToSlider(next.sceneLights?.[0]?.intensity ?? 0)).toBe(8);
    expect(next.sceneLights).toHaveLength(3);
  });

  it('keeps at least one light', () => {
    const one = applyLayoutPreset(DEFAULT_LIGHTING_SETTINGS, 'split');
    const removed = removeSceneLight(one, 0);
    expect(removed.sceneLights).toHaveLength(1);
    const added = addSceneLight(one);
    expect(added.sceneLights).toHaveLength(2);
  });

  it('writes layout into the generation prompt', () => {
    const next = applyLayoutPreset({ ...DEFAULT_LIGHTING_SETTINGS, isActive: true }, 'three_point');
    const prompt = getLightingPrompt(next);
    expect(prompt).toContain('三点布光');
    expect(prompt).toContain('fill light');
  });
});
