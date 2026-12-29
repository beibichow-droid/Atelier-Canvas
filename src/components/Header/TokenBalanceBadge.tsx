import React, { forwardRef, memo, useEffect, useState } from 'react';
import { RefreshCcw, Zap } from 'lucide-react';
import { usePlatformQuota } from '../../hooks/usePlatformQuota';
import { loadHideNavBalance, HIDE_NAV_BALANCE_CHANGED_EVENT } from '../../utils/platformBalanceVisibility';

type Props = {
  isDark: boolean;
  compact?: boolean;
  onClick?: () => void;
};

function normalizeBalance(v: number): number {
  if (v > 1_000_000) return v / 500_000;
  return v;
}

function formatBalance(v: number, credits = false): string {
  const normalized = credits ? v : normalizeBalance(v);
  if (normalized < 10_000) return normalized.toFixed(2);

  if (!Number.isFinite(normalized)) return '--';
  if (normalized >= 1_000_000) return `${(normalized / 1_000_000).toFixed(2)}M`;
  if (normalized >= 10_000) return `${(normalized / 10_000).toFixed(2)}W`;
  if (!Number.isFinite(v)) return '--';
  return normalized.toFixed(2);
}

const TokenBalanceBadgeComponent = forwardRef<HTMLButtonElement, Props>(
  function TokenBalanceBadgeComponent({ isDark, compact = false, onClick }, ref) {
  const [hidden, setHidden] = useState(() => loadHideNavBalance());
  const { loading, error, balance, balanceIsCredits, balanceTokenPresent, displayName, systemTokenPresent, userIdPresent } = usePlatformQuota();

  useEffect(() => {
    const onChanged = () => setHidden(loadHideNavBalance());
    window.addEventListener(HIDE_NAV_BALANCE_CHANGED_EVENT, onChanged as EventListener);
    return () => window.removeEventListener(HIDE_NAV_BALANCE_CHANGED_EVENT, onChanged as EventListener);
  }, []);

  if (hidden || (balanceIsCredits ? !balanceTokenPresent : (!systemTokenPresent || !userIdPresent))) return null;

  const balanceText = typeof balance === 'number' ? formatBalance(balance, balanceIsCredits) : '--';
  const title =
    error ||
    (displayName ? `${displayName} · 余额=${balance ?? '--'}` : `余额=${balance ?? '--'}`);

  return (
    <button
      ref={ref}
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick?.();
      }}
      className={`flex items-center gap-1 ${compact ? 'px-1.5 py-0.5' : 'px-2 py-1'} rounded-lg text-xs font-medium transition-colors border-0 bg-transparent ${
        isDark
          ? 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
          : 'text-zinc-600 hover:text-zinc-800 hover:bg-zinc-900/[0.04]'
      }`}
      title={title}
    >
      <Zap size={14} strokeWidth={2} className="shrink-0" />
      <span className={`tabular-nums ${loading ? 'opacity-70' : ''}`}>{balanceText}</span>
      {loading && <RefreshCcw size={12} className="opacity-60 animate-spin" />}
    </button>
  );
  },
);

export const TokenBalanceBadge = memo(TokenBalanceBadgeComponent);
