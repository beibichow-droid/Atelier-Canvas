import { getSavedApiKeyById, isDeletedApiKeyId, savedApiKeyIdFromPlatformGroup, resolveModelConfigApiKey } from './savedApiKeys';
import { getCustomModelConfig } from '../config/customModelTemplates';
import { readStoredProvider } from '../features/apiAccess/providerConfig';
import { resolvePlatformGroupApiKey, isPlatformGroupModelKey } from './platformGroupTokens';
import { isDeepSeekOfficialChatModel, isDeepSeekOfficialUrl } from './deepseekOfficial';
import { isMimoOfficialChatModel, isMimoOfficialUrl } from './mimoOfficial';
import { isOfficialBuiltinModel } from './genModelChannel';
import { allowsLocalNoAuth } from './localApiAuth';
import { isOpenRouterModel } from '../config/openRouterModels';
import { isOpenAiOfficialModel } from '../config/openAiOfficialModels';
import { isGoogleOfficialModel } from '../config/googleOfficialModels';
import { isMetasoModel } from '../config/api.constants';
import { getRunwareSendPlatform, isRunwareModel, resolveSoonRunwareApiKey } from './runwareSoon';
import { isReplicateModel } from './replicate';
import { isRunningHubModel } from './runningHubApi';
import { isSoonStudioOpenRouterSend, resolveOpenRouterSoonApiKey, resolveSoonStudioGroupApiKey } from './openRouterSoon';
import { isOtherEndpointKey, loadEndpointConnections, normalizeEndpointKey as stripApiKeyWrapper, sharedEndpointId } from '../config/endpointConnections';

export type ResolveNodeApiKeyOptions = {
    platformGroup?: string | null;
    modelName?: string | null;
    modelId?: string | null;
    baseUrl?: string | null;
    /** 模型接口配置中单独选用的常用 KEY */
    modelSavedApiKeyId?: string | null;
    /** Local Skill 等：允许用平台分组令牌覆盖模型 Key 锁定 */
    allowPlatformGroupOverride?: boolean;
};

function hostnameOf(url: string): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    try {
        return new URL(raw).hostname.toLowerCase();
    } catch {
        return '';
    }
}

function isIndependentCustomApiHost(host: string): boolean {
    return Boolean(host) && !host.includes('comfly') && !host.includes('t8star');
}

/**
 * 节点 API Key 解析：
 * 1. 自定义模型自己的服务商凭据
 *    内置官渠模型只用设置页模型 Key，忽略节点 Key 和平台分组。
 * 2. 底栏选了用户自定义 Key → 用该常用 Key（不走系统令牌）
 * 3. DeepSeek / MiMo 官方域名 → 强制模型 Key（忽略底栏平台分组与全局 sk-）
 * 4. 底栏选了平台分组（非「模型 Key」）→ 用该分组 qdm 令牌
 * 5. platformGroup=模型 Key → 跳过平台分组
 * 6. 节点 / 模型 savedApiKeyId → 常用 Key 库
 * 7. 模型配置 key → 全局 key
 */
