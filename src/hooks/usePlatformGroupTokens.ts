import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { platformAuthSnapshot, subscribePlatformAuth } from '../utils/platformEndpointState';
import { getRunwareSendPlatform, subscribeRunwareSendPlatform } from '../utils/runwareSoon';
import {
  getOpenRouterSendPlatform,
  subscribeOpenRouterSendPlatform,
  type OpenRouterSendPlatform,
} from '../utils/openRouterSoon';
import {
  loadPlatformGroupTokens,
  loadPricingCache,
  PLATFORM_GROUP_TOKENS_CHANGED_EVENT,
  pricingCacheForActiveSite,
  refreshPricingCacheFromPlatform,
  shouldShowGatewayKeyPicker,
  type PlatformGroupTokenItem,
  type PricingCache,
} from '../utils/platformGroupTokens';

function readPlatformAuthFromStorage(): { systemToken: string; userId: string; baseUrl: string } {
  try {
    return {
      systemToken: localStorage.getItem('qiaodoumayi_platform_system_token') || '',
      userId: localStorage.getItem('qiaodoumayi_platform_user_id') || '',
      baseUrl: localStorage.getItem('qiaodoumayi_global_base_url') || 'https://ai.comfly.org',
    };
  } catch {
    return { systemToken: '', userId: '', baseUrl: 'https://ai.comfly.org' };
  }
}

export function usePlatformGroupTokens(): {
  tokens: PlatformGroupTokenItem[];
  pricing: PricingCache | null;
  reload: () => void;
} {
  const [tokens, setTokens] = useState<PlatformGroupTokenItem[]>(() => loadPlatformGroupTokens());
  const [pricing, setPricing] = useState<PricingCache | null>(() => loadPricingCache());
  const scope = useSyncExternalStore(subscribePlatformAuth, platformAuthSnapshot, () => '');
  const refreshAttemptedRef = useRef('');

  const reload = useCallback(() => {
    setTokens(loadPlatformGroupTokens());
    setPricing(loadPricingCache());
  }, []);

  useEffect(() => {
    const onChanged = () => reload();
    window.addEventListener(PLATFORM_GROUP_TOKENS_CHANGED_EVENT, onChanged as EventListener);
    return () => window.removeEventListener(PLATFORM_GROUP_TOKENS_CHANGED_EVENT, onChanged as EventListener);
  }, [reload]);

  useEffect(() => { reload(); }, [reload, scope]);

  useEffect(() => {
    if (refreshAttemptedRef.current === scope) return;
    refreshAttemptedRef.current = scope;
    const { systemToken, userId, baseUrl } = readPlatformAuthFromStorage();
    void refreshPricingCacheFromPlatform(baseUrl, {
      baseUrl,
      systemToken,
      userId,
    }).then((next) => {
      if (next) reload();
    });
  }, [reload, scope]);

  return {
    tokens,
    pricing: pricingCacheForActiveSite(pricing, readPlatformAuthFromStorage().baseUrl),
    reload,
  };
}

export function useOpenRouterSendPlatform(): OpenRouterSendPlatform {
  useSyncExternalStore(subscribeRunwareSendPlatform, getRunwareSendPlatform, getRunwareSendPlatform);
  return useSyncExternalStore(
    subscribeOpenRouterSendPlatform,
    getOpenRouterSendPlatform,
    getOpenRouterSendPlatform,
  );
}

export function useShowGatewayKeyPicker(
  config: { url?: string; modelName?: string; id?: string } | null | undefined,
  globalBaseUrl: string,
): boolean {
  const sendPlatform = useOpenRouterSendPlatform();
  const runwareSendPlatform = useSyncExternalStore(subscribeRunwareSendPlatform, getRunwareSendPlatform, getRunwareSendPlatform);
  return useMemo(
    () => shouldShowGatewayKeyPicker(config, globalBaseUrl),
    [config, globalBaseUrl, sendPlatform, runwareSendPlatform],
  );
}

