import { createTaskCompletionNotifier } from '../utils/taskCompletionNotification';
import { getCustomModelConfig } from '../config/customModelTemplates';
import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { CanvasNode, Connection, NodeGroup } from '../types';
import { resolveChatReferenceVideoUrlForApi } from '../utils/agentAliyunOssMedia';
import { resolveNodeApiKey } from '../utils/nodeApiKeyResolver';
import { PLATFORM_GROUP_AUTO } from '../utils/platformGroupTokens';
import { getModelSettings } from '../utils/modelSettingsMemory';
import {
    extractGeminiOfficialText,
    isGeminiChatModel,
    normalizeGeminiApiFormat,
    type AgentChatMessage,
    type OpenAIContentPart,
} from '../utils/geminiChatApi';
import { postAgentChatRequest } from '../utils/agentChatStream';
import { isCodexChatModel } from '../utils/codexChat';
import { contentStore } from '../utils/contentStore';
import {
    isCanvasGenerationOrphanedAfterProjectOpen,
    noteCanvasGenerationStarted,
} from '../utils/projectOpenGenerationReconcile';
import { resolveMergedChatModelSelection, resolveReasoningEffortForModel, type ReasoningEffort } from '../utils/reasoningEffort';
import {
    anyShotBreakdownDim,
    buildShotBreakdownSystemPrompt,
    parseShotBreakdownResult,
    readShotBreakdownDims,
    type ShotBreakdownDims,
} from '../utils/shotBreakdown';
import { findShotBreakdownVideoSource, resolveShotBreakdownVideoUrl } from '../utils/shotBreakdownVideoSource';
import { getGenImageVideoOutputUrlAndAssetId } from '../utils/genNodeOutputUrl';
import { materializeShotBreakdownCanvas } from '../utils/shotBreakdownCanvasWriteback';

const activeShotBreakdownControllers = new Map<string, AbortController>();

/** 中断正在进行的逐帧拉片任务 */
export function cancelShotBreakdown(nodeId: string): boolean {
    const controller = activeShotBreakdownControllers.get(nodeId);
    if (!controller) return false;
    activeShotBreakdownControllers.delete(nodeId);
    controller.abort('user-cancel');
    return true;
}

interface ApiConfig {
    id: string;
    type: string;
    provider?: string;
    modelName?: string;
    key?: string;
    url?: string;
    savedApiKeyId?: string;
}

interface UseShotBreakdownParams {
    nodesMap: Map<string, CanvasNode>;
    connections?: Connection[];
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    getConnectedVideoInputNode: (targetNodeId: string) => CanvasNode | null;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setGroups: Dispatch<SetStateAction<NodeGroup[]>>;
    generateId: () => string;
    deleteNodes?: (nodeIds: string[]) => boolean;
    setSettingsOpen: Dispatch<SetStateAction<boolean>>;
    notifyCanvas?: (message: string, kind: 'success' | 'error') => void;
}

function resolveShotBreakdownChatConfig(
    node: CanvasNode,
    apiConfigs: ApiConfig[],
): { config: ApiConfig | undefined; chatModelId: string; mergedEffort?: ReasoningEffort; fallbackFrom?: string } {
    const rawId =
        (node.settings?.chatModel as string) || (node.settings?.model as string) || 'gemini-3-pro';
    const merged = resolveMergedChatModelSelection(rawId);
    const chatModelId = merged.id;
    const chatConfigs = apiConfigs.filter((c) => c.type === 'Chat' && !isCodexChatModel(c.id));
    let config = apiConfigs.find((c) => c.id === chatModelId && c.type === 'Chat');
    let fallbackFrom: string | undefined;
    if (!config) {
        const hadExplicitModel = Boolean((node.settings?.chatModel as string) || (node.settings?.model as string));
        config =
            chatConfigs.find((c) => c.id === 'gemini-3-pro') ||
            chatConfigs.find((c) => isGeminiChatModel(c.id, c.modelName)) ||
            chatConfigs[0];
        if (hadExplicitModel && config && config.id !== chatModelId) {
            fallbackFrom = chatModelId;
        }
    }
    return { config, chatModelId, mergedEffort: merged.effort, fallbackFrom };
}

