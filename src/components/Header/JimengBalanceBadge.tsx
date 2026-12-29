import { memo, useEffect, useState } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import { canUseJimengCli } from '../../utils/jimengCliUrl';
import { getJimengCanvasAccountSnapshot, JIMENG_CANVAS_ACCOUNT_CHANGED, requestJimengCanvasAccount } from '../../utils/jimengCanvasAccount';
import { useHideJimengNavBalance } from '../../utils/platformBalanceVisibility';

export const JimengBalanceBadge = memo(function JimengBalanceBadge({ isDark, compact = false }: { isDark: boolean; compact?: boolean }) {
    const { hideJimengNavBalance } = useHideJimengNavBalance();
    const [account, setAccount] = useState(getJimengCanvasAccountSnapshot);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const refresh = async () => {
        setLoading(true);
        try { await requestJimengCanvasAccount('status'); setError(''); }
        catch (e) { setError(e instanceof Error ? e.message : String(e)); }
        finally { setLoading(false); }
    };
    useEffect(() => {
        const update = () => setAccount(getJimengCanvasAccountSnapshot());
        update();
        window.addEventListener(JIMENG_CANVAS_ACCOUNT_CHANGED, update);
        return () => window.removeEventListener(JIMENG_CANVAS_ACCOUNT_CHANGED, update);
    }, []);
    useEffect(() => {
        if (hideJimengNavBalance || !canUseJimengCli()) return;
        const check = () => { if (document.visibilityState !== 'hidden') void refresh(); };
        check();
        const timer = window.setInterval(check, 60000);
        window.addEventListener('focus', check);
        return () => { window.clearInterval(timer); window.removeEventListener('focus', check); };
    }, [hideJimengNavBalance]);
    if (hideJimengNavBalance || !canUseJimengCli()) return null;
    const balance = account?.credits?.available ?? account?.availableCredits ?? '--';
    return <button type="button" disabled={loading} aria-label={`即梦积分 ${balance}，点击刷新`}
        title={error || `即梦积分：${balance} · 点击刷新`}
        onClick={e => { e.stopPropagation(); void refresh(); }}
        className={`flex items-center gap-1 ${compact ? 'px-1.5 py-0.5' : 'px-2 py-1'} rounded-lg text-xs font-medium transition-colors border-0 bg-transparent ${isDark ? 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]' : 'text-zinc-600 hover:text-zinc-800 hover:bg-zinc-900/[0.04]'}`}>
        <Sparkles size={14} /><span>即梦</span><span className="tabular-nums">{balance}</span>
        {loading && <RefreshCw size={12} className="animate-spin opacity-60" />}
    </button>;
});
