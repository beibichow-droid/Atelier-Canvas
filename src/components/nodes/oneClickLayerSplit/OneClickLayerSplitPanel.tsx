import { useMemo, useState } from 'react';
import { Layers2, Loader2 } from 'lucide-react';
import { apiConfigManager } from '../../../config';
import { ChatModelDropdown } from '../../UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../UI/PlatformGroupPicker';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../../hooks/usePlatformGroupTokens';
import { LayerSplitMarqueeOverlay } from '../layerSplit/LayerSplitPanel';
import {
    ONE_CLICK_LAYER_MAX,
    ONE_CLICK_LAYER_MIN,
} from '../../../utils/oneClickLayerSplit';
import type { OneClickLayerSplitSession } from './useOneClickLayerSplit';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


const BUILTIN_OPTION_IDS = new Set(['text', 'character', 'background']);

export function OneClickLayerSplitMenuItem({
    active = false,
    processing = false,
    onOpen,
    menuItemClass,
}: {
    active?: boolean;
    processing?: boolean;
    onOpen: () => void;
    menuItemClass: (active?: boolean) => string;
}) {
    useUiLanguage();
    return (
        <button
            type="button"
            disabled={processing}
            className={menuItemClass(active)}
            onClick={(event) => {
                event.stopPropagation();
                if (processing) return;
                onOpen();
            }}
        >
            {processing ? <Loader2 size={14} className="shrink-0 animate-spin" /> : <Layers2 size={14} className="shrink-0" />}
            <span className="flex-1">{processing ? tUi("一键分层中…") : active ? tUi("关闭一键分层") : tUi("一键分层")}</span>
        </button>
    );
}

function enabledModels(type: 'Image' | 'Chat') {
    return apiConfigManager.getConfigsByType(type).filter((config) => config.enabled !== false);
}

