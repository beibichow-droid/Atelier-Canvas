import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, RefreshCw, Wallet } from 'lucide-react';
import { METASO_HAPPYWAN_MODEL } from '../../config/api.constants';
import { openProviderWebsite } from '../../features/apiAccess/openProviderWebsite';
import { queryMetasoBalance, resolveMetasoH3Connection } from '../../hooks/useGeneration/metasoH3Service';

const METASO_H3_URL = 'https://metaso.cn/minimax-h3/?s=Madax';

export function MetasoBalanceButton({ modelId = 'minimax-h3-metaso', settings = {} }: { modelId?: string; settings?: Record<string, unknown> }) {
    const [balance, setBalance] = useState<number | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const live = useRef(true);
    const running = useRef(false);
    useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
    const refresh = async () => {
        if (running.current) return;
        running.current = true; setBusy(true); setError('');
        try {
            const value = await queryMetasoBalance(resolveMetasoH3Connection(settings, modelId));
            if (live.current) setBalance(value);
        } catch (e) { if (live.current) { setBalance(null); setError((e as Error).message); } }
        finally { running.current = false; if (live.current) setBusy(false); }
    };
    return <div className="text-[11px] leading-relaxed" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 opacity-80 hover:opacity-100 hover:bg-zinc-500/10 disabled:opacity-40" disabled={busy} onClick={(e) => { e.stopPropagation(); void refresh(); }}>
                <Wallet size={12} aria-hidden />
                {busy ? '查询中…' : balance === null ? '查询秘塔余额' : `余额 ${balance.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} 积分 · 刷新`}
                {balance !== null && <RefreshCw size={11} aria-hidden />}
            </button>
            <a href={METASO_H3_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md bg-[#e9e9e6] px-2.5 py-1.5 font-medium text-[#252525] no-underline hover:opacity-85" onClick={(e) => {
                e.preventDefault(); e.stopPropagation(); setError('');
                void openProviderWebsite(METASO_H3_URL).catch(() => { if (live.current) setError('无法打开官网，请稍后重试。'); });
            }}>{modelId === METASO_HAPPYWAN_MODEL.id ? '前往秘塔' : '前往秘塔 · 体验 H3'}<ArrowUpRight size={12} aria-hidden /></a>
        </div>
        {error && <p role="alert" className="mt-1 px-2 text-red-400 break-words">{error}</p>}
    </div>;
}
