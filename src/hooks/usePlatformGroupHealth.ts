import { useEffect, useState } from 'react';
import { platformApiFetch } from '../utils/platformApi';
import { isOpenRouterModel } from '../config/openRouterModels';
import { isRunwareModel } from '../utils/runwareSoon';
import { isGptImage2AllModel, resolveGptImage2AllApiModel, resolveLegacyGptImage2CanvasModelId } from '../utils/gptImage2OfficialSize';
import { isFalCanvasModelId, resolveFalCanvasPricingBaseName } from '../utils/platformFalPricing';
import { isNanoBanana2ComflyModel, resolveNanoBanana2ComflyApiModel } from './useGeneration/nanoBanana2ComflyRequestAdapter';

const healthOrigins = {
  comfly: 'https://ai.comfly.org',
  t8star: 'https://ai.t8star.org',
  soonstudio: 'https://soonstudio.ai',
} as const;
export type HealthSite = keyof typeof healthOrigins;
type MetricsSite = Exclude<HealthSite, 'soonstudio'>;

export function healthModelId(site: HealthSite, configId: string, modelName: string, resolution = ''): string {
  if (site === 'soonstudio' && configId === 'mj-v6' && modelName === 'MJ V6') return 'Midjourney';
  if (site !== 'soonstudio' && isNanoBanana2ComflyModel(configId)) {
    return resolveNanoBanana2ComflyApiModel({ currentModel: configId, configId, modelName, resolution });
  }
  if (isOpenRouterModel(configId)) return `openrouter/${modelName.replace(/^openrouter[:/]/, '')}`;
  if (isRunwareModel(configId)) return configId.replace(/^runware:/, 'runware/');
  if (isGptImage2AllModel(modelName)) return resolveGptImage2AllApiModel(resolution).toLowerCase();
  if (isFalCanvasModelId(configId)) return resolveFalCanvasPricingBaseName(configId, modelName) || modelName;
  return resolveLegacyGptImage2CanvasModelId(modelName);
}

type SoonHealth = { health: number; samples: number; live: boolean };
export type GroupHealth = { source: 'soonstudio'; health: number; samples: number }
  | { source: MetricsSite; health: number; tps?: number; latencyMs?: number };
type HealthByGroup = Record<string, GroupHealth>;

export function measuredGroupHealth(entry?: SoonHealth) {
  if (entry?.live !== true || !Number.isInteger(entry.samples) || entry.samples < 1
    || !Number.isFinite(entry.health) || entry.health < 0 || entry.health > 100) return undefined;
  return entry;
}

type GroupMetric = { group: string; success_rate?: number; avg_tps?: number; avg_ttft_ms?: number; avg_latency_ms?: number; stale?: boolean };

export function healthFromGroupMetrics(site: MetricsSite, rows: GroupMetric[]): HealthByGroup {
  const groups: HealthByGroup = Object.create(null);
  for (const row of rows) {
    const score = row?.success_rate;
    if (!row?.group || row.stale || typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 100) continue;
    const { avg_tps: tps, avg_ttft_ms: ttft } = row;
    const latency = typeof ttft === 'number' && Number.isFinite(ttft) && ttft > 0 ? ttft : row.avg_latency_ms;
    groups[row.group] = {
      source: site, health: score,
      tps: typeof tps === 'number' && Number.isFinite(tps) && tps >= 0 ? tps : undefined,
      latencyMs: typeof latency === 'number' && Number.isFinite(latency) && latency > 0 ? latency : undefined,
    };
  }
  return groups;
}

async function fetchGroupHealth(site: HealthSite, path: string, signal: AbortSignal): Promise<HealthByGroup | null> {
  const auth = { baseUrl: healthOrigins[site], systemToken: '', userId: '' };
  const request = { auth, path, signal, timeoutSecs: 10 };
  if (site !== 'soonstudio') {
    const { data } = await platformApiFetch<{ data?: { model_name?: string; groups?: GroupMetric[] | null } }>(request);
    if (data?.model_name && data.groups == null) return {};
    return Array.isArray(data?.groups) ? healthFromGroupMetrics(site, data.groups) : null;
  }
  const { groups } = await platformApiFetch<{ groups?: Record<string, SoonHealth> }>(request);
  if (!groups || typeof groups !== 'object' || Array.isArray(groups)) return null;
  const measured: HealthByGroup = Object.create(null);
  for (const [name, entry] of Object.entries(groups)) {
    if (measuredGroupHealth(entry)) measured[name] = { source: 'soonstudio', health: entry.health, samples: entry.samples };
  }
  return measured;
}

export function usePlatformGroupHealth(site: HealthSite | undefined, model: string, groups: string[]) {
  const path = !site || !model || !groups.length ? '' : site !== 'soonstudio'
    ? `/api/perf_metrics/models/${encodeURIComponent(model)}?hours=24`
    : `/api/web/models/health?${new URLSearchParams({ modelId: model, groups: [...new Set(groups)].join(',') })}`;
  const [result, setResult] = useState<{ site: HealthSite; path: string; groups: HealthByGroup | null }>();
  useEffect(() => {
    if (!site || !path) {
      setResult(undefined);
      return;
    }
    const controller = new AbortController();
    const timeout = AbortSignal.timeout(10_000);
    void fetchGroupHealth(site, path, AbortSignal.any([controller.signal, timeout])).then(groups => {
      if (!controller.signal.aborted) setResult({ site, path, groups });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ site, path, groups: null });
    });
    return () => controller.abort();
  }, [site, path]);
  return result && result.site === site && result.path === path ? result.groups : undefined;
}
