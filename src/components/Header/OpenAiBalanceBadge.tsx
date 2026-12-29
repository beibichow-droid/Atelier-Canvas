import { memo, useEffect, useState } from 'react';
import { getChatModelLogoUrl } from '../../utils/chatModelLogo';
import { useHideOpenAiNavBalance } from '../../utils/platformBalanceVisibility';
import { loadOpenAiWebsiteBilling, OPENAI_WEBSITE_BILLING_EVENT, resumeOpenAiWebsiteBilling } from '../../utils/openAiWebsiteBilling';
import { openCanvasFeatureSettings } from '../canvasFeatures/canvasFeatureTools';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

export const OpenAiBalanceBadge = memo(function OpenAiBalanceBadge({ isDark, compact = false }: { isDark: boolean; compact?: boolean }) {
    useUiLanguage();
    const { hideOpenAiNavBalance } = useHideOpenAiNavBalance();
    const [state, setState] = useState(loadOpenAiWebsiteBilling);
    useEffect(() => {
        const update = () => setState(loadOpenAiWebsiteBilling());
        const resume = () => { resumeOpenAiWebsiteBilling(); update(); };
        window.addEventListener(OPENAI_WEBSITE_BILLING_EVENT, update);
        window.addEventListener('storage', resume);
        window.addEventListener('focus', resume);
        resume();
        return () => {
            window.removeEventListener(OPENAI_WEBSITE_BILLING_EVENT, update);
            window.removeEventListener('storage', resume);
            window.removeEventListener('focus', resume);
        };
    }, []);
    if (hideOpenAiNavBalance) return null;
    const amount = state.snapshot ? `$${state.snapshot.balance.toFixed(2)}` : '—';
    const detail = state.snapshot ? `${tUi('官网余额')} · ${new Date(state.snapshot.checkedAt).toLocaleString()}` : tUi('登录 OpenAI 后同步官网余额');
    const hint = state.error || (state.remaining ? tUi('等待官网余额同步') : '');
    return <button type="button" data-openai-balance="" onClick={e => { e.stopPropagation(); openCanvasFeatureSettings('openai'); }}
        aria-label={`OpenAI ${amount}，${tUi('打开额度设置')}`}
        title={`${detail}${hint ? `\n${hint}` : ''}`}
        className={`flex shrink-0 items-center gap-1.5 rounded-lg ${compact ? 'px-1.5 py-0.5' : 'px-2 py-1'} text-xs transition-colors ${isDark ? 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]' : 'text-zinc-600 hover:text-zinc-800 hover:bg-zinc-900/[0.04]'}`}>
        <img src={getChatModelLogoUrl('openai', isDark) || undefined} alt="" width={15} height={15} className="shrink-0 object-contain" /><span className="tabular-nums">{amount}</span>
    </button>;
});
