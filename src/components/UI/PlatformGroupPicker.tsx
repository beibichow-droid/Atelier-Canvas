import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Check, ChevronDown, ChevronLeft, KeyRound } from 'lucide-react';
import {
  PLATFORM_GROUP_AUTO,
  PLATFORM_GROUP_MODEL_KEY,
  PLATFORM_GROUP_MODEL_KEY_LABEL,
  formatPlatformGroupDisplayLabel,
  getPlatformGroupQuotaPriceDetail,
  isPlatformGroupModelKey,
  listSelectablePlatformGroups,
  normalizePlatformTokenKey,
  resolveAutoPlatformGroup,
  type PricingCache,
} from '../../utils/platformGroupTokens';
import { saveModelSettings } from '../../utils/modelSettingsMemory';
import { usePlatformGroupTokens } from '../../hooks/usePlatformGroupTokens';
import { healthModelId, usePlatformGroupHealth, type GroupHealth, type HealthSite } from '../../hooks/usePlatformGroupHealth';
import { normalizeEndpointKey, sharedEndpointId } from '../../config/endpointConnections';
import { FloatingPortalMenu } from './FloatingPortalMenu';
import { PlatformGroupTag } from './PlatformGroupTag';
import { isMetasoModel, truncateLabelHead3 } from '../../config/api.constants';
import { getCustomModelConfig } from '../../config/customModelTemplates';
import {
  getSavedApiKeyById,
  isDeletedApiKeyId,
  listUserCustomSavedApiKeys,
  platformGroupForSavedApiKey,
  SAVED_API_KEYS_CHANGED_EVENT,
  savedApiKeyIdFromPlatformGroup,
  type SavedApiKeyItem,
} from '../../utils/savedApiKeys';
import { apiConfigManager } from '../../config/api.manager';
import { isOpenRouterModel } from '../../config/openRouterModels';
import { getRunwareSendPlatform, isRunwareModel, loadSoonRunwareKeySource, subscribeRunwareSendPlatform } from '../../utils/runwareSoon';
import { isReplicateModel } from '../../utils/replicate';
import { isRunningHubModel } from '../../utils/runningHubApi';
import {
  getOpenRouterSendPlatform,
  loadSoonStudioOpenRouterKeySource,
  subscribeOpenRouterSendPlatform,
} from '../../utils/openRouterSoon';
import { GLOBAL_BASE_URL_OPTIONS_CHANGED_EVENT, GLOBAL_BASE_URL_OPTIONS_STORAGE_KEY, isModelConfigUsingGlobalBaseUrl, listGlobalBaseUrlOptions, maskBaseUrl, releaseCustomKeyConnection, rememberModelConnectionBeforeCustomKey, takeModelConnectionBeforeCustomKey } from '../../utils/modelBaseUrl';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type PlatformGroupPickerProps = {
  nodeId?: string;
  platformGroup: string;
  modelName?: string;
  modelId?: string;
  modelConfigId?: string;
  uiResolution?: string;
  isDark: boolean;
  nodeSettings?: Record<string, unknown> | undefined;
  updateNode?: (id: string, updates: { settings?: Record<string, unknown> }) => void;
  onGroupChange?: (group: string) => void;
  compact?: boolean;
  /** 紧凑底栏：按钮文案仅保留开头 3 字 + … */
  truncateHead3?: boolean;
  /** 覆盖 truncateHead3 的保留字数；未设时仍为 3 */
  truncateHeadLen?: number;
  className?: string;
  /** pill：彩色胶囊标签；square：与节点底栏 16:9 等参数按钮一致的方角描边样式；bare：无框文字 */
  buttonVariant?: 'pill' | 'square' | 'bare';
  /** above：向上；below：向下；auto：按视口空间自动 */
  menuPlacement?: 'above' | 'below' | 'auto';
  /** 是否展示「模型 Key」（设置页该模型 API KEY）选项 */
  showModelKeyOption?: boolean;
  /** 触发按钮仅用纯文字，下拉列表仍保留彩色分组标签 */
  plainTextButtonLabel?: boolean;
  /** 为 false 时不写入模型记忆（Local Skill 等独立令牌） */
  persistModelSettings?: boolean;
  /** 内联展开：在父容器内原地展开分组列表，避免嵌套第三层悬浮窗 */
  inline?: boolean;
  /** 极简去噪内联态（用于模型下拉面板底部脚注）：隐藏无数据占位字，采用暗色/浅色双列微胶囊 */
  minimalInline?: boolean;
  /** minimalInline 模式下与触发器同行右侧展示的附加控件（如 B64 / OSS） */
  inlineTrailingSlot?: React.ReactNode;
  /** 切换模型时保留外部恢复的 platformGroup，不强制重置为自动/模型 Key */
  preserveSelectionOnModelChange?: boolean;
  menuClassName?: string;
  disabled?: boolean;
};

function shortChannelName(group: string) {
  const chars = Array.from(group);
  return chars.length > 6 ? `${chars.slice(0, 6).join('')}..` : group;
}

