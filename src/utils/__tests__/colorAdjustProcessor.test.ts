import { describe, expect, it } from 'vitest';
import {
  applyColorAdjustToImageData,
  colorAdjustToCssFilter,
  computeLuminanceHistogram,
  isColorAdjustDefault,
  whiteBalanceFromSample,
} from '../colorAdjustProcessor';
import { applyCalibrationInPlace, applyOptics } from '../colorAdjustAdvanced';
import { exportColorAdjustXmp, importColorAdjustXmp } from '../colorAdjustXmp';

function pixel(r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  return new Uint8ClampedArray([r, g, b, a]);
}

describe('colorAdjustProcessor', () => {
  it('identity master curve keeps color (not grayscale)', () => {
    const data = pixel(200, 100, 50);
    applyColorAdjustToImageData(data, 1, 1, { curves: { c: [[0, 0], [1, 1]] } });
    expect([...data.slice(0, 3)]).toEqual([200, 100, 50]);
  });

  it('default sliders leave the pixel unchanged', () => {
    const data = pixel(200, 100, 50);
    applyColorAdjustToImageData(data, 1, 1, {});
    expect([...data.slice(0, 3)]).toEqual([200, 100, 50]);
  });

  it('shadows lift dark pixels but not highlights', () => {
    const dark = pixel(20, 20, 20);
    const light = pixel(220, 220, 220);
    applyColorAdjustToImageData(dark, 1, 1, { shadows: 100 });
    applyColorAdjustToImageData(light, 1, 1, { shadows: 100 });
    expect(dark[0]).toBeGreaterThan(20);
    expect([...light.slice(0, 3)]).toEqual([220, 220, 220]);
  });

  it('skips fully transparent pixels and leaves alpha alone', () => {
    const data = pixel(200, 100, 50, 0);
    applyColorAdjustToImageData(data, 1, 1, { exposure: 80, saturation: 40 });
    expect([...data]).toEqual([200, 100, 50, 0]);
  });

  it('default params produce an empty CSS filter', () => {
    expect(colorAdjustToCssFilter({})).toBe('');
    expect(isColorAdjustDefault({})).toBe(true);
  });

  it('builds a real luminance histogram', () => {
    const data = new Uint8ClampedArray([
      0, 0, 0, 255,
      255, 255, 255, 255,
      255, 255, 255, 255,
    ]);
    const hist = computeLuminanceHistogram(data);
    expect(hist).toHaveLength(256);
    expect(hist[255]).toBe(1);
    expect(hist[0]).toBeGreaterThan(0);
    expect(hist[0]).toBeLessThan(1);
  });

  it('exposure +100 is linear ×2, not an additive lift to mid-gray', () => {
    const data = pixel(20, 20, 20);
    applyColorAdjustToImageData(data, 1, 1, { exposure: 100 });
    expect(data[0]).toBeGreaterThanOrEqual(39);
    expect(data[0]).toBeLessThanOrEqual(41);
  });

  it('vibrance boosts low-chroma pixels more than saturated ones', () => {
    const muted = pixel(128, 120, 112);
    const vivid = pixel(220, 20, 20);
    applyColorAdjustToImageData(muted, 1, 1, { vibrance: 100 });
    applyColorAdjustToImageData(vivid, 1, 1, { vibrance: 100 });
    const mutedChroma = Math.max(muted[0], muted[1], muted[2]) - Math.min(muted[0], muted[1], muted[2]);
    const vividChroma = Math.max(vivid[0], vivid[1], vivid[2]) - Math.min(vivid[0], vivid[1], vivid[2]);
    expect(mutedChroma / 16).toBeGreaterThan(vividChroma / 200);
  });

  it('applies RGB curves first, then the master curve', () => {
    const data = pixel(200, 100, 50);
    applyColorAdjustToImageData(data, 1, 1, {
      curves: {
        r: [[0, 0], [1, 0.5]],
        c: [[0, 0], [1, 0.5]],
      },
    });
    expect(data[0]).toBeGreaterThanOrEqual(49);
    expect(data[0]).toBeLessThanOrEqual(51);
    expect(data[1]).toBeGreaterThanOrEqual(49);
    expect(data[1]).toBeLessThanOrEqual(51);
    expect(data[2]).toBeGreaterThanOrEqual(24);
    expect(data[2]).toBeLessThanOrEqual(26);
  });

  it('hsl mixer boosts red more than blue', () => {
    const red = pixel(220, 30, 30);
    const blue = pixel(30, 30, 220);
    applyColorAdjustToImageData(red, 1, 1, { hslMixer: { red: 100 } });
    applyColorAdjustToImageData(blue, 1, 1, { hslMixer: { red: 100 } });
    const redChroma = Math.max(red[0], red[1], red[2]) - Math.min(red[0], red[1], red[2]);
    expect(redChroma).toBeGreaterThan(190);
    expect(blue[0]).toBeGreaterThanOrEqual(29);
    expect(blue[0]).toBeLessThanOrEqual(32);
  });

  it('keeps pixels when optics sliders are zero', () => {
    const data = pixel(180, 90, 40);
    applyOptics(data, 1, 1, { distortion: 0, caRed: 0, caBlue: 0 });
    expect([...data.slice(0, 3)]).toEqual([180, 90, 40]);
  });

  it('calibration shadow tint lifts green in dark pixels', () => {
    const data = pixel(20, 20, 20);
    applyCalibrationInPlace(data, { shadowTint: 80 });
    expect(data[1]).toBeGreaterThan(data[0]);
  });

  it('white balance sample of a warm pixel cools temperature', () => {
    const wb = whiteBalanceFromSample(220, 160, 80);
    expect(wb.temperature).toBeLessThan(0);
  });

  it('XMP export/import roundtrips nested PS groups', () => {
    const src = {
      exposure: 24,
      optics: { distortion: 18, caRed: -10 },
      lensBlur: { amount: 40, focal: 20 },
      calibration: { shadowTint: 12, redSat: 8 },
      lut: { presetId: 'custom', strength: 70, customName: 'film.cube' },
    };
    const again = importColorAdjustXmp(exportColorAdjustXmp(src));
    expect(again.exposure).toBe(24);
    expect(again.optics?.distortion).toBe(18);
    expect(again.optics?.caRed).toBe(-10);
    expect(again.lensBlur?.amount).toBe(40);
    expect(again.calibration?.shadowTint).toBe(12);
    expect(again.lut?.strength).toBe(70);
    expect(again.lut?.customName).toBe('film.cube');
  });

  it('color grade tints shadows without shifting highlights', () => {
    const dark = pixel(20, 20, 20);
    const light = pixel(230, 230, 230);
    const grade = { shadowsHue: 0, shadowsSat: 100, shadowsLum: 0 };
    applyColorAdjustToImageData(dark, 1, 1, { colorGrade: grade });
    applyColorAdjustToImageData(light, 1, 1, { colorGrade: grade });
    expect(dark[0]).toBeGreaterThan(dark[2]);
    expect(Math.abs(light[0] - 230)).toBeLessThanOrEqual(2);
  });
});