export function OneClickLayerSplitPanel({
    session,
    isDark,
}: {
    session: OneClickLayerSplitSession;
    isDark: boolean;
}) {
    useUiLanguage();
    const {
        mode,
        layerCount,
        splitOptions,
        regions,
        isPicking,
        isSubmitting,
        status,
        cutoutMode,
        imageModelId,
        chatModelId,
        imagePlatformGroup,
        chatPlatformGroup,
        setMode,
        setLayerCount,
        setCutoutMode,
        setImageModelId,
        setChatModelId,
        setImagePlatformGroup,
        setChatPlatformGroup,
        setPicking,
        toggleOption,
        addOption,
        removeOption,
        removeRegion,
        submit,
        exit,
    } = session;
    const [customLabel, setCustomLabel] = useState('');
    const [openModelMenu, setOpenModelMenu] = useState<string | null>(null);
    const imageModels = useMemo(() => enabledModels('Image'), [isSubmitting]);
    const chatModels = useMemo(() => enabledModels('Chat'), [isSubmitting]);
    const imageValue = imageModels.some((model) => model.id === imageModelId) ? imageModelId : imageModels[0]?.id || '';
    const chatValue = chatModels.some((model) => model.id === chatModelId) ? chatModelId : chatModels[0]?.id || '';
    const imageConfig = imageModels.find((model) => model.id === imageValue);
    const chatConfig = chatModels.find((model) => model.id === chatValue);
    const globalBase = apiConfigManager.getGlobalBaseUrl();
    useOpenRouterSendPlatform();
    const showImageKey = Boolean(imageConfig && shouldShowGatewayKeyPicker(imageConfig, globalBase));
    const showChatKey = Boolean(chatConfig && shouldShowGatewayKeyPicker(chatConfig, globalBase));
    const plannedCount = mode === 'auto' ? layerCount : mode === 'options' ? splitOptions.filter((option) => option.selected).length : regions.length;
    const modelMenu = openModelMenu ? { nodeId: 'one-click-layer', type: openModelMenu } : null;

    return (
        <div
            data-testid="one-click-layer-panel"
            data-one-click-layer-panel
            className={`nodrag nowheel pointer-events-auto flex w-[300px] flex-col gap-3 rounded-xl border p-3 shadow-lg ${
                isDark ? 'border-white/10 bg-[#1c1c1e] text-zinc-100' : 'border-zinc-200 bg-white text-zinc-900'
            }`}
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
            }}
        >
            <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">{tUi("一键分层")}</span>
                <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{plannedCount}{tUi(" 层")}</span>
            </div>
            <div className={`grid grid-cols-3 gap-[3px] rounded-xl p-[3px] ${isDark ? 'bg-black/40' : 'bg-zinc-100'}`}>
                {(
                    [
                        ['auto', '自动'],
                        ['options', '选项'],
                        ['regions', '框选'],
                    ] as const
                ).map(([id, label]) => (
                    <button
                        key={id}
                        type="button"
                        disabled={isSubmitting}
                        aria-pressed={mode === id}
                        onClick={() => setMode(id)}
                        className={`h-8 rounded-[10px] text-xs font-semibold disabled:opacity-50 ${
                            mode === id
                                ? isDark
                                    ? 'bg-white/[0.13] text-white'
                                    : 'bg-white text-zinc-900 shadow-sm'
                                : isDark
                                  ? 'text-zinc-500'
                                  : 'text-zinc-400'
                        }`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            {mode === 'auto' ? (
                <label className="flex items-center gap-2 text-xs">
                    <span className={isDark ? 'text-zinc-400' : 'text-zinc-500'}>{tUi("图层数量")}</span>
                    <input
                        type="range"
                        min={ONE_CLICK_LAYER_MIN}
                        max={ONE_CLICK_LAYER_MAX}
                        step={1}
                        value={layerCount}
                        disabled={isSubmitting}
                        onChange={(event) => setLayerCount(Number(event.target.value))}
                        className="min-w-0 flex-1"
                    />
                    <span className="w-8 text-right">{layerCount}</span>
                </label>
            ) : null}

            {mode === 'options' ? (
                <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap gap-1.5">
                        {splitOptions.map((option) => (
                            <button
                                key={option.id}
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => toggleOption(option.id)}
                                className={`flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs ${
                                    option.selected
                                        ? isDark
                                            ? 'border-white/40 bg-white/10'
                                            : 'border-zinc-900 bg-zinc-100'
                                        : isDark
                                          ? 'border-white/10 text-zinc-400'
                                          : 'border-zinc-200 text-zinc-500'
                                }`}
                            >
                                {tUi(option.label)}
                                {!BUILTIN_OPTION_IDS.has(option.id) ? (
                                    <span
                                        role="button"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            removeOption(option.id);
                                        }}
                                    >
                                        ×
                                    </span>
                                ) : null}
                            </button>
                        ))}
                    </div>
                    <form
                        className="flex gap-1.5"
                        onSubmit={(event) => {
                            event.preventDefault();
                            addOption(customLabel);
                            setCustomLabel('');
                        }}
                    >
                        <input
                            value={customLabel}
                            disabled={isSubmitting}
                            onChange={(event) => setCustomLabel(event.target.value)}
                            placeholder={tUi("其他提取内容")}
                            className={`h-8 min-w-0 flex-1 rounded-lg border px-2 text-xs outline-none ${
                                isDark ? 'border-white/10 bg-black/30' : 'border-zinc-200 bg-zinc-50'
                            }`}
                        />
                        <button type="submit" disabled={isSubmitting || !customLabel.trim()} className="h-8 rounded-lg px-2 text-xs disabled:opacity-40">
                            {tUi("添加")}</button>
                    </form>
                </div>
            ) : null}

            {mode === 'regions' ? (
                <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                        <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => setPicking(!isPicking)}
                            className={`h-8 rounded-full border px-3 text-xs ${
                                isPicking
                                    ? isDark
                                        ? 'border-white/40 bg-white/10'
                                        : 'border-zinc-900 bg-zinc-100'
                                    : isDark
                                      ? 'border-white/10'
                                      : 'border-zinc-200'
                            }`}
                        >
                            {isPicking ? tUi("停止框选") : tUi("框选内容")}
                        </button>
                        <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi("在图片上拖出红框")}</span>
                    </div>
                    {regions.map((region, index) => (
                        <div key={region.refId} className={`flex h-8 items-center justify-between rounded-lg border px-2 text-xs ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
                            <span>{tUi("框选 ")}{index + 1}</span>
                            <button type="button" disabled={isSubmitting} onClick={() => removeRegion(region.refId)}>
                                ×
                            </button>
                        </div>
                    ))}
                </div>
            ) : null}

            <div className={`grid grid-cols-2 gap-[3px] rounded-xl p-[3px] ${isDark ? 'bg-black/40' : 'bg-zinc-100'}`}>
                {(
                    [
                        ['subject', '主体优先'],
                        ['effect', '特效优先'],
                    ] as const
                ).map(([id, label]) => (
                    <button
                        key={id}
                        type="button"
                        disabled={isSubmitting}
                        aria-pressed={cutoutMode === id}
                        onClick={() => setCutoutMode(id)}
                        className={`h-8 rounded-[10px] text-xs font-semibold disabled:opacity-50 ${
                            cutoutMode === id
                                ? isDark
                                    ? 'bg-white/[0.13] text-white'
                                    : 'bg-white text-zinc-900 shadow-sm'
                                : isDark
                                  ? 'text-zinc-500'
                                  : 'text-zinc-400'
                        }`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            <div className="flex items-center gap-2 text-xs">
                <span className={`w-8 shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi("绘画")}</span>
                <ChatModelDropdown
                    scopeId="one-click-layer"
                    dropdownType="one-click-image"
                    value={imageValue}
                    models={imageModels}
                    isDark={isDark}
                    activeDropdown={modelMenu}
                    setActiveDropdown={(next) => {
                        const resolved = typeof next === 'function' ? next(modelMenu) : next;
                        setOpenModelMenu(resolved?.type ?? null);
                    }}
                    onSelect={setImageModelId}
                    disabled={isSubmitting}
                    showChannelBar
                    channelKind="gen"
                    logoKind="image"
                    menuPlacement="below"
                    menuAlign="end"
                    menuZIndex={12000}
                    buttonVariant="transparent"
                />
            </div>
            {showImageKey ? (
                <div className="flex items-center gap-2 pl-10">
                    <PlatformGroupPicker
                        platformGroup={imagePlatformGroup || PLATFORM_GROUP_AUTO}
                        modelId={imageValue}
                        modelConfigId={imageValue}
                        modelName={imageConfig?.modelName || imageValue}
                        isDark={isDark}
                        compact
                        buttonVariant="square"
                        plainTextButtonLabel
                        menuPlacement="below"
                        showModelKeyOption
                        persistModelSettings={false}
                        onGroupChange={setImagePlatformGroup}
                    />
                </div>
            ) : null}
            {mode === 'auto' ? (
                <>
                <div className="flex items-center gap-2 text-xs">
                    <span className={`w-8 shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi("看图")}</span>
                    <ChatModelDropdown
                        scopeId="one-click-layer"
                        dropdownType="one-click-chat"
                        value={chatValue}
                        models={chatModels}
                        isDark={isDark}
                        activeDropdown={modelMenu}
                        setActiveDropdown={(next) => {
                            const resolved = typeof next === 'function' ? next(modelMenu) : next;
                            setOpenModelMenu(resolved?.type ?? null);
                        }}
                        onSelect={setChatModelId}
                        disabled={isSubmitting}
                        showChannelBar
                        channelKind="chat"
                        logoKind="chat"
                        menuPlacement="below"
                        menuAlign="end"
                        menuZIndex={12000}
                        buttonVariant="transparent"
                    />
                </div>
                {showChatKey ? (
                    <div className="flex items-center gap-2 pl-10">
                        <PlatformGroupPicker
                            platformGroup={chatPlatformGroup || PLATFORM_GROUP_AUTO}
                            modelId={chatValue}
                            modelConfigId={chatValue}
                            modelName={chatConfig?.modelName || chatValue}
                            isDark={isDark}
                            compact
                            buttonVariant="square"
                            plainTextButtonLabel
                            menuPlacement="below"
                            showModelKeyOption
                            persistModelSettings={false}
                            onGroupChange={setChatPlatformGroup}
                        />
                    </div>
                ) : null}
                </>
            ) : null}

            <p className={`text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                {cutoutMode === 'subject' ? tUi("主体优先：本地抠图后再收边") : tUi("特效优先：按亮度保留光效和软边")}
            </p>
            <p className={`min-h-4 text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {status || tUi("先规划图层，再逐层图生图并抠成透明 PNG")}
            </p>
            <div className="flex gap-2">
                <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => exit()}
                    className={`h-9 flex-1 rounded-lg border text-xs ${isDark ? 'border-white/10' : 'border-zinc-200'}`}
                >
                    {tUi("取消")}</button>
                <button
                    type="button"
                    disabled={isSubmitting || plannedCount < 1}
                    onClick={() => void submit()}
                    className={`h-9 flex-1 rounded-lg text-xs font-medium disabled:opacity-50 ${isDark ? 'bg-white text-zinc-900' : 'bg-zinc-900 text-white'}`}
                >
                    {isSubmitting ? tUi("分层中…") : tUi("运行 {0} 层", plannedCount)}
                </button>
            </div>
        </div>
    );
}

export function OneClickLayerSplitOverlay({
    session,
    className,
}: {
    session: OneClickLayerSplitSession;
    className?: string;
}) {
    useUiLanguage();
    if (session.mode !== 'regions') return null;
    return (
        <LayerSplitMarqueeOverlay
            className={className}
            regions={session.regions}
            isPicking={session.isPicking}
            onRegionAdd={(bbox) => {
                session.addRegion(bbox);
            }}
        />
    );
}