function resolveShotBreakdownPlatformGroup(node: CanvasNode, chatModelId: string): string {
    const saved = String((node.settings as Record<string, unknown> | undefined)?.platformGroup ?? '').trim();
    if (saved) return saved;
    const mem = getModelSettings(chatModelId);
    return mem?.platformGroup || PLATFORM_GROUP_AUTO;
}

function resolveShotBreakdownApiKey(
    node: CanvasNode,
    config: ApiConfig | undefined,
    chatModelId: string,
    globalApiKey: string,
    platformGroup: string,
): string {
    const baseUrl = (config?.url || 'https://api.openai.com').replace(/\/+$/, '');
    return resolveNodeApiKey(
        config?.key,
        globalApiKey,
        (node.settings as Record<string, unknown> | undefined)?.savedApiKeyId as string | undefined,
        {
            platformGroup,
            modelName: config?.modelName || chatModelId,
            modelId: config?.id || chatModelId,
            baseUrl,
            modelSavedApiKeyId: config?.savedApiKeyId,
        },
    );
}

function extractApiPayloadErrorMessage(data: unknown): string {
    if (!data || typeof data !== 'object') return '';
    const record = data as { error?: unknown; message?: unknown; code?: unknown };
    if (typeof record.error === 'string' && record.error.trim()) return record.error.trim();
    if (record.error && typeof record.error === 'object') {
        const err = record.error as { message?: unknown; status?: unknown; code?: unknown };
        if (typeof err.message === 'string' && err.message.trim()) return err.message.trim();
        if (err.status || err.code) return String(err.status || err.code);
    }
    return '';
}

function extractShotBreakdownAiContent(data: unknown, useGeminiOfficial: boolean): string {
    if (useGeminiOfficial) return extractGeminiOfficialText(data);
    const payload = data as {
        choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
        data?: { choices?: Array<{ message?: { content?: string } }>; content?: string };
        content?: string;
    };
    let aiContent =
        payload.choices?.[0]?.message?.content ||
        payload.data?.choices?.[0]?.message?.content ||
        payload.content ||
        payload.data?.content ||
        '';
    if (Array.isArray(aiContent)) {
        aiContent = aiContent
            .map((item) =>
                item && typeof item === 'object' && item.type === 'text'
                    ? item.text
                    : typeof item === 'string'
                      ? item
                      : '',
            )
            .join('');
    }
    return typeof aiContent === 'string' ? aiContent : '';
}

function patchShotBreakdownNode(
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>,
    nodeId: string,
    patch: Partial<CanvasNode> & { settingsPatch?: Record<string, unknown> },
) {
    const { settingsPatch, ...rest } = patch;
    setNodes((prev) =>
        prev.map((n) => {
            if (n.id !== nodeId) return n;
            return {
                ...n,
                ...rest,
                settings: settingsPatch ? { ...n.settings, ...settingsPatch } : n.settings,
            };
        }),
    );
}

function collectKeyframeParts(
    videoInputNode: CanvasNode,
): OpenAIContentPart[] {
    const selected = (videoInputNode.selectedKeyframes as Array<{ url: string; time: number }> | undefined) || [];
    if (selected.length === 0) return [];
    const maxFrames = 12;
    const step = selected.length > maxFrames ? Math.ceil(selected.length / maxFrames) : 1;
    const frames = selected.filter((_, index) => index % step === 0).slice(0, maxFrames);
    const parts: OpenAIContentPart[] = [
        {
            type: 'text',
            text: `以下是按时间顺序抽取的 ${frames.length} 个关键帧，请据此逐步对齐镜头边界（时间码尽量贴近这些帧）：`,
        },
    ];
    frames.forEach((frame, index) => {
        if (!frame.url) return;
        parts.push({ type: 'text', text: `关键帧 ${index + 1}（${frame.time.toFixed(2)}s）` });
        parts.push({ type: 'image_url', image_url: { url: frame.url } });
    });
    return parts.length > 1 ? parts : [];
}

function asIdList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
}

