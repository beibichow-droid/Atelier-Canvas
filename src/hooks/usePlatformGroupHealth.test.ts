import { expect, it } from 'vitest';
import { healthFromGroupMetrics, healthModelId, measuredGroupHealth } from './usePlatformGroupHealth';

it('only displays a percentage for measured samples, including a measured zero', () => {
  const entry = { health: 81.6, samples: 98, live: true };
  expect(measuredGroupHealth(entry)).toEqual(entry);
  expect(measuredGroupHealth({ ...entry, health: 0 })?.health).toBe(0);
  expect(measuredGroupHealth({ ...entry, samples: 0 })).toBeUndefined();
  expect(measuredGroupHealth({ ...entry, live: false })).toBeUndefined();
  expect(measuredGroupHealth({ ...entry, health: NaN })).toBeUndefined();
  expect(measuredGroupHealth()).toBeUndefined();
});

it('uses the model ID of the Soon page for each route', () => {
  expect(healthModelId('soonstudio', 'gpt-image-2', 'gpt-image-2', '4K')).toBe('gpt-image-2');
  expect(healthModelId('soonstudio', 'gpt-image-2-all', 'gpt-image-2-all', '4K')).toBe('gpt-image-2-4k');
  expect(healthModelId('soonstudio', 'mj-v6', 'MJ V6')).toBe('Midjourney');
  expect(healthModelId('soonstudio', 'mj-v6', 'Midjourney-v9', '2K')).toBe('Midjourney-v9');
  expect(healthModelId('soonstudio', 'openrouter:openai/gpt-image-2', 'openai/gpt-image-2')).toBe('openrouter/openai/gpt-image-2');
  expect(healthModelId('soonstudio', 'runware:openai-gpt-5-5', 'openai:gpt@5.5')).toBe('runware/openai-gpt-5-5');
});

it('looks up Nano Banana 2.1 under the Comfly generation model at every resolution', () => {
  const id = 'gemini-nano-banana-2.1';
  for (const resolution of ['1K', '2K', '4K']) expect(healthModelId('comfly', id, id, resolution)).toBe(id);
});

it('looks up Nano Banana 3 under the Comfly generation model without k suffix at every resolution', () => {
  const id = 'gemini-nano-banana-3';
  for (const resolution of ['Auto', '1K', '2K', '4K', '8K']) expect(healthModelId('comfly', id, id, resolution)).toBe(id);
});

it.each(['comfly', 't8star'] as const)('reads %s metrics, keeps measured zeroes and prefers first-token latency', site => {
  const groups = healthFromGroupMetrics(site, [
    { group: 'gemini-t3', success_rate: 0, avg_tps: 0, avg_latency_ms: 16622 },
    { group: 'gemini优质', success_rate: 83.15, avg_ttft_ms: 1300, avg_latency_ms: 2500 },
    { group: 'old', success_rate: 100, stale: true }, { group: 'missing' }, { group: 'invalid', success_rate: -1 },
  ]);
  expect(Object.keys(groups)).toEqual(['gemini-t3', 'gemini优质']);
  expect(groups['gemini-t3']).toEqual({ source: site, health: 0, tps: 0, latencyMs: 16622 });
  expect(groups['gemini优质']).toMatchObject({ source: site, health: 83.15, latencyMs: 1300 });
});
