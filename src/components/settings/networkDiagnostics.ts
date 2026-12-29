import { invoke } from '@tauri-apps/api/core';
import { apiConfigManager } from '../../config/api.manager';
import { normalizeEndpointKey, sharedEndpointId } from '../../config/endpointConnections';
import { parseModelList, type DiscoveredModel } from '../../features/apiAccess/modelDiscovery';
import { normalizeProviderBaseUrl } from '../../features/apiAccess/providerConfig';
import { tUi } from '../../i18n/uiLanguage';
import { resolveOpenAiCompatModelsUrl } from '../../utils/deepseekOfficial';
import { isLoopbackApiUrl } from '../../utils/localApiAuth';
import { parseSoonAccountBalance, soonAccountApiOrigin } from '../../utils/platformApi';
import { isSoonFalChannelGroup, loadPlatformGroupTokens, loadPricingCache, pricingCacheForActiveSite } from '../../utils/platformGroupTokens';
import { ensureBuiltinHttpProxy } from '../../utils/tauriProxy';
import { Z_IMAGE_TURBO_FAL_API_PATH } from '../../utils/zImageTurboFal';

export type CheckResult = { state: 'ok' | 'failed' | 'skipped'; detail: string; ms?: number; target?: string };
export type NetworkCheck = { section: string; label: string; target: string; run: () => Promise<CheckResult> };
type Raw = { status: number; body: string; httpVersion: string; finalURL?: string };
export type CatalogProbe = (url: string, headers: Record<string, string>) => Promise<{ raw: Raw; models: DiscoveredModel[] | undefined }>;

const mediaSample = 'https://v3b.fal.media/files/b/0a8c37ef/niSZAZpVwwixexdtx1AAf.png';
export const ok = (detail: string): CheckResult => ({ state: 'ok', detail });
export const failed = (detail: string): CheckResult => ({ state: 'failed', detail });
export const skipped = (detail: string): CheckResult => ({ state: 'skipped', detail });

/** Preserve custom API path prefixes. Platform credentials only belong on standard HTTPS ports. */
export function diagnosticOrigin(baseUrl: string): string | undefined {
    try {
        const url = new URL(baseUrl);
        if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !isLoopbackApiUrl(baseUrl))) return;
        const site = sharedEndpointId(url.origin);
        if (site && url.port) return;
        return site === 'soonstudio' ? soonAccountApiOrigin(url.origin) : normalizeProviderBaseUrl(baseUrl);
    } catch { return; }
}

export const bearer = (key: string): Record<string, string> => key ? { Authorization: `Bearer ${key}` } : {};
function get(url: string, headers: Record<string, string> = {}) {
    return invoke<Raw>('proxy_fetch_raw', { args: { url, method: 'GET', headers, timeoutSecs: 8 } });
}
function checkHttp(raw: Raw, valid: boolean, detail: string): CheckResult {
    if (raw.status === 401 || raw.status === 403) return failed(tUi('HTTP {0} · 请检查密钥及分组权限', raw.status));
    if (raw.status < 200 || raw.status >= 300) return failed(`HTTP ${raw.status}`);
    return valid ? ok(detail) : failed(tUi('响应格式异常'));
}
function json(raw: Raw) {
    try { return JSON.parse(raw.body); } catch { return null; }
}
export function catalogResult(raw: Raw, models?: DiscoveredModel[]) {
    if (models?.length === 0) return skipped(tUi('目录可读，暂无可见模型'));
    return checkHttp(raw, !!models, tUi('可见模型 {0} 个', models?.length ?? 0));
}