export function resolveNodeApiKey(
    configKey: string | undefined | null,
    globalApiKey: string | undefined | null,
    nodeSavedApiKeyId?: string | null,
    options?: ResolveNodeApiKeyOptions,
): string {
    if (isRunningHubModel(options?.modelId) || isReplicateModel(options?.modelId)) {
        return stripApiKeyWrapper(resolveModelConfigApiKey({ id: options?.modelId || '', key: configKey || '', savedApiKeyId: options?.modelSavedApiKeyId || undefined }, ''));
    }
    if (isRunwareModel(options?.modelId)) {
        if (getRunwareSendPlatform() === 'soon') {
            const selected = savedApiKeyIdFromPlatformGroup(options?.platformGroup);
            if (selected) return isDeletedApiKeyId(selected) ? '' : stripApiKeyWrapper(getSavedApiKeyById(selected)?.key || '');
            return resolveSoonRunwareApiKey(options?.platformGroup);
        }
        return stripApiKeyWrapper(resolveModelConfigApiKey({ id: options?.modelId || '', key: configKey || '', savedApiKeyId: options?.modelSavedApiKeyId || undefined }, ''));
    }
    // 自定义接口有独立凭据，节点遗留的默认平台分组和常用 Key 不得覆盖服务商。
    const custom = getCustomModelConfig(options?.modelId || '');
    if (custom) {
        const liveProvider = custom.inheritProviderConnection !== false && custom.apiProviderId
            ? readStoredProvider(custom.apiProviderId)
            : undefined;
        if (isDeletedApiKeyId(liveProvider ? liveProvider.savedApiKeyId : custom.savedApiKeyId)) return '';
        const liveKey = liveProvider
            ? (getSavedApiKeyById(liveProvider.savedApiKeyId)?.key || liveProvider.key || '').trim()
            : '';
        if (custom.localComfy || allowsLocalNoAuth(liveProvider || custom, options?.baseUrl || liveProvider?.url || custom.url)) return '';
        const ownKey = liveKey || (getSavedApiKeyById(custom.savedApiKeyId)?.key || custom.key || '').trim();
        if (ownKey) return stripApiKeyWrapper(ownKey);
        const global = String(globalApiKey || '').trim();
        if (!global) return '';
        // 独立域名（如 soomstudio）不能拿全局 Comfly Key 去撞 401。
        const customHost = hostnameOf(custom.url || liveProvider?.url || options?.baseUrl || '');
        return customHost && isIndependentCustomApiHost(customHost) ? '' : stripApiKeyWrapper(global);
    }
    // OpenRouter 官库只用自己的模型 Key；Soon 第三方发送用底栏所选 Key / Soon 分组。
    if (isOpenRouterModel(options?.modelId)) {
        if (isSoonStudioOpenRouterSend()) {
            const explicitSavedId = savedApiKeyIdFromPlatformGroup(options?.platformGroup)
                || nodeSavedApiKeyId
                || options?.modelSavedApiKeyId;
            if (explicitSavedId) {
                if (isDeletedApiKeyId(explicitSavedId)) return '';
                const saved = getSavedApiKeyById(explicitSavedId)?.key;
                if (saved) return stripApiKeyWrapper(saved);
            }
            if (isPlatformGroupModelKey(options?.platformGroup)) return resolveOpenRouterSoonApiKey();
            return resolveSoonStudioGroupApiKey(options?.platformGroup);
        }
        return stripApiKeyWrapper(resolveModelConfigApiKey({ id: options?.modelId || '', key: configKey || '',
            savedApiKeyId: options?.modelSavedApiKeyId || undefined }, ''));
    }
    if (isOpenAiOfficialModel(options?.modelId) || isGoogleOfficialModel(options?.modelId) || isOfficialBuiltinModel(options?.modelId) || isMetasoModel(options?.modelId || undefined)) {
        return stripApiKeyWrapper(resolveModelConfigApiKey({
            id: options?.modelId || '', key: configKey || '',
            savedApiKeyId: options?.modelSavedApiKeyId || undefined,
        }, ''));
    }
    const connections = loadEndpointConnections();
    const baseUrl = options?.baseUrl || '';
    const acceptKey = (key: string | undefined | null) => !isOtherEndpointKey(key, baseUrl, connections);
    const explicitSavedId = savedApiKeyIdFromPlatformGroup(options?.platformGroup);
    if (explicitSavedId) {
        if (isDeletedApiKeyId(explicitSavedId)) return '';
        const explicitKey = getSavedApiKeyById(explicitSavedId)?.key;
        if (explicitKey && acceptKey(explicitKey)) return stripApiKeyWrapper(explicitKey);
    }
    const fromNodeSaved = getSavedApiKeyById(nodeSavedApiKeyId);
    const fromModelSaved = getSavedApiKeyById(options?.modelSavedApiKeyId);
    const fromSaved = fromNodeSaved && acceptKey(fromNodeSaved.key) ? fromNodeSaved : fromModelSaved && acceptKey(fromModelSaved.key) ? fromModelSaved : undefined;
    const modelId = options?.modelId;
    const resolvedConfigKey = (fromModelSaved?.key && acceptKey(fromModelSaved.key) ? fromModelSaved.key : '') || (acceptKey(configKey) ? String(configKey || '').trim() : '');
    // 显式选择有效分组时不受旧模型绑定影响；走模型/常用 Key 时禁止删除后回退。
    const configKeyWasDeleted = isDeletedApiKeyId(nodeSavedApiKeyId) || isDeletedApiKeyId(options?.modelSavedApiKeyId);

    // DeepSeek / MiMo 官方域名与秘塔：只走该模型或用户所选 Key，禁止平台分组 / 全局中转 Key 盖掉。
    if (
        isDeepSeekOfficialChatModel(modelId) || isDeepSeekOfficialUrl(baseUrl)
        || isMimoOfficialChatModel(modelId) || isMimoOfficialUrl(baseUrl)
        || modelId === 'minimax-h3-metaso' || hostnameOf(baseUrl || '') === 'metaso.cn'
    ) {
        if (configKeyWasDeleted) return '';
        return stripApiKeyWrapper((fromSaved?.key || resolvedConfigKey || '').trim());
    }

    // 底栏「平台分组」显式选型时，必须盖过设置页模型常用 KEY，否则会出现 UI 已切 Default、后端仍记旧 group
    if (!options?.platformGroup || options.platformGroup === '__auto__' || isPlatformGroupModelKey(options.platformGroup)) {
        if (configKeyWasDeleted) return '';
    }
    const usePlatformGroup = !isPlatformGroupModelKey(options?.platformGroup);
    if (usePlatformGroup) {
        if (isDeletedApiKeyId(`platform-group-${options?.platformGroup}`)) return '';
        const fromPlatform = resolvePlatformGroupApiKey(options?.platformGroup, options?.modelName, options?.modelId);
        if (fromPlatform && acceptKey(fromPlatform)) return stripApiKeyWrapper(fromPlatform);
    }

    if (configKeyWasDeleted) return '';
    if (fromSaved?.key) return stripApiKeyWrapper(fromSaved.key);

    const endpoint = sharedEndpointId(baseUrl);
    const connection = endpoint ? connections[endpoint] : undefined;
    const remembered = connection?.modelKeys[modelId || ''];
    if (remembered && isDeletedApiKeyId(remembered.savedApiKeyId)) return '';
    const rememberedSaved = getSavedApiKeyById(remembered?.savedApiKeyId)?.key;
    return stripApiKeyWrapper(resolvedConfigKey || (acceptKey(globalApiKey) ? globalApiKey : '')
        || (rememberedSaved && acceptKey(rememberedSaved) ? rememberedSaved : remembered?.key) || connection?.globalApiKey || '');
}