function QuotaPriceTag({
  label,
  isDark,
  isRatio,
  isAsyncHint,
  title,
}: {
  label: string;
  isDark: boolean;
  isRatio?: boolean;
  isAsyncHint?: boolean;
  title?: string;
}) {
    useUiLanguage();
  if (!label) return null;
  return (
    <span
      className={`block min-w-0 max-w-full justify-self-end truncate px-0.5 py-0.5 rounded text-right leading-snug tabular-nums ${
        isAsyncHint ? 'text-[8px]' : 'text-[9px]'
      } ${
        isDark ? 'text-zinc-400' : 'text-zinc-600 bg-zinc-100/80 border border-zinc-300'
      }`}
      title={title || (isRatio ? tUi("按 Token 与分组倍率估算") : label)}
    >
      {label}
    </span>
  );
}

function GroupHealthTag({ entry, loading, failed, isDark }: { entry?: GroupHealth; loading: boolean; failed: boolean; isDark: boolean }) {
  const score = entry?.health;
  const metrics = entry && entry.source !== 'soonstudio';
  const percent = metrics ? Number(entry.health.toFixed(entry.health >= 99.95 ? 2 : 1)) : Math.round(score ?? 0);
  const label = score !== undefined ? `${percent}%`
    : loading ? '…' : failed ? tUi('暂不可用') : tUi('暂无实测');
  let title = tUi<string>('分组健康度 · {0}', loading ? tUi('加载中…') : label);
  let dot = 'bg-zinc-500';
  if (metrics) {
    const lines = [tUi<string>('{0} 近 24 小时成功率 {1}%', entry.source === 't8star' ? 'T8Star' : 'Comfly', percent)];
    if (entry.tps !== undefined) lines.push(`TPS ${entry.tps.toFixed(1)}/s`);
    if (entry.latencyMs !== undefined) lines.push(tUi('延迟 {0} 秒', (entry.latencyMs / 1000).toFixed(1)));
    title = lines.join('\n');
    dot = entry.health >= 99.9 ? 'bg-emerald-500' : entry.health >= 99 ? 'bg-blue-500'
      : entry.health >= 90 ? 'bg-amber-500' : entry.health >= 80 ? 'bg-orange-500' : 'bg-red-500';
  } else if (entry?.source === 'soonstudio') {
    title = tUi('分组健康度 {0}% · {1} 次实测', entry.health, entry.samples);
    dot = entry.health >= 90 ? 'bg-emerald-500' : entry.health >= 70 ? 'bg-lime-500'
      : entry.health >= 50 ? 'bg-amber-500' : 'bg-red-500';
  }
  return (
    <span title={title} aria-label={title}
      className={`inline-flex items-center justify-self-end gap-1 whitespace-nowrap text-[10px] leading-tight tabular-nums ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

export const PlatformGroupPicker: React.FC<PlatformGroupPickerProps> = ({
  nodeId,
  platformGroup,
  modelName,
  modelId,
  modelConfigId,
  uiResolution,
  isDark,
  nodeSettings,
  updateNode,
  onGroupChange,
  compact = false,
  truncateHead3 = false,
  truncateHeadLen,
  className = '',
  buttonVariant = 'pill',
  menuPlacement = 'above',
  showModelKeyOption = true,
  plainTextButtonLabel = false,
  persistModelSettings = true,
  inline = false,
  minimalInline = false,
  inlineTrailingSlot,
  preserveSelectionOnModelChange = false,
  menuClassName = '',
  disabled = false,
}) => {
    useUiLanguage();
  const sendPlatform = useSyncExternalStore(
    subscribeOpenRouterSendPlatform,
    getOpenRouterSendPlatform,
    getOpenRouterSendPlatform,
  );
  const liveTokens = usePlatformGroupTokens();
  const runwareSend = useSyncExternalStore(subscribeRunwareSendPlatform, getRunwareSendPlatform, getRunwareSendPlatform);
  const runwareSoonPicker = isRunwareModel(modelConfigId || modelId) && runwareSend === 'soon';
  const openRouterSoonPicker = (isOpenRouterModel(modelConfigId || modelId) && sendPlatform === 'soon') || runwareSoonPicker;
  const soonSource = runwareSoonPicker ? loadSoonRunwareKeySource() : openRouterSoonPicker ? loadSoonStudioOpenRouterKeySource() : null;
  const tokens = soonSource?.tokens ?? liveTokens.tokens;
  const soonPricing = soonSource?.pricing as PricingCache | null;
  const pricing = openRouterSoonPicker
    ? soonPricing?.source === 'soonstudio' ? soonPricing : null
    : liveTokens.pricing;
  const [open, setOpen] = useState(false);
  const [customKeys, setCustomKeys] = useState<SavedApiKeyItem[]>(() => listUserCustomSavedApiKeys());
  const [urlTargetKeyId, setUrlTargetKeyId] = useState<string | null>(null);
  const [urlOptions, setUrlOptions] = useState(listGlobalBaseUrlOptions);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inlinePanelRef = useRef<HTMLDivElement>(null);
  const [resolvedPlacement, setResolvedPlacement] = useState<'above' | 'below'>('above');

  useEffect(() => {
    const reload = () => setCustomKeys(listUserCustomSavedApiKeys());
    reload();
    window.addEventListener(SAVED_API_KEYS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(SAVED_API_KEYS_CHANGED_EVENT, reload);
  }, []);

  useEffect(() => {
    if (!open) setUrlTargetKeyId(null);
  }, [open]);

  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation(); setOpen(false); buttonRef.current?.focus();
    };
    document.addEventListener('keydown', closeOnEscape, true);
    return () => document.removeEventListener('keydown', closeOnEscape, true);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const reload = () => setUrlOptions(listGlobalBaseUrlOptions());
    const onStorage = (event: StorageEvent) => {
      if (event.key === GLOBAL_BASE_URL_OPTIONS_STORAGE_KEY || event.key === null) reload();
    };
    reload();
    window.addEventListener(GLOBAL_BASE_URL_OPTIONS_CHANGED_EVENT, reload);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(GLOBAL_BASE_URL_OPTIONS_CHANGED_EVENT, reload);
      window.removeEventListener('storage', onStorage);
    };
  }, [open]);

  const configId = String(modelConfigId || modelId || '').trim();
  const selected = String(platformGroup || '').trim() || PLATFORM_GROUP_AUTO;
  const selectedSavedId = savedApiKeyIdFromPlatformGroup(selected);
  const selectedCustomKey = selectedSavedId
    ? customKeys.find((item) => item.id === selectedSavedId) || getSavedApiKeyById(selectedSavedId)
    : undefined;
  const availableGroups = useMemo(
    () => listSelectablePlatformGroups(tokens, pricing, modelName, configId),
    [tokens, pricing, modelName, configId],
  );
  const autoGroup = useMemo(
    () => resolveAutoPlatformGroup(modelName, { tokens, pricing, configId }),
    [modelName, tokens, pricing, configId],
  );
  const stableAutoGroupRef = useRef(autoGroup);
  if (autoGroup) {
    stableAutoGroupRef.current = autoGroup;
  } else if (availableGroups.length > 0 && !availableGroups.includes(stableAutoGroupRef.current)) {
    stableAutoGroupRef.current = availableGroups[0];
  }
  const resolvedAutoGroup = autoGroup
    || (availableGroups.includes(stableAutoGroupRef.current) ? stableAutoGroupRef.current : availableGroups[0])
    || 'default';

  const quotaForGroup = useCallback(
    (group: string) => {
      if (isPlatformGroupModelKey(group)) {
        return getPlatformGroupQuotaPriceDetail(modelName, group, {
          uiResolution,
          pricing,
          configId,
        });
      }
      if (!modelName) return { label: '', isRatio: false };
      return getPlatformGroupQuotaPriceDetail(modelName, group, {
        uiResolution,
        pricing,
        configId,
      });
    },
    [modelName, configId, uiResolution, pricing],
  );

  const displayGroup = isPlatformGroupModelKey(selected)
    ? PLATFORM_GROUP_MODEL_KEY
    : selected === PLATFORM_GROUP_AUTO
      ? resolvedAutoGroup
      : selected;
  const displayLabel = isPlatformGroupModelKey(selected)
    ? compact
      ? 'Key'
      : tUi(PLATFORM_GROUP_MODEL_KEY_LABEL)
    : selected === PLATFORM_GROUP_AUTO
      ? compact
        ? resolvedAutoGroup
        : tUi('自动·{0}', resolvedAutoGroup)
      : displayGroup;

  const [stableDisplayLabel, setStableDisplayLabel] = useState(displayLabel);
  useLayoutEffect(() => {
    setStableDisplayLabel((prev) => (prev === displayLabel ? prev : displayLabel));
  }, [displayLabel]);
  const formattedStableDisplayLabel = selectedCustomKey
    ? selectedCustomKey.label
    : selectedSavedId
      ? tUi('自定义 Key')
      : formatPlatformGroupDisplayLabel(stableDisplayLabel);
  const compactPlainTextLabel =
    compact && plainTextButtonLabel && stableDisplayLabel.toLowerCase() === 'default'
      ? tUi('默认')
      : formattedStableDisplayLabel;

  const applyGroup = useCallback(
    (group: string) => {
      const configId = String(modelConfigId || modelId || '').trim();
      const enteringCustomKey = Boolean(savedApiKeyIdFromPlatformGroup(group));
      const leavingCustomKey = Boolean(savedApiKeyIdFromPlatformGroup(selected));
      const keepOfficialOpenRouterKey = isOpenRouterModel(configId);
      if (configId && leavingCustomKey && !enteringCustomKey && !keepOfficialOpenRouterKey) {
        const existing = apiConfigManager.getConfigById(configId);
        const patch = releaseCustomKeyConnection(
          takeModelConnectionBeforeCustomKey(configId),
          existing || {},
          apiConfigManager.getModelBaseUrlWithoutCustomPin(configId),
        );
        if (existing && patch) apiConfigManager.updateConfig(configId, patch);
      }
      if (persistModelSettings && modelId) {
        saveModelSettings(modelId, { platformGroup: group });
      }
      if (onGroupChange) {
        onGroupChange(group);
      } else if (updateNode && nodeId) {
        updateNode(nodeId, {
          settings: {
            ...(nodeSettings || {}),
            platformGroup: group,
          },
        });
      }
      setOpen(false);
    },
    [modelId, modelConfigId, nodeId, nodeSettings, updateNode, onGroupChange, persistModelSettings, selected],
  );

  const keySource = openRouterSoonPicker ? 'soonstudio' : apiConfigManager.getGlobalBaseUrl();
  const modelConfig = configId ? apiConfigManager.getConfigById(configId) : undefined;
  let healthSite: HealthSite | undefined;
  if (open && !urlTargetKeyId && tokens.length > 0) {
    const site = sharedEndpointId(keySource);
    if (openRouterSoonPicker) healthSite = 'soonstudio';
    else if (site && sharedEndpointId(apiConfigManager.getEffectiveModelBaseUrl(configId)) === site) healthSite = site;
  }
  const healthModelName = (modelName || modelConfig?.modelName || '').trim();
  const healthModel = healthSite && healthModelName
    ? healthModelId(healthSite, configId, healthModelName, String(nodeSettings?.gptImage2Resolution || uiResolution || '')) : '';
  const modelKey = healthModel && showModelKeyOption && configId
    ? normalizePlatformTokenKey(normalizeEndpointKey(apiConfigManager.getEffectiveApiKey(configId))) : '';
  const modelKeyMatches = modelKey ? tokens.filter(token => normalizePlatformTokenKey(token.key) === modelKey) : [];
  const modelKeyGroup = modelKeyMatches.length === 1 ? modelKeyMatches[0].group : '';
  const health = usePlatformGroupHealth(healthSite, healthModel, modelKeyGroup ? [...availableGroups, modelKeyGroup] : availableGroups);
  const previousKeySource = useRef(keySource);
  useEffect(() => {
    if (previousKeySource.current === keySource) return;
    previousKeySource.current = keySource;
    if (selected === PLATFORM_GROUP_AUTO || isPlatformGroupModelKey(selected) || selectedSavedId
      || isDeletedApiKeyId(`platform-group-${selected}`) || tokens.some(item => item.group === selected)) return;
    applyGroup(PLATFORM_GROUP_AUTO);
  }, [keySource, selected, selectedSavedId, tokens, applyGroup]);

  // 切换模型时：模型自身配置了 Key → 模型 Key；否则回到默认（自动）
  const previousConfigId = useRef(configId);
  useEffect(() => {
    if (previousConfigId.current === configId) return;
    previousConfigId.current = configId;
    if (preserveSelectionOnModelChange) return;
    if (!configId || getCustomModelConfig(configId)) return;
    const config = apiConfigManager.getConfigById(configId);
    const boundCustomKey = Boolean(config?.savedApiKeyId)
      && listUserCustomSavedApiKeys().some((key) => key.id === config?.savedApiKeyId);
    const target = showModelKeyOption && String(config?.key || '').trim() && !boundCustomKey
      ? PLATFORM_GROUP_MODEL_KEY
      : PLATFORM_GROUP_AUTO;
    if (target !== selected) applyGroup(target);
  }, [configId, selected, showModelKeyOption, applyGroup, preserveSelectionOnModelChange]);

  useEffect(() => {
    if (selected === PLATFORM_GROUP_AUTO || isPlatformGroupModelKey(selected) || selectedSavedId) return;
    if (tokens.length === 0 || availableGroups.includes(selected)) return;
    applyGroup(PLATFORM_GROUP_AUTO);
  }, [applyGroup, availableGroups, selected, selectedSavedId, tokens.length]);

  const bindCustomKeyToUrl = useCallback(
    (item: SavedApiKeyItem, url: string | null) => {
      const configId = String(modelConfigId || modelId || '').trim();
      if (isOpenRouterModel(configId)) {
        applyGroup(platformGroupForSavedApiKey(item.id));
        return;
      }
      const existing = configId ? apiConfigManager.getConfigById(configId) : undefined;
      if (existing) {
        const alreadyPinned = existing.followGlobalBaseUrl === false
          && listUserCustomSavedApiKeys().some((key) => key.id === existing.savedApiKeyId);
        const fallback = apiConfigManager.getModelBaseUrlWithoutCustomPin(configId);
        rememberModelConnectionBeforeCustomKey(configId, alreadyPinned
          ? {
              url: fallback.url,
              followGlobalBaseUrl: fallback.followGlobalBaseUrl,
              key: existing.key || '',
              savedApiKeyId: existing.savedApiKeyId || null,
              restoreKey: false,
            }
          : {
              url: existing.url,
              followGlobalBaseUrl: existing.followGlobalBaseUrl ?? null,
              key: existing.key || '',
              savedApiKeyId: existing.savedApiKeyId || null,
            });
        apiConfigManager.updateConfig(configId, url
          ? { savedApiKeyId: item.id, key: item.key, url, followGlobalBaseUrl: false }
          : {
              savedApiKeyId: item.id,
              key: item.key,
              followGlobalBaseUrl: true,
              url: apiConfigManager.getGlobalBaseUrl(),
            });
      }
      applyGroup(platformGroupForSavedApiKey(item.id));
    },
    [applyGroup, modelConfigId, modelId],
  );

  const resolveMenuPlacement = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn || typeof window === 'undefined') return 'above' as const;
    const rect = btn.getBoundingClientRect();
    const gap = 4;
    const viewportPad = 8;
    const rowCount = availableGroups.length + customKeys.length + (tokens.length > 0 ? 1 : 0) + (showModelKeyOption ? 1 : 0) + (customKeys.length > 0 ? 1 : 0);
    const estimatedMenuHeight = Math.min(280, Math.max(rowCount, 1) * 34 + 16);
    const spaceBelow = window.innerHeight - rect.bottom - gap - viewportPad;
    const spaceAbove = rect.top - gap - viewportPad;

    if (menuPlacement === 'below') return 'below' as const;
    if (menuPlacement === 'above') return 'above' as const;
    return spaceBelow >= estimatedMenuHeight || spaceBelow >= spaceAbove ? ('below' as const) : ('above' as const);
  }, [availableGroups.length, customKeys.length, menuPlacement, showModelKeyOption, tokens.length]);

  useLayoutEffect(() => {
    if (!open) return;
    setResolvedPlacement(resolveMenuPlacement());
  }, [open, resolveMenuPlacement, selected]);

  useEffect(() => {
    if (!open) return;
    const onDocPointerDown = (evt: PointerEvent) => {
      const target = evt.target as HTMLElement | null;
      if (!target) return;
      if (
        buttonRef.current?.contains(target) ||
        inlinePanelRef.current?.contains(target) ||
        target.closest('[data-platform-group-picker-menu]')
      ) {
        return;
      }
      setOpen(false);
    };
    window.addEventListener('pointerdown', onDocPointerDown, true);
    return () => window.removeEventListener('pointerdown', onDocPointerDown, true);
  }, [open]);

  if (isMetasoModel(configId)) return null;
  const customConfig = getCustomModelConfig(modelConfigId || modelId || '');
  if (customConfig) {
    const label = getSavedApiKeyById(customConfig.savedApiKeyId)?.key || customConfig.key.trim()
      ? customConfig.apiProviderId && customConfig.inheritProviderConnection !== false ? '服务商 Key' : '自定义 Key'
      : '全局 Key';
    return <span className={`shrink-0 text-xs ${inline ? 'harness-key-static' : isDark ? 'text-zinc-300' : 'text-zinc-700'} ${className}`}
      title={tUi("{0}：使用此自定义模型配置中的密钥", label)} data-custom-key-source>{tUi(label)}</span>;
  }
  if (tokens.length === 0 && !showModelKeyOption && customKeys.length === 0) return null;

  const isSquareButton = buttonVariant === 'square';
  const isBareButton = buttonVariant === 'bare';
  const buttonHeadLen = truncateHeadLen ?? (truncateHead3 ? 3 : 0);
  const truncateButtonLabel = buttonHeadLen > 0;
  const squareBtnClass = isDark
    ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
    : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300';

  function groupDetails(priceGroup: string, healthGroup: string, active: boolean) {
    const price = quotaForGroup(priceGroup);
    return (
      <div className={`min-w-0 items-center gap-1 ${healthModel ? 'grid grid-cols-[auto_minmax(0,4.5rem)_0.75rem]' : 'flex'}`}>
        {healthModel && (healthGroup
          ? <GroupHealthTag entry={health?.[healthGroup]} loading={health === undefined} failed={health === null} isDark={isDark} />
          : <span />)}
        <QuotaPriceTag label={price.label} isDark={isDark} isRatio={price.isRatio} isAsyncHint={price.isAsyncHint} title={price.title} />
        {active && <Check size={12} className="col-start-3 text-green-500 shrink-0" />}
      </div>
    );
  }

  const menuBody = (
    <>
      {tokens.length > 0 ? (
        <button
          type="button"
          onClick={() => applyGroup(PLATFORM_GROUP_AUTO)}
          className={`w-full flex items-center justify-between gap-1 px-1.5 py-1.5 rounded text-left transition-colors ${
            isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'
          } ${selected === PLATFORM_GROUP_AUTO ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
        >
          <PlatformGroupTag label={tUi("自动（{0}）", resolvedAutoGroup)} shortLabel={tUi("自动（{0}）", shortChannelName(resolvedAutoGroup))} group={resolvedAutoGroup} className="shrink-0" />
          {groupDetails(resolvedAutoGroup, availableGroups.includes(resolvedAutoGroup) ? resolvedAutoGroup : '', selected === PLATFORM_GROUP_AUTO)}
        </button>
      ) : null}

      {showModelKeyOption ? (
        <button
          type="button"
          onClick={() => applyGroup(PLATFORM_GROUP_MODEL_KEY)}
          className={`w-full flex items-center justify-between gap-1 px-1.5 py-1.5 rounded text-left transition-colors ${
            isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'
          } ${isPlatformGroupModelKey(selected) ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
        >
          <PlatformGroupTag label={tUi(PLATFORM_GROUP_MODEL_KEY_LABEL)} group={PLATFORM_GROUP_MODEL_KEY} className="max-w-[7rem]" />
          {groupDetails(PLATFORM_GROUP_MODEL_KEY, modelKeyGroup, isPlatformGroupModelKey(selected))}
        </button>
      ) : null}

      {availableGroups.map((group) => (
        <button
          key={group}
          type="button"
          onClick={() => applyGroup(group)}
          className={`w-full flex items-center justify-between gap-1 px-1.5 py-1.5 rounded text-left transition-colors ${
            isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'
          } ${selected === group ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
        >
          <PlatformGroupTag label={group} shortLabel={shortChannelName(group)} group={group} className="shrink-0" />
          {groupDetails(group, group, selected === group)}
        </button>
      ))}

      {customKeys.length > 0 ? (
        <>
          <div className={`mx-1 my-1 border-t ${isDark ? 'border-white/10' : 'border-zinc-200'}`} />
          <div className={`px-2 pb-0.5 text-[9px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("自定义 Key")}</div>
          {customKeys.map((item) => {
            const active = selectedSavedId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={tUi("选择这把 Key 要发送到的地址")}
                data-keep-params-fold=""
                onClick={() => {
                  if (openRouterSoonPicker) {
                    applyGroup(platformGroupForSavedApiKey(item.id));
                    return;
                  }
                  setUrlTargetKeyId(item.id);
                }}
                className={`w-full flex items-center justify-between gap-1.5 px-2 py-1.5 rounded text-left transition-colors ${
                  isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'
                } ${active ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
              >
                <span
                  className="inline-flex items-center justify-center max-w-[9rem] px-2 py-0.5 rounded-full text-[9px] leading-none truncate"
                  style={{ backgroundColor: item.color, color: item.textColor || '#111827' }}
                >
                  {item.label}
                </span>
                {active ? <Check size={12} className="text-green-500 shrink-0" /> : null}
              </button>
            );
          })}
        </>
      ) : null}
    </>
  );

  const urlTarget = urlTargetKeyId
    ? customKeys.find((item) => item.id === urlTargetKeyId)
    : undefined;
  const usingGlobalBaseUrl = Boolean(
    modelConfig && isModelConfigUsingGlobalBaseUrl(modelConfig, apiConfigManager.modelFollowsGlobalBaseUrl(configId)),
  );
  const boundKeyId = String(modelConfig?.savedApiKeyId || '').trim();
  const sameUrl = (left: string, right: string) => left.trim().replace(/\/+$/, '') === right.trim().replace(/\/+$/, '');
  const urlRowClass = `w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-left text-[11px] transition-colors ${
    isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'
  }`;
  const urlMenu = urlTarget ? (
    <>
      <button
        type="button"
        data-keep-params-fold=""
        onClick={() => setUrlTargetKeyId(null)}
        className={`w-full flex items-center gap-1.5 px-1.5 py-1.5 rounded text-left ${
          isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'
        }`}
      >
        <ChevronLeft size={12} className="shrink-0" />
        <span
          className="inline-flex items-center max-w-[8rem] px-2 py-0.5 rounded-full text-[9px] leading-none truncate"
          style={{ backgroundColor: urlTarget.color, color: urlTarget.textColor || '#111827' }}
        >
          {urlTarget.label}
        </span>
      </button>
      <button
        type="button"
        onClick={() => bindCustomKeyToUrl(urlTarget, null)}
        className={urlRowClass}
      >
        <span className="truncate">{tUi("使用全局 BASE URL（随全局切换）")}</span>
        {boundKeyId === urlTarget.id && usingGlobalBaseUrl ? <Check size={12} className="text-green-500 shrink-0" /> : null}
      </button>
      {urlOptions.map((url) => (
        <button
          key={url}
          type="button"
          title={maskBaseUrl(url)}
          onClick={() => bindCustomKeyToUrl(urlTarget, url)}
          className={urlRowClass}
        >
          <span className="truncate">{maskBaseUrl(url)}</span>
          {boundKeyId === urlTarget.id && !usingGlobalBaseUrl && sameUrl(modelConfig?.url || '', url)
            ? <Check size={12} className="text-green-500 shrink-0" />
            : null}
        </button>
      ))}
    </>
  ) : null;

  if (isOpenRouterModel(modelConfigId || modelId) && sendPlatform !== 'soon') return null;
  if (isRunwareModel(modelConfigId || modelId) && runwareSend !== 'soon') return null;
  if (isRunningHubModel(modelConfigId || modelId) || isReplicateModel(modelConfigId || modelId)) return null;

  if (inline && minimalInline) {
    const inlineLabel = selectedCustomKey
      ? selectedCustomKey.label
      : isPlatformGroupModelKey(selected)
        ? tUi('模型 Key')
        : selected === PLATFORM_GROUP_AUTO
          ? tUi('自动 ({0})', shortChannelName(resolvedAutoGroup === 'default' ? tUi('默认') : resolvedAutoGroup))
          : shortChannelName(compactPlainTextLabel);
    const activeHealthGroup = isPlatformGroupModelKey(selected)
      ? modelKeyGroup
      : selected === PLATFORM_GROUP_AUTO
        ? (availableGroups.includes(resolvedAutoGroup) ? resolvedAutoGroup : '')
        : selected;
    const dotForHealth = (groupKey: string) => {
      const entry = groupKey ? health?.[groupKey] : undefined;
      if (!entry) return 'bg-zinc-500/70';
      if (entry.source !== 'soonstudio') {
        return entry.health >= 99 ? 'bg-emerald-400' : entry.health >= 90 ? 'bg-amber-400' : 'bg-red-400';
      }
      return entry.health >= 90 ? 'bg-emerald-400' : entry.health >= 50 ? 'bg-amber-400' : 'bg-red-400';
    };
    const compactMetaForGroup = (priceGroup: string, healthGroup: string) => {
      const entry = healthGroup ? health?.[healthGroup] : undefined;
      const price = quotaForGroup(priceGroup);
      const isNoQuote = !price.label || price.label === tUi('暂无报价') || price.label === '暂无报价';
      if (entry) {
        const pct = entry.source !== 'soonstudio'
          ? `${Number(entry.health.toFixed(entry.health >= 99.95 ? 2 : 1))}%`
          : `${Math.round(entry.health)}%`;
        return isNoQuote ? pct : `${pct} · ${price.label}`;
      }
      if (!isNoQuote) return price.label;
      return '';
    };
    const minimalTileClass = (active: boolean) =>
      `gen-model-api-route-tile flex min-w-0 items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors ${
        active
          ? isDark
            ? 'bg-white/[0.14] text-white font-medium'
            : 'bg-zinc-900 text-white font-medium'
          : isDark
            ? 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white'
            : 'bg-zinc-900/[0.04] text-zinc-700 hover:bg-zinc-900/[0.08] hover:text-zinc-950'
      }`;

    return (
      <div
        className={`gen-model-api-footer-wrap ${className}`}
        data-model-select-area
        data-chat-platform-group-picker
        data-platform-group-inline="true"
        data-platform-group-minimal="true"
      >
        <div className="flex items-center justify-between gap-2">
          <button
            ref={buttonRef}
            type="button"
            disabled={disabled}
            aria-expanded={open}
            aria-haspopup="true"
            aria-label={tUi("选择 API 路由渠道")}
            title={
              selectedCustomKey
                ? tUi("自定义 Key：{0}", selectedCustomKey.label)
                : isPlatformGroupModelKey(selected)
                  ? tUi("使用设置页 {0} 的 API KEY", modelName || modelId || '模型')
                  : tUi("API 路由渠道：{0}", formattedStableDisplayLabel)
            }
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setOpen((v) => !v);
            }}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            className={`gen-model-api-footer-trigger inline-flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-[11.5px] transition-colors ${
              isDark
                ? 'text-zinc-300 hover:bg-white/[0.07] hover:text-white'
                : 'text-zinc-700 hover:bg-black/[0.05] hover:text-zinc-950'
            }`}
          >
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotForHealth(activeHealthGroup)}`} aria-hidden="true" />
            <span className="shrink-0 opacity-55">{tUi("路由")}</span>
            <span className="min-w-0 truncate font-medium">{inlineLabel}</span>
            <ChevronDown
              size={11}
              className={`shrink-0 opacity-55 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          {inlineTrailingSlot ? (
            <div className="flex shrink-0 items-center gap-1.5">{inlineTrailingSlot}</div>
          ) : null}
        </div>
        {open ? (
          <div
            ref={inlinePanelRef}
            data-platform-group-picker-menu
            className={`gen-model-api-route-drawer mt-2 border-t pt-2 ${
              isDark ? 'border-white/[0.07]' : 'border-zinc-900/[0.08]'
            }`}
          >
            {urlMenu ? (
              <div className="flex flex-col gap-0.5">{urlMenu}</div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-1">
                  {tokens.length > 0 ? (() => {
                    const active = selected === PLATFORM_GROUP_AUTO;
                    const meta = compactMetaForGroup(
                      resolvedAutoGroup,
                      availableGroups.includes(resolvedAutoGroup) ? resolvedAutoGroup : '',
                    );
                    return (
                      <button
                        type="button"
                        onClick={() => applyGroup(PLATFORM_GROUP_AUTO)}
                        className={minimalTileClass(active)}
                        title={meta ? `${tUi('自动（{0}）', resolvedAutoGroup)} · ${meta}` : tUi('自动（{0}）', resolvedAutoGroup)}
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotForHealth(availableGroups.includes(resolvedAutoGroup) ? resolvedAutoGroup : '')}`} />
                          <span className="truncate">{tUi('自动 ({0})', shortChannelName(resolvedAutoGroup))}</span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1">
                          {meta ? <span className="text-[9.5px] font-mono opacity-60">{meta}</span> : null}
                          {active ? <Check size={11} className="shrink-0 text-emerald-400" /> : null}
                        </span>
                      </button>
                    );
                  })() : null}

                  {showModelKeyOption ? (() => {
                    const active = isPlatformGroupModelKey(selected);
                    return (
                      <button
                        type="button"
                        onClick={() => applyGroup(PLATFORM_GROUP_MODEL_KEY)}
                        className={minimalTileClass(active)}
                        title={tUi("使用设置页该模型的独立 API KEY")}
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotForHealth(modelKeyGroup)}`} />
                          <span className="truncate">{tUi(PLATFORM_GROUP_MODEL_KEY_LABEL)}</span>
                        </span>
                        {active ? <Check size={11} className="shrink-0 text-emerald-400" /> : null}
                      </button>
                    );
                  })() : null}

                  {availableGroups.map((group) => {
                    const active = selected === group;
                    const meta = compactMetaForGroup(group, group);
                    return (
                      <button
                        key={group}
                        type="button"
                        onClick={() => applyGroup(group)}
                        className={minimalTileClass(active)}
                        title={meta ? `${group} · ${meta}` : group}
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotForHealth(group)}`} />
                          <span className="truncate">{shortChannelName(group)}</span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1">
                          {meta ? <span className="text-[9.5px] font-mono opacity-60">{meta}</span> : null}
                          {active ? <Check size={11} className="shrink-0 text-emerald-400" /> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {customKeys.length > 0 ? (
                  <div className={`mt-1.5 border-t pt-1.5 ${isDark ? 'border-white/[0.07]' : 'border-zinc-900/[0.08]'}`}>
                    <div className={`mb-1 px-0.5 text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("自定义 Key")}</div>
                    <div className="grid grid-cols-2 gap-1">
                      {customKeys.map((item) => {
                        const active = selectedSavedId === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            title={tUi("选择这把 Key 要发送到的地址")}
                            data-keep-params-fold=""
                            onClick={() => {
                              if (openRouterSoonPicker) {
                                applyGroup(platformGroupForSavedApiKey(item.id));
                                return;
                              }
                              setUrlTargetKeyId(item.id);
                            }}
                            className={minimalTileClass(active)}
                          >
                            <span className="inline-flex min-w-0 items-center gap-1.5">
                              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                              <span className="truncate">{item.label}</span>
                            </span>
                            {active ? <Check size={11} className="shrink-0 text-emerald-400" /> : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </div>
    );
  }

  if (inline) {
    const activePrice = quotaForGroup(displayGroup);
    const inlineLabel = selectedCustomKey
      ? selectedCustomKey.label
      : isPlatformGroupModelKey(selected)
        ? tUi('模型 Key')
        : selected === PLATFORM_GROUP_AUTO
          ? tUi('自动·{0}', shortChannelName(resolvedAutoGroup === 'default' ? tUi('默认') : resolvedAutoGroup))
          : shortChannelName(compactPlainTextLabel);
    return (
      <div
        className={`harness-key-inline-host ${className}`}
        data-model-select-area
        data-chat-platform-group-picker
        data-platform-group-inline="true"
      >
        <button
          ref={buttonRef}
          type="button"
          disabled={disabled}
          aria-expanded={open}
          aria-haspopup="true"
          aria-label={tUi("选择 Key 分组")}
          title={
            selectedCustomKey
              ? tUi("自定义 Key：{0}", selectedCustomKey.label)
              : isPlatformGroupModelKey(selected)
                ? tUi("使用设置页 {0} 的 API KEY", modelName || modelId || '模型')
                : tUi("Key 分组：{0}", formattedStableDisplayLabel)
          }
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className={`harness-key-trigger ${open ? 'is-open' : ''}`}
        >
          <KeyRound size={11} className="harness-key-trigger__icon" aria-hidden="true" />
          <span className="harness-key-trigger__label">{inlineLabel}</span>
          {activePrice.label ? <span className="harness-key-trigger__price">{activePrice.label}</span> : null}
          <ChevronDown size={11} className="harness-key-trigger__chevron" aria-hidden="true" />
        </button>
        {open ? (
          <div
            ref={inlinePanelRef}
            data-platform-group-picker-menu
            className="harness-key-drawer rh-scroll-minimal custom-scrollbar"
          >
            {urlMenu || menuBody}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-visible shrink-0 min-w-0 ${
        compact
          ? isSquareButton
            ? truncateButtonLabel
              ? buttonHeadLen <= 3
                ? 'w-[2.75rem]'
                : 'w-auto'
              : 'w-[5.5rem]'
            : isBareButton
              ? 'max-w-full'
              : 'max-w-[5rem]'
          : 'max-w-[7rem]'
      } ${className}`}
      data-model-select-area
      data-chat-platform-group-picker
      data-platform-group-button-variant={buttonVariant}
    >
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="true"
        title={
          selectedCustomKey
            ? tUi("自定义 Key：{0}", selectedCustomKey.label)
            : isPlatformGroupModelKey(selected)
            ? tUi("使用设置页 {0} 的 API KEY", modelName || modelId || '模型')
            : tUi("平台分组：{0}", formattedStableDisplayLabel)
        }
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        className={
          isBareButton
            ? `node-dropdown-button flex min-w-0 w-full items-center justify-center gap-1 px-1 py-1 text-[12px] border-0 bg-transparent cursor-pointer transition-colors ${
                isDark ? 'text-white/75 hover:text-white' : 'text-zinc-700 hover:text-zinc-900'
              }`
            : isSquareButton
              ? `node-dropdown-button flex items-center justify-center gap-1 px-2 py-1 rounded text-[10px] border whitespace-nowrap w-full min-w-0 cursor-pointer transition-colors ${squareBtnClass}`
              : 'node-dropdown-button flex items-center justify-center gap-0.5 px-1 py-0.5 rounded-full text-[10px] transition-colors border w-auto max-w-full cursor-pointer'
        }
      >
        {isBareButton || isSquareButton ? (
          <span className="min-w-0 truncate tabular-nums">
            {truncateButtonLabel
              ? truncateLabelHead3(formattedStableDisplayLabel, buttonHeadLen)
              : formattedStableDisplayLabel}
          </span>
        ) : selectedCustomKey ? (
          <span
            className="inline-flex items-center justify-center max-w-full px-2 py-0.5 rounded-full text-[9px] leading-none truncate"
            style={{ backgroundColor: selectedCustomKey.color, color: selectedCustomKey.textColor || '#111827' }}
          >
            {truncateButtonLabel
              ? truncateLabelHead3(selectedCustomKey.label, buttonHeadLen)
              : selectedCustomKey.label}
          </span>
        ) : plainTextButtonLabel ? (
          <span className="platform-group-plain-label truncate tabular-nums">
            {truncateButtonLabel ? truncateLabelHead3(compactPlainTextLabel, buttonHeadLen) : compactPlainTextLabel}
          </span>
        ) : (
          <PlatformGroupTag label={stableDisplayLabel} group={displayGroup} />
        )}
      </button>
      <FloatingPortalMenu
        open={open}
        anchorRef={buttonRef}
        isDark={isDark}
        placement={menuPlacement === 'auto' ? 'auto' : resolvedPlacement}
        align="left"
        gap={4}
        zIndex={10300}
        dataPortalAttr="data-platform-group-picker-menu"
        className={`p-1 ${urlTarget ? 'min-w-[280px] max-w-[360px]' : 'w-[216px]'} max-h-[280px] overflow-y-auto overscroll-contain rh-scroll-minimal custom-scrollbar ${isDark ? 'is-dark' : ''} ${menuClassName}`}
      >
        {urlMenu || menuBody}
      </FloatingPortalMenu>
    </div>
  );
};
