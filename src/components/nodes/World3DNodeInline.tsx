import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Boxes, MoreHorizontal, X } from 'lucide-react';
import { apiConfigManager } from '../../config/api.manager';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, Connection, ViewState } from '../../types';
import { isGenPromptRefFloatingTarget } from '../UI/PromptTextareaWithAssetAtMention';
import { GenNodePortalDropdownMenu } from '../UI/GenNodePortalDropdownMenu';
import { PromptEnhanceControl } from '../UI/PromptEnhanceControl';
import { GenModelPicker } from './genImageVideo/GenModelPicker';
import { useGenModelChannelFilter, useRestoreModelChannelOnOpen } from './genImageVideo/useGenModelChannelFilter';
import { GEN_MODEL_CHANNEL_TABS, resolveGenModelChannel } from '../../utils/genModelChannel';
import { useModelListDisplay } from '../../hooks/useModelListDisplay';
import { DROPDOWN_OPTION_KEY_ATTR, DROPDOWN_OPTION_SELECTED_ATTR } from '../../utils/dropdownScrollToSelected';
import { CanvasReferencePickerButton } from './genImageVideo/CanvasReferencePickerButton';
import { PromptInputWithTags } from './genImageVideo/PromptInputWithTags';
import { isPromptComposerPopupEventTarget, PromptComposerPopup } from './PromptComposerPopup';
import { usePromptExpandMode } from '../../utils/promptExpandMode';
import { GenSubmitButton } from './genImageVideo/GenSubmitButton';
import { VoiceInputControl } from '../../features/voiceInput/VoiceInputControl';
import {
    GEN_FLOATING_PROMPT_CARD_SURFACE_DARK,
    GEN_FLOATING_PROMPT_CARD_SURFACE_LIGHT,
    GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS,
    GEN_FLOATING_PROMPT_PANEL_HOST_STYLE,
} from '../../constants/genPromptComposerLayout';
import { useFloatingPromptPanelBoundary } from '../../hooks/useFloatingPromptPanelBoundary';
import { useGenPromptLiveCanvasView } from '../../hooks/useGenPromptLiveCanvasView';
import { selectCanvasNodeForInteraction } from '../../utils/canvasSelectionGuard';
import { getViewportMediaShellClass } from '../../utils/viewportMediaShell';
import { setGenPromptPanelOpen } from '../../utils/genPromptPanelOpenStore';
import { collectThreeDInputImages, collectThreeDInputTexts } from '../../features/threeD/threeDInputs';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { useShowGatewayKeyPicker } from '../../hooks/usePlatformGroupTokens';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { useAbotWorldSession } from '../../hooks/useAbotWorldSession';
import {
    ABOT_WORLD_FAL_APP_ID,
    ABOT_WORLD_FAL_MODEL_ID,
    ABOT_WORLD_PROVIDER,
    getAbotWorldSession,
    isAbotWorldModel,
    resolveAbotWorldImageUrl,
    startAbotWorldSession,
    stopAbotWorldSession,
    type AbotCommand,
} from '../../utils/abotWorldFal';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

const FALLBACK_VIEW: ViewState = { x: 0, y: 0, zoom: 1 };
const KEY_TO_COMMAND: Record<string, AbotCommand> = {
    KeyW: 'forward',
    KeyA: 'left',
    KeyS: 'backward',
    KeyD: 'right',
    ArrowUp: 'look_up',
    ArrowLeft: 'look_left',
    ArrowDown: 'look_down',
    ArrowRight: 'look_right',
};

type ToolbarMenu = 'preset' | 'more' | null;

interface World3DNodeInlineProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    isDark: boolean;
    view?: ViewState;
    selectedNodeId?: string | null;
    setSelectedNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    setSelectedNodeIds?: React.Dispatch<React.SetStateAction<Set<string>>>;
    setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    onStartCompactRefCanvasPick?: (nodeId: string, mode?: 'default' | 'oref' | 'sref') => void;
    compactRefCanvasPickTargetId?: string | null;
    globalApiKey?: string;
    apiConfigs?: ApiConfig[];
}

