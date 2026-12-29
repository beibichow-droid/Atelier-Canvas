import { describe, expect, it } from 'vitest';
import { DEFAULT_LIGHTING_SETTINGS } from './utils';
import { applyLayoutPreset } from './smartLighting';
import { buildHeuristicGeometry } from './relightLiveGeometry';
import { azElToLightDir, relightPreviewMatchesOriginal, resolveRelightLightUniforms } from './relightLiveParams';

function radialPixels(size: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(size * size * 4);
  const center = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const distance = Math.hypot(x - center, y - center) / center;
      const value = Math.round(Math.max(0, 1 - distance) * 255);
      const offset = (y * size + x) * 4;
      pixels[offset] = value;
      pixels[offset + 1] = value;
      pixels[offset + 2] = value;
      pixels[offset + 3] = 255;
    }
  }
  return pixels;
}

describe('relight live preview', () => {
  it('builds a convex surface that is nearer at the center', () => {
    const size = 32;
    const geometry = buildHeuristicGeometry(radialPixels(size), size, size);
    const center = (16 * size + 16) * 4 + 2;
    const corner = 2;
    expect(geometry.packed[center]).toBeGreaterThan(geometry.packed[corner]);
    const leftNormal = geometry.packed[(16 * size + 4) * 4] / 255 * 2 - 1;
    expect(leftNormal).toBeLessThan(0);
    expect(geometry.delight).toBe(0.3);
    expect(geometry.shadeMean).toBeGreaterThan(0);
  });

  it('maps the default front light to the reference key strength', () => {
    const uniforms = resolveRelightLightUniforms(DEFAULT_LIGHTING_SETTINGS);
    expect(uniforms.lightDir[2]).toBeCloseTo(1, 4);
    expect(uniforms.key).toBeCloseTo(0.9, 4);
    expect(uniforms.rim).toBeGreaterThan(0);
    expect(uniforms.wrap).toBe(0.25);
  });

  it('points a left key light toward screen left and hardens the shadow', () => {
    const uniforms = resolveRelightLightUniforms({
      ...DEFAULT_LIGHTING_SETTINGS,
      direction: 'left',
      hardness: 'hard',
      rimLight: false,
    });
    expect(uniforms.lightDir[0]).toBeCloseTo(-1, 4);
    expect(uniforms.shadowStrength).toBeGreaterThan(0.9);
    expect(uniforms.rim).toBe(0);
  });

  it('keeps the node on the original image until the light leaves the default', () => {
    expect(relightPreviewMatchesOriginal(DEFAULT_LIGHTING_SETTINGS)).toBe(true);
    expect(relightPreviewMatchesOriginal({
      ...DEFAULT_LIGHTING_SETTINGS,
      colorTemperature: undefined,
      isActive: true,
    })).toBe(true);
    expect(relightPreviewMatchesOriginal({
      ...DEFAULT_LIGHTING_SETTINGS,
      direction: 'left',
    })).toBe(false);
    expect(relightPreviewMatchesOriginal({
      ...DEFAULT_LIGHTING_SETTINGS,
      brightness: 100,
    })).toBe(false);
    expect(relightPreviewMatchesOriginal(applyLayoutPreset(DEFAULT_LIGHTING_SETTINGS, 'three_point'))).toBe(false);
  });

  it('keeps three-point presets as key, fill and rim', () => {
    const uniforms = resolveRelightLightUniforms(applyLayoutPreset(DEFAULT_LIGHTING_SETTINGS, 'three_point'));
    expect(uniforms.key).toBeGreaterThan(1);
    expect(uniforms.fill).toBeGreaterThan(0);
    expect(uniforms.rim).toBeGreaterThan(0);
    expect(uniforms.lightDir[0]).toBeLessThan(0);
    expect(azElToLightDir(90, 0)[0]).toBeCloseTo(1, 4);
  });
});
