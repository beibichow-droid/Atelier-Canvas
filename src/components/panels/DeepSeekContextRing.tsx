import React from 'react';
import {
    DEEPSEEK_OFFICIAL_CONTEXT_TOKENS,
    formatDeepSeekTokenCount,
    type DeepSeekOfficialContextUsage,
} from '../../utils/deepseekOfficial';

type Props = {
    usage?: DeepSeekOfficialContextUsage | null;
    isDark?: boolean;
    emptyTitle?: string;
};

export function DeepSeekContextRing({ usage, isDark, emptyTitle }: Props) {
    const used = Math.max(0, usage?.promptTokens ?? 0);
    const hit = Math.max(0, usage?.cacheHitTokens ?? 0);
    const limit = DEEPSEEK_OFFICIAL_CONTEXT_TOKENS;
    const ratio = Math.min(1, used / limit);
    const r = 7;
    const c = 2 * Math.PI * r;
    const title = used
        ? `上下文 ${formatDeepSeekTokenCount(used)} / 1M${hit ? ` · 缓存命中 ${formatDeepSeekTokenCount(hit)}` : ''}`
        : (emptyTitle || '官方 DeepSeek 全量回读 · 上下文 1M');

    return (
        <span
            className={`sketch-deepseek-context-ring ${isDark ? 'is-dark' : ''}`}
            title={title}
            aria-label={title}
        >
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
                <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth="2" />
                <circle
                    cx="9"
                    cy="9"
                    r={r}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray={`${(c * ratio).toFixed(2)} ${c.toFixed(2)}`}
                    transform="rotate(-90 9 9)"
                />
            </svg>
        </span>
    );
}