function isTypingTarget(target: EventTarget | null): boolean {
    const el = target instanceof Element ? target : null;
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return el instanceof HTMLElement && (el.isContentEditable || !!el.closest('[contenteditable="true"]'));
}

function WorldVideo({ stream, onFrame }: { stream: MediaStream; onFrame: () => void }) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    useEffect(() => {
        const el = videoRef.current;
        if (!el) return;
        el.srcObject = stream;
        const mark = () => onFrame();
        el.addEventListener('loadeddata', mark);
        void el.play().catch(() => undefined);
        return () => {
            el.removeEventListener('loadeddata', mark);
            el.srcObject = null;
        };
    }, [onFrame, stream]);
    return <video ref={videoRef} className="h-full w-full object-contain bg-black" autoPlay muted playsInline />;
}

export function World3DNodeInline({
    node,
    nodes,
    connections,
    isDark,
    view = FALLBACK_VIEW,
    selectedNodeId,
    setSelectedNodeId,
    setSelectedNodeIds,
    setConnections,
    updateNode,
    onStartCompactRefCanvasPick,
    compactRefCanvasPickTargetId = null,
    globalApiKey = '',
    apiConfigs = [],
}: World3DNodeInlineProps) {
    useUiLanguage();
    const session = useAbotWorldSession(node.id);
    const selected = selectedNodeId === node.id;
    const [settingsOpen, setSettingsOpen] = useState(false);
    const promptExpandMode = usePromptExpandMode();
    const [composerPopup, setComposerPopup] = useState(false);
    const [promptExpandControl, setPromptExpandControl] = useState<React.ReactNode>(null);
    const [localError, setLocalError] = useState('');
    const [preparing, setPreparing] = useState(false);
    const [activeMenu, setActiveMenu] = useState<ToolbarMenu>(null);
    const [modelMenuOpen, setModelMenuOpen] = useState(false);
    const [heldKey, setHeldKey] = useState('');
    const composerRootRef = useRef<HTMLDivElement>(null);
    const settingsHostRef = useRef<HTMLDivElement>(null);
    const previewClickListenersRef = useRef<{
        move: (event: PointerEvent) => void;
        up: (event: PointerEvent) => void;
    } | null>(null);
    const modelBtnRef = useRef<HTMLButtonElement>(null);
    const presetBtnRef = useRef<HTMLButtonElement>(null);
    const moreBtnRef = useRef<HTMLButtonElement>(null);
    const heldRef = useRef(new Set<AbotCommand>());
    const settingsRef = useRef(node.settings);
    settingsRef.current = node.settings;
    const isCanvasReferencePickActive = compactRefCanvasPickTargetId === node.id;
    const composerOpen = settingsOpen && (!compactRefCanvasPickTargetId || isCanvasReferencePickActive);
    const closeComposerPopup = useCallback(() => setComposerPopup(false), []);
    const promptCanvasView = useGenPromptLiveCanvasView(view, composerOpen);
    const settingsBoundary = useFloatingPromptPanelBoundary({
        hostRef: settingsHostRef,
        open: composerOpen,
        zoom: promptCanvasView.zoom,
        remeasureKey: `${Math.round(promptCanvasView.x)}:${Math.round(promptCanvasView.y)}`,
    });

    const imageUrls = useMemo(
        () => collectThreeDInputImages(node.id, connections, nodes),
        [connections, node.id, nodes],
    );
    const textBits = useMemo(
        () => collectThreeDInputTexts(node.id, connections, nodes),
        [connections, node.id, nodes],
    );
    const referenceItems = useMemo(() => {
        const index = new Map(nodes.map((item) => [item.id, item]));
        const items: { sourceId: string; url: string }[] = [];
        for (const connection of connections) {
            if (connection.to !== node.id) continue;
            const from = index.get(connection.from);
            const url = typeof from?.content === 'string' ? from.content.trim() : '';
            if (!from || !url) continue;
            if (
                from.type === 'input-image' ||
                from.type === 'gen-image' ||
                from.type === 'preview' ||
                from.type === 'fal-rembg' ||
                from.type === 'topaz-upscale' ||
                from.type === 'jimeng-super-resolution' ||
                from.type === 'virtual-try-on'
            ) {
                items.push({ sourceId: from.id, url });
            }
        }
        return items;
    }, [connections, node.id, nodes]);

    const presetName = String(node.settings?.abotPreset || '').trim();
    const worldModels = useMemo(() => {
        const listed = apiConfigs.filter((item) => isAbotWorldModel(item.id));
        return listed.length
            ? listed
            : [{ id: ABOT_WORLD_FAL_MODEL_ID, provider: ABOT_WORLD_PROVIDER, modelName: ABOT_WORLD_FAL_APP_ID, url: '' }];
    }, [apiConfigs]);
    const currentModel = isAbotWorldModel(String(node.settings?.model || ''))
        ? String(node.settings?.model)
        : ABOT_WORLD_FAL_MODEL_ID;
    const currentModelConfig = worldModels.find((item) => item.id === currentModel) ?? worldModels[0];
    const showKeyPicker = useShowGatewayKeyPicker(currentModelConfig, apiConfigManager.getGlobalBaseUrl());
    const platformGroup = String(node.settings?.platformGroup || '').trim();
    const { isModelHiddenInList } = useModelListDisplay();
    // 只显示有世界模型的渠道（RunningHub 等没有世界模型时不出现空渠道）
    const worldChannels = useMemo(() => GEN_MODEL_CHANNEL_TABS.filter(tab => tab.id === 'platform'
        || worldModels.some(model => resolveGenModelChannel(model) === tab.id)), [worldModels]);
    const { visibleModels, selectedChannel, onSelectChannel, menuWidth } = useGenModelChannelFilter(worldModels, { channels: worldChannels });
    useRestoreModelChannelOnOpen(modelMenuOpen, currentModelConfig, onSelectChannel, resolveGenModelChannel);
    const live = session?.status === 'live';
    const connecting = session?.status === 'connecting' || preparing;
    const canMove = !!session?.hasFrame && live && !session.updateBusy;
    const error = session?.errorMsg || localError;
    const promptText = [node.prompt, ...textBits].filter(Boolean).join('\n').trim();

    const syncHeld = useCallback(() => {
        setHeldKey([...heldRef.current].sort().join('|'));
    }, []);
    const publishHeld = useCallback((activated: AbotCommand[]) => {
        session?.sendCommands([...heldRef.current], activated);
    }, [session]);
    const pressCommand = useCallback((command: AbotCommand) => {
        if (heldRef.current.has(command)) return;
        heldRef.current.add(command);
        syncHeld();
        publishHeld([command]);
    }, [publishHeld, syncHeld]);
    const releaseCommand = useCallback((command: AbotCommand) => {
        if (!heldRef.current.delete(command)) return;
        syncHeld();
        publishHeld([]);
    }, [publishHeld, syncHeld]);

    useEffect(() => {
        if (promptExpandMode !== 'popup' || !composerOpen) setComposerPopup(false);
    }, [promptExpandMode, composerOpen]);
    useEffect(() => {
        if (!selected) setSettingsOpen(false);
    }, [selected]);
    const clearPreviewClickListeners = useCallback(() => {
        const listeners = previewClickListenersRef.current;
        if (!listeners) return;
        window.removeEventListener('pointermove', listeners.move);
        window.removeEventListener('pointerup', listeners.up);
        window.removeEventListener('pointercancel', listeners.up);
        previewClickListenersRef.current = null;
    }, []);
    useEffect(() => clearPreviewClickListeners, [clearPreviewClickListeners]);
    const handlePreviewPointerDown = useCallback((event: React.PointerEvent) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey) return;
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('button, a, input, textarea, [data-simple-video-controls]')) return;
        selectCanvasNodeForInteraction(node.id, setSelectedNodeId, setSelectedNodeIds, 500, { forceSingle: true });
        clearPreviewClickListeners();
        const startX = event.clientX;
        const startY = event.clientY;
        const pointerId = event.pointerId;
        let clickStillValid = true;
        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) clickStillValid = false;
        };
        const onUp = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            clearPreviewClickListeners();
            if (!clickStillValid) return;
            if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) return;
            if (compactRefCanvasPickTargetId) return;
            setSettingsOpen(true);
        };
        previewClickListenersRef.current = { move: onMove, up: onUp };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    }, [clearPreviewClickListeners, compactRefCanvasPickTargetId, node.id, setSelectedNodeId, setSelectedNodeIds]);
    useEffect(() => {
        setGenPromptPanelOpen(node.id, composerOpen);
        return () => setGenPromptPanelOpen(node.id, false);
    }, [composerOpen, node.id]);
    useEffect(() => {
        if (!composerOpen) {
            setActiveMenu(null);
            setModelMenuOpen(false);
        }
    }, [composerOpen]);
    useEffect(() => {
        if (!canMove) {
            heldRef.current.clear();
            setHeldKey('');
            session?.sendCommands([], []);
            return;
        }
        const onKeyDown = (event: KeyboardEvent) => {
            if (isTypingTarget(event.target)) return;
            const command = KEY_TO_COMMAND[event.code];
            if (!command) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.repeat) return;
            pressCommand(command);
        };
        const onKeyUp = (event: KeyboardEvent) => {
            const command = KEY_TO_COMMAND[event.code];
            if (!command) return;
            event.preventDefault();
            releaseCommand(command);
        };
        const releaseAll = () => {
            if (heldRef.current.size === 0) return;
            heldRef.current.clear();
            setHeldKey('');
            session?.sendCommands([], []);
        };
        const timer = window.setInterval(() => {
            if (heldRef.current.size > 0) session?.sendCommands([...heldRef.current], []);
        }, 200);
        window.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('keyup', onKeyUp, true);
        window.addEventListener('blur', releaseAll);
        return () => {
            releaseAll();
            window.clearInterval(timer);
            window.removeEventListener('keydown', onKeyDown, true);
            window.removeEventListener('keyup', onKeyUp, true);
            window.removeEventListener('blur', releaseAll);
        };
    }, [canMove, pressCommand, releaseCommand, session]);

    const closeComposer = useCallback(() => {
        setSettingsOpen(false);
        setActiveMenu(null);
        setGenPromptPanelOpen(node.id, false);
    }, [node.id]);
    useEffect(() => {
        if (!composerOpen) return;
        const onDocPointerDown = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (!target || isPromptComposerPopupEventTarget(target)) return;
            if (composerRootRef.current?.contains(target)) return;
            const targetEl = target instanceof Element ? target : target.parentElement;
            if (targetEl?.closest('[data-gen-node-portal-dropdown], .node-dropdown-menu')) return;
            if (isGenPromptRefFloatingTarget(target)) return;
            closeComposer();
        };
        window.addEventListener('pointerdown', onDocPointerDown, true);
        return () => window.removeEventListener('pointerdown', onDocPointerDown, true);
    }, [closeComposer, composerOpen]);

    const markLive = useCallback((liveFlag: boolean) => {
        const settings = settingsRef.current || {};
        if (!!settings.abotWorldLive === liveFlag) return;
        updateNode(node.id, { settings: { ...settings, abotWorldLive: liveFlag, model: ABOT_WORLD_FAL_MODEL_ID } });
    }, [node.id, updateNode]);

    const resolveSetup = useCallback(async () => {
        const imageUrl = imageUrls[0] ? await resolveAbotWorldImageUrl(imageUrls[0]) : null;
        return {
            prompt: promptText || null,
            imageUrl,
            preset: presetName || null,
        };
    }, [imageUrls, presetName, promptText]);

    const handleSubmit = useCallback(async () => {
        if (session?.status === 'connecting' || preparing) return;
        if (session?.status === 'live') {
            const ok = session.sendPrompt(promptText);
            setLocalError(ok ? '' : promptText ? '上一条世界更新还在处理' : '请输入要更新的世界描述');
            return;
        }
        const config = apiConfigs.find((item) => item.id === currentModel) ?? apiConfigs.find((item) => item.id === ABOT_WORLD_FAL_MODEL_ID);
        const apiKey = resolveNodeApiKey(config?.key, globalApiKey, config?.savedApiKeyId, {
            platformGroup: String(settingsRef.current?.platformGroup || ''),
            modelName: config?.modelName,
            modelId: currentModel,
            baseUrl: config?.url || apiConfigManager.getGlobalBaseUrl(),
            modelSavedApiKeyId: config?.savedApiKeyId,
        });
        if (!apiKey) {
            setLocalError('请先配置 Fal API Key');
            return;
        }
        setPreparing(true);
        setLocalError('');
        markLive(true);
        try {
            const setup = await resolveSetup();
            await startAbotWorldSession({
                nodeId: node.id,
                apiKey,
                baseUrl: apiConfigManager.getGlobalBaseUrl(),
                setup,
                onUpdate: () => {
                    const current = getAbotWorldSession(node.id);
                    if (!current || current.status === 'idle') markLive(false);
                },
            });
        } catch (error) {
            markLive(false);
            setLocalError(error instanceof Error ? error.message : '3D世界启动失败');
        } finally {
            setPreparing(false);
        }
    }, [apiConfigs, currentModel, globalApiKey, markLive, node.id, preparing, promptText, resolveSetup, session]);

    const handleReset = useCallback(async () => {
        if (!session || session.status !== 'live' || preparing) return;
        setPreparing(true);
        try {
            const setup = await resolveSetup();
            const ok = session.resetWorld(setup);
            setLocalError(ok ? '' : '上一条世界更新还在处理');
        } catch (error) {
            setLocalError(error instanceof Error ? error.message : '重开失败');
        } finally {
            setPreparing(false);
        }
    }, [preparing, resolveSetup, session]);

    const handleStop = useCallback(() => {
        heldRef.current.clear();
        setHeldKey('');
        setLocalError('');
        markLive(false);
        void stopAbotWorldSession(node.id);
    }, [markLive, node.id]);

    const choosePreset = useCallback((name: string) => {
        updateNode(node.id, {
            settings: { ...(settingsRef.current || {}), abotPreset: name, model: ABOT_WORLD_FAL_MODEL_ID },
        });
        setActiveMenu(null);
        if (session?.status === 'live') {
            const ok = session.resetWorld({ prompt: promptText || null, preset: name || null });
            setLocalError(ok ? '' : '上一条世界更新还在处理');
        }
    }, [node.id, promptText, session, updateNode]);

    const ghostBtnClass = `node-dropdown-button flex shrink-0 items-center whitespace-nowrap rounded border px-2 py-1 text-[13px] font-medium ${
        isDark ? 'border-transparent bg-transparent text-white hover:bg-white/5' : 'border-transparent bg-transparent text-gray-900 hover:bg-black/5'
    }`;
    const menuItemClass = (active: boolean) =>
        `w-full flex items-center gap-2 rounded-lg px-2 py-[7px] text-left transition-colors ${
            isDark ? 'hover:bg-white/[0.06] text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'
        } ${active ? (isDark ? 'bg-white/[0.08] text-white' : 'bg-zinc-100 text-zinc-900') : ''}`;
    const padBtn = (on: boolean) =>
        `flex h-7 w-7 items-center justify-center rounded-md border text-[11px] ${
            on
                ? 'border-white/50 bg-white/25 text-white'
                : isDark
                  ? 'border-white/20 bg-black/50 text-white'
                  : 'border-black/10 bg-white/80 text-zinc-900'
        }`;
    const held = new Set(heldKey ? heldKey.split('|') : []);
    const statusLabel = preparing
        ? '正在准备'
        : session?.status === 'connecting'
          ? '正在连接'
          : live && !session?.hasFrame
            ? '等待画面'
            : canMove
              ? '可移动'
              : session?.updateBusy
                ? '正在更新'
                : '';
    const presets = session?.presets || [];

    const holdButton = (command: AbotCommand, label: string) => (
        <button
            key={command}
            type="button"
            className={padBtn(held.has(command))}
            onPointerDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
                pressCommand(command);
            }}
            onPointerUp={(event) => {
                event.stopPropagation();
                releaseCommand(command);
            }}
            onPointerLeave={() => releaseCommand(command)}
        >
            {label}
        </button>
    );

    return (
        <div ref={composerRootRef} className="relative flex h-full w-full flex-col overflow-visible" data-world-3d-node="">
            <div className={`relative h-full w-full overflow-hidden rounded-2xl ${getViewportMediaShellClass(isDark)}`}>
                <div
                    data-compact-gen-preview
                    className={`relative h-full w-full ${isDark ? 'bg-[#1f1f1f]' : 'bg-white'}`}
                    onPointerDown={handlePreviewPointerDown}
                >
                    {session?.stream ? (
                        <WorldVideo stream={session.stream} onFrame={session.noteFrame} />
                    ) : (
                        <div className="flex h-full w-full items-center justify-center">
                            <Boxes size={44} className={isDark ? 'text-zinc-600' : 'text-zinc-400'} />
                        </div>
                    )}
                    {statusLabel ? (
                        <div className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/55 px-2 py-1 text-[11px] text-white">
                            {tUi(statusLabel)}
                        </div>
                    ) : null}
                    {live || session?.status === 'error' ? (
                        <div className="absolute right-2 top-2 z-20 flex gap-1" data-simple-video-controls>
                            {live ? <button type="button" className="rounded-md bg-black/55 px-2 py-1 text-[11px] text-white" onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); void handleReset(); }}>{tUi('重开')}</button> : null}
                            <button type="button" className="rounded-md bg-black/55 px-2 py-1 text-[11px] text-white" onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); handleStop(); }}>{tUi('结束')}</button>
                        </div>
                    ) : null}
                    {canMove && selected ? (
                        <div className="absolute bottom-2 left-2 right-2 z-20 flex items-end justify-between" data-simple-video-controls>
                            <div className="grid grid-cols-3 gap-1">
                                <span />
                                {holdButton('forward', '前')}
                                <span />
                                {holdButton('left', '左')}
                                {holdButton('backward', '后')}
                                {holdButton('right', '右')}
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                                <span />
                                {holdButton('look_up', '↑')}
                                <span />
                                {holdButton('look_left', '←')}
                                {holdButton('look_down', '↓')}
                                {holdButton('look_right', '→')}
                            </div>
                        </div>
                    ) : null}
                    {error ? (
                        <div className="absolute left-2 top-9 z-20 max-w-[70%] rounded-lg bg-black/55 px-2 py-1 text-[11px] text-red-300">
                            {error}
                        </div>
                    ) : null}
                </div>
            </div>

            <div
                ref={settingsHostRef}
                data-gen-prompt-panel-host
                data-gen-prompt-panel="true"
                data-floating-placement={settingsBoundary.offset.placement}
                className={`${GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS}${composerOpen ? '' : ' hidden'}`}
                style={{ ...GEN_FLOATING_PROMPT_PANEL_HOST_STYLE, ...settingsBoundary.style }}
                onMouseDown={(event) => {
                    event.stopPropagation();
                    selectCanvasNodeForInteraction(node.id, setSelectedNodeId, setSelectedNodeIds, 500, { forceSingle: true });
                }}
                onWheel={(event) => event.stopPropagation()}
            >
                <PromptComposerPopup open={composerPopup} isDark={isDark} onClose={closeComposerPopup}>
                    <div
                        data-gen-prompt-panel="true"
                        className={`gen-prompt-panel-enter box-border flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border px-3 pb-2 pt-3 ${
                            isDark ? `${GEN_FLOATING_PROMPT_CARD_SURFACE_DARK} text-zinc-100` : `${GEN_FLOATING_PROMPT_CARD_SURFACE_LIGHT} text-zinc-900`
                        }`}
                    >
                        <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 pt-2.5 pl-2.5 pr-1">
                            <div className="flex min-w-0 flex-nowrap items-center gap-1.5">
                                <CanvasReferencePickerButton
                                    isDark={isDark}
                                    active={isCanvasReferencePickActive}
                                    title={tUi('从画布选择参考图')}
                                    onClick={() => onStartCompactRefCanvasPick?.(node.id, 'default')}
                                />
                                {referenceItems.map((item) => (
                                    <div key={item.sourceId} className="relative h-9 w-9 shrink-0">
                                        <img src={item.url} alt="" className={`h-9 w-9 rounded-md border object-cover ${isDark ? 'border-white/15' : 'border-zinc-200'}`} />
                                        <button
                                            type="button"
                                            title={tUi('移除参考图')}
                                            onMouseDown={(event) => event.stopPropagation()}
                                            onClick={(event) => {
                                                event.preventDefault();
                                                event.stopPropagation();
                                                setConnections?.((prev) => prev.filter((conn) => !(conn.to === node.id && conn.from === item.sourceId)));
                                            }}
                                            className={`absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full ${isDark ? 'bg-black/80 text-white' : 'bg-white text-zinc-700 shadow'}`}
                                        >
                                            <X size={10} />
                                        </button>
                                    </div>
                                ))}
                            </div>
                            {promptExpandControl ? (
                                <div className="shrink-0 self-center justify-self-end">{promptExpandControl}</div>
                            ) : null}
                        </div>
                        <div className="group/prompt relative z-0 mb-1 min-w-0 shrink-0 overflow-hidden">
                            <div className="flex w-full min-w-0 flex-col overflow-hidden bg-transparent px-2 py-1">
                                <PromptInputWithTags
                                    nodeId={node.id}
                                    nodeType={node.type}
                                    value={node.prompt || ''}
                                    onChange={(prompt) => {
                                        if (prompt !== (node.prompt || '')) updateNode(node.id, { prompt });
                                    }}
                                    placeholder={tUi('描述世界，留空则用默认场景')}
                                    isDark={isDark}
                                    compactFloatingPromptPanel
                                    promptExpanded={composerPopup || !!node.settings?.promptInputExpanded}
                                    onPromptExpandedChange={(expanded) =>
                                        updateNode(node.id, { settings: { ...(node.settings || {}), promptInputExpanded: expanded } })
                                    }
                                    onComposerPopupToggle={promptExpandMode === 'popup' ? () => setComposerPopup((open) => !open) : undefined}
                                    expandControlOnReferenceStrip
                                    onExpandControlChange={setPromptExpandControl}
                                    onCmdEnterSubmit={() => { void handleSubmit(); }}
                                />
                            </div>
                        </div>
                        <div data-node-header-toolbar data-qiaodoumayi-gen-toolbar="true" className="qiaodoumayi-gen-toolbar relative flex min-h-[36px] w-full min-w-0 shrink-0 flex-nowrap items-center justify-start overflow-visible">
                            <GenModelPicker
                                kind="image"
                                isDark={isDark}
                                isGenNodeToolbarCompact
                                usesGptStyleSizeUi={false}
                                genNodeToolbarReservedPx={0}
                                currentModel={currentModel}
                                currentModelConfig={currentModelConfig}
                                availableModels={visibleModels}
                                isModelHiddenInList={isModelHiddenInList}
                                isModelOptionSelected={(modelId) => modelId === currentModel}
                                isModelDropdownOpen={modelMenuOpen}
                                modelDropdownButtonRef={modelBtnRef}
                                modelDropdownMenuWidth={menuWidth}
                                modelDropdownOptionKeys={visibleModels.map((item) => item.id)}
                                selectedChannel={selectedChannel}
                                onSelectChannel={onSelectChannel}
                                channels={worldChannels}
                                onToggle={() => {
                                    setActiveMenu(null);
                                    setModelMenuOpen((open) => !open);
                                }}
                                onSelect={(modelId) => {
                                    if (isAbotWorldModel(modelId)) {
                                        updateNode(node.id, { settings: { ...(settingsRef.current || {}), model: modelId } });
                                    }
                                    setModelMenuOpen(false);
                                }}
                            />
                            {showKeyPicker ? (
                                <div className="shrink-0" style={{ flex: '0 0 auto' }}>
                                    <div className="qiaodoumayi-gen-params">
                                    <PlatformGroupPicker
                                        nodeId={node.id}
                                        platformGroup={platformGroup}
                                        modelName={currentModelConfig?.modelName || currentModel}
                                        modelId={currentModel}
                                        modelConfigId={currentModel}
                                        isDark={isDark}
                                        onGroupChange={(group) => {
                                            updateNode(node.id, { settings: { ...(settingsRef.current || {}), platformGroup: group } });
                                        }}
                                        buttonVariant="square"
                                        menuPlacement="above"
                                    />
                                    </div>
                                </div>
                            ) : null}
                            {presets.length > 0 || presetName ? (
                                <div className="relative shrink-0">
                                    <button ref={presetBtnRef} type="button" className={ghostBtnClass} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setActiveMenu((menu) => (menu === 'preset' ? null : 'preset')); }}>
                                        {presetName || tUi('预设')}
                                    </button>
                                    <GenNodePortalDropdownMenu open={activeMenu === 'preset'} anchorRef={presetBtnRef} isDark={isDark} className="rounded-xl" menuWidth={180} maxHeight={280} placement="above" scrollToSelectedKey={presetName || 'default'} orderedOptionKeys={['default', ...presets.map((item) => item.name)]}>
                                        <button type="button" {...(!presetName ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})} {...{ [DROPDOWN_OPTION_KEY_ATTR]: 'default' }} className={menuItemClass(!presetName)} onClick={() => choosePreset('')}>
                                            <span className="whitespace-nowrap text-[12px] font-medium">{tUi('默认世界')}</span>
                                        </button>
                                        {presets.map((item) => (
                                            <button key={item.name} type="button" {...(presetName === item.name ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})} {...{ [DROPDOWN_OPTION_KEY_ATTR]: item.name }} className={menuItemClass(presetName === item.name)} onClick={() => choosePreset(item.name)}>
                                                <span className="whitespace-nowrap text-[12px] font-medium">{item.name}</span>
                                            </button>
                                        ))}
                                    </GenNodePortalDropdownMenu>
                                </div>
                            ) : null}
                            <div className="qiaodoumayi-gen-params-fold relative" data-gen-params-fold="true">
                                <button ref={moreBtnRef} type="button" title={tUi('更多设置')} aria-expanded={activeMenu === 'more'} className={`${ghostBtnClass} qiaodoumayi-gen-params-fold-trigger`} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setActiveMenu((menu) => (menu === 'more' ? null : 'more')); }}>
                                    <MoreHorizontal size={14} strokeWidth={2} className="qiaodoumayi-gen-params-fold-icon" />
                                </button>
                                <GenNodePortalDropdownMenu open={activeMenu === 'more'} anchorRef={moreBtnRef} isDark={isDark} className="rounded-xl" menuWidth={260} placement="above">
                                    <div className={`px-2 py-2 text-[11px] leading-5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                        {tUi('Fal 实时世界，约 $0.00125/秒。WASD 移动，方向键转镜头。可连入一张图片作为起点，图片优先于预设。世界更新要等上一条完成。')}
                                    </div>
                                </GenNodePortalDropdownMenu>
                            </div>
                            <PromptEnhanceControl className="ml-0.5" kind="image" value={node.prompt || ''} onChange={(prompt) => { if (prompt !== (node.prompt || '')) updateNode(node.id, { prompt }); }} isDark={isDark} scopeId={node.id} mediaCount={imageUrls.length} disabled={connecting} />
                            <VoiceInputControl className="ml-0.5" nodeId={node.id} value={node.prompt || ''} onChange={(prompt) => { if (prompt !== (node.prompt || '')) updateNode(node.id, { prompt }); }} isDark={isDark} disabled={connecting} />
                            <GenSubmitButton nodeId={node.id} isDark={isDark} isGeneratingUi={connecting} directorActive={false} directorConnecting={false} onGenerate={() => { void handleSubmit(); }} />
                        </div>
                    </div>
                </PromptComposerPopup>
            </div>
        </div>
    );
}
