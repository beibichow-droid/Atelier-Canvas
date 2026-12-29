/** 模型接口配置 → 工具：Codex 账号与生图连接。 */
import React, { useCallback, useEffect, useState } from 'react';
import { SettingsPreferenceRow } from '../settings/SettingsPreferenceRow';
import {
  CODEX_IMAGE_CONNECTION_CHANGED_EVENT,
  getCachedCodexImageConnectionStatus,
  probeCodexImageConnection,
  type CodexImageConnectionStatus,
} from '../../utils/codexImageConnection';
import { CODEX_CHAT_MODELS, useCodexChatCatalog } from '../../utils/codexChat';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CodexLocalBridgeToolCardProps {
  isDark: boolean;
}

export const CodexLocalBridgeToolCard: React.FC<CodexLocalBridgeToolCardProps> = () => {
    useUiLanguage();
  const desktop = isTauriEnvironment();
  const [status, setStatus] = useState<CodexImageConnectionStatus | null>(
    getCachedCodexImageConnectionStatus(),
  );
  const [loading, setLoading] = useState(false);
  const { catalog, error: chatError, loading: chatLoading, refresh: refreshChat } = useCodexChatCatalog(desktop);
  const chatCount = CODEX_CHAT_MODELS.filter((model) => catalog?.models.some((item) => item.model === model.modelName)).length;
  const chatReady = Boolean(catalog?.connected && chatCount);
  const busy = loading || chatLoading;

  const refresh = useCallback(async (force = false) => {
    if (!desktop) return;
    setLoading(true);
    if (force) refreshChat();
    try {
      setStatus(await probeCodexImageConnection(force));
    } finally {
      setLoading(false);
    }
  }, [desktop, refreshChat]);

  useEffect(() => {
    const handleStatus = (event: Event) => {
      setStatus((event as CustomEvent<CodexImageConnectionStatus>).detail);
    };
    window.addEventListener(CODEX_IMAGE_CONNECTION_CHANGED_EVENT, handleStatus);
    void refresh();
    return () => window.removeEventListener(CODEX_IMAGE_CONNECTION_CHANGED_EVENT, handleStatus);
  }, [refresh]);

  const connected = status?.accountConnected === true;
  const imagegenReady = status?.imagegenAvailable === true;
  const ready = connected && imagegenReady && chatReady;
  const summary = chatError
    || [status?.message, chatLoading && !catalog ? '正在检测 Chat…' : catalog?.connected ? `${chatCount} 个 Chat 模型可用` : desktop ? 'Chat 未连接' : null]
      .filter(Boolean)
      .join(' · ');

  return (
    <div className="canvas-tool-sheet">
      <SettingsPreferenceRow
        title={tUi("Codex 账号")}
        description={loading && !status ? tUi("检测中…") : connected ? tUi("{0} 已连接", status?.authMode || 'Codex') : tUi("未连接")}
      />
      <SettingsPreferenceRow
        title={tUi("生图通道")}
        description={imagegenReady ? tUi("可用") : tUi("不可用")}
      />
      <SettingsPreferenceRow
        title={tUi("连接状态")}
        description={ready ? tUi("可从画布发送生图与 Chat。") : desktop ? tUi("请先确认 Codex 生图与 Chat 均已连接。") : tUi("仅桌面端可检测。")}
        action={
          <button
            type="button"
            onClick={() => void refresh(true)}
            disabled={busy || !desktop}
            className="settings-pill-btn"
            title={tUi("同时检测 Codex 生图与 Chat 连接")}
          >
            {busy ? tUi("检测中…") : tUi("检测连接")}
          </button>
        }
      />
      <SettingsPreferenceRow
        title={tUi("检测结果")}
        description={busy && !status && !catalog ? tUi("检测中…") : summary || tUi("检测会同时确认生图与 Chat 通道。账号用量请以 Codex 客户端为准。")}
      />
    </div>
  );
};
