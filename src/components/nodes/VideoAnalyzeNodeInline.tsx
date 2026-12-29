import React, { useCallback, useEffect, useState, useMemo } from 'react';
import { ArrowUp, Camera, Loader2, ChevronRight, Code, ClipboardCopy, Image as ImageIcon, Link as LinkIcon, Video } from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import type { ApiConfig } from './types';
import {
    findShotBreakdownVideoSource,
    isShotBreakdownVideoSourceNode,
    resolveShotBreakdownVideoUrl,
} from '../../utils/shotBreakdownVideoSource';
import { pickInputImageVideoPlayUrl } from '../../utils/canvasNodeThumbUrl';
import { useLazyContent } from '../../hooks/useLazyContent';
import { getVideoDisplayUrl } from '../../utils/helpers';
import {
    isGlobalOssUploadEnabled,
    isMediaHostingOssConfigured,
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
} from '../../utils/mediaHostingOss';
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
    normalizeReasoningEffortForModel,
    resolveMergedChatModelSelection,
    supportsReasoningEffortForModel,
    type ReasoningEffort,
} from '../../utils/reasoningEffort';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface VideoAnalyzeNodeInlineProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    apiConfigs: ApiConfig[];
    generateId: () => string;
    handleGeneratePrompts: (nodeId: string) => void;
    handleAutoVideoAnalysis: (nodeId: string) => void;
    activeDropdown?: { nodeId: string; type: string } | null;
    setActiveDropdown?: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
}

