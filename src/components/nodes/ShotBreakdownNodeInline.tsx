import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    AlertCircle,
    AudioLines,
    Check,
    ChevronDown,
    FileText,
    Film,
    LayoutGrid,
    Link2,
    Loader2,
    MessageSquare,
    Play,
    RotateCcw,
    SlidersHorizontal,
    Square,
    Table2,
} from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import type { ApiConfig } from './types';
import { useLazyContent } from '../../hooks/useLazyContent';
import { getVideoDisplayUrl } from '../../utils/helpers';
import { createNode } from '../../utils/nodeFactory';
import { cancelShotBreakdown } from '../../hooks/useShotBreakdown';
import {
    findShotBreakdownVideoSource,
    resolveShotBreakdownVideoUrl,
} from '../../utils/shotBreakdownVideoSource';
import {
    isGlobalOssUploadEnabled,
    isMediaHostingOssConfigured,
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
} from '../../utils/mediaHostingOss';
import { isCodexChatModel } from '../../utils/codexChat';
import { ChatModelDropdown } from '../UI/ChatModelDropdown';
import { GeminiApiFormatDropdown } from '../UI/GeminiApiFormatDropdown';
import { ReasoningEffortDropdown } from '../UI/ReasoningEffortDropdown';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { useShowGatewayKeyPicker } from '../../hooks/usePlatformGroupTokens';
import { getModelSettings } from '../../utils/modelSettingsMemory';
import { apiConfigManager } from '../../config/api.manager';
import { setActiveDropdown as setStoreActiveDropdown } from '../../utils/nodeDropdownStore';
import {
    isGeminiChatModel,
    normalizeGeminiApiFormat,
    type GeminiChatApiFormat,
} from '../../utils/geminiChatApi';
import {
    getReasoningEffortOptionsForModel,
    normalizeReasoningEffortForModel,
    resolveMergedChatModelSelection,
    supportsReasoningEffortForModel,
    type ReasoningEffort,
} from '../../utils/reasoningEffort';
import {
    anyShotBreakdownDim,
    fmtClockMmSs,
    readShotBreakdownDims,
    readShotBreakdownResult,
    shotBreakdownResultToMarkdown,
    SHOT_BREAKDOWN_DIM_LABELS,
    type ShotBreakdownDimKey,
    type ShotBreakdownDims,
} from '../../utils/shotBreakdown';
import { ShotBreakdownResultDialog, type ShotBreakdownTableWidths } from './ShotBreakdownResultDialog';
import { openChatPanel } from '../../utils/chatPanelOpenStore';
import { attachBoxSelectedCanvasNodesToChat } from '../../utils/chatCanvasBoxSelectAttach';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import './ShotBreakdownNodeInline.css';

interface ShotBreakdownNodeInlineProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    apiConfigs: ApiConfig[];
    generateId: () => string;
    handleShotBreakdown: (nodeId: string) => void;
    notifyCanvas?: (message: string, kind: 'success' | 'error') => void;
    activeDropdown?: { nodeId: string; type: string } | null;
    setActiveDropdown?: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
}

const DIM_ICONS: Record<ShotBreakdownDimKey, typeof LayoutGrid> = {
    storyboard: LayoutGrid,
    cameraMoves: Film,
    musicRef: AudioLines,
};

async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            ta.remove();
            return ok;
        } catch {
            return false;
        }
    }
}

function asStringIds(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
}

