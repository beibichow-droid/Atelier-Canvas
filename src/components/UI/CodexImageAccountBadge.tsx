import React, { useEffect, useState } from 'react';
import { CircleUserRound, Loader2 } from 'lucide-react';
import {
    CODEX_IMAGE_CONNECTION_CHANGED_EVENT,
    getCachedCodexImageConnectionStatus,
    probeCodexImageConnection,
    type CodexImageConnectionStatus,
} from '../../utils/codexImageConnection';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function CodexImageAccountBadge({ isDark }: { isDark: boolean }) {
    useUiLanguage();
    const [status, setStatus] = useState<CodexImageConnectionStatus | null>(
        getCachedCodexImageConnectionStatus(),
    );
    const [loading, setLoading] = useState(!status);

    useEffect(() => {
        const handleStatus = (event: Event) => {
            setStatus((event as CustomEvent<CodexImageConnectionStatus>).detail);
            setLoading(false);
        };
        window.addEventListener(CODEX_IMAGE_CONNECTION_CHANGED_EVENT, handleStatus);
        void probeCodexImageConnection().then((next) => {
            setStatus(next);
            setLoading(false);
        });
        return () => window.removeEventListener(CODEX_IMAGE_CONNECTION_CHANGED_EVENT, handleStatus);
    }, []);

    const label = loading
        ? '检测 Codex'
        : status?.ok
          ? `${status.authMode || 'Codex'} 已连接`
          : 'Codex 未连接';
    const title = status?.ok
        ? `${status.message}。Codex SDK 暂不提供账号余额读取接口。`
        : status?.message || '正在检测 Codex 账号与生图能力';

    return (
        <button
            type="button"
            title={title}
            onClick={(event) => {
                event.stopPropagation();
                setLoading(true);
                void probeCodexImageConnection(true).finally(() => setLoading(false));
            }}
            onMouseDown={(event) => event.stopPropagation()}
            className={`node-dropdown-button flex shrink-0 items-center gap-1 rounded border px-2 py-1 text-[10px] whitespace-nowrap ${
                isDark
                    ? 'border-white/30 bg-transparent text-white hover:bg-white/5'
                    : 'border-gray-300 bg-transparent text-gray-900 hover:bg-black/5'
            }`}
        >
            {loading ? (
                <Loader2 size={11} className="animate-spin" />
            ) : (
                <CircleUserRound size={11} className={status?.ok ? 'text-emerald-500' : 'text-zinc-500'} />
            )}
            <span>{tUi(label)}</span>
        </button>
    );
}
