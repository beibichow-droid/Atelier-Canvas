import { createTaskCompletionNotifier } from '../utils/taskCompletionNotification';
import { getCustomModelConfig } from '../config/customModelTemplates';
import { useCallback } from 'react';
import type { CanvasNode, Connection } from '../types';
import { resolveChatReferenceVideoUrlForApi } from '../utils/agentAliyunOssMedia';
import { getGenImageVideoOutputUrlAndAssetId } from '../utils/genNodeOutputUrl';
import { looksLikeCanvasVideoUrl, resolveShotBreakdownVideoUrl } from '../utils/shotBreakdownVideoSource';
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
import { resolveMergedChatModelSelection, resolveReasoningEffortForModel, type ReasoningEffort } from '../utils/reasoningEffort';
import { tUi } from '../i18n/uiLanguage';


interface ApiConfig {
    id: string;
    type: string;
    provider?: string;
    modelName?: string;
    key?: string;
    url?: string;
    savedApiKeyId?: string;
}

function resolveVideoAnalyzeChatConfig(
    node: CanvasNode,
    apiConfigs: ApiConfig[],
): { config: ApiConfig | undefined; chatModelId: string; mergedEffort?: ReasoningEffort } {
    const rawId =
        (node.settings?.chatModel as string) || (node.settings?.model as string) || 'gemini-3-pro';
    const merged = resolveMergedChatModelSelection(rawId);
    const chatModelId = merged.id;
    let config = apiConfigs.find((c) => c.id === chatModelId && c.type === 'Chat');
    if (!config) {
        config = apiConfigs.find((c) => c.id === 'gemini-3-pro' && c.type === 'Chat');
    }
    if (!config) {
        config = apiConfigs.find((c) => c.type === 'Chat');
    }
    return { config, chatModelId, mergedEffort: merged.effort };
}

function resolveVideoAnalyzePlatformGroup(node: CanvasNode, chatModelId: string): string {
    const saved = String((node.settings as Record<string, unknown> | undefined)?.platformGroup ?? '').trim();
    if (saved) return saved;
    const mem = getModelSettings(chatModelId);
    return mem?.platformGroup || PLATFORM_GROUP_AUTO;
}

