import { useCallback, useEffect, useState } from 'react';

/** 平台 API 令牌：顶栏余额 */
export const HIDE_NAV_BALANCE_STORAGE_KEY = 'qiaodoumayi_hide_nav_balance';
export const HIDE_NAV_BALANCE_CHANGED_EVENT = 'qiaodoumayi_hide_nav_balance_changed';

/** 即梦 CLI：顶栏积分 */
export const HIDE_JIMENG_NAV_BALANCE_STORAGE_KEY = 'qiaodoumayi_hide_jimeng_nav_balance';
export const HIDE_JIMENG_NAV_BALANCE_CHANGED_EVENT = 'qiaodoumayi_hide_jimeng_nav_balance_changed';

const HIDE_OPENAI_NAV_BALANCE_STORAGE_KEY = 'qiaodoumayi_hide_openai_nav_balance';
const HIDE_OPENAI_NAV_BALANCE_CHANGED_EVENT = 'qiaodoumayi_hide_openai_nav_balance_changed';
const loadHideOpenAiNavBalance = () => loadFlag(HIDE_OPENAI_NAV_BALANCE_STORAGE_KEY);
const saveHideOpenAiNavBalance = (hide: boolean) => saveFlag(HIDE_OPENAI_NAV_BALANCE_STORAGE_KEY, HIDE_OPENAI_NAV_BALANCE_CHANGED_EVENT, hide);

const HIDE_GOOGLE_NAV_BALANCE_STORAGE_KEY = 'qiaodoumayi_hide_google_nav_balance';
const HIDE_GOOGLE_NAV_BALANCE_CHANGED_EVENT = 'qiaodoumayi_hide_google_nav_balance_changed';
const loadHideGoogleNavBalance = () => loadFlag(HIDE_GOOGLE_NAV_BALANCE_STORAGE_KEY);
const saveHideGoogleNavBalance = (hide: boolean) => saveFlag(HIDE_GOOGLE_NAV_BALANCE_STORAGE_KEY, HIDE_GOOGLE_NAV_BALANCE_CHANGED_EVENT, hide);

function loadFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function saveFlag(key: string, eventName: string, hide: boolean): void {
  try {
    localStorage.setItem(key, hide ? '1' : '0');
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent(eventName));
}

export function loadHideNavBalance(): boolean {
  return loadFlag(HIDE_NAV_BALANCE_STORAGE_KEY);
}

export function saveHideNavBalance(hide: boolean): void {
  saveFlag(HIDE_NAV_BALANCE_STORAGE_KEY, HIDE_NAV_BALANCE_CHANGED_EVENT, hide);
}

export function loadHideJimengNavBalance(): boolean {
  return loadFlag(HIDE_JIMENG_NAV_BALANCE_STORAGE_KEY);
}

export function saveHideJimengNavBalance(hide: boolean): void {
  saveFlag(HIDE_JIMENG_NAV_BALANCE_STORAGE_KEY, HIDE_JIMENG_NAV_BALANCE_CHANGED_EVENT, hide);
}

function useHideFlag(
  load: () => boolean,
  save: (hide: boolean) => void,
  eventName: string,
): [boolean, (hide: boolean) => void] {
  const [hidden, setHidden] = useState(load);

  useEffect(() => {
    const onChanged = () => setHidden(load());
    window.addEventListener(eventName, onChanged as EventListener);
    return () => window.removeEventListener(eventName, onChanged as EventListener);
  }, [eventName, load]);

  const setHide = useCallback(
    (hide: boolean) => {
      save(hide);
      setHidden(hide);
    },
    [save],
  );

  return [hidden, setHide];
}

/** 隐藏顶栏「平台令牌」余额 */
export function useHideNavBalance(): {
  hideNavBalance: boolean;
  setHideNavBalance: (hide: boolean) => void;
} {
  const [hideNavBalance, setHideNavBalance] = useHideFlag(
    loadHideNavBalance,
    saveHideNavBalance,
    HIDE_NAV_BALANCE_CHANGED_EVENT,
  );
  return { hideNavBalance, setHideNavBalance };
}

/** 隐藏顶栏「即梦」积分 */
export function useHideJimengNavBalance(): {
  hideJimengNavBalance: boolean;
  setHideJimengNavBalance: (hide: boolean) => void;
} {
  const [hideJimengNavBalance, setHideJimengNavBalance] = useHideFlag(
    loadHideJimengNavBalance,
    saveHideJimengNavBalance,
    HIDE_JIMENG_NAV_BALANCE_CHANGED_EVENT,
  );
  return { hideJimengNavBalance, setHideJimengNavBalance };
}

export function useHideOpenAiNavBalance() {
  const [hideOpenAiNavBalance, setHideOpenAiNavBalance] = useHideFlag(
    loadHideOpenAiNavBalance, saveHideOpenAiNavBalance, HIDE_OPENAI_NAV_BALANCE_CHANGED_EVENT,
  );
  return { hideOpenAiNavBalance, setHideOpenAiNavBalance };
}

export function useHideGoogleNavBalance() {
  const [hideGoogleNavBalance, setHideGoogleNavBalance] = useHideFlag(
    loadHideGoogleNavBalance, saveHideGoogleNavBalance, HIDE_GOOGLE_NAV_BALANCE_CHANGED_EVENT,
  );
  return { hideGoogleNavBalance, setHideGoogleNavBalance };
}
