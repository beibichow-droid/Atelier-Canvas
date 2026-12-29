import { useEffect, useState, useSyncExternalStore } from 'react';
import { apiConfigManager } from '../../config';
import { API_PROVIDERS_STORAGE_KEY } from './providerConfig';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { ModelMenuSwitcher } from '../../components/UI/ModelMenuSwitcher';


const subscribeConfigs = (listener: () => void) => apiConfigManager.subscribe(listener);
export function useHasCustomModels() {
    return useSyncExternalStore(subscribeConfigs, () => apiConfigManager.getConfigs().some((c) => (c.isCustom || c.apiProviderId || c.id.startsWith('custom-')) && c.enabled !== false), () => false);
}

// 仅保存模型菜单的临时筛选；服务商和模型仍由 apiConfigManager 管理。
let selected = '';
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const setSelected = (id: string) => { selected = id; listeners.forEach((listener) => listener()); };
export function useCustomProviderSelection() { return useSyncExternalStore(subscribe, () => selected, () => ''); }
export function filterCustomProviderModels<T extends { id: string; apiProviderId?: string }>(models: T[], providerId: string): T[] {
    if (!providerId) return models;
    const ids = new Set(apiConfigManager.getConfigs().filter((c) => (c.apiProviderId || 'unassigned') === providerId).map((c) => c.id));
    return models.filter((m) => m.apiProviderId ? m.apiProviderId === providerId : ids.has(m.id));
}
export function CustomProviderSwitcher({ isDark, menuZIndex, trackAnchorAnimation = false, menuClassName = '' }: { isDark: boolean; menuZIndex?: number; trackAnchorAnimation?: boolean; menuClassName?: string }) {
    useUiLanguage();
    const current = useCustomProviderSelection();
    const [configs, setConfigs] = useState(() => apiConfigManager.getConfigs());
    useEffect(() => apiConfigManager.subscribe(() => setConfigs(apiConfigManager.getConfigs())), []);
    let names: Record<string, string> = {};
    try { names = Object.fromEntries(JSON.parse(localStorage.getItem(API_PROVIDERS_STORAGE_KEY) || '[]').map((p: { id: string; name: string }) => [p.id, p.name])); } catch { /* 名称不可读时保留模型访问 */ }
    const ids = [...new Set(configs.filter((c) => (c.isCustom || c.apiProviderId) && c.enabled !== false).map((c) => c.apiProviderId || 'unassigned'))];
    useEffect(() => { if (current && !ids.includes(current)) setSelected(''); }, [current, ids.join('|')]);
    return <ModelMenuSwitcher label="服务商" value={current} isDark={isDark} menuZIndex={menuZIndex} trackAnchorAnimation={trackAnchorAnimation} menuClassName={menuClassName}
        options={[{ value: '', label: tUi('全部服务商') }, ...ids.map(id => ({ value: id, label: names[id] || tUi(id === 'unassigned' ? '未分组接口' : '自定义服务商') }))]}
        onSelect={setSelected} />;
}