export const ShotBreakdownNodeInline: React.FC<ShotBreakdownNodeInlineProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode,
    setNodes,
    setConnections,
    apiConfigs,
    generateId,
    handleShotBreakdown,
    notifyCanvas,
    activeDropdown = null,
    setActiveDropdown = setStoreActiveDropdown,
}) => {
    useUiLanguage();
    const [resultOpen, setResultOpen] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [probedMeta, setProbedMeta] = useState<{ src: string; duration: number; w: number; h: number } | null>(null);
    const [agentUseAliyunOss, setAgentUseAliyunOss] = useState(
        () => Boolean((node.settings as Record<string, unknown> | undefined)?.agentUseAliyunOss),
    );
    useEffect(() => {
        setAgentUseAliyunOss(Boolean((node.settings as Record<string, unknown> | undefined)?.agentUseAliyunOss));
    }, [node.id, node.settings?.agentUseAliyunOss]);

    const [globalOssUploadEnabled, setGlobalOssUploadEnabled] = useState(() => isGlobalOssUploadEnabled());
    const [ossConfigured, setOssConfigured] = useState(() => isMediaHostingOssConfigured());
    useEffect(() => {
        const sync = () => {
            setGlobalOssUploadEnabled(isGlobalOssUploadEnabled());
            setOssConfigured(isMediaHostingOssConfigured());
        };
        sync();
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
    }, []);

    const nodesMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
    const videoSourceNode = useMemo(
        () => findShotBreakdownVideoSource(node.id, connections, nodesMap),
        [connections, node.id, nodesMap],
    );

    const rawVideoContent = useMemo(
        () => resolveShotBreakdownVideoUrl(videoSourceNode, connections, nodesMap) || undefined,
        [videoSourceNode, connections, nodesMap],
    );
    const { content: loadedVideoContent, isLoading: isVideoContentLoading } = useLazyContent(rawVideoContent, {
        nodeType: 'video-input',
        preferConstantDisplay: true,
        allowSessionBlob: true,
        allowDirectOssUrl: true,
    });
    const displayVideoUrl =
        getVideoDisplayUrl(loadedVideoContent || rawVideoContent || '') ||
        loadedVideoContent ||
        rawVideoContent ||
        '';
    const videoPosterUrl = videoSourceNode
        ? ((videoSourceNode.videoPosterUrl as string | undefined) ||
           ((videoSourceNode.settings as Record<string, unknown> | undefined)?.videoPosterUrl as string | undefined))
        : undefined;

    const sourceMeta = videoSourceNode?.videoMeta;
    const effectiveMeta = useMemo(() => {
        const metaW = Number(sourceMeta?.w) || 0;
        const metaH = Number(sourceMeta?.h) || 0;
        const metaDur = Number(sourceMeta?.duration) || 0;
        const probed = probedMeta && probedMeta.src === displayVideoUrl ? probedMeta : null;
        return {
            w: metaW > 0 ? metaW : probed?.w || 0,
            h: metaH > 0 ? metaH : probed?.h || 0,
            duration: metaDur > 0 ? metaDur : probed?.duration || 0,
        };
    }, [sourceMeta?.w, sourceMeta?.h, sourceMeta?.duration, probedMeta, displayVideoUrl]);

    const patchSettings = useCallback(
        (patch: Record<string, unknown>) => {
            setNodes((prev) =>
                prev.map((n) => (n.id === node.id ? { ...n, settings: { ...n.settings, ...patch } } : n)),
            );
        },
        [node.id, setNodes],
    );

    const rawChatModelValue =
        (node.settings?.chatModel as string) || (node.settings?.model as string) || 'gemini-3-pro';
    const mergedSelection = useMemo(
        () => resolveMergedChatModelSelection(rawChatModelValue),
        [rawChatModelValue],
    );
    const chatModelValue = mergedSelection.id;
    const supportedChatModels = useMemo(
        () => apiConfigs.filter((c) => c.type === 'Chat' && !isCodexChatModel(c.id)),
        [apiConfigs],
    );
    const selectedChatConfig = useMemo(
        () =>
            supportedChatModels.find((c) => c.id === chatModelValue) ||
            apiConfigs.find((c) => c.id === chatModelValue && c.type === 'Chat') ||
            supportedChatModels.find((c) => c.id === 'gemini-3-pro') ||
            supportedChatModels[0],
        [supportedChatModels, apiConfigs, chatModelValue],
    );
    const chatModels = useMemo(() => {
        if (!selectedChatConfig || supportedChatModels.some((c) => c.id === selectedChatConfig.id)) {
            return supportedChatModels;
        }
        return [selectedChatConfig, ...supportedChatModels];
    }, [supportedChatModels, selectedChatConfig]);

    const selectedModelId = selectedChatConfig?.id || chatModelValue;
    const selectedChatModelName = selectedChatConfig?.modelName || selectedModelId;
    const isLegacyCodexSelected = isCodexChatModel(selectedModelId);
    const hasConfiguredChatModel = Boolean(selectedChatConfig && !isLegacyCodexSelected);
    const selectedModelIsGemini = !isLegacyCodexSelected && isGeminiChatModel(selectedModelId, selectedChatModelName);
    const selectedModelSupportsReasoningEffort =
        !isLegacyCodexSelected &&
        supportsReasoningEffortForModel(selectedModelId, selectedChatModelName);
    const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
    const showPlatformGroupPicker = useShowGatewayKeyPicker(selectedChatConfig, globalBaseUrl);
    const platformGroup = useMemo(() => {
        const saved = String(node.settings?.platformGroup ?? '').trim();
        if (saved) return saved;
        const mem = getModelSettings(selectedModelId);
        return mem?.platformGroup || PLATFORM_GROUP_AUTO;
    }, [node.settings?.platformGroup, selectedModelId]);

    const [geminiApiFormat, setGeminiApiFormat] = useState<GeminiChatApiFormat>(() =>
        normalizeGeminiApiFormat(node.settings?.shotBreakdownGeminiApiFormat),
    );
    useEffect(() => {
        setGeminiApiFormat(normalizeGeminiApiFormat(node.settings?.shotBreakdownGeminiApiFormat));
    }, [node.settings?.shotBreakdownGeminiApiFormat]);

    const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(() =>
        normalizeReasoningEffortForModel(
            selectedModelId,
            mergedSelection.effort ?? node.settings?.shotBreakdownReasoningEffort,
            selectedChatModelName,
        ),
    );
    useEffect(() => {
        setReasoningEffort(
            normalizeReasoningEffortForModel(
                selectedModelId,
                node.settings?.shotBreakdownReasoningEffort,
                selectedChatModelName,
            ),
        );
    }, [node.settings?.shotBreakdownReasoningEffort, selectedModelId, selectedChatModelName]);

    useEffect(() => {
        if (mergedSelection.id === rawChatModelValue) return;
        patchSettings({
            chatModel: mergedSelection.id,
            model: mergedSelection.id,
            ...(mergedSelection.effort ? { shotBreakdownReasoningEffort: mergedSelection.effort } : {}),
        });
        if (mergedSelection.effort) setReasoningEffort(mergedSelection.effort);
    }, [mergedSelection, rawChatModelValue, patchSettings]);

    const dims = readShotBreakdownDims(node.settings as Record<string, unknown> | undefined);
    const result = readShotBreakdownResult(node.settings as Record<string, unknown> | undefined);
    const activeTab = String(node.settings?.shotBreakdownTab || 'storyboard') as ShotBreakdownDimKey;
    const customAnalysisPrompt = (node.settings?.customAnalysisPrompt as string) || '';
    const isGenerating = Boolean(node.isGenerating);
    const hasDim = anyShotBreakdownDim(dims);
    const hasVideoReady = Boolean(videoSourceNode && rawVideoContent);
    const canStart = Boolean(hasVideoReady && hasDim && hasConfiguredChatModel && !isGenerating);
    const status = String(node.settings?.shotBreakdownStatus || (result ? 'done' : 'idle'));
    const rawProgress = Number(node.settings?.shotBreakdownProgress);
    const progressPct = Number.isFinite(rawProgress)
        ? Math.max(4, Math.min(100, Math.round(rawProgress * 100)))
        : 10;
    const groupedCount = asStringIds(node.settings?.shotBreakdownOutputGroupIds).length;
    const showOssToggle = !globalOssUploadEnabled && ossConfigured;
    const hasAdvancedControls =
        selectedModelIsGemini || showPlatformGroupPicker || selectedModelSupportsReasoningEffort || showOssToggle;

    const advancedSummary = useMemo(() => {
        const parts: string[] = [];
        if (selectedModelIsGemini) {
            parts.push(geminiApiFormat === 'gemini-official' ? tUi('官方') : tUi('兼容'));
        }
        if (selectedModelSupportsReasoningEffort) {
            const opts = getReasoningEffortOptionsForModel(selectedModelId, selectedChatModelName);
            const matched = opts.find((opt) => opt.value === reasoningEffort);
            if (matched?.label) parts.push(tUi(matched.label));
        }
        if (showOssToggle && agentUseAliyunOss) parts.push('OSS');
        return parts.join(' · ');
    }, [
        selectedModelIsGemini,
        geminiApiFormat,
        selectedModelSupportsReasoningEffort,
        selectedModelId,
        selectedChatModelName,
        reasoningEffort,
        showOssToggle,
        agentUseAliyunOss,
    ]);

    const handleChatModelSelect = useCallback(
        (modelId: string) => {
            const mem = getModelSettings(modelId);
            patchSettings({
                chatModel: modelId,
                model: modelId,
                platformGroup: mem?.platformGroup || PLATFORM_GROUP_AUTO,
            });
        },
        [patchSettings],
    );

    const toast = useCallback(
        (message: string, kind: 'success' | 'error' = 'success') => {
            notifyCanvas?.(message, kind);
        },
        [notifyCanvas],
    );

    const toggleDim = useCallback(
        (key: ShotBreakdownDimKey) => {
            const next: ShotBreakdownDims = { ...dims, [key]: !dims[key] };
            if (!anyShotBreakdownDim(next)) {
                toast(tUi('至少保留一个拆解维度'), 'error');
                return;
            }
            patchSettings({ shotBreakdownDims: next });
        },
        [dims, patchSettings, toast],
    );

    const startBreakdown = useCallback(() => {
        if (!canStart) return;
        handleShotBreakdown(node.id);
    }, [canStart, handleShotBreakdown, node.id]);

    const stopBreakdown = useCallback(() => {
        cancelShotBreakdown(node.id);
    }, [node.id]);

    const primaryLabel = isGenerating
        ? tUi('停止')
        : status === 'failed'
          ? tUi('重试')
          : result
            ? tUi('重新拉片')
            : tUi('开始拉片');

    const writeToTextNode = useCallback(() => {
        if (!result) return;
        const markdown = shotBreakdownResultToMarkdown(result);
        const writtenTo = asStringIds(node.settings?.shotBreakdownWrittenTo);
        const existingId = writtenTo.find((id) => nodesMap.get(id)?.type === 'text-node');
        if (existingId) {
            const existing = nodesMap.get(existingId);
            if (existing) {
                updateNode(existingId, {
                    prompt: markdown,
                    settings: { ...existing.settings, text: markdown },
                });
                toast(tUi('已更新文本节点'));
                return;
            }
        }
        const newId = generateId();
        const created = createNode(
            newId,
            'text-node',
            node.x + node.width + 80,
            node.y,
            undefined,
            { text: markdown },
            nodes,
        );
        created.prompt = markdown;
        setNodes((prev) => [...prev, created]);
        setConnections((prev) => [...prev, { id: generateId(), from: node.id, to: newId }]);
        patchSettings({ shotBreakdownWrittenTo: [...writtenTo, newId] });
        toast(tUi('已写入文本节点'));
    }, [result, node, nodes, nodesMap, generateId, setNodes, setConnections, updateNode, patchSettings, toast]);

    const sendToChat = useCallback(async () => {
        if (!result) return;
        const outputIds = asStringIds(node.settings?.shotBreakdownOutputNodeIds);
        openChatPanel();
        await attachBoxSelectedCanvasNodesToChat([node.id, ...outputIds], nodes);
        toast(tUi('已发送到对话'));
    }, [result, node.id, node.settings?.shotBreakdownOutputNodeIds, nodes, toast]);

    const visibleTabs = [
        dims.storyboard || (result?.storyboard.length ?? 0) > 0
            ? (['storyboard', `${tUi('分镜')}${result?.storyboard.length ? ` (${result.storyboard.length})` : ''}`] as const)
            : null,
        dims.cameraMoves || (result?.cameraMoves.length ?? 0) > 0
            ? (['cameraMoves', `${tUi('动态')}${result?.cameraMoves.length ? ` (${result.cameraMoves.length})` : ''}`] as const)
            : null,
        dims.musicRef || result?.musicRef
            ? (['musicRef', tUi('音乐')] as const)
            : null,
    ].filter(Boolean) as Array<readonly [ShotBreakdownDimKey, string]>;
    const tab = visibleTabs.some(([key]) => key === activeTab) ? activeTab : visibleTabs[0]?.[0] || 'storyboard';

    const resultStats = useMemo(() => {
        if (!result) return '';
        const parts: string[] = [];
        if (result.storyboard.length) parts.push(`${tUi('分镜')} ${result.storyboard.length}`);
        if (result.cameraMoves.length) parts.push(`${tUi('动态')} ${result.cameraMoves.length}`);
        if (result.musicRef) parts.push(tUi('音乐'));
        if (groupedCount > 0) parts.push(tUi('{0} 组', groupedCount));
        return parts.join(' · ') || tUi('拉片完成');
    }, [result, groupedCount]);

    const metaText = useMemo(() => {
        const items: string[] = [];
        if (effectiveMeta.duration > 0) items.push(fmtClockMmSs(effectiveMeta.duration));
        if (effectiveMeta.w > 0 && effectiveMeta.h > 0) items.push(`${effectiveMeta.w}×${effectiveMeta.h}`);
        return items.join(' · ');
    }, [effectiveMeta]);

    return (
        <div className={`sb-node ${isDark ? 'is-dark' : ''}`}>
            <div className="sb-body custom-scrollbar">
                <div className={`sb-preview ${!hasVideoReady ? 'is-empty' : ''}`}>
                    {!videoSourceNode ? (
                        <div className="sb-preview-placeholder">
                            <Link2 size={20} />
                            <div className="sb-preview-placeholder-title">{tUi('从左侧连入视频')}</div>
                            <div className="sb-preview-placeholder-sub">{tUi('支持上传视频、视频节点或生成视频')}</div>
                        </div>
                    ) : !rawVideoContent ? (
                        <div className="sb-preview-placeholder">
                            <Film size={20} />
                            <div className="sb-preview-placeholder-title">{tUi('上游视频尚未就绪')}</div>
                            <div className="sb-preview-placeholder-sub">{tUi('请先上传或生成视频内容')}</div>
                        </div>
                    ) : isVideoContentLoading ? (
                        <Loader2 size={20} className="animate-spin opacity-60" />
                    ) : displayVideoUrl ? (
                        <>
                            <video
                                src={displayVideoUrl}
                                poster={videoPosterUrl}
                                muted
                                playsInline
                                preload="metadata"
                                onLoadedMetadata={(e) => {
                                    const v = e.currentTarget;
                                    setProbedMeta({
                                        src: displayVideoUrl,
                                        duration: Number.isFinite(v.duration) ? v.duration : 0,
                                        w: v.videoWidth || 0,
                                        h: v.videoHeight || 0,
                                    });
                                }}
                            />
                            {metaText && !isGenerating ? <div className="sb-preview-meta">{metaText}</div> : null}
                        </>
                    ) : (
                        <div className="sb-preview-placeholder">
                            <Film size={20} />
                            <div className="sb-preview-placeholder-title">{tUi('无法加载视频预览')}</div>
                        </div>
                    )}

                    {isGenerating ? (
                        <div className="sb-preview-overlay">
                            <Loader2 size={20} className="animate-spin" />
                            <span className="text-xs font-medium">
                                {status === 'grouping' ? tUi('正在生成分镜卡片…') : tUi('分析视频中…')}
                            </span>
                            <div className="sb-progress-track">
                                <div className="sb-progress-bar" style={{ width: `${progressPct}%` }} />
                            </div>
                            <button
                                type="button"
                                className="sb-stop-pill nodrag"
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={stopBreakdown}
                            >
                                <Square size={10} fill="currentColor" />
                                {tUi('停止')}
                            </button>
                        </div>
                    ) : null}
                </div>

                <div className="sb-section">
                    <div className="sb-section-head">
                        <span className="sb-section-title">{tUi('拆解维度')}</span>
                        <span className="sb-section-hint">{tUi('可多选')}</span>
                    </div>
                    <div className="sb-dims-grid">
                        {SHOT_BREAKDOWN_DIM_LABELS.map(({ key, label }) => {
                            const on = dims[key];
                            const Icon = DIM_ICONS[key];
                            return (
                                <button
                                    key={key}
                                    type="button"
                                    aria-pressed={on}
                                    onClick={() => toggleDim(key)}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    className={`sb-dim-btn nodrag ${on ? 'is-active' : ''}`}
                                >
                                    {on ? <Check size={12} strokeWidth={2.5} /> : <Icon size={12} />}
                                    {tUi(label)}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="sb-composer nodrag nowheel" onMouseDown={(e) => e.stopPropagation()}>
                    <textarea
                        value={customAnalysisPrompt}
                        placeholder={tUi('补充要求（可选），如：关注转场和节奏')}
                        onChange={(e) => patchSettings({ customAnalysisPrompt: e.target.value })}
                        onMouseDown={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                startBreakdown();
                            }
                        }}
                        className="sb-prompt-input custom-scrollbar"
                    />
                    <div className="sb-action-row">
                        <div className="sb-model-slot">
                            <ChatModelDropdown
                                scopeId={node.id}
                                dropdownType="shot-breakdown-chat-model"
                                value={selectedModelId}
                                models={chatModels}
                                isDark={isDark}
                                activeDropdown={activeDropdown}
                                setActiveDropdown={setActiveDropdown}
                                onSelect={handleChatModelSelect}
                                buttonVariant="transparent"
                                menuClassName="sketch-chat-popover"
                                menuAlign="start"
                                menuMaxHeight={360}
                                scrollToSelected={false}
                                showChannelBar
                                className="w-full min-w-0"
                            />
                        </div>
                        <button
                            type="button"
                            disabled={!isGenerating && !canStart}
                            onClick={isGenerating ? stopBreakdown : startBreakdown}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`sb-primary-btn nodrag ${isGenerating ? 'is-stop' : ''}`}
                        >
                            {isGenerating ? (
                                <Square size={11} fill="currentColor" />
                            ) : status === 'failed' ? (
                                <RotateCcw size={12} />
                            ) : (
                                <Play size={11} fill="currentColor" />
                            )}
                            {primaryLabel}
                        </button>
                    </div>
                </div>

                {isLegacyCodexSelected ? (
                    <div className="sb-notice is-warn">
                        <AlertCircle size={14} className="shrink-0 mt-0.5" />
                        <span className="sb-notice-text">
                            {tUi('当前选中的 Codex 模型不支持视频理解，请切换为 Gemini 或其他多模态模型')}
                        </span>
                    </div>
                ) : !supportedChatModels.length ? (
                    <div className="sb-notice is-warn">
                        <AlertCircle size={14} className="shrink-0 mt-0.5" />
                        <span className="sb-notice-text">
                            {tUi('暂未配置可用的对话/视觉模型，请先在设置中添加模型')}
                        </span>
                    </div>
                ) : null}

                {hasAdvancedControls ? (
                    <div className="sb-advanced nodrag" onMouseDown={(e) => e.stopPropagation()}>
                        <button
                            type="button"
                            aria-expanded={advancedOpen}
                            onClick={() => setAdvancedOpen((v) => !v)}
                            className="sb-advanced-toggle"
                        >
                            <span className="sb-advanced-label">
                                <SlidersHorizontal size={12} />
                                {tUi('高级设置')}
                            </span>
                            <span className="sb-advanced-summary">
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
                            <div className="sb-advanced-panel">
                                {selectedModelIsGemini ? (
                                    <div className="sb-setting-row">
                                        <span className="sb-setting-label">{tUi('请求协议')}</span>
                                        <div className="sb-setting-control">
                                            <GeminiApiFormatDropdown
                                                nodeId={node.id}
                                                dropdownType="shot-breakdown-gemini-api-format"
                                                value={geminiApiFormat}
                                                isDark={isDark}
                                                activeDropdown={activeDropdown}
                                                setActiveDropdown={setActiveDropdown}
                                                onSelect={(format) => {
                                                    setGeminiApiFormat(format);
                                                    patchSettings({ shotBreakdownGeminiApiFormat: format });
                                                }}
                                                buttonVariant="default"
                                                menuClassName="sketch-chat-popover w-44"
                                            />
                                        </div>
                                    </div>
                                ) : null}
                                {showPlatformGroupPicker ? (
                                    <div className="sb-setting-row">
                                        <span className="sb-setting-label">{tUi('渠道分组')}</span>
                                        <div className="sb-setting-control">
                                            <PlatformGroupPicker
                                                nodeId={node.id}
                                                platformGroup={platformGroup}
                                                modelName={selectedChatModelName}
                                                modelId={selectedModelId}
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
                                    <div className="sb-setting-row">
                                        <span className="sb-setting-label">{tUi('思考强度')}</span>
                                        <div className="sb-setting-control">
                                            <ReasoningEffortDropdown
                                                nodeId={node.id}
                                                dropdownType="shot-breakdown-reasoning-effort"
                                                value={reasoningEffort}
                                                isDark={isDark}
                                                activeDropdown={activeDropdown}
                                                setActiveDropdown={setActiveDropdown}
                                                onSelect={(effort) => {
                                                    setReasoningEffort(effort);
                                                    patchSettings({ shotBreakdownReasoningEffort: effort });
                                                }}
                                                buttonVariant="default"
                                                menuAlign="end"
                                                menuClassName="sketch-chat-popover"
                                                modelId={selectedModelId}
                                                modelName={selectedChatModelName}
                                            />
                                        </div>
                                    </div>
                                ) : null}
                                {showOssToggle ? (
                                    <div className="sb-setting-row">
                                        <span className="sb-setting-label" title={tUi('开启后：关联视频先上传至阿里云 OSS')}>
                                            {tUi('OSS 上传')}
                                        </span>
                                        <div className="sb-setting-control">
                                            <button
                                                type="button"
                                                aria-pressed={agentUseAliyunOss}
                                                onClick={() => {
                                                    const next = !agentUseAliyunOss;
                                                    setAgentUseAliyunOss(next);
                                                    patchSettings({ agentUseAliyunOss: next });
                                                }}
                                                className={`sb-switch-btn ${agentUseAliyunOss ? 'is-on' : ''}`}
                                            >
                                                {agentUseAliyunOss ? tUi('已开启') : tUi('已关闭')}
                                            </button>
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                        ) : null}
                    </div>
                ) : null}

                {node.errorMsg ? (
                    <div className="sb-notice is-error">
                        <AlertCircle size={14} className="shrink-0 mt-0.5" />
                        <span className="sb-notice-text">{node.errorMsg}</span>
                        {canStart ? (
                            <button
                                type="button"
                                className="sb-notice-action nodrag"
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={startBreakdown}
                            >
                                {tUi('重试')}
                            </button>
                        ) : null}
                    </div>
                ) : null}

                {result ? (
                    <div className="sb-result nodrag" onMouseDown={(e) => e.stopPropagation()}>
                        <button
                            type="button"
                            aria-haspopup="dialog"
                            aria-expanded={resultOpen}
                            onClick={() => setResultOpen(true)}
                            className="sb-result-main"
                        >
                            <Table2 size={16} className="shrink-0 opacity-70" />
                            <span className="min-w-0 flex-1">
                                <span className="sb-result-title">{tUi('查看拉片表格')}</span>
                                <span className="sb-result-sub">{resultStats}</span>
                            </span>
                        </button>
                        <div className="sb-result-actions">
                            <button
                                type="button"
                                className="sb-icon-btn"
                                title={tUi('写入文本节点')}
                                aria-label={tUi('写入文本节点')}
                                onClick={writeToTextNode}
                            >
                                <FileText size={13} />
                            </button>
                            <button
                                type="button"
                                className="sb-icon-btn"
                                title={tUi('发送到对话')}
                                aria-label={tUi('发送到对话')}
                                onClick={() => { void sendToChat(); }}
                            >
                                <MessageSquare size={13} />
                            </button>
                        </div>
                    </div>
                ) : null}
            </div>

            {resultOpen && result && (
                <ShotBreakdownResultDialog
                    result={result}
                    tab={tab}
                    tabs={visibleTabs}
                    isDark={isDark}
                    columnWidths={node.settings?.shotBreakdownTableColumnWidths as ShotBreakdownTableWidths | undefined}
                    onColumnWidthsChange={(key, widths) =>
                        patchSettings({
                            shotBreakdownTableColumnWidths: {
                                ...(node.settings?.shotBreakdownTableColumnWidths as ShotBreakdownTableWidths),
                                [key]: widths,
                            },
                        })
                    }
                    onTabChange={(key) => patchSettings({ shotBreakdownTab: key })}
                    onCopy={async (text) => {
                        const ok = await copyText(text);
                        toast(ok ? tUi('已复制') : tUi('复制失败'), ok ? 'success' : 'error');
                    }}
                    onWriteToText={() => {
                        writeToTextNode();
                        setResultOpen(false);
                    }}
                    onSendToChat={() => {
                        void sendToChat();
                        setResultOpen(false);
                    }}
                    onClose={() => setResultOpen(false)}
                />
            )}
        </div>
    );
};

export default ShotBreakdownNodeInline;
