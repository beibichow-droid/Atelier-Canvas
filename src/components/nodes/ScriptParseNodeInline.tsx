import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ArrowRight,
    Check,
    ChevronDown,
    LayoutGrid,
    Link2,
    Loader2,
    RefreshCw,
    SlidersHorizontal,
    Sparkles,
    Text,
    Video,
} from 'lucide-react';
import type { CanvasNode, Character, Connection } from '../../types';
import type { ApiConfig } from './types';
import { ChatModelDropdown } from '../UI/ChatModelDropdown';
import { GeminiApiFormatDropdown } from '../UI/GeminiApiFormatDropdown';
import { ReasoningEffortDropdown } from '../UI/ReasoningEffortDropdown';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { useShowGatewayKeyPicker } from '../../hooks/usePlatformGroupTokens';
import { getModelSettings } from '../../utils/modelSettingsMemory';
import { apiConfigManager } from '../../config/api.manager';
import { setActiveDropdown as setStoreActiveDropdown } from '../../utils/nodeDropdownStore';
import { canvasCapsuleToolbarClass } from '../../utils/selectionFrameStyles';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { CanvasPinTrigger } from '../Canvas/pin/CanvasPinTrigger';
import { GEN_PREVIEW_HOVER_CHROME_LEAVE } from '../../utils/canvasNodeHoverChrome';
import { isPinnableNode, parseColorPins } from '../../utils/canvasColorPins';
import {
    isGeminiChatModel,
    normalizeGeminiApiFormat,
    type GeminiChatApiFormat,
} from '../../utils/geminiChatApi';
import {
    normalizeReasoningEffortForModel,
    resolveMergedChatModelSelection,
    getReasoningEffortOptionsForModel,
    supportsReasoningEffortForModel,
    type ReasoningEffort,
} from '../../utils/reasoningEffort';
import {
    CHARACTER_TURNAROUND_SPEC,
    listScriptParseAssets,
    PROP_SHEET_SPEC,
    readScriptParseConstraints,
    readScriptParseResult,
    MAX_SCRIPT_PARSE_SHOT_COUNT,
    readScriptParseShotCount,
    readScriptParseStage,
    SCENE_SHEET_SPEC,
    scriptParsePromptDoneCount,
    scriptParseReadyCount,
    SCRIPT_PARSE_STAGES,
    SEEDANCE_25_REF_RULES,
    SCRIPT_PARSE_GLOBAL_STYLE_PRESET,
    type ScriptParsePromptMode,
    type ScriptParseResult,
    type ScriptParseStage,
} from '../../utils/scriptParse';
import { findScriptParseTextSource, resolveScriptParseText, scriptParsePreview } from '../../utils/scriptParseSource';
import type { ScriptParseGridMode } from '../../utils/scriptParseGrid';
import { ScriptParseWorkspace } from './ScriptParseWorkspace';
import { getGenImageVideoOutputUrlAndAssetId } from '../../utils/genNodeOutputUrl';
import { getCompactRefCanvasPickPrimaryUrl } from '../../utils/compactRefCanvasPick';
import { isVideoUrl } from '../../utils/image';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import './ScriptParseNodeInline.css';


interface ScriptParseNodeInlineProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    apiConfigs: ApiConfig[];
    handleScriptParse: (nodeId: string) => void;
    handleScriptParseCompose: (nodeId: string, mode: ScriptParsePromptMode, shotNo?: number) => void;
    handleScriptParseCreateGrid: (nodeId: string, mode: ScriptParseGridMode, assetKey?: string) => void;
    notifyCanvas?: (message: string, kind: 'success' | 'error') => void;
    setSelectedNodeId?: (id: string | null) => void;
    setSelectedNodeIds?: React.Dispatch<React.SetStateAction<Set<string>>>;
    setCharacterLibrary?: React.Dispatch<React.SetStateAction<Character[]>>;
    activeDropdown?: { nodeId: string; type: string } | null;
    setActiveDropdown?: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
    isModelHiddenInList?: (modelId: string) => boolean;
    selected?: boolean;
}

function canvasNodeImageUrl(n: CanvasNode): string {
    const gen = getGenImageVideoOutputUrlAndAssetId(n)?.url || '';
    if (gen && !isVideoUrl(gen)) return gen;
    const pick = getCompactRefCanvasPickPrimaryUrl(n) || '';
    if (pick && !pick.startsWith('canvas-node:') && !isVideoUrl(pick)) return pick;
    return '';
}