export function createNetworkChecks(origin: string, agentModel = '', agentGroup = ''): NetworkCheck[] {
    if (diagnosticOrigin(apiConfigManager.getGlobalBaseUrl()) !== origin) return [];
    const gateway = new URL(origin);
    const site = sharedEndpointId(origin);
    const tokens = site ? loadPlatformGroupTokens() : [];
    const pricing = site ? pricingCacheForActiveSite(loadPricingCache(), origin) : null;
    const key = normalizeEndpointKey(apiConfigManager.getGlobalApiKey());
    const modelsUrl = resolveOpenAiCompatModelsUrl(origin);
    const requests = new Map<string, ReturnType<CatalogProbe>>();
    const catalog: CatalogProbe = (url, headers) => {
        const id = JSON.stringify([url, Object.entries(headers).sort()]);
        let response = requests.get(id);
        if (!response) {
            response = get(url, headers).then(raw => {
                let models: DiscoveredModel[] | undefined;
                if (raw.status >= 200 && raw.status < 300 && raw.finalURL && new URL(raw.finalURL).origin === new URL(url).origin) {
                    try { models = parseModelList(json(raw)); } catch { /* non-catalog response */ }
                }
                return { raw, models };
            });
            requests.set(id, response);
        }
        return response;
    };
    const primary = () => catalog(modelsUrl, bearer(key));
    const checks: NetworkCheck[] = [];
    const add = (section: string, label: string, target: string, run: NetworkCheck['run']) => checks.push({ section, label, target, run });
    add('接入点', '桌面转发服务', '127.0.0.1:41600/health', async () => {
        await ensureBuiltinHttpProxy();
        return ok(tUi('本机服务就绪'));
    });
    add('接入点', 'DNS 解析', gateway.hostname, async () => {
        const count = await invoke<number>('diagnose_gateway_dns', { host: gateway.hostname.replace(/^\[|\]$/g, '') });
        return count > 0 ? ok(tUi('解析到 {0} 个地址', count)) : failed(tUi('未找到地址'));
    });
    add('接入点', 'TLS 与 HTTP 协议', modelsUrl, async () => {
        const { raw } = await primary();
        if (!raw.finalURL || new URL(raw.finalURL).origin !== gateway.origin || !raw.httpVersion) return failed(tUi('无法确认网关协议'));
        return ok(tUi(gateway.protocol === 'https:' ? 'HTTPS 已连接 · 响应协议 {0}' : 'HTTP 已连接 · 响应协议 {0}', raw.httpVersion));
    });
    add('接入点', '默认 Key · 模型 API', modelsUrl, async () => {
        const { raw, models } = await primary();
        if (!key && [401, 403].includes(raw.status)) return skipped(tUi('网关要求密钥'));
        if (!key && models?.length) return ok(tUi('公开目录 · 可见模型 {0} 个', models.length));
        return catalogResult(raw, models);
    });
    add('接入点', '默认 Key · 模型声明的渠道', modelsUrl, async () => {
        const { raw, models } = await primary();
        if (!key) return skipped(tUi('未配置默认密钥'));
        if (!models) return catalogResult(raw);
        const groups = [...new Set(models.flatMap(model => model.channelGroups || []))];
        return groups.length ? ok(groups.join(' · ')) : skipped(tUi('模型目录未公布渠道'));
    });

    for (const label of ['Chat', 'Agent', 'Harness'] as const) {
        add('画布功能', label, label, async () => {
            const { probeFeature } = await import('./networkFeatureProbe');
            return probeFeature(label, agentModel, agentGroup, origin, catalog);
        });
    }

    const keys = new Map(tokens.map(item => [item.group, normalizeEndpointKey(item.key)]));
    const groups = new Set([...keys.keys(), ...(pricing?.usableGroups?.length ? pricing.usableGroups : pricing?.allGroups || [])]);
    for (const group of groups) {
        add('平台渠道', group, modelsUrl, async () => {
            const token = keys.get(group);
            if (!token) return skipped(tUi('未配置此渠道的密钥'));
            const { raw, models } = await catalog(modelsUrl, bearer(token));
            return catalogResult(raw, models);
        });
    }

    if (site === 'soonstudio') {
        const fal = tokens.find(item => item.group.toLowerCase() === 'fal')
            ?? tokens.find(item => item.group !== 'media' && isSoonFalChannelGroup(item.group));
        const balanceUrl = `${origin}/v1/account/balance`;
        add('Fal 服务', 'Fal 密钥认证', balanceUrl, async () => {
            if (!fal) return skipped(tUi('尚未配置 Soon Fal 密钥'));
            const raw = await get(balanceUrl, bearer(normalizeEndpointKey(fal.key)));
            const payload = json(raw);
            return checkHttp(raw, payload?.balance != null && payload.balance !== '' && parseSoonAccountBalance(payload) !== null, tUi('平台已接受分组密钥'));
        });
        const group = fal?.group || 'fal';
        const healthUrl = `https://soonstudio.ai/api/web/models/health?${new URLSearchParams({ modelId: Z_IMAGE_TURBO_FAL_API_PATH, groups: group })}`;
        add('Fal 服务', 'Fal 渠道状态接口', 'soonstudio.ai/api/web/models/health', async () => {
            const raw = await get(healthUrl);
            const row = json(raw)?.groups?.[group];
            return checkHttp(raw, !!row && typeof row === 'object', row?.live === true && row.samples > 0 && Number.isFinite(row.health)
                ? tUi('近 24 小时成功率 {0}%', row.health) : tUi('接口可达 · 暂无实测样本'));
        });
    }
    if (site) add('Fal 服务', 'Fal 素材下载', mediaSample, async () => {
        const prefix = await invoke<{ bytes: number[] }>('probe_remote_media_prefix', { url: mediaSample });
        return [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => prefix.bytes[index] === value)
            ? ok(tUi('已读取样图文件头')) : failed(tUi('响应格式异常'));
    });
    return checks;
}

export async function runNetworkCheck(check: NetworkCheck): Promise<CheckResult> {
    const start = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const result = await Promise.race([check.run(), new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('timeout')), 20000);
        })]);
        return { ...result, ms: Math.round(performance.now() - start) };
    } catch (err) {
        // Only fixed reason strings enter the UI and the copyable log.
        const message = String(err);
        const detail = /timeout|timed out|超时/i.test(message) ? '连接超时'
            : /dns|resolve|lookup/i.test(message) ? '域名解析失败'
            : /tls|certificate|handshake|证书/i.test(message) ? 'TLS 握手失败'
            : /proxy|tunnel|代理/i.test(message) ? '代理连接失败' : '连接失败';
        return { ...failed(tUi(detail)), ms: Math.round(performance.now() - start) };
    } finally { clearTimeout(timer); }
}
