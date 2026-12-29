import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config/api.manager';
import { ChatModelDropdown } from '../UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { useShowGatewayKeyPicker } from '../../hooks/usePlatformGroupTokens';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { FOCUS_EDIT_DEFAULT_MODEL_ID } from '../../services/focusEditRecognition';


export type FocusEditModeBannerProps = {
    onExit: () => void;
    isDark: boolean;
    chatApiConfigs: ApiConfig[];
    modelId: string;
    platformGroup: string;
    onModelIdChange: (modelId: string) => void;
    onPlatformGroupChange: (group: string) => void;
    /** 与 CanvasWatermark 相同的水印区，用于居中且不额外占行 */
    zoneLeftPx?: number;
    zoneRightPx?: number;
};

const BANNER_SCOPE_ID = 'focus-edit-banner';
const MIN_ZONE_WIDTH = 48;

export function FocusEditModeBanner({
    onExit,
    isDark,
    chatApiConfigs,
    modelId,
    platformGroup,
    onModelIdChange,
    onPlatformGroupChange,
    zoneLeftPx,
    zoneRightPx,
}: FocusEditModeBannerProps) {
    useUiLanguage();
    const [activeDropdown, setActiveDropdown] = useState<{ nodeId: string; type: string } | null>(null);

    const chatModels = useMemo(() => chatApiConfigs.filter((c) => c.type === 'Chat'), [chatApiConfigs]);
    const selectedChatConfig = useMemo(
        () => chatModels.find((c) => c.id === modelId)
            || chatModels.find((c) => c.id === FOCUS_EDIT_DEFAULT_MODEL_ID)
            || chatModels[0],
        [chatModels, modelId],
    );
    const selectedChatModelName = selectedChatConfig?.modelName || modelId;
    const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
    const showPlatformGroupPicker = useShowGatewayKeyPicker(selectedChatConfig, globalBaseUrl);

    if (
        zoneLeftPx == null ||
        zoneRightPx == null ||
        zoneRightPx - zoneLeftPx < MIN_ZONE_WIDTH
    ) {
        return null;
    }

    const centerPx = (zoneLeftPx + zoneRightPx) / 2;
    const maxWidth = zoneRightPx - zoneLeftPx;

    const shellClass = isDark
        ? 'border-white/10 bg-zinc-900/80 text-zinc-200 shadow-[0_8px_24px_rgba(0,0,0,0.45)]'
        : 'border-zinc-200 bg-white/85 text-zinc-800 shadow-[0_8px_24px_rgba(0,0,0,0.08)]';
    const titleClass = isDark ? 'text-cyan-300' : 'text-cyan-700';
    const dividerClass = isDark ? 'bg-white/10' : 'bg-zinc-200';
    const labelClass = isDark ? 'text-zinc-500' : 'text-zinc-400';
    const fieldClass = isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-black/[0.04]';
    const exitClass = isDark
        ? 'text-zinc-400 hover:bg-white/10 hover:text-white'
        : 'text-zinc-500 hover:bg-black/5 hover:text-zinc-900';
    const divider = <span className={`h-4 w-px shrink-0 ${dividerClass}`} aria-hidden />;

    return (
        <div
            className="pointer-events-none fixed top-[10px] z-[10000] flex select-none items-center justify-center text-xs transition-[left,max-width] duration-300"
            style={{ left: centerPx, transform: 'translateX(-50%)', maxWidth }}
            data-focus-edit-mode-banner=""
        >
            <div className={`pointer-events-auto flex h-9 min-w-0 max-w-full items-center gap-1.5 rounded-full border pl-3 pr-1 backdrop-blur-md ${shellClass}`}>
                <span className={`shrink-0 font-semibold tracking-wide ${titleClass}`}>{tUi("焦点编辑")}</span>
                {divider}

                <div className={`flex min-w-0 shrink-0 items-center gap-1 rounded-full pl-2 transition-colors ${fieldClass}`}>
                    <span className={`hidden shrink-0 text-[10px] sm:inline ${labelClass}`}>{tUi("分析模型")}</span>
                    <ChatModelDropdown
                        scopeId={BANNER_SCOPE_ID}
                        dropdownType="focus-edit-chat-model"
                        value={selectedChatConfig?.id || modelId}
                        models={chatModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={onModelIdChange}
                        className="!basis-auto max-w-[min(200px,30vw)]"
                        menuMaxHeight={420}
                        menuPlacement="below"
                        menuAlign="start"
                        buttonVariant="bare"
                        showChannelBar
                        channelKind="chat"
                        logoKind="chat"
                    />
                </div>

                {showPlatformGroupPicker ? (
                    <div className={`flex shrink-0 items-center gap-1 rounded-full pl-2 pr-1 transition-colors ${fieldClass}`}>
                        <span className={`shrink-0 text-[10px] ${labelClass}`}>Key</span>
                        <PlatformGroupPicker
                            platformGroup={platformGroup}
                            modelName={selectedChatModelName}
                            modelId={modelId}
                            modelConfigId={selectedChatConfig?.id}
                            isDark={isDark}
                            onGroupChange={onPlatformGroupChange}
                            compact
                            buttonVariant="bare"
                            className="shrink-0"
                            menuPlacement="below"
                            showModelKeyOption
                        />
                    </div>
                ) : null}

                {divider}
                <button
                    type="button"
                    onClick={onExit}
                    title={tUi("退出")}
                    className={`flex h-7 shrink-0 items-center gap-1 rounded-full border-0 bg-transparent px-2.5 font-medium transition-colors ${exitClass}`}
                >
                    <X size={13} aria-hidden />
                    {tUi("退出")}
                </button>
            </div>
        </div>
    );
}