export const VideoAnalyzeNodeInline: React.FC<VideoAnalyzeNodeInlineProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode,
    setNodes,
    setConnections,
    apiConfigs,
    generateId,
    handleGeneratePrompts,
    handleAutoVideoAnalysis,
    activeDropdown = null,
    setActiveDropdown = setStoreActiveDropdown,
}) => {
    useUiLanguage();
    // 本地加载状态：用于在点击按钮瞬间立即反馈，而不依赖全局节点刷新
    const [localGenerating, setLocalGenerating] = useState(false);
    /** 与 Agent 节点一致：勾选后视频先上传用户阿里云 OSS，以公网 URL 调用 Chat */
    const [agentUseAliyunOss, setAgentUseAliyunOss] = useState(
        () => Boolean((node.settings as Record<string, unknown> | undefined)?.agentUseAliyunOss),
    );

    useEffect(() => {
        setAgentUseAliyunOss(Boolean((node.settings as Record<string, unknown> | undefined)?.agentUseAliyunOss));
    }, [node.id, node.settings?.agentUseAliyunOss]);

    useEffect(() => {
        if (!node.isGenerating && localGenerating) {
            setLocalGenerating(false);
        }
    }, [node.isGenerating, localGenerating]);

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

    const resolveDisplayVideoCandidate = useCallback((source: CanvasNode | null | undefined): string => {
        if (!source) return '';
        if (source.type === 'input-image') {
            const playUrl = pickInputImageVideoPlayUrl(source);
            if (playUrl) return playUrl;
        }
        const resolved = resolveShotBreakdownVideoUrl(source);
        if (resolved && !resolved.startsWith('local-asset://')) return resolved;
        const content = typeof source.content === 'string' ? source.content.trim() : '';
        if (content && !content.startsWith('local-asset://')) return content;
        return '';
    }, []);

    const directVideoContent = useMemo(
        () => resolveDisplayVideoCandidate(videoSourceNode),
        [resolveDisplayVideoCandidate, videoSourceNode],
    );

    const upstreamVideoContent = useMemo(() => {
        if (!videoSourceNode || directVideoContent) return null;
        if (videoSourceNode.type !== 'video-input') return null;
        for (const c of connections) {
            if (c.to !== videoSourceNode.id) continue;
            const source = nodesMap.get(c.from);
            if (!isShotBreakdownVideoSourceNode(source)) continue;
            const url = resolveDisplayVideoCandidate(source);
            if (url) return url;
        }
        return null;
    }, [videoSourceNode, directVideoContent, connections, nodesMap, resolveDisplayVideoCandidate]);

    const rawVideoContent = directVideoContent || upstreamVideoContent || undefined;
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
        ? ((videoSourceNode as CanvasNode).videoPosterUrl as string | undefined)
        : undefined;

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
        normalizeGeminiApiFormat(node.settings?.videoAnalyzeGeminiApiFormat),
    );
    useEffect(() => {
        setGeminiApiFormat(normalizeGeminiApiFormat(node.settings?.videoAnalyzeGeminiApiFormat));
    }, [node.settings?.videoAnalyzeGeminiApiFormat]);
    const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(() =>
        normalizeReasoningEffortForModel(
            chatModelValue,
            resolveMergedChatModelSelection(rawChatModelValue).effort ?? node.settings?.videoAnalyzeReasoningEffort,
            selectedChatModelName,
        ),
    );
    useEffect(() => {
        setReasoningEffort(normalizeReasoningEffortForModel(
            chatModelValue,
            node.settings?.videoAnalyzeReasoningEffort,
            selectedChatModelName,
        ));
    }, [node.settings?.videoAnalyzeReasoningEffort, chatModelValue, selectedChatModelName]);
    useEffect(() => {
        const merged = resolveMergedChatModelSelection(rawChatModelValue);
        if (merged.id === rawChatModelValue) return;
        updateNode(node.id, {
            settings: {
                ...node.settings,
                chatModel: merged.id,
                model: merged.id,
                ...(merged.effort ? { videoAnalyzeReasoningEffort: merged.effort } : {}),
            },
        });
        if (merged.effort) setReasoningEffort(merged.effort);
    }, [rawChatModelValue, node.id, node.settings, updateNode]);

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

    const handleGeminiApiFormatChange = useCallback(
        (format: GeminiChatApiFormat) => {
            setGeminiApiFormat(format);
            updateNode(node.id, {
                settings: { ...node.settings, videoAnalyzeGeminiApiFormat: format },
            });
        },
        [node.id, node.settings, updateNode],
    );

    const handleReasoningEffortChange = useCallback(
        (effort: ReasoningEffort) => {
            setReasoningEffort(effort);
            updateNode(node.id, {
                settings: { ...node.settings, videoAnalyzeReasoningEffort: effort },
            });
        },
        [node.id, node.settings, updateNode],
    );

    const handlePlatformGroupChange = useCallback(
        (group: string) => {
            updateNode(node.id, {
                settings: { ...node.settings, platformGroup: group },
            });
        },
        [node.id, node.settings, updateNode],
    );

    // 渲染未连接状态
    if (!videoSourceNode) {
        return (
            <div
                className={`relative w-full h-full flex flex-col overflow-hidden transition-colors pointer-events-auto video-analyze-container ${isDark ? 'bg-[#1a1a1a]' : 'bg-white'}`}
            >
                <div className="flex-1 flex flex-col px-3 pt-2 pb-3 min-h-0">
                    <div
                        className={`flex-1 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-[11px] ${
                            isDark
                                ? 'bg-[#121212] border-white/15 text-zinc-500'
                                : 'bg-zinc-50 border-zinc-300 text-zinc-500'
                        }`}
                    >
                        <LinkIcon size={20} className={isDark ? 'text-zinc-500' : 'text-zinc-400'} />
                        <span>{tUi("请连接一个视频输入节点")}</span>
                    </div>
                </div>
            </div>
        );
    }

    const isVideoInputNode = videoSourceNode.type === 'video-input';
    const isFromInputImage = videoSourceNode.type === 'input-image';
    
    // 获取视频文件名：优先使用 videoFileName，其次尝试从其他属性或 URL 中提取
    let videoFileName = (videoSourceNode as CanvasNode).videoFileName;
    if (!videoFileName && !isVideoInputNode) {
        // 尝试从 nodeName 获取
        videoFileName = (videoSourceNode as CanvasNode).nodeName;
        // 如果 nodeName 不存在，尝试从 prompt 获取（可能包含文件名）
        if (!videoFileName && (videoSourceNode as CanvasNode).prompt) {
            const prompt = (videoSourceNode as CanvasNode).prompt as string;
            // 如果 prompt 看起来像文件名（包含扩展名），使用它
            if (/\.(mp4|webm|mov|m4v|ogg)(\?|#|$)/i.test(prompt)) {
                videoFileName = prompt;
            }
        }
        // 如果还是没有，尝试从视频 URL 中提取文件名
        const nameSourceUrl = displayVideoUrl || (typeof videoSourceNode.content === 'string' ? videoSourceNode.content : '');
        if (!videoFileName && nameSourceUrl) {
            const cleanUrl = nameSourceUrl.split(/[?#]/, 1)[0] || '';
            if (cleanUrl.includes('/')) {
                const fileName = cleanUrl.split('/').pop() || '';
                if (fileName && /\.(mp4|webm|mov|m4v|ogg)$/i.test(fileName)) {
                    videoFileName = fileName;
                }
            }
        }
        // 如果仍然没有，使用默认值
        if (!videoFileName) {
            videoFileName = isFromInputImage ? '来自图片输入节点' : '未命名视频';
        }
    } else if (!videoFileName) {
        videoFileName = '未命名视频';
    }
    const videoDuration = ((videoSourceNode as CanvasNode).videoMeta as { duration?: number })?.duration || 0;
    const selectedKeyframes = ((videoSourceNode as CanvasNode).selectedKeyframes as Array<{ url: string; time: number }>) || [];
    const isGenerating = node.isGenerating || localGenerating;
    const customAnalysisPrompt = (node.settings?.customAnalysisPrompt as string) || '';
    const analysisResults = (node.analysisResults as Array<{
        scene_index?: number;
        time_range?: string;
        keyframes?: Array<{
            type?: string;
            time: number;
            description?: string;
            mj_prompt?: string;
            jimeng_prompt?: string;
        }>;
    }> | undefined) || [];
    const hasResults = analysisResults.length > 0;
    const metaLabel = isVideoInputNode && (videoDuration > 0 || selectedKeyframes.length > 0)
        ? `${videoDuration.toFixed(1)}s · ${selectedKeyframes.length}`
        : '';
    const actionLabel = isGenerating ? tUi("AI 正在拆解视频中...") : tUi("开始拆解视频");

    const triggerAnalysis = () => {
        if (isGenerating) return;
        // 点击瞬间立刻进入本地“生成中”状态，提升交互反馈
        setLocalGenerating(true);
        // 统一走“视频拆解（video + chat 模型）”
        handleAutoVideoAnalysis(node.id);
    };

    // 获取关键帧图片URL（仅视频输入节点有 frames）
    const getFrameImageUrl = (frameTime: number) => {
        if (!isVideoInputNode) return null;
        const vn = videoSourceNode as CanvasNode;
        const selectedFrame = (vn.selectedKeyframes as Array<{ url: string; time: number }>)?.find(f => Math.abs(f.time - frameTime) < 0.1);
        if (selectedFrame) return selectedFrame.url;
        const frame = (vn.frames as Array<{ url: string; time: number }>)?.find(f => Math.abs(f.time - frameTime) < 0.1);
        return frame?.url || null;
    };

    // 创建图生图节点
    const createGenImageNode = (mjPrompt: string) => {
        const worldX = node.x + node.width + 100;
        const worldY = node.y + node.height / 2;
        const newNodeId = generateId();
        
        const genImageNode: CanvasNode = {
            id: newNodeId,
            type: 'gen-image',
            x: worldX - 180,
            y: worldY - 170,
            width: 360,
            height: 340,
            settings: { 
                model: 'mj-v6',
                prompt: mjPrompt,
                ratio: 'Auto',
                resolution: 'Auto'
            }
        };
        
        setNodes((prev) => [...prev, genImageNode]);
        
        // 创建预览节点并连接
        setTimeout(() => {
            const previewNodeId = generateId();
            const previewNode: CanvasNode = {
                id: previewNodeId,
                type: 'preview',
                x: worldX + 200,
                y: worldY - 130,
                width: 320,
                height: 260
            };
            
            setNodes((prev) => [...prev, previewNode]);
            setConnections((prev) => [...prev, { 
                id: generateId(), 
                from: newNodeId, 
                to: previewNodeId 
            }]);
        }, 50);
    };

    return (
        <div
            className={`relative w-full h-full flex flex-col overflow-hidden transition-colors pointer-events-auto video-analyze-container ${isDark ? 'bg-[#1a1a1a]' : 'bg-white'}`}
        >
            <div className="flex-1 flex flex-col gap-2.5 px-3 pt-2 pb-3 overflow-hidden min-h-0">
                {/* 视频预览区：无结果时自适应占满空间，有结果时收拢为紧凑预览条 */}
                <div
                    className={`relative w-full rounded-xl overflow-hidden border ${
                        hasResults
                            ? 'shrink-0 h-[128px]'
                            : 'flex-1 min-h-[120px]'
                    } ${
                        isDark ? 'bg-[#121212] border-white/10' : 'bg-zinc-100 border-zinc-200'
                    }`}
                >
                    {isVideoContentLoading ? (
                        <div className="absolute inset-0 flex items-center justify-center">
                            <Loader2 size={20} className="animate-spin text-zinc-500" />
                        </div>
                    ) : displayVideoUrl ? (
                        <video
                            src={displayVideoUrl}
                            poster={videoPosterUrl}
                            muted
                            playsInline
                            preload="metadata"
                            className="absolute inset-0 w-full h-full object-contain"
                        />
                    ) : (
                        <div className="absolute inset-0 flex items-center justify-center text-zinc-500">
                            <Video size={20} />
                        </div>
                    )}

                    {/* 底部轻量信息角标（仅占底部细遮罩，不遮挡视频主体） */}
                    {!isGenerating && (videoFileName || metaLabel) ? (
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-2.5 pb-1.5 pt-5 text-[10px]">
                            <span className="min-w-0 truncate text-white/85" title={videoFileName}>
                                {videoFileName}
                            </span>
                            {metaLabel ? (
                                <span className="shrink-0 tabular-nums text-white/70">
                                    {metaLabel}
                                </span>
                            ) : null}
                        </div>
                    ) : null}

                    {/* 生成中浮层 */}
                    {isGenerating ? (
                        <div className="absolute inset-0 bg-black/45 flex flex-col items-center justify-center gap-1.5">
                            <Loader2 size={20} className="animate-spin text-white" />
                            <span className="text-[11px] text-white/90">{tUi("AI 正在拆解视频中...")}</span>
                        </div>
                    ) : null}
                </div>

                {/* 底部统一输入与控制栏（对齐逐帧拉片与对话输入样式） */}
                <div
                    className={`sketch-chat-input nodrag nowheel shrink-0 ${isDark ? 'sketch-chat-input-dark' : ''}`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <textarea
                        value={customAnalysisPrompt}
                        placeholder={tUi("自定义 Prompt（可选）")}
                        onChange={(e) => {
                            const v = e.target.value;
                            updateNode(node.id, { settings: { ...node.settings, customAnalysisPrompt: v } });
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                triggerAnalysis();
                            }
                        }}
                        className="chat-scroll-minimal"
                        style={{ height: 48 }}
                    />
                    <div className={`sketch-chat-toolbar ${isDark ? 'sketch-chat-toolbar-dark' : ''}`}>
                        <div className="sketch-chat-toolbar-left rh-scroll-minimal">
                            {selectedModelIsGemini ? (
                                <GeminiApiFormatDropdown
                                    nodeId={node.id}
                                    dropdownType="video-analyze-gemini-api-format"
                                    value={geminiApiFormat}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    onSelect={handleGeminiApiFormatChange}
                                    buttonVariant="bare"
                                    buttonClassName="shrink-0 text-xs"
                                    menuClassName="sketch-chat-popover w-44"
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
                                    onGroupChange={handlePlatformGroupChange}
                                    compact
                                    buttonVariant="bare"
                                    className="shrink-0"
                                />
                            ) : null}
                            {!globalOssUploadEnabled && ossConfigured ? (
                                <button
                                    type="button"
                                    title={tUi("勾选后：关联视频先上传至「设置 → 画布功能 → 图床」中的阿里云 OSS，以公网 URL 调用模型；不勾选使用画布默认方式")}
                                    className={`sketch-chat-toolbar-icon-btn ${agentUseAliyunOss ? 'is-active' : ''}`}
                                    style={{ width: 'auto', padding: '0 6px', fontSize: 11 }}
                                    onClick={() => {
                                        const next = !agentUseAliyunOss;
                                        setAgentUseAliyunOss(next);
                                        updateNode(node.id, {
                                            settings: { ...node.settings, agentUseAliyunOss: next },
                                        });
                                    }}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    OSS
                                </button>
                            ) : null}
                        </div>
                        <div className="sketch-chat-toolbar-right">
                            <ChatModelDropdown
                                scopeId={node.id}
                                dropdownType="video-analyze-chat-model"
                                value={chatModelValue}
                                models={chatModels}
                                isDark={isDark}
                                activeDropdown={activeDropdown}
                                setActiveDropdown={setActiveDropdown}
                                onSelect={handleChatModelSelect}
                                buttonVariant="transparent"
                                menuClassName="sketch-chat-popover"
                                menuAlign="end"
                                menuMaxHeight={360}
                                scrollToSelected={false}
                                showChannelBar
                                className="sketch-chat-model-picker !flex-none shrink-0 min-w-0 max-w-[10.5rem]"
                            />
                            {selectedModelSupportsReasoningEffort ? (
                                <ReasoningEffortDropdown
                                    nodeId={node.id}
                                    dropdownType="video-analyze-reasoning-effort"
                                    value={reasoningEffort}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    onSelect={handleReasoningEffortChange}
                                    buttonVariant="bare"
                                    buttonClassName="shrink-0 text-xs"
                                    menuClassName="sketch-chat-popover"
                                    modelId={chatModelValue}
                                    modelName={selectedChatModelName}
                                />
                            ) : null}
                            <button
                                type="button"
                                disabled={isGenerating}
                                title={actionLabel}
                                aria-label={actionLabel}
                                onClick={triggerAnalysis}
                                onMouseDown={(e) => e.stopPropagation()}
                                className={`sketch-chat-send ${isDark ? 'sketch-chat-send-dark' : ''} ${
                                    !isGenerating ? 'sketch-chat-send--active' : ''
                                }`}
                            >
                                {isGenerating ? (
                                    <Loader2 size={14} className="animate-spin" />
                                ) : (
                                    <ArrowUp size={16} strokeWidth={2} />
                                )}
                            </button>
                        </div>
                    </div>
                </div>

                {node.errorMsg && (
                    <div
                        className={`shrink-0 text-[11px] px-2.5 py-1.5 rounded-lg border ${
                            isDark
                                ? 'text-red-400 bg-red-500/10 border-red-500/20'
                                : 'text-red-600 bg-red-50 border-red-200'
                        }`}
                    >
                        {node.errorMsg}
                    </div>
                )}

                {/* 结果展示区 - 轻量手风琴列表 */}
                {hasResults && (
                    <div className="space-y-1.5 flex-1 flex flex-col min-h-0">
                        <div className={`text-[11px] font-medium shrink-0 flex items-center gap-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            <Camera size={12} className="text-zinc-400" />
                            <span>{tUi(" 拆解提示词 (")}{analysisResults.length}{tUi(" 个场景)")}</span>
                        </div>
                        <div className="space-y-1.5 flex-1 overflow-y-auto custom-scrollbar min-h-0">
                            {analysisResults.map((result, idx) => {
                                const currentKeyframe = result.keyframes?.find(k => k.type === 'current') || result.keyframes?.[0];
                                const prevKeyframe = result.keyframes?.find(k => k.type === 'prev');
                                const nextKeyframe = result.keyframes?.find(k => k.type === 'next');
                                const shortDescription = currentKeyframe?.description || result.keyframes?.[0]?.description || '无描述';
                                
                                // 手风琴展开状态
                                const isExpanded = ((node.settings?.expandedScenes as number[]) || []).includes(idx);
                                
                                return (
                                    <div
                                        key={idx}
                                        className={`rounded-xl border overflow-hidden ${
                                            isDark 
                                                ? 'bg-white/[0.025] border-white/10' 
                                                : 'bg-zinc-50/70 border-zinc-200'
                                        }`}
                                    >
                                        {/* 手风琴标题栏 - 可点击展开/收起 */}
                                        <button
                                            type="button"
                                            className={`w-full px-3 py-2 flex items-center justify-between text-left transition-colors ${
                                                isDark ? 'hover:bg-white/[0.05] text-zinc-200' : 'hover:bg-zinc-100 text-zinc-800'
                                            }`}
                                            onClick={() => {
                                                const current = (node.settings?.expandedScenes as number[]) || [];
                                                const next = isExpanded
                                                    ? current.filter(i => i !== idx)
                                                    : [...current, idx];
                                                updateNode(node.id, { settings: { ...node.settings, expandedScenes: next } });
                                            }}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <ChevronRight size={13} className={`shrink-0 text-zinc-400 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
                                                <span className="font-medium text-[11px]">{tUi("场景 ")}{result.scene_index || idx + 1}</span>
                                                <span className="text-[10px] text-zinc-500 tabular-nums truncate">{result.time_range}</span>
                                            </div>
                                        </button>
                                        
                                        {/* 手风琴内容 */}
                                        {isExpanded && (
                                            <div className="px-3 pb-3 space-y-2.5">
                                                {/* 简短描述 */}
                                                <div 
                                                    className={`text-[10px] leading-relaxed line-clamp-2 select-text cursor-text ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}
                                                    onMouseDown={(e) => e.stopPropagation()}
                                                >
                                                    {shortDescription}
                                                </div>
                                                
                                                {/* 关键帧缩略图 */}
                                                {isVideoInputNode ? (
                                                    <div className="grid grid-cols-3 gap-1.5">
                                                        {[prevKeyframe, currentKeyframe, nextKeyframe].map((kf, kfIdx) => {
                                                            if (!kf) return <div key={kfIdx} className={`aspect-video rounded-md ${isDark ? 'bg-white/[0.04]' : 'bg-zinc-200'}`} />;
                                                            const imageUrl = getFrameImageUrl(kf.time);
                                                            return (
                                                                <div key={kfIdx} className="relative aspect-video bg-black rounded-md overflow-hidden">
                                                                    {imageUrl ? (
                                                                        <img src={imageUrl} className="w-full h-full object-cover" alt={tUi("关键帧 {0}", kfIdx + 1)} loading="lazy" />
                                                                    ) : (
                                                                        <div className="w-full h-full flex items-center justify-center text-[8px] text-zinc-500">
                                                                            {kf.type === 'prev' ? tUi("上一帧") : kf.type === 'current' ? tUi("当前帧") : tUi("下一帧")}
                                                                        </div>
                                                                    )}
                                                                    <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-white text-[8px] px-1 py-0.5 text-center tabular-nums">
                                                                        {kf.time.toFixed(1)}s
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                ) : null}
                                                
                                                {/* 提示词列表 */}
                                                <div className="space-y-2">
                                                    {result.keyframes?.map((kf, kfIdx) => (
                                                        <div key={kfIdx} className="space-y-1.5">
                                                            {isVideoInputNode ? (
                                                                <div className="text-[9px] text-zinc-500 tabular-nums">
                                                                    {kf.type === 'prev' ? tUi("上一帧") : kf.type === 'current' ? tUi("当前帧") : kf.type === 'next' ? tUi("下一帧") : tUi("帧 {0}", kfIdx + 1)} ({kf.time.toFixed(1)}s)
                                                                </div>
                                                            ) : null}
                                                            
                                                            {/* MJ 提示词 */}
                                                            {kf.mj_prompt && (
                                                                <div className={`p-2 rounded-lg border ${
                                                                    isDark 
                                                                        ? 'bg-black/20 border-white/10' 
                                                                        : 'bg-white border-zinc-200'
                                                                }`}>
                                                                    <div className="flex items-start justify-between gap-2">
                                                                        <div className="flex-1 min-w-0">
                                                                            <div className={`text-[9px] mb-1 flex items-center gap-1 ${
                                                                                isDark 
                                                                                    ? 'text-zinc-400' 
                                                                                    : 'text-emerald-600'
                                                                            }`}><Code size={10} /> MJ Prompt</div>
                                                                            <div 
                                                                                className={`text-[10px] leading-relaxed break-words select-text cursor-text ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}
                                                                                onMouseDown={(e) => e.stopPropagation()}
                                                                            >{kf.mj_prompt}</div>
                                                                        </div>
                                                                        <div className="flex items-center gap-0.5 shrink-0">
                                                                            <button
                                                                                type="button"
                                                                                onClick={async () => {
                                                                                    await navigator.clipboard.writeText(kf.mj_prompt || '');
                                                                                }}
                                                                                className={`p-1 rounded-md transition-colors ${
                                                                                    isDark 
                                                                                        ? 'text-zinc-400 hover:text-zinc-100 hover:bg-white/10' 
                                                                                        : 'text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100'
                                                                                }`}
                                                                                onMouseDown={(e) => e.stopPropagation()}
                                                                                title={tUi("复制")}
                                                                            >
                                                                                <ClipboardCopy size={12} />
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => createGenImageNode(kf.mj_prompt || '')}
                                                                                className={`p-1 rounded-md transition-colors ${
                                                                                    isDark 
                                                                                        ? 'text-zinc-400 hover:text-zinc-100 hover:bg-white/10' 
                                                                                        : 'text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100'
                                                                                }`}
                                                                                onMouseDown={(e) => e.stopPropagation()}
                                                                                title=""
                                                                            >
                                                                                <ImageIcon size={12} />
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            )}
                                                            
                                                            {/* 即梦提示词 */}
                                                            {kf.jimeng_prompt && (
                                                                <div className={`p-2 rounded-lg border ${
                                                                    isDark 
                                                                        ? 'bg-black/20 border-white/10' 
                                                                        : 'bg-white border-zinc-200'
                                                                }`}>
                                                                    <div className="flex items-start justify-between gap-2">
                                                                        <div className="flex-1 min-w-0">
                                                                            <div className={`text-[9px] mb-1 flex items-center gap-1 ${
                                                                                isDark 
                                                                                    ? 'text-zinc-400' 
                                                                                    : 'text-amber-600'
                                                                            }`}><Code size={10} />{tUi(" 即梦 Prompt")}</div>
                                                                            <div 
                                                                                className={`text-[10px] leading-relaxed break-words select-text cursor-text ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}
                                                                                onMouseDown={(e) => e.stopPropagation()}
                                                                            >{kf.jimeng_prompt}</div>
                                                                        </div>
                                                                        <button
                                                                            type="button"
                                                                            onClick={async () => {
                                                                                await navigator.clipboard.writeText(kf.jimeng_prompt || '');
                                                                            }}
                                                                            className={`p-1 rounded-md transition-colors shrink-0 ${
                                                                                isDark 
                                                                                    ? 'text-zinc-400 hover:text-zinc-100 hover:bg-white/10' 
                                                                                    : 'text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100'
                                                                            }`}
                                                                            onMouseDown={(e) => e.stopPropagation()}
                                                                            title={tUi("复制")}
                                                                        >
                                                                            <ClipboardCopy size={12} />
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default VideoAnalyzeNodeInline;