const SCRIPT_CONSTRAINT_FIELDS = [
    { key: 'scriptParseGlobalStyle', label: '风格', fallback: SCRIPT_PARSE_GLOBAL_STYLE_PRESET, valueKey: 'globalStyle' },
    { key: 'scriptParseCharacterSpec', label: '人物', fallback: CHARACTER_TURNAROUND_SPEC, valueKey: 'characterSpec' },
    { key: 'scriptParseSceneSpec', label: '场景', fallback: SCENE_SHEET_SPEC, valueKey: 'sceneSpec' },
    { key: 'scriptParsePropSpec', label: '道具', fallback: PROP_SHEET_SPEC, valueKey: 'propSpec' },
    { key: 'scriptParseSeedance25Rules', label: 'SD2.5', fallback: SEEDANCE_25_REF_RULES, valueKey: 'seedance25Rules' },
] as const;

export const ScriptParseNodeInline: React.FC<ScriptParseNodeInlineProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode,
    apiConfigs,
    handleScriptParse,
    handleScriptParseCompose,
    handleScriptParseCreateGrid,
    notifyCanvas,
    setSelectedNodeId,
    setSelectedNodeIds,
    activeDropdown = null,
    setActiveDropdown = setStoreActiveDropdown,
    isModelHiddenInList,
    selected = false,
}) => {
    useUiLanguage();
    const [localGenerating, setLocalGenerating] = useState(false);
    const [constraintsOpen, setConstraintsOpen] = useState(false);
    const [constraintTab, setConstraintTab] = useState<(typeof SCRIPT_CONSTRAINT_FIELDS)[number]['key']>(
        'scriptParseGlobalStyle',
    );
    const [bodyEditing, setBodyEditing] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [workspaceOpen, setWorkspaceOpen] = useState(false);
    const wasGeneratingRef = useRef(false);
    const bodyEditRef = useRef<HTMLTextAreaElement | null>(null);
    const bodyDragLastRef = useRef<{ t: number; x: number; y: number } | null>(null);

    useEffect(() => {
        if (!node.isGenerating && localGenerating) setLocalGenerating(false);
    }, [node.isGenerating, localGenerating]);

    const nodesMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
    const textSource = useMemo(
        () => findScriptParseTextSource(node.id, connections, nodesMap),
        [connections, node.id, nodesMap],
    );
    const scriptText = resolveScriptParseText(node, textSource);
    const localScript = String(node.settings?.scriptText || '');
    const shotCount = readScriptParseShotCount(node.settings as Record<string, unknown> | undefined);
    const result = readScriptParseResult(node.settings as Record<string, unknown> | undefined);
    const stage = readScriptParseStage(node.settings as Record<string, unknown> | undefined);
    const isGenerating = node.isGenerating || localGenerating;
    const status = String(node.settings?.scriptParseStatus || (result ? 'done' : 'idle'));
    const readyCount = scriptParseReadyCount(result);
    const promptDone = scriptParsePromptDoneCount(result);
    const assetGridCount = Array.isArray(node.settings?.scriptParseAssetGridNodeIds)
        ? (node.settings?.scriptParseAssetGridNodeIds as string[]).length
        : 0;
    const stageIndex = SCRIPT_PARSE_STAGES.findIndex((item) => item.key === stage);

    useEffect(() => {
        if (!result || node.settings?.scriptParseCompacted) return;
        updateNode(node.id, {
            width: 300,
            height: 300,
            settings: { ...node.settings, scriptParseCompacted: true },
        });
    }, [result, node.id, node.settings, updateNode]);

    useEffect(() => {
        const running = isGenerating;
        if (wasGeneratingRef.current && !running && result) setWorkspaceOpen(true);
        wasGeneratingRef.current = running;
    }, [isGenerating, result]);

    const chatModels = useMemo(() => apiConfigs.filter((c) => c.type === 'Chat'), [apiConfigs]);
    const rawChatModelValue =
        (node.settings?.chatModel as string) || (node.settings?.model as string) || 'gemini-3-pro';
    const chatModelValue = resolveMergedChatModelSelection(rawChatModelValue).id;
    const selectedChatConfig = useMemo(
        () => chatModels.find((c) => c.id === chatModelValue) || chatModels[0],
        [chatModels, chatModelValue],
    );
    const selectedChatModelName = selectedChatConfig?.modelName || chatModelValue;
    const selectedModelIsGemini = isGeminiChatModel(chatModelValue, selectedChatModelName);
    const selectedModelSupportsReasoningEffort = supportsReasoningEffortForModel(
        chatModelValue,
        selectedChatModelName,
    );
    const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
    const showPlatformGroupPicker = useShowGatewayKeyPicker(selectedChatConfig, globalBaseUrl);
    const platformGroup = useMemo(() => {
        const saved = String(node.settings?.platformGroup ?? '').trim();
        if (saved) return saved;
        const mem = getModelSettings(chatModelValue);
        return mem?.platformGroup || PLATFORM_GROUP_AUTO;
    }, [node.settings?.platformGroup, chatModelValue]);

    const [geminiApiFormat, setGeminiApiFormat] = useState<GeminiChatApiFormat>(() =>
        normalizeGeminiApiFormat(node.settings?.scriptParseGeminiApiFormat),
    );
    useEffect(() => {
        setGeminiApiFormat(normalizeGeminiApiFormat(node.settings?.scriptParseGeminiApiFormat));
    }, [node.settings?.scriptParseGeminiApiFormat]);
    const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(() =>
        normalizeReasoningEffortForModel(
            chatModelValue,
            resolveMergedChatModelSelection(rawChatModelValue).effort ?? node.settings?.scriptParseReasoningEffort,
        ),
    );
    useEffect(() => {
        setReasoningEffort(normalizeReasoningEffortForModel(
            chatModelValue,
            node.settings?.scriptParseReasoningEffort,
            selectedChatModelName,
        ));
    }, [node.settings?.scriptParseReasoningEffort, chatModelValue, selectedChatModelName]);

    const patchSettings = useCallback(
        (patch: Record<string, unknown>) => {
            updateNode(node.id, { settings: { ...node.settings, ...patch } });
        },
        [node.id, node.settings, updateNode],
    );
    useEffect(() => {
        const merged = resolveMergedChatModelSelection(rawChatModelValue);
        if (merged.id === rawChatModelValue) return;
        patchSettings({
            chatModel: merged.id,
            model: merged.id,
            ...(merged.effort ? { scriptParseReasoningEffort: merged.effort } : {}),
        });
        if (merged.effort) setReasoningEffort(merged.effort);
    }, [rawChatModelValue, patchSettings]);

    const patchResult = useCallback(
        (next: ScriptParseResult, extra?: Record<string, unknown>) => {
            patchSettings({ scriptParseResult: next, ...extra });
        },
        [patchSettings],
    );

    const resumeAssetsRef = useRef(false);
    const sawAssetGenRef = useRef(false);
    const pendingAssetKeyRef = useRef<string | undefined>(undefined);

    const canvasImages = useMemo(
        () =>
            nodes
                .filter((item) => item.id !== node.id)
                .map((item) => ({ id: item.id, name: item.nodeName || item.type, url: canvasNodeImageUrl(item) }))
                .filter((item) => item.url),
        [node.id, nodes],
    );

    const generatingAssetKeys = useMemo(() => {
        if (!result) return [] as string[];
        return listScriptParseAssets(result)
            .filter((item) => item.nodeId && nodesMap.get(item.nodeId)?.isGenerating)
            .map((item) => item.key);
    }, [nodesMap, result]);

    useEffect(() => {
        if (!result) return;
        let changed = false;
        const patchList = (items: typeof result.assets.characters) =>
            items.map((item) => {
                if (!item.nodeId) return item;
                const linked = nodesMap.get(item.nodeId);
                if (!linked) return item;
                const url = canvasNodeImageUrl(linked);
                if (!url || url === item.imageUrl) return item;
                changed = true;
                return { ...item, imageUrl: url };
            });
        const nextAssets = {
            characters: patchList(result.assets.characters),
            scenes: patchList(result.assets.scenes),
            props: patchList(result.assets.props),
        };
        if (changed) patchResult({ ...result, assets: nextAssets });
    }, [nodesMap, patchResult, result]);

    useEffect(() => {
        if (!resumeAssetsRef.current || !result) return;
        const key = pendingAssetKeyRef.current;
        if (!key) return;
        const hit = listScriptParseAssets(result).find((item) => item.key === key);
        if (!hit?.nodeId) return;
        pendingAssetKeyRef.current = undefined;
        setSelectedNodeId?.(hit.nodeId);
        setSelectedNodeIds?.(new Set([hit.nodeId]));
    }, [result, setSelectedNodeId, setSelectedNodeIds]);

    useEffect(() => {
        if (!resumeAssetsRef.current || !result) return;
        const anyGenerating = listScriptParseAssets(result).some(
            (item) => item.nodeId && nodesMap.get(item.nodeId)?.isGenerating,
        );
        if (anyGenerating) sawAssetGenRef.current = true;
        if (sawAssetGenRef.current && !anyGenerating) {
            resumeAssetsRef.current = false;
            sawAssetGenRef.current = false;
            setWorkspaceOpen(true);
            patchSettings({ scriptParseStage: 'assets' });
        }
    }, [nodesMap, patchSettings, result]);

    const handleChatModelSelect = useCallback(
        (modelId: string) => {
            const mem = getModelSettings(modelId);
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    chatModel: modelId,
                    model: modelId,
                    platformGroup: mem?.platformGroup || PLATFORM_GROUP_AUTO,
                },
            });
        },
        [node.id, node.settings, updateNode],
    );

    const composeModelBar = (
        <div
            data-node-header-toolbar
            className="qiaodoumayi-aux-gen-toolbar flex min-h-[28px] shrink-0 items-center"
            onMouseDown={(e) => e.stopPropagation()}
        >
            <ChatModelDropdown
                scopeId={`${node.id}-compose`}
                dropdownType="script-parse-compose-chat-model"
                value={chatModelValue}
                models={chatModels}
                isDark={isDark}
                activeDropdown={activeDropdown}
                setActiveDropdown={setActiveDropdown}
                onSelect={handleChatModelSelect}
                isModelHiddenInList={isModelHiddenInList}
                menuPlacement="above"
                menuMaxHeight={260}
                menuZIndex={10250}
                leadingIcon={<Text size={13} />}
            />
            {selectedModelIsGemini ? (
                <GeminiApiFormatDropdown
                    nodeId={`${node.id}-compose`}
                    dropdownType="script-parse-compose-gemini-api-format"
                    value={geminiApiFormat}
                    isDark={isDark}
                    activeDropdown={activeDropdown}
                    setActiveDropdown={setActiveDropdown}
                    onSelect={(format) => {
                        setGeminiApiFormat(format);
                        patchSettings({ scriptParseGeminiApiFormat: format });
                    }}
                    buttonClassName="shrink-0 text-xs"
                    menuClassName="w-44"
                    menuPlacement="above"
                    menuZIndex={10250}
                />
            ) : null}
            {selectedModelSupportsReasoningEffort ? (
                <ReasoningEffortDropdown
                    nodeId={`${node.id}-compose`}
                    dropdownType="script-parse-compose-reasoning-effort"
                    value={reasoningEffort}
                    isDark={isDark}
                    activeDropdown={activeDropdown}
                    setActiveDropdown={setActiveDropdown}
                    onSelect={(effort) => {
                        setReasoningEffort(effort);
                        patchSettings({ scriptParseReasoningEffort: effort });
                    }}
                    buttonClassName="shrink-0 text-xs"
                    modelId={chatModelValue}
                    modelName={selectedChatModelName}
                    menuZIndex={10250}
                />
            ) : null}
            {showPlatformGroupPicker ? (
                <PlatformGroupPicker
                    nodeId={node.id}
                    platformGroup={platformGroup}
                    modelName={selectedChatModelName}
                    modelId={chatModelValue}
                    modelConfigId={selectedChatConfig?.id}
                    isDark={isDark}
                    nodeSettings={node.settings as Record<string, unknown> | undefined}
                    updateNode={updateNode}
                    onGroupChange={(group) => patchSettings({ platformGroup: group })}
                    compact
                    buttonVariant="square"
                    menuPlacement="above"
                    className="shrink-0"
                />
            ) : null}
        </div>
    );

    const clearNodeHoverChrome = useCallback(() => {
        const safeId =
            typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(node.id) : node.id;
        document
            .querySelector(`[data-node-id="${safeId}"].node-wrapper`)
            ?.dispatchEvent(new CustomEvent(GEN_PREVIEW_HOVER_CHROME_LEAVE));
    }, [node.id]);

    const closeWorkspace = useCallback(() => {
        setWorkspaceOpen(false);
        clearNodeHoverChrome();
    }, [clearNodeHoverChrome]);

    const closeWorkspaceAndDeselect = useCallback(() => {
        setWorkspaceOpen(false);
        clearNodeHoverChrome();
        setSelectedNodeId?.(null);
        setSelectedNodeIds?.(new Set());
    }, [clearNodeHoverChrome, setSelectedNodeId, setSelectedNodeIds]);

    const openWorkspace = useCallback(() => {
        clearNodeHoverChrome();
        setWorkspaceOpen(true);
    }, [clearNodeHoverChrome]);

    const canStart = Boolean(scriptText.trim() && !isGenerating);
    const startParse = useCallback(() => {
        if (!canStart) return;
        setLocalGenerating(true);
        handleScriptParse(node.id);
    }, [canStart, handleScriptParse, node.id]);
    const scriptLocked = Boolean(textSource && !localScript);
    const enterBodyEdit = useCallback(() => {
        if (!constraintsOpen && scriptLocked) return;
        bodyDragLastRef.current = null;
        setBodyEditing(true);
    }, [constraintsOpen, scriptLocked]);
    const handleBodyOverlayPointerDown = useCallback(
        (e: React.PointerEvent) => {
            if (e.button !== 0) return;
            const now = Date.now();
            const prev = bodyDragLastRef.current;
            if (
                prev &&
                now - prev.t <= 500 &&
                Math.abs(e.clientX - prev.x) <= 18 &&
                Math.abs(e.clientY - prev.y) <= 18
            ) {
                bodyDragLastRef.current = null;
                e.stopPropagation();
                e.preventDefault();
                window.dispatchEvent(
                    new MouseEvent('mouseup', {
                        bubbles: true,
                        cancelable: true,
                        view: window,
                        clientX: e.clientX,
                        clientY: e.clientY,
                        button: 0,
                    }),
                );
                enterBodyEdit();
                return;
            }
            bodyDragLastRef.current = { t: now, x: e.clientX, y: e.clientY };
        },
        [enterBodyEdit],
    );
    useEffect(() => {
        setBodyEditing(false);
    }, [constraintsOpen, constraintTab]);
    useEffect(() => {
        if (!bodyEditing) return;
        const el = bodyEditRef.current;
        if (!el) return;
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
    }, [bodyEditing]);
    const startTitle = isGenerating
        ? status === 'running'
            ? '解析中…'
            : '处理中…'
        : '解析脚本';
    const customAnalysisPrompt = (node.settings?.customAnalysisPrompt as string) || '';
    const constraints = readScriptParseConstraints(node.settings as Record<string, unknown> | undefined);
    const activeConstraint =
        SCRIPT_CONSTRAINT_FIELDS.find((item) => item.key === constraintTab) || SCRIPT_CONSTRAINT_FIELDS[0];
    const activeConstraintValue = constraints[activeConstraint.valueKey] || '';
    const totalAssets = result ? listScriptParseAssets(result).length : 0;
    const totalShots = result?.rows.length || 0;
    const canBatchImage = promptDone > 0 && !isGenerating;
    const canBatchVideo = promptDone > 0 && !isGenerating;
    const toolbarZoomRef = useRef<HTMLDivElement | null>(null);
    useApplyCanvasLockedUiScale(toolbarZoomRef, '50% 100%', Boolean(result));

    const advancedSummary = useMemo(() => {
        const parts: string[] = [];
        if (customAnalysisPrompt.trim()) parts.push(tUi('已填要求'));
        if (selectedModelIsGemini) parts.push(geminiApiFormat === 'gemini-official' ? tUi('官方') : tUi('兼容'));
        if (selectedModelSupportsReasoningEffort) {
            const opts = getReasoningEffortOptionsForModel(chatModelValue, selectedChatModelName);
            const matched = opts.find((opt) => opt.value === reasoningEffort);
            if (matched?.label) parts.push(tUi(matched.label));
        }
        return parts.join(' · ');
    }, [
        customAnalysisPrompt,
        selectedModelIsGemini,
        geminiApiFormat,
        selectedModelSupportsReasoningEffort,
        chatModelValue,
        selectedChatModelName,
        reasoningEffort,
    ]);

    const shellClass = `sp-node relative w-full h-full flex flex-col overflow-visible pointer-events-auto ${isDark ? 'is-dark' : ''}`;
    const capIdle = isDark ? 'text-zinc-100' : 'text-zinc-800';
    const capOff = isDark ? 'text-zinc-500 cursor-not-allowed' : 'text-zinc-400 cursor-not-allowed';
    const capBtn = (on: boolean) =>
        `toolbar-label-btn h-11 px-2.5 flex items-center gap-1.5 text-[11px] whitespace-nowrap transition-colors ${on ? capIdle : capOff}`;

    return (
        <div className={shellClass}>
            {result ? (
                <div
                    className="absolute left-1/2 bottom-full z-[120] -translate-x-1/2 transition-opacity duration-200 ease-out"
                    style={{
                        marginBottom: 52,
                        opacity: selected ? 1 : 0,
                        pointerEvents: selected ? 'auto' : 'none',
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <div ref={toolbarZoomRef} style={{ transition: 'none', willChange: 'transform' }}>
                        <div
                            data-canvas-pin-toolbar=""
                            className={`input-node-fast-tooltip ${isDark ? 'input-node-fast-tooltip--dark' : 'input-node-fast-tooltip--light'} flex items-center ${canvasCapsuleToolbarClass(isDark)}`}
                        >
                            <button
                                type="button"
                                disabled={!canStart}
                                onClick={startParse}
                                className={`${capBtn(canStart)} toolbar-label-btn--capsule-start`}
                                data-tip={tUi("重新解析剧本")}
                            >
                                {isGenerating ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                                <span>{tUi("重新生成")}</span>
                            </button>
                            <button
                                type="button"
                                disabled={!canBatchImage}
                                onClick={() => handleScriptParseCreateGrid(node.id, 'image')}
                                className={capBtn(canBatchImage)}
                                data-tip={canBatchImage ? tUi("批量生成分镜") : tUi("请先合成提示词")}
                            >
                                <LayoutGrid size={14} />
                                <span>{tUi("批量生成分镜")}</span>
                            </button>
                            <button
                                type="button"
                                disabled={!canBatchVideo}
                                onClick={() => handleScriptParseCreateGrid(node.id, 'video')}
                                className={capBtn(canBatchVideo)}
                                data-tip={canBatchVideo ? tUi("批量生成视频") : tUi("请先合成提示词")}
                            >
                                <Video size={14} />
                                <span>{tUi("批量生视频")}</span>
                            </button>
                            {isPinnableNode(node) ? (
                                <CanvasPinTrigger nodeIds={[node.id]} pins={parseColorPins(node)} isDark={isDark} />
                            ) : null}
                        </div>
                    </div>
                </div>
            ) : null}
            <div className="sp-card">
                {result ? (
                    <>
                        <div className="sp-done-stats">
                            <span className="sp-done-stats-main">
                                <strong>{totalShots}</strong> {tUi('镜')} · <strong>{totalAssets}</strong> {tUi('资产')}
                            </span>
                            <span>{tUi('提示词')} {promptDone}/{totalShots}</span>
                        </div>

                        <div className="sp-stages">
                            <div className="sp-stages-track">
                                {SCRIPT_PARSE_STAGES.map((item, index) => {
                                    const on = item.key === stage;
                                    const done = index < stageIndex || (item.key === 'confirm' && readyCount > 0 && index !== stageIndex);
                                    return (
                                        <button
                                            key={item.key}
                                            type="button"
                                            onClick={() => {
                                                patchSettings({ scriptParseStage: item.key as ScriptParseStage });
                                                openWorkspace();
                                            }}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            className={`sp-stage-item ${on ? 'is-active' : ''} ${done ? 'is-done' : ''}`}
                                        >
                                            <span className="sp-stage-dot">
                                                {done && !on ? <Check size={12} strokeWidth={2.4} /> : index + 1}
                                            </span>
                                            <span className="sp-stage-label">{tUi(item.label)}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {node.errorMsg ? <div className="sp-error">{node.errorMsg}</div> : null}

                        <button
                            type="button"
                            onClick={openWorkspace}
                            onMouseDown={(e) => e.stopPropagation()}
                            className="sp-open-btn nodrag"
                        >
                            <span>{tUi('打开工作台')}</span>
                            <ArrowRight size={14} />
                        </button>
                    </>
                ) : (
                    <>
                        <div className="sp-header">
                            <div className="sp-seg nodrag" role="tablist" aria-label={tUi('内容切换')}>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={!constraintsOpen}
                                    onClick={() => setConstraintsOpen(false)}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    className={`sp-seg-btn ${!constraintsOpen ? 'is-active' : ''}`}
                                >
                                    {tUi('剧本')}
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={constraintsOpen}
                                    onClick={() => setConstraintsOpen(true)}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    className={`sp-seg-btn ${constraintsOpen ? 'is-active' : ''}`}
                                >
                                    {tUi('约束')}
                                </button>
                            </div>

                            <div className="sp-shot-ctrl nodrag" onMouseDown={(e) => e.stopPropagation()}>
                                <button
                                    type="button"
                                    onClick={() => patchSettings({ scriptParseShotCount: 0 })}
                                    className={`sp-shot-auto ${shotCount === 0 ? 'is-active' : ''}`}
                                >
                                    {tUi('自动')}
                                </button>
                                <span className="sp-shot-divider" aria-hidden />
                                <label className="flex items-center gap-1 cursor-text">
                                    <input
                                        type="number"
                                        min={1}
                                        max={MAX_SCRIPT_PARSE_SHOT_COUNT}
                                        value={shotCount > 0 ? shotCount : ''}
                                        placeholder={`1–${MAX_SCRIPT_PARSE_SHOT_COUNT}`}
                                        title={tUi('自定义镜头数，最多 {0} 镜', MAX_SCRIPT_PARSE_SHOT_COUNT)}
                                        onChange={(e) => {
                                            const n = Number(e.target.value);
                                            patchSettings({
                                                scriptParseShotCount:
                                                    Number.isFinite(n) && n > 0
                                                        ? Math.min(MAX_SCRIPT_PARSE_SHOT_COUNT, Math.round(n))
                                                        : 0,
                                            });
                                        }}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        className="sp-shot-input"
                                    />
                                    <span>{tUi('镜')}</span>
                                </label>
                            </div>
                        </div>

                        <div className="sp-editor-box">
                            {constraintsOpen ? (
                                <div className="sp-editor-subbar nodrag" onMouseDown={(e) => e.stopPropagation()}>
                                    <div className="sp-chip-row">
                                        {SCRIPT_CONSTRAINT_FIELDS.map((item) => {
                                            const on = item.key === activeConstraint.key;
                                            const dirty = Boolean(constraints[item.valueKey]);
                                            return (
                                                <button
                                                    key={item.key}
                                                    type="button"
                                                    onClick={() => setConstraintTab(item.key)}
                                                    className={`sp-chip ${on ? 'is-active' : ''}`}
                                                >
                                                    {tUi(item.label)}
                                                    {dirty ? <span className="sp-chip-dot" aria-hidden /> : null}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            patchSettings({
                                                [activeConstraint.key]: activeConstraintValue.trim()
                                                    ? ''
                                                    : activeConstraint.fallback,
                                            })
                                        }
                                        className="sp-ghost-btn"
                                    >
                                        {activeConstraintValue.trim() ? tUi('恢复默认') : tUi('填入默认')}
                                    </button>
                                </div>
                            ) : scriptLocked ? (
                                <div className="sp-editor-subbar">
                                    <span className="sp-source-tag">
                                        <Link2 size={10} />
                                        {tUi('已连接文本节点')}
                                    </span>
                                    <span className="text-[10px]" style={{ color: 'var(--sp-text-faint)' }}>
                                        {tUi('只读预览')}
                                    </span>
                                </div>
                            ) : null}

                            <div className="sp-editor-content">
                                {bodyEditing && (constraintsOpen || !scriptLocked) ? (
                                    <textarea
                                        ref={bodyEditRef}
                                        value={constraintsOpen ? activeConstraintValue : localScript}
                                        placeholder={
                                            constraintsOpen
                                                ? tUi('留空则使用默认')
                                                : tUi('粘贴剧本内容，或从左侧连接文本节点')
                                        }
                                        onChange={(e) =>
                                            patchSettings(
                                                constraintsOpen
                                                    ? { [activeConstraint.key]: e.target.value }
                                                    : { scriptText: e.target.value },
                                            )
                                        }
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onBlur={() => setBodyEditing(false)}
                                        className="sp-editor-textarea nodrag nowheel custom-scrollbar"
                                    />
                                ) : (
                                    <>
                                        <div
                                            className={`sp-editor-text custom-scrollbar pointer-events-none ${
                                                (constraintsOpen ? activeConstraintValue : scriptLocked ? scriptText : localScript).trim()
                                                    ? ''
                                                    : 'is-empty'
                                            }`}
                                        >
                                            {constraintsOpen
                                                ? activeConstraintValue.trim() || tUi('双击编辑，留空则使用默认约束')
                                                : scriptLocked
                                                  ? scriptParsePreview(scriptText, 160) || tUi('已连接文本节点')
                                                  : localScript.trim() || tUi('双击输入剧本，或从左侧连接文本节点')}
                                        </div>
                                        <div
                                            data-node-body-drag-overlay
                                            className="absolute inset-0 z-10 cursor-grab touch-none"
                                            onPointerDown={handleBodyOverlayPointerDown}
                                            onDoubleClick={(e) => {
                                                e.stopPropagation();
                                                e.preventDefault();
                                                enterBodyEdit();
                                            }}
                                        />
                                    </>
                                )}
                            </div>
                        </div>

                        <div className="sp-action-row nodrag" onMouseDown={(e) => e.stopPropagation()}>
                            <div className="sp-model-slot">
                                <ChatModelDropdown
                                    scopeId={node.id}
                                    dropdownType="script-parse-chat-model"
                                    value={chatModelValue}
                                    models={chatModels}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    onSelect={handleChatModelSelect}
                                    isModelHiddenInList={isModelHiddenInList}
                                    buttonVariant="transparent"
                                    menuClassName="sketch-chat-popover"
                                    menuAlign="start"
                                    menuMaxHeight={360}
                                    showChannelBar
                                    className="w-full min-w-0"
                                />
                            </div>
                            <button
                                type="button"
                                disabled={!canStart}
                                title={tUi(startTitle)}
                                onClick={startParse}
                                onMouseDown={(e) => e.stopPropagation()}
                                className="sp-primary-btn"
                            >
                                {isGenerating ? (
                                    <Loader2 size={12} className="animate-spin" />
                                ) : (
                                    <Sparkles size={12} />
                                )}
                                <span>{isGenerating ? tUi('解析中…') : tUi('解析脚本')}</span>
                            </button>
                        </div>

                        <div className="sp-advanced nodrag" onMouseDown={(e) => e.stopPropagation()}>
                            <button
                                type="button"
                                aria-expanded={advancedOpen}
                                onClick={() => setAdvancedOpen((v) => !v)}
                                className="sp-advanced-toggle"
                            >
                                <span className="sp-advanced-label">
                                    <SlidersHorizontal size={12} />
                                    {tUi('高级设置')}
                                </span>
                                <span className="sp-advanced-summary">
                                    {!advancedOpen && advancedSummary ? <span>{advancedSummary}</span> : null}
                                    <ChevronDown
                                        size={12}
                                        style={{
                                            transform: advancedOpen ? 'rotate(180deg)' : undefined,
                                            transition: 'transform 140ms ease',
                                        }}
                                    />
                                </span>
                            </button>
                            {advancedOpen ? (
                                <div className="sp-advanced-panel">
                                    <textarea
                                        value={customAnalysisPrompt}
                                        placeholder={tUi('补充拆镜要求（可选），如：偏电影感分镜')}
                                        onChange={(e) => patchSettings({ customAnalysisPrompt: e.target.value })}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                                e.preventDefault();
                                                startParse();
                                            }
                                        }}
                                        className="sp-extra-prompt custom-scrollbar"
                                    />
                                    {selectedModelIsGemini ? (
                                        <div className="sp-setting-row">
                                            <span className="sp-setting-label">{tUi('请求协议')}</span>
                                            <div className="sp-setting-control">
                                                <GeminiApiFormatDropdown
                                                    nodeId={node.id}
                                                    dropdownType="script-parse-gemini-api-format"
                                                    value={geminiApiFormat}
                                                    isDark={isDark}
                                                    activeDropdown={activeDropdown}
                                                    setActiveDropdown={setActiveDropdown}
                                                    onSelect={(format) => {
                                                        setGeminiApiFormat(format);
                                                        patchSettings({ scriptParseGeminiApiFormat: format });
                                                    }}
                                                    buttonVariant="default"
                                                    menuClassName="sketch-chat-popover w-44"
                                                />
                                            </div>
                                        </div>
                                    ) : null}
                                    {showPlatformGroupPicker ? (
                                        <div className="sp-setting-row">
                                            <span className="sp-setting-label">{tUi('渠道分组')}</span>
                                            <div className="sp-setting-control">
                                                <PlatformGroupPicker
                                                    nodeId={node.id}
                                                    platformGroup={platformGroup}
                                                    modelName={selectedChatModelName}
                                                    modelId={chatModelValue}
                                                    modelConfigId={selectedChatConfig?.id}
                                                    isDark={isDark}
                                                    nodeSettings={node.settings as Record<string, unknown> | undefined}
                                                    updateNode={updateNode}
                                                    onGroupChange={(group) => patchSettings({ platformGroup: group })}
                                                    buttonVariant="square"
                                                    className="max-w-full"
                                                />
                                            </div>
                                        </div>
                                    ) : null}
                                    {selectedModelSupportsReasoningEffort ? (
                                        <div className="sp-setting-row">
                                            <span className="sp-setting-label">{tUi('思考强度')}</span>
                                            <div className="sp-setting-control">
                                                <ReasoningEffortDropdown
                                                    nodeId={node.id}
                                                    dropdownType="script-parse-reasoning-effort"
                                                    value={reasoningEffort}
                                                    isDark={isDark}
                                                    activeDropdown={activeDropdown}
                                                    setActiveDropdown={setActiveDropdown}
                                                    onSelect={(effort) => {
                                                        setReasoningEffort(effort);
                                                        patchSettings({ scriptParseReasoningEffort: effort });
                                                    }}
                                                    buttonVariant="default"
                                                    menuAlign="end"
                                                    menuClassName="sketch-chat-popover"
                                                    modelId={chatModelValue}
                                                    modelName={selectedChatModelName}
                                                />
                                            </div>
                                        </div>
                                    ) : null}
                                </div>
                            ) : null}
                        </div>

                        {node.errorMsg ? <div className="sp-error">{node.errorMsg}</div> : null}
                    </>
                )}
            </div>

            {result ? (
                <ScriptParseWorkspace
                    open={workspaceOpen}
                    isDark={isDark}
                    isGenerating={isGenerating}
                    result={result}
                    stage={stage}
                    assetGridCount={assetGridCount}
                    onClose={closeWorkspace}
                    onBackdropClose={closeWorkspaceAndDeselect}
                    onStage={(next) => patchSettings({ scriptParseStage: next })}
                    onResult={(next) => patchResult(next)}
                    onCompose={(mode, shotNo) => {
                        setLocalGenerating(mode === 'smart');
                        handleScriptParseCompose(node.id, mode, shotNo);
                    }}
                    onCreateAssets={(assetKey) => {
                        const onlyKey = typeof assetKey === 'string' && assetKey.trim() ? assetKey.trim() : undefined;
                        pendingAssetKeyRef.current = onlyKey;
                        resumeAssetsRef.current = true;
                        sawAssetGenRef.current = false;
                        handleScriptParseCreateGrid(node.id, 'assets', onlyKey);
                        closeWorkspace();
                    }}
                    onJumpToNode={(nodeId) => {
                        resumeAssetsRef.current = true;
                        sawAssetGenRef.current = Boolean(nodesMap.get(nodeId)?.isGenerating);
                        closeWorkspace();
                        setSelectedNodeId?.(nodeId);
                        setSelectedNodeIds?.(new Set([nodeId]));
                    }}
                    canvasImages={canvasImages}
                    generatingAssetKeys={generatingAssetKeys}
                    composeModelBar={composeModelBar}
                    constraints={constraints}
                    onToast={(message, kind) => notifyCanvas?.(message, kind)}
                />
            ) : null}
        </div>
    );
};
