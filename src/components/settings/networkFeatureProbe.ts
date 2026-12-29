import { getStudioHomeChat, resolveStudioHomeApiKey } from '../../app/studioShell/studioHomeChat';
import { apiConfigManager } from '../../config/api.manager';
import { isAntigravityModel, ANTIGRAVITY_PREFIX } from '../../config/antigravityModels';
import { normalizeEndpointKey, sharedEndpointId } from '../../config/endpointConnections';
import { appendRequestHeaders } from '../../config/providerHeaders';
import { getRunwareModel } from '../../config/runwareModels';
import { loadPlatformGroupTokens } from '../../utils/platformGroupTokens';
import { isOpenRouterModel } from '../../config/openRouterModels';
import { providerModelsUrl, readStoredProvider } from '../../features/apiAccess/providerConfig';
import { tUi } from '../../i18n/uiLanguage';
import { CODEX_CHAT_PREFIX, isCodexChatModel, loadCodexChatCatalog } from '../../utils/codexChat';
import { resolveOpenAiCompatModelsUrl } from '../../utils/deepseekOfficial';
import { allowsLocalNoAuth } from '../../utils/localApiAuth';
import { isMimoOfficialUrl, mimoOfficialAuthHeaders } from '../../utils/mimoOfficial';
import { resolveOpenRouterRequestModelName } from '../../utils/openRouterSoon';
import { resolveEnhanceChatModelId } from '../../utils/promptEnhance';
import { resolveModelConfigApiKey } from '../../utils/savedApiKeys';
import { bearer, catalogResult, diagnosticOrigin, failed, ok, skipped, type CatalogProbe, type CheckResult } from './networkDiagnostics';

export async function probeFeature(feature: 'Chat' | 'Agent' | 'Harness', agentModel: string, agentGroup: string,
    activeBase: string, catalog: CatalogProbe): Promise<CheckResult> {
    const home = getStudioHomeChat();
    const selected = feature === 'Agent' ? agentModel : feature === 'Chat' ? home.modelId
        : (await import('../../app/studioShell/studioHomeLocalSkill')).getStudioHomeLocalSkill().modelId;
    if (isCodexChatModel(selected)) {
        const { models, connected } = await loadCodexChatCatalog(true);
        const name = selected.slice(CODEX_CHAT_PREFIX.length);
        return { ...(connected && models.some(row => row.model === name) ? ok(name) : failed(tUi('本机连接器未就绪或未列出该模型'))), target: 'Codex CLI' };
    }
    if (isAntigravityModel(selected)) {
        const { detectAntigravityModels } = await import('../../services/antigravityChat');
        const name = selected.slice(ANTIGRAVITY_PREFIX.length);
        return { ...((await detectAntigravityModels()).includes(name) ? ok(name) : failed(tUi('本机连接器未就绪或未列出该模型'))), target: 'Antigravity CLI' };
    }
    const id = feature === 'Agent' ? selected : resolveEnhanceChatModelId(selected);
    const model = apiConfigManager.getConfigById(id);
    if (!model || model.enabled === false) return skipped(tUi('请先选择已启用的对话模型'));
    const configured = apiConfigManager.getResolvedModelBaseUrl(id) || model.url || apiConfigManager.getGlobalBaseUrl();
    const base = diagnosticOrigin(configured);
    if (!base) return skipped(tUi('此线路未提供可检测的 API 地址'));
    const key = normalizeEndpointKey(resolveStudioHomeApiKey(model, feature === 'Harness', feature === 'Agent' ? agentGroup : home.platformGroup));
    const provider = model.apiProviderId && model.inheritProviderConnection !== false ? readStoredProvider(model.apiProviderId) : undefined;
    const host = new URL(base).host;
    const modelName = model.modelName || model.id;
    const group = key && sharedEndpointId(base) && sharedEndpointId(base) === sharedEndpointId(activeBase)
        ? loadPlatformGroupTokens().find(token => normalizeEndpointKey(token.key) === key)?.group : undefined;
    const describe = (result: CheckResult, target = host) => ({
        ...result, target, detail: [modelName, host, group, result.detail].filter(Boolean).join(' · '),
    });
    // A model with its own endpoint must not receive an inherited, unrelated gateway key.
    if (new URL(base).origin !== new URL(activeBase).origin && key && key === normalizeEndpointKey(apiConfigManager.getGlobalApiKey())
        && key !== normalizeEndpointKey(resolveModelConfigApiKey(provider || model, ''))
        && !(sharedEndpointId(base) && sharedEndpointId(base) === sharedEndpointId(activeBase))) {
        return describe(skipped(tUi('独立接口缺少专用密钥')));
    }
    if (!key && !allowsLocalNoAuth(provider || model, base)) return describe(skipped(tUi('此线路未配置密钥')));
    const native = model.nativeChat?.protocol;
    const google = native === 'gemini' || new URL(base).hostname === 'generativelanguage.googleapis.com';
    const anthropic = native === 'anthropic' || new URL(base).hostname === 'api.anthropic.com';
    let url = resolveOpenAiCompatModelsUrl(base);
    if (provider && diagnosticOrigin(provider.url) === base) url = providerModelsUrl(provider);
    else if (google) url = base.replace(/\/(?:v1|v1beta)$/, '') + '/v1beta/models';
    const headers: Record<string, string> = google ? { 'x-goog-api-key': key }
        : anthropic ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
        : native === 'azure' ? { 'api-key': key } : isMimoOfficialUrl(base) ? mimoOfficialAuthHeaders(key) : bearer(key);
    const { models, raw } = await catalog(url, appendRequestHeaders(headers, provider?.headers ?? model.requestHeaders));
    const target = url.split('?')[0];
    if ([404, 405].includes(raw.status)) return describe(skipped(tUi('此接口未提供模型目录')), target);
    if (!models) return describe(catalogResult(raw), target);
    const names = new Set([modelName, id]);
    if (isOpenRouterModel(id)) {
        const slug = resolveOpenRouterRequestModelName(modelName);
        names.add(slug);
        if (sharedEndpointId(base) === 'soonstudio') names.add('openrouter/' + slug);
    }
    const runware = getRunwareModel(id);
    if (runware && sharedEndpointId(base) === 'soonstudio') {
        names.add('runware/' + runware.doc);
        names.add('runware/' + runware.air);
        names.add('runware/' + runware.sourceId);
    }
    if (models.some(row => names.has(row.id))) return describe(ok(tUi('模型目录可见')), target);
    const wildcard = models.find(row => row.id.endsWith('/*') && [...names].some(name => name.startsWith(row.id.slice(0, -1))));
    return describe(skipped(wildcard ? tUi('可见 {0}，具体模型未单列', wildcard.id) : tUi('当前密钥的目录未列出该模型')), target);
}