function resolveVideoAnalyzeApiKey(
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

async function postVideoAnalyzeChatRequest(params: {
    modelId: string;
    useGeminiOfficial: boolean;
    baseUrl: string;
    apiKey: string;
    modelName: string;
    messages: AgentChatMessage[];
    signal?: AbortSignal;
    reasoningEffort?: import('../utils/reasoningEffort').ReasoningEffort;
}): Promise<Response> {
    return postAgentChatRequest({
        modelId: params.modelId,
        format: params.useGeminiOfficial ? 'gemini-official' : 'openai',
        baseUrl: params.baseUrl,
        apiKey: params.apiKey,
        modelName: params.modelName,
        messages: params.messages,
        signal: params.signal,
        stream: false,
        reasoningEffort: params.reasoningEffort,
    });
}

function extractVideoAnalyzeAiContent(data: unknown, useGeminiOfficial: boolean): string {
    if (useGeminiOfficial) {
        return extractGeminiOfficialText(data);
    }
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

interface UseVideoAnalysisParams {
    nodesMap: Map<string, CanvasNode>;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    getConnectedVideoInputNode: (targetNodeId: string) => CanvasNode | null;
    groupKeyframesByTime: (keyframes: Array<{ url: string; time: number }>, segmentDuration: number) => Array<Array<{ url: string; time: number }>>;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    setSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export const useVideoAnalysis = ({
    nodesMap,
    apiConfigs,
    globalApiKey,
    getConnectedVideoInputNode,
    groupKeyframesByTime,
    setNodes,
    setConnections,
    setSettingsOpen
}: UseVideoAnalysisParams) => {
    
    // ============================================
    // 为选中关键帧生成提示词
    // ============================================
    const handleGeneratePrompts = useCallback(async (nodeId: string) => {
        const node = nodesMap.get(nodeId);
        if (!node || node.type !== 'video-analyze') return;
        
        const videoInputNode = getConnectedVideoInputNode(nodeId);
        if (!videoInputNode) {
            alert(tUi("请先连接一个视频输入节点或含视频的图片输入节点"));
            return;
        }
        
        const selectedKeyframes = (videoInputNode.selectedKeyframes as Array<{ url: string; time: number }>) || [];
        if (selectedKeyframes.length === 0) {
            alert(videoInputNode.type === 'input-image' ? tUi("手动选帧拆解请连接视频输入节点并选择关键帧") : tUi("请先在视频输入节点中选择关键帧"));
            return;
        }
        
        const { config, chatModelId, mergedEffort } = resolveVideoAnalyzeChatConfig(node, apiConfigs);
        const platformGroup = resolveVideoAnalyzePlatformGroup(node, chatModelId);
        const apiKey = resolveVideoAnalyzeApiKey(node, config, chatModelId, globalApiKey, platformGroup);
        const baseUrl = (config?.url || 'https://api.openai.com').replace(/\/+$/, '');
        const modelName = config?.modelName || config?.id || 'gemini-3-pro-preview';
        const geminiApiFormat = normalizeGeminiApiFormat(node.settings?.videoAnalyzeGeminiApiFormat);
        const useGeminiOfficial = !getCustomModelConfig(chatModelId)?.nativeChat && isGeminiChatModel(chatModelId, modelName) && geminiApiFormat === 'gemini-official';
        const reasoningEffort = resolveReasoningEffortForModel(
            chatModelId,
            mergedEffort ?? node.settings?.videoAnalyzeReasoningEffort,
            modelName,
        );
        
        if (!apiKey) {
            alert(tUi("请先在 API 设置中配置 Key"));
            setSettingsOpen(true);
            return;
        }
        
        const segmentDuration = (node.settings?.segmentDuration as number) || 3;
        const groups = groupKeyframesByTime(selectedKeyframes, segmentDuration);
        
        if (groups.length === 0) {
            alert(tUi("无法分组关键帧"));
            return;
        }
        
        const notifyCompletion = createTaskCompletionNotifier('analysis', {
            id: crypto.randomUUID(), label: '视频分析', modelName,
        });
        setNodes((prev) => prev.map((n) => n.id === nodeId ? { ...n, isGenerating: true, analysisResults: [] } : n));
        
        const allResults: Array<Record<string, unknown>> = [];
        const videoFileName = (videoInputNode.videoFileName as string) || 'video.mp4';
        
        try {
            for (let sceneIndex = 0; sceneIndex < groups.length; sceneIndex++) {
                const group = groups[sceneIndex];
                const timeRange = `${group[0].time.toFixed(1)}s-${group[group.length - 1].time.toFixed(1)}s`;
                
                const systemPrompt = `你是一个专业的视频拆解和提示词生成助手。请分析提供的视频关键帧，动态拆解视频内容，并根据用户选中的关键帧生成高质量的AI绘图提示词。

请返回严格的 JSON 格式，结构如下：
{
  "video_id": "${videoFileName}",
  "scene_index": ${sceneIndex + 1},
  "time_range": "${timeRange}",
  "keyframes": [
    {
      "type": "prev",
      "time": 5.2,
      "description": "上一画面内容简介",
      "mj_prompt": "Midjourney 英文提示词",
      "jimeng_prompt": "即梦中文提示词"
    },
    {
      "type": "current",
      "time": 6.8,
      "description": "当前画面内容简介",
      "mj_prompt": "Midjourney 英文提示词",
      "jimeng_prompt": "即梦中文提示词"
    }
  ],
  "global_tags": {
    "style": ["赛博朋克", "末日科幻"],
    "camera": ["低机位", "广角"],
    "color": ["冷暖对比"]
  }
}`;

                const userContent: OpenAIContentPart[] = [
                    { type: "text", text: `请分析以下视频关键帧（场景 ${sceneIndex + 1}，时间段：${timeRange}），生成详细的提示词：` }
                ];
                
                const maxFrames = 15;
                const framesToSend = group.length > maxFrames ? group.slice(0, maxFrames) : group;
                framesToSend.forEach((frame, idx) => {
                    userContent.push({
                        type: "image_url",
                        image_url: { url: frame.url }
                    });
                    if (idx < framesToSend.length - 1) {
                        userContent.push({ type: "text", text: `关键帧 ${idx + 1}（时间：${frame.time.toFixed(2)}s）` });
                    }
                });
                
                const apiMessages: AgentChatMessage[] = [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userContent },
                ];
                
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 60000);
                
                let response;
                try {
                    response = await postVideoAnalyzeChatRequest({
                        modelId: chatModelId,
                        useGeminiOfficial,
                        baseUrl,
                        apiKey,
                        modelName: config?.modelName || 'gemini-3-pro-preview',
                        messages: apiMessages,
                        signal: controller.signal,
                        reasoningEffort,
                    });
                } catch (fetchError: unknown) {
                    clearTimeout(timeoutId);
                    const err = fetchError as Error;
                    if (err.name === 'AbortError') {
                        throw new Error('请求超时，请检查网络连接或稍后重试');
                    } else {
                        throw new Error(`网络请求失败: ${err.message}`);
                    }
                } finally {
                    clearTimeout(timeoutId);
                }
                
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
                let aiContent = extractVideoAnalyzeAiContent(data, useGeminiOfficial);
                
                if (!aiContent || aiContent.trim() === '') {
                    throw new Error('API 返回内容为空');
                }
                
                let jsonStr = aiContent.trim();
                if (jsonStr.startsWith('```')) {
                    jsonStr = jsonStr.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
                }
                
                let result;
                try {
                    result = JSON.parse(jsonStr);
                } catch {
                    result = {
                        video_id: videoFileName,
                        scene_index: sceneIndex + 1,
                        time_range: timeRange,
                        keyframes: group.map((frame, fIdx) => ({
                            type: fIdx === 0 ? 'prev' : fIdx === 1 ? 'current' : 'next',
                            time: frame.time,
                            description: `视频帧 ${frame.time.toFixed(1)}s`,
                            mj_prompt: 'A detailed scene from the video',
                            jimeng_prompt: '视频场景描述'
                        })),
                        global_tags: { style: [], camera: [], color: [] }
                    };
                }
                
                allResults.push(result);
                
                setNodes((prev) => prev.map((n) => {
                    if (n.id === nodeId) {
                        return { ...n, analysisResults: [...allResults] };
                    }
                    return n;
                }));
            }
            
            setNodes((prev) => prev.map((n) => {
                if (n.id === nodeId) {
                    return { ...n, isGenerating: false, analysisResults: allResults };
                }
                return n;
            }));
            notifyCompletion();
            
        } catch (error: unknown) {
            const err = error as Error;
            setNodes((prev) => prev.map((n) => n.id === nodeId ? { ...n, isGenerating: false, errorMsg: err.message } : n));
        }
    }, [nodesMap, getConnectedVideoInputNode, apiConfigs, globalApiKey, groupKeyframesByTime, setNodes, setSettingsOpen]);

    // ============================================
    // 自动从分析结果创建分镜表节点
    // ============================================
    const createStoryboardFromAnalysisResult = useCallback((analyzeNodeId: string, analysisResults: Array<Record<string, unknown>>) => {
        const analyzeNode = nodesMap.get(analyzeNodeId);
        if (!analyzeNode || !analysisResults || analysisResults.length === 0) {
            return;
        }

        // 数据转换
        const newShots = analysisResults.map((result, idx) => {
            const keyframes = result.keyframes as Array<Record<string, unknown>> | undefined;
            const keyframe = keyframes?.find(k => k.type === 'current') || keyframes?.[0];
            const mjPrompt = (keyframe?.mj_prompt as string) || '';
            const jimengPrompt = (keyframe?.jimeng_prompt as string) || '';
            const description = (keyframe?.description as string) || '';
            
            // 提取标签
            const globalTags = result.global_tags as Record<string, string[]> | undefined;
            const tags: string[] = [];
            if (globalTags?.style?.[0]) tags.push(globalTags.style[0]);
            if (globalTags?.camera?.[0]) tags.push(globalTags.camera[0]);
            
            // 提取运镜信息
            const camera = globalTags?.camera?.[0] || '';

            return {
                id: `shot-${Date.now()}-${idx}`,
                scene_index: idx + 1,
                time_range: (result.time_range as string) || '',
                image_url: '',
                description: description,
                prompt: mjPrompt || jimengPrompt,
                camera: camera,
                tags: tags,
                status: 'draft'
            };
        });

        // 计算新节点位置（放在源节点右侧）
        const newX = analyzeNode.x + analyzeNode.width + 100;
        const newY = analyzeNode.y;
        const storyboardId = `node-storyboard-${Date.now()}`;

        // 创建节点
        const newNode: CanvasNode = {
            id: storyboardId,
            type: 'storyboard-node',
            x: newX,
            y: newY,
            width: 600,
            height: 500,
            settings: {
                projectTitle: 'AI 拆解结果',
                shots: newShots
            }
        };

        // 更新状态
        setNodes(prev => [...prev, newNode]);
        setConnections(prev => [...prev, {
            id: `conn-${Date.now()}`,
            from: analyzeNodeId,
            to: storyboardId
        }]);

        console.log('[自动生成分镜表] 已创建分镜表节点，包含', newShots.length, '个镜头');
    }, [nodesMap, setNodes, setConnections]);

    // ============================================
    // AI 视频全自动分析
    // ============================================
    const handleAutoVideoAnalysis = useCallback(async (nodeId: string) => {
        const node = nodesMap.get(nodeId);
        if (!node || node.type !== 'video-analyze') return;
        
        // 【关键修复】立即设置生成状态，确保UI立即显示"AI 正在拉片分析中..."
        setNodes((prev) => prev.map((n) => 
            n.id === nodeId 
                ? { ...n, isGenerating: true, errorMsg: undefined, settings: { ...n.settings, voiceoverResults: [], analysisResults: [] } }
                : n
        ));
        
        const videoInputNode = getConnectedVideoInputNode(nodeId);
        let videoUrl = resolveShotBreakdownVideoUrl(videoInputNode);
        if (!videoInputNode || !videoUrl) {
            setNodes((prev) => prev.map((n) => 
                n.id === nodeId 
                    ? { ...n, isGenerating: false, errorMsg: '请先连接一个包含视频的视频输入节点或图片输入节点' }
                    : n
            ));
            alert(tUi("请先连接一个包含视频的视频输入节点或图片输入节点"));
            return;
        }
        
        // 【关键修复】检查节点类型和mediaType，确保识别为视频
        const isFromInputImage = videoInputNode.type === 'input-image';
        const mediaType = (videoInputNode.settings?.mediaType as 'image' | 'video' | 'audio' | undefined);
        const isVideoContent =
            mediaType === 'video' ||
            videoInputNode.type === 'video-input' ||
            videoInputNode.type === 'gen-video' ||
            videoInputNode.type === 'preview';
        
        console.log('[视频分析] 节点信息:', {
            nodeType: videoInputNode.type,
            mediaType: mediaType,
            isVideoContent: isVideoContent,
            contentPreview: videoUrl.substring(0, 50)
        });
        
        if (!isVideoContent && isFromInputImage) {
            console.warn('[视频分析] 警告：图片输入节点未正确识别为视频，mediaType:', mediaType);
            if (!looksLikeCanvasVideoUrl(videoUrl)) {
                setNodes((prev) => prev.map((n) =>
                    n.id === nodeId
                        ? { ...n, isGenerating: false, errorMsg: '连接的图片输入节点不包含视频内容' }
                        : n
                ));
                alert(tUi("连接的图片输入节点不包含视频内容"));
                return;
            }
            console.log('[视频分析] 通过URL判断确认为视频');
        }
        
        const { config, chatModelId, mergedEffort } = resolveVideoAnalyzeChatConfig(node, apiConfigs);
        const platformGroup = resolveVideoAnalyzePlatformGroup(node, chatModelId);
        const apiKey = resolveVideoAnalyzeApiKey(node, config, chatModelId, globalApiKey, platformGroup);
        const baseUrl = (config?.url || 'https://api.openai.com').replace(/\/+$/, '');
        
        if (!apiKey) {
            setNodes((prev) => prev.map((n) =>
                n.id === nodeId
                    ? { ...n, isGenerating: false, errorMsg: '请先在 API 设置中配置 Key' }
                    : n
            ));
            alert(tUi("请先在 API 设置中配置 Key"));
            setSettingsOpen(true);
            return;
        }
        
        const modelName = config?.modelName || config?.id || 'gemini-3-pro-preview';
        const geminiApiFormat = normalizeGeminiApiFormat(node.settings?.videoAnalyzeGeminiApiFormat);
        const useGeminiOfficial = !getCustomModelConfig(chatModelId)?.nativeChat && isGeminiChatModel(chatModelId, modelName) && geminiApiFormat === 'gemini-official';
        const reasoningEffort = resolveReasoningEffortForModel(
            chatModelId,
            mergedEffort ?? node.settings?.videoAnalyzeReasoningEffort,
            modelName,
        );
        console.log('[视频分析] 使用的模型配置:', {
            configId: config?.id,
            modelName,
            provider: config?.provider,
            baseUrl,
            platformGroup,
            geminiApiFormat,
            useGeminiOfficial,
        });
        
        const agentUseAliyunOss = Boolean(
            (node.settings as Record<string, unknown> | undefined)?.agentUseAliyunOss,
        );
        const st = (videoInputNode.settings || {}) as Record<string, unknown>;
        const genOut = videoInputNode.type === 'gen-video' ? getGenImageVideoOutputUrlAndAssetId(videoInputNode) : null;
        const videoAssetId =
            genOut?.assetId ||
            (typeof videoInputNode._contentAssetId === 'string' ? videoInputNode._contentAssetId : undefined) ||
            (typeof st._assetId === 'string' ? st._assetId : undefined) ||
            (typeof st._contentAssetId === 'string' ? st._contentAssetId : undefined);

        console.log('[视频分析] 准备发送视频URL:', {
            urlType: videoUrl.startsWith('blob:') ? 'blob' :
                videoUrl.startsWith('http') ? 'http' :
                    videoUrl.startsWith('data:') ? 'data' : 'unknown',
            urlPreview: videoUrl.substring(0, 100),
            agentUseAliyunOss,
        });

        try {
            videoUrl = await resolveChatReferenceVideoUrlForApi(videoUrl, {
                useOss: agentUseAliyunOss,
                apiKey,
                baseUrl,
                assetId: videoAssetId,
            });
        } catch (error) {
            console.error(`[视频分析] 视频上传失败或已取消公网URL输入:`, error);
            alert(tUi("视频处理失败: {0}", error instanceof Error ? error.message : '未知错误'));
            setNodes((prev) => prev.map((n) =>
                n.id === nodeId
                    ? { ...n, isGenerating: false, errorMsg: `视频处理失败: ${error instanceof Error ? error.message : '未知错误'}` }
                    : n
            ));
            return;
        }
        
        const notifyCompletion = createTaskCompletionNotifier('analysis', {
            id: crypto.randomUUID(), label: '视频分析', modelName,
        });
        // 注意：isGenerating 状态已在函数开始时设置，这里不需要重复设置
        
        // 自定义拆解 Prompt（可选）
        const customAnalysisPrompt = (node.settings?.customAnalysisPrompt as string | undefined)?.trim();

        try {
            const systemPrompt = `你是一位世界级的**游戏买量视频拆解专家**和**AI视觉导演**。你需要同时完成两项任务：

1. **视觉拆解**：分析视频的每一个分镜，推测其运镜手法（推拉摇移）、画面动态、人物关系。

2. **听觉提取**：提取视频中的口播文案（Voiceover）。

请按时间顺序，将视频拆解为多个关键场景，并返回如下 **JSON 格式**（不要包含Markdown代码块标记）：

{
  "voiceover_script": [
    { "time_range": "0s-3s", "text": "提取的口播文案..." }
  ],
  "scenes": [
    {
      "scene_id": 1,
      "time_range": "0s-2.5s",
      "visual_analysis": {
        "camera_movement": "详细描述运镜",
        "subject_dynamics": "描述主体动作",
        "atmosphere": "赛博朋克，冷峻，高科技感"
      },
      "prompts": {
        "jimeng_prompt": "即梦提示词",
        "mj_prompt": "Midjourney Prompt"
      }
    }
  ]
}`;

            // 【关键修复】确保以视频URL方式发送，而不是图片
            const defaultUserText = '请分析这段视频。请严格按JSON格式输出拆解报告。';
            const userText = customAnalysisPrompt
                ? `${customAnalysisPrompt}\n\n请基于上述要求拆解该视频，并严格按JSON格式输出拆解报告。`
                : defaultUserText;
            const userContent: OpenAIContentPart[] = [
                { type: "text", text: userText },
                { type: "image_url", image_url: { url: videoUrl } } // OpenAPI规范中视频使用image_url类型
            ];
            
            console.log('[视频分析] 发送的视频内容:', {
                urlType: videoUrl.startsWith('blob:') ? 'blob' : 
                         videoUrl.startsWith('http') ? 'http' : 
                         videoUrl.startsWith('data:video') ? 'data:video' : 
                         videoUrl.startsWith('data:') ? 'data:image' : 'unknown',
                urlLength: videoUrl.length,
                urlPreview: videoUrl.substring(0, 100),
                contentType: 'video (使用image_url类型，符合OpenAPI规范)'
            });
            
            const apiMessages: AgentChatMessage[] = [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userContent },
            ];
            
            const requestPayload = {
                model: modelName,
                messages: apiMessages,
                stream: false,
                useGeminiOfficial,
            };
            
            console.log('[视频分析] 请求payload:', {
                model: requestPayload.model,
                messagesCount: requestPayload.messages.length,
                userContentTypes: userContent.map(c => c.type),
                hasVideoUrl: userContent.some(c => c.type === 'image_url' && c.image_url?.url),
                baseUrl,
                endpoint: useGeminiOfficial ? 'gemini-official generateContent' : `${baseUrl}/v1/chat/completions`,
            });
            
            const controller = new AbortController();
            // 【修复】延长超时时间到10分钟（600秒），视频分析需要更长时间
            const timeoutId = setTimeout(() => controller.abort(), 600000);
            
            let response;
            try {
                response = await postVideoAnalyzeChatRequest({
                        modelId: chatModelId,
                    useGeminiOfficial,
                    baseUrl,
                    apiKey,
                    modelName,
                    messages: apiMessages,
                    signal: controller.signal,
                    reasoningEffort,
                });
            } catch (fetchError: unknown) {
                clearTimeout(timeoutId);
                const err = fetchError as Error;
                if (err.name === 'AbortError') {
                    throw new Error('请求超时（10分钟），视频分析可能需要更长时间，请稍后重试');
                } else {
                    throw new Error(`网络请求失败: ${err.message}`);
                }
            } finally {
                clearTimeout(timeoutId);
            }
            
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
            console.log('[视频分析] API响应:', {
                hasChoices: !!data.choices,
                choicesLength: data.choices?.length || 0,
                hasContent: !!data.content,
                hasData: !!data.data,
                responseKeys: Object.keys(data),
                responseSample: JSON.stringify(data).substring(0, 500)
            });
            
            let aiContent = extractVideoAnalyzeAiContent(data, useGeminiOfficial);
            
            if (!aiContent || aiContent.trim() === '') {
                console.error('[视频分析] API响应内容为空，完整响应:', JSON.stringify(data, null, 2));
                throw new Error('API 返回内容为空，请检查模型是否支持视频分析功能');
            }
            
            console.log('[视频分析] 提取的AI内容长度:', aiContent.length, '前100字符:', aiContent.substring(0, 100));
            
            // 【关键修复】确保使用完整内容，不截断
            let jsonStr = aiContent.trim();
            
            // 移除可能的Markdown代码块标记
            if (jsonStr.startsWith('```')) {
                jsonStr = jsonStr.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
            }
            
            // 尝试提取JSON对象（可能被其他文本包裹）
            const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                jsonStr = jsonMatch[0];
            }
            
            let result;
            try {
                result = JSON.parse(jsonStr);
            } catch (parseError) {
                console.error('[视频分析] JSON解析失败，原始内容长度:', jsonStr.length);
                console.error('[视频分析] JSON解析错误:', parseError);
                console.error('[视频分析] 尝试解析的内容前500字符:', jsonStr.substring(0, 500));
                throw new Error(`解析 AI 响应失败: ${parseError instanceof Error ? parseError.message : '未知错误'}`);
            }
            
            const voiceoverResults = result.voiceover_script || [];
            const analysisResults = (result.scenes || []).map((scene: Record<string, unknown>, idx: number) => {
                const visualAnalysis = scene.visual_analysis as Record<string, string> | undefined;
                const prompts = scene.prompts as Record<string, string> | undefined;
                const description = `${visualAnalysis?.camera_movement || ''} ${visualAnalysis?.subject_dynamics || ''}`.trim();
                
                return {
                    scene_index: (scene.scene_id as number) || idx + 1,
                    time_range: scene.time_range as string,
                    keyframes: [{
                        type: 'current',
                        time: 0,
                        description: description,
                        mj_prompt: prompts?.mj_prompt || '',
                        jimeng_prompt: prompts?.jimeng_prompt || ''
                    }],
                    global_tags: {
                        style: visualAnalysis?.atmosphere ? [visualAnalysis.atmosphere] : [],
                        camera: visualAnalysis?.camera_movement ? [visualAnalysis.camera_movement] : [],
                        color: []
                    }
                };
            });
            
            setNodes((prev) => prev.map((n) => {
                if (n.id === nodeId) {
                    return { 
                        ...n, 
                        isGenerating: false, 
                        analysisResults,
                        settings: { ...n.settings, voiceoverResults, analysisResults }
                    };
                }
                return n;
            }));
            
            // 自动创建分镜表节点
            if (analysisResults.length > 0) {
                setTimeout(() => {
                    createStoryboardFromAnalysisResult(nodeId, analysisResults);
                    notifyCompletion();
                }, 100);
            }
            
        } catch (error: unknown) {
            const err = error as Error;
            setNodes((prev) => prev.map((n) => n.id === nodeId ? { ...n, isGenerating: false, errorMsg: err.message } : n));
        }
    }, [nodesMap, getConnectedVideoInputNode, apiConfigs, globalApiKey, createStoryboardFromAnalysisResult, setNodes, setSettingsOpen]);

    return {
        handleGeneratePrompts,
        handleAutoVideoAnalysis,
        createStoryboardFromAnalysisResult
    };
};