export const useShotBreakdown = ({
    nodesMap,
    connections,
    apiConfigs,
    globalApiKey,
    getConnectedVideoInputNode,
    setNodes,
    setConnections,
    setGroups,
    generateId,
    deleteNodes,
    setSettingsOpen,
    notifyCanvas,
}: UseShotBreakdownParams) => {
    const latestNodesMapRef = useRef(nodesMap);
    const latestConnectionsRef = useRef(connections);
    useEffect(() => {
        latestNodesMapRef.current = nodesMap;
    }, [nodesMap]);
    useEffect(() => {
        latestConnectionsRef.current = connections;
    }, [connections]);

    const handleShotBreakdown = useCallback(async (nodeId: string) => {
        const node = latestNodesMapRef.current.get(nodeId) ?? nodesMap.get(nodeId);
        if (!node || node.type !== 'shot-breakdown') return;
        if (activeShotBreakdownControllers.has(nodeId)) return;

        const dims: ShotBreakdownDims = readShotBreakdownDims(node.settings as Record<string, unknown> | undefined);
        if (!anyShotBreakdownDim(dims)) {
            patchShotBreakdownNode(setNodes, nodeId, {
                isGenerating: false,
                errorMsg: '请至少勾选一个拆解维度',
            });
            return;
        }

        const currentNodesMap = latestNodesMapRef.current;
        const currentConnections = latestConnectionsRef.current;
        const videoInputNode =
            (currentConnections
                ? findShotBreakdownVideoSource(nodeId, currentConnections, currentNodesMap)
                : null) || getConnectedVideoInputNode(nodeId);
        let videoUrlResolved = resolveShotBreakdownVideoUrl(
            videoInputNode,
            currentConnections,
            currentNodesMap,
        );
        if (videoUrlResolved && contentStore.isContentRef(videoUrlResolved)) {
            try {
                await contentStore.init();
                const resolved = await contentStore.get(contentStore.extractId(videoUrlResolved));
                if (resolved) videoUrlResolved = String(resolved).trim();
            } catch {
                /* 保留原值由后续报错 */
            }
        }
        if (!videoInputNode || !videoUrlResolved || contentStore.isContentRef(videoUrlResolved)) {
            patchShotBreakdownNode(setNodes, nodeId, {
                isGenerating: false,
                errorMsg: '请先连接一个包含视频的节点',
                settingsPatch: { shotBreakdownStatus: 'failed', shotBreakdownProgress: 0 },
            });
            return;
        }

        const { config, chatModelId, mergedEffort, fallbackFrom } = resolveShotBreakdownChatConfig(node, apiConfigs);
        const effectiveModelId = config?.id || chatModelId;
        if (!config) {
            patchShotBreakdownNode(setNodes, nodeId, {
                isGenerating: false,
                errorMsg: '未找到可用的对话/视觉模型，请先在 API 设置中添加支持视频理解的模型',
                settingsPatch: { shotBreakdownStatus: 'failed', shotBreakdownProgress: 0 },
            });
            setSettingsOpen(true);
            return;
        }
        if (isCodexChatModel(effectiveModelId)) {
            patchShotBreakdownNode(setNodes, nodeId, {
                isGenerating: false,
                errorMsg: '逐帧拉片不支持 Codex 模型，请切换为支持视频理解的 Gemini 或多模态模型',
                settingsPatch: { shotBreakdownStatus: 'failed', shotBreakdownProgress: 0 },
            });
            return;
        }
        if (fallbackFrom) {
            notifyCanvas?.(`原模型「${fallbackFrom}」不可用，已切换为「${config.modelName || config.id}」`, 'error');
        }
        const platformGroup = resolveShotBreakdownPlatformGroup(node, effectiveModelId);
        const apiKey = resolveShotBreakdownApiKey(node, config, effectiveModelId, globalApiKey, platformGroup);
        const baseUrl = (config.url || 'https://api.openai.com').replace(/\/+$/, '');
        if (!apiKey) {
            patchShotBreakdownNode(setNodes, nodeId, {
                isGenerating: false,
                errorMsg: '请先在 API 设置中配置 Key',
                settingsPatch: { shotBreakdownStatus: 'failed', shotBreakdownProgress: 0 },
            });
            setSettingsOpen(true);
            return;
        }

        noteCanvasGenerationStarted(nodeId);
        const controller = new AbortController();
        activeShotBreakdownControllers.set(nodeId, controller);
        let timedOut = false;
        const timeoutId = setTimeout(() => {
            timedOut = true;
            controller.abort('timeout');
        }, 600000);

        patchShotBreakdownNode(setNodes, nodeId, {
            isGenerating: true,
            errorMsg: undefined,
            settingsPatch: { shotBreakdownProgress: 0.05, shotBreakdownStatus: 'running' },
        });

        const modelName = config.modelName || config.id || 'gemini-3-pro-preview';
        const geminiApiFormat = normalizeGeminiApiFormat(node.settings?.shotBreakdownGeminiApiFormat ?? node.settings?.videoAnalyzeGeminiApiFormat);
        const useGeminiOfficial = !getCustomModelConfig(effectiveModelId)?.nativeChat && isGeminiChatModel(effectiveModelId, modelName) && geminiApiFormat === 'gemini-official';
        const reasoningEffort = resolveReasoningEffortForModel(
            effectiveModelId,
            mergedEffort ?? (node.settings?.shotBreakdownReasoningEffort ?? node.settings?.videoAnalyzeReasoningEffort) as string | undefined,
            modelName,
        );

        const localPlayUrl = videoUrlResolved;
        let videoUrl = videoUrlResolved;
        const agentUseAliyunOss = Boolean((node.settings as Record<string, unknown> | undefined)?.agentUseAliyunOss);
        const st = (videoInputNode.settings || {}) as Record<string, unknown>;
        const genOut = videoInputNode.type === 'gen-video' ? getGenImageVideoOutputUrlAndAssetId(videoInputNode) : null;
        const videoAssetId =
            genOut?.assetId ||
            (typeof videoInputNode._contentAssetId === 'string' ? videoInputNode._contentAssetId : undefined) ||
            (typeof st._localCacheAssetId === 'string' ? st._localCacheAssetId : undefined) ||
            (typeof st._assetId === 'string' ? st._assetId : undefined) ||
            (typeof st._contentAssetId === 'string' ? st._contentAssetId : undefined);

        const isSupersededRun = () =>
            activeShotBreakdownControllers.has(nodeId) &&
            activeShotBreakdownControllers.get(nodeId) !== controller;
        const shouldStopWriteback = () =>
            controller.signal.aborted ||
            isSupersededRun() ||
            isCanvasGenerationOrphanedAfterProjectOpen(nodeId) ||
            !latestNodesMapRef.current.has(nodeId);

        try {
            videoUrl = await resolveChatReferenceVideoUrlForApi(videoUrl, {
                useOss: agentUseAliyunOss,
                apiKey,
                baseUrl,
                assetId: videoAssetId,
            });
            if (shouldStopWriteback()) {
                if (!controller.signal.aborted) return;
                throw new DOMException('Aborted', 'AbortError');
            }
        } catch (error) {
            if (activeShotBreakdownControllers.get(nodeId) === controller) {
                activeShotBreakdownControllers.delete(nodeId);
            }
            clearTimeout(timeoutId);
            if (isSupersededRun() || isCanvasGenerationOrphanedAfterProjectOpen(nodeId) || !latestNodesMapRef.current.has(nodeId)) return;
            const cancelledByUser = controller.signal.aborted && !timedOut;
            const live = latestNodesMapRef.current.get(nodeId) ?? node;
            const hasPrevResult = Boolean(live.settings?.shotBreakdownResult);
            patchShotBreakdownNode(setNodes, nodeId, {
                isGenerating: false,
                errorMsg: cancelledByUser
                    ? undefined
                    : `视频处理失败: ${error instanceof Error ? error.message : '未知错误'}`,
                settingsPatch: {
                    shotBreakdownStatus: cancelledByUser ? (hasPrevResult ? 'done' : 'idle') : 'failed',
                    shotBreakdownProgress: cancelledByUser && hasPrevResult ? 1 : 0,
                },
            });
            if (cancelledByUser) notifyCanvas?.('已停止拉片', 'success');
            return;
        }

        const videoFileName = (videoInputNode.videoFileName as string) || videoInputNode.nodeName || 'video.mp4';
        const durationSec = ((videoInputNode.videoMeta as { duration?: number } | undefined)?.duration) || 0;
        const customAnalysisPrompt = (node.settings?.customAnalysisPrompt as string | undefined)?.trim();
        const keyframeParts = collectKeyframeParts(videoInputNode);
        const defaultUserText = keyframeParts.length
            ? '请结合整段视频与上述关键帧，按镜头切换、局部动作或界面节拍逐步拉片（不要均分时长）。每一镜的 keyframeAtSec 必须落在该镜内容最成立的代表帧（收尾动作取完成态）。严格输出 JSON。'
            : '请分析这段视频并按镜头切换、局部动作或界面节拍逐步拉片（不要均分时长）。插入特写单独成镜，每一镜的 keyframeAtSec 必须落在该镜内容最成立的代表帧。严格按 JSON 格式输出。';
        const userText = customAnalysisPrompt
            ? `${customAnalysisPrompt}\n\n${defaultUserText}`
            : defaultUserText;

        const userContent: OpenAIContentPart[] = [
            { type: 'text', text: userText },
            { type: 'image_url', image_url: { url: videoUrl } },
            ...keyframeParts,
        ];

        const apiMessages: AgentChatMessage[] = [
            { role: 'system', content: buildShotBreakdownSystemPrompt(dims, customAnalysisPrompt) },
            { role: 'user', content: userContent },
        ];

        const notifyCompletion = createTaskCompletionNotifier('agent', {
            id: crypto.randomUUID(), label: '拉片分析', modelName, signal: controller.signal,
        });

        try {
            patchShotBreakdownNode(setNodes, nodeId, {
                settingsPatch: { shotBreakdownProgress: 0.25 },
            });
            const response = await postAgentChatRequest({
                modelId: effectiveModelId,
                format: useGeminiOfficial ? 'gemini-official' : 'openai',
                baseUrl,
                apiKey,
                modelName,
                messages: apiMessages,
                signal: controller.signal,
                stream: false,
                reasoningEffort,
            });
            if (!response.ok) {
                let errText = '';
                try {
                    errText = await response.text();
                } catch {
                    errText = `HTTP ${response.status}: ${response.statusText}`;
                }
                throw new Error(errText || `API Error: ${response.status}`);
            }
            const data = await response.json();
            const apiErrMsg = extractApiPayloadErrorMessage(data);
            if (apiErrMsg) {
                throw new Error(apiErrMsg);
            }
            if (shouldStopWriteback()) {
                if (!controller.signal.aborted) return;
                throw new DOMException('Aborted', 'AbortError');
            }
            const aiContent = extractShotBreakdownAiContent(data, useGeminiOfficial);
            if (!aiContent.trim()) {
                throw new Error('API 返回内容为空，请检查模型是否支持视频理解');
            }
            const result = parseShotBreakdownResult(aiContent, {
                videoName: videoFileName,
                durationSec,
                dims,
                model: modelName,
            });
            const defaultTab = result.storyboard.length
                ? 'storyboard'
                : result.cameraMoves.length
                  ? 'cameraMoves'
                  : 'musicRef';
            patchShotBreakdownNode(setNodes, nodeId, {
                settingsPatch: {
                    shotBreakdownResult: result,
                    shotBreakdownStatus: 'grouping',
                    shotBreakdownProgress: 0.82,
                    shotBreakdownTab: defaultTab,
                },
            });

            const liveNodeBeforeWriteback = latestNodesMapRef.current.get(nodeId) ?? node;
            const liveVideoSource = latestNodesMapRef.current.get(videoInputNode.id) ?? videoInputNode;
            const prevNodeIds = asIdList(liveNodeBeforeWriteback.settings?.shotBreakdownOutputNodeIds);
            const prevGroupIds = asIdList(liveNodeBeforeWriteback.settings?.shotBreakdownOutputGroupIds);

            let groupingError = '';
            let outputNodeIds: string[] = [];
            let outputGroupIds: string[] = [];
            try {
                const writeback = await materializeShotBreakdownCanvas({
                    sourceNode: liveNodeBeforeWriteback,
                    videoSource: liveVideoSource,
                    playUrl: localPlayUrl,
                    result,
                    generateId,
                    existingNodes: Array.from(latestNodesMapRef.current.values()).filter(
                        (item) => !prevNodeIds.includes(item.id),
                    ),
                });
                if (shouldStopWriteback()) {
                    if (!controller.signal.aborted) return;
                    throw new DOMException('Aborted', 'AbortError');
                }
                outputNodeIds = writeback.outputNodeIds;
                outputGroupIds = writeback.outputGroupIds;
                if (prevNodeIds.length) {
                    if (deleteNodes) deleteNodes(prevNodeIds);
                    else {
                        const drop = new Set(prevNodeIds);
                        setNodes((prev) => prev.filter((item) => !drop.has(item.id)));
                        setConnections((prev) => prev.filter((c) => !drop.has(c.from) && !drop.has(c.to)));
                    }
                }
                if (prevGroupIds.length) {
                    const dropGroups = new Set(prevGroupIds);
                    setGroups((prev) => prev.filter((g) => !dropGroups.has(g.id)));
                }
                if (writeback.nodes.length) {
                    setNodes((prev) => [...prev, ...writeback.nodes]);
                    setConnections((prev) => [...prev, ...writeback.connections]);
                    setGroups((prev) => [...prev, ...writeback.groups]);
                }
            } catch (groupErr) {
                if (controller.signal.aborted) throw groupErr;
                groupingError = groupErr instanceof Error ? groupErr.message : '自动打组失败';
            }

            patchShotBreakdownNode(setNodes, nodeId, {
                isGenerating: false,
                errorMsg: groupingError || undefined,
                settingsPatch: {
                    shotBreakdownResult: result,
                    shotBreakdownStatus: 'done',
                    shotBreakdownProgress: 1,
                    shotBreakdownTab: defaultTab,
                    shotBreakdownOutputNodeIds: outputNodeIds,
                    shotBreakdownOutputGroupIds: outputGroupIds,
                },
            });
            if (groupingError) {
                notifyCanvas?.(`拉片完成，但自动打组失败：${groupingError}`, 'error');
            } else if (outputGroupIds.length) {
                notifyCanvas?.(`拉片完成，已自动打成 ${outputGroupIds.length} 组`, 'success');
            } else {
                notifyCanvas?.('拉片完成', 'success');
            }
            if (!groupingError) notifyCompletion();
        } catch (error: unknown) {
            if (isSupersededRun() || isCanvasGenerationOrphanedAfterProjectOpen(nodeId) || !latestNodesMapRef.current.has(nodeId)) {
                return;
            }
            const err = error as Error;
            const cancelledByUser = controller.signal.aborted && !timedOut;
            if (cancelledByUser) {
                const live = latestNodesMapRef.current.get(nodeId) ?? node;
                const hasPrevResult = Boolean(live.settings?.shotBreakdownResult);
                patchShotBreakdownNode(setNodes, nodeId, {
                    isGenerating: false,
                    errorMsg: undefined,
                    settingsPatch: {
                        shotBreakdownStatus: hasPrevResult ? 'done' : 'idle',
                        shotBreakdownProgress: hasPrevResult ? 1 : 0,
                    },
                });
                notifyCanvas?.('已停止拉片', 'success');
                return;
            }
            const message = err.name === 'AbortError' || timedOut
                ? '请求超时（10分钟），拉片可能需要更长时间，请稍后重试'
                : err.message || '拉片失败，请重试';
            patchShotBreakdownNode(setNodes, nodeId, {
                isGenerating: false,
                errorMsg: message,
                settingsPatch: { shotBreakdownStatus: 'failed', shotBreakdownProgress: 0 },
            });
        } finally {
            clearTimeout(timeoutId);
            if (activeShotBreakdownControllers.get(nodeId) === controller) {
                activeShotBreakdownControllers.delete(nodeId);
            }
        }
    }, [
        nodesMap,
        apiConfigs,
        globalApiKey,
        getConnectedVideoInputNode,
        setNodes,
        setConnections,
        setGroups,
        generateId,
        deleteNodes,
        setSettingsOpen,
        notifyCanvas,
    ]);

    return { handleShotBreakdown };
};
