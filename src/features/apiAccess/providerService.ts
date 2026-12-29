import { apiConfigManager } from '../../config';
import type { ApiConfig } from '../../config/api.types';
import { scheduleApiSettingsDiskSync } from '../../utils/apiSettingsDiskCache';
import { API_PROVIDERS_STORAGE_KEY, applyProvider, createLocalFluxModel, createLocalH3Model, migrateCustomProviders, normalizeProvider, type AccessProvider } from './providerConfig';

export function readProviders(): AccessProvider[] {
    const raw = localStorage.getItem(API_PROVIDERS_STORAGE_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    if (!Array.isArray(data) || data.some((p) => !p || typeof p.id !== 'string' || typeof p.name !== 'string' || typeof p.url !== 'string' || typeof p.key !== 'string')) throw new Error('API 接入配置无法读取，请先恢复配置备份');
    return data;
}

function commit(providers: AccessProvider[], configs: ApiConfig[]) {
    localStorage.setItem(API_PROVIDERS_STORAGE_KEY, JSON.stringify(providers));
    apiConfigManager.updateConfigs(configs);
    scheduleApiSettingsDiskSync();
}

export function initializeProviders() {
    const migrated = migrateCustomProviders(apiConfigManager.getConfigs(), readProviders());
    // Upgrade only our legacy local schema; keep model IDs, names and enable states.
    for (const provider of migrated.providers.filter((p) => p.kind === 'local-comfyui')) {
        for (let i = 0; i < migrated.configs.length; i++) {
            const config = migrated.configs[i];
            if (config.localComfy?.providerId !== provider.id || config.localComfy.version === 2) continue;
            const defaults = createLocalFluxModel(provider);
            migrated.configs[i] = { ...config, localComfy: defaults.localComfy, customProtocol: defaults.customProtocol };
            migrated.changed = true;
        }
        if (migrated.configs.some((c) => c.localComfy?.providerId === provider.id) && !migrated.configs.some((c) => c.localComfy?.providerId === provider.id && c.localComfy.model === 'h3')) {
            migrated.configs.push(createLocalH3Model(provider)); migrated.changed = true;
        }
    }
    if (migrated.changed) commit(migrated.providers, migrated.configs);
    return migrated.providers;
}

export function saveProvider(provider: AccessProvider) {
    provider = normalizeProvider(provider);
    const providers = readProviders();
    commit(providers.some((p) => p.id === provider.id) ? providers.map((p) => p.id === provider.id ? provider : p) : [...providers, provider],
        apiConfigManager.getConfigs().map((c) => c.apiProviderId === provider.id ? applyProvider(c, provider) : c));
}

export function saveProviderModels(providerId: string, models: ApiConfig[]) {
    const providers = readProviders(), provider = providers.find((p) => p.id === providerId);
    if (!provider) throw new Error('服务商已被移除');
    const ids = new Set(models.map((c) => c.id));
    commit(providers, [...apiConfigManager.getConfigs().filter((c) => !ids.has(c.id)), ...models.map((c) => applyProvider(c, provider))]);
}

export function removeProvider(providerId: string) {
    commit(readProviders().filter((p) => p.id !== providerId), apiConfigManager.getConfigs().filter((c) => c.apiProviderId !== providerId));
}

export function removeProviderModel(id: string) {
    apiConfigManager.removeCustomConfig(id);
    scheduleApiSettingsDiskSync();
}
