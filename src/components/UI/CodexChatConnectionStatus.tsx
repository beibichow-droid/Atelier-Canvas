import React from 'react';
import { CODEX_CHAT_MODELS, useCodexChatCatalog } from '../../utils/codexChat';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function CodexChatConnectionStatus({ modelId, showRefresh = false, isDark = false }: { modelId?: string; showRefresh?: boolean; isDark?: boolean }) {
    useUiLanguage();
    const { catalog, error, loading, refresh } = useCodexChatCatalog(true);
    const available = CODEX_CHAT_MODELS.filter((model) => catalog?.models.some((item) => item.model === model.modelName));
    const ready = Boolean(catalog?.connected && (modelId ? available.some((m) => m.id === modelId) : available.length));
    const label = error || (loading ? '正在检测 Chat 连接…' : !catalog?.connected ? 'Chat 未连接，请先在 Codex 登录'
        : !ready ? '当前 Codex 未提供所选 Chat 模型，请更新 Codex'
        : `Chat 已连接 · ${catalog.authMode === 'chatgpt' ? 'ChatGPT 账号' : 'Codex 账号'} · ${available.length} 个模型可用`);
    return <div className="flex items-center justify-between gap-2 text-[10px]" data-codex-chat-status>
        <span className={ready && !error ? 'text-emerald-500' : 'text-zinc-400'}>{label}</span>
        {showRefresh && <button type="button" disabled={loading} onClick={refresh} className={`sketch-button sketch-button-primary sketch-button-xs shrink-0${isDark ? ' sketch-button-dark' : ''}`}>{tUi("检测 Chat 连接")}</button>}
    </div>;
}
