import { isSeedance25ArkOfficialModel, isSeedance20ArkOfficialModel, isJimengSeedanceModel } from '../config/api.constants';
import { buildWan26VideoPayload } from './useGeneration/wan26RequestAdapter';
import { resolveHailuoBaseUrl } from './useGeneration/hailuoRequestAdapter';
import { isMuseVideoModel } from '../utils/museVideo';
import { resolveSoonChannelGroup, soonVideoApiOrigin, soonVideoRequestHeaders, museVideoChannelGroup } from '../utils/soonVideoApi';
import {
    buildSoonMiniMaxH3Payload,
    isSoonMiniMaxH3BaseUrl,
    isSoonMiniMaxH3Url,
    planMiniMaxH3Request,
    soonMiniMaxH3PollUrl,
    soonMiniMaxH3RequestHeaders,
} from './useGeneration/minimaxH3RequestAdapter';
import {
    flattenMiniMaxH3MetasoPoll,
    readMiniMaxH3MetasoCreateError,
} from './useGeneration/minimaxH3MetasoRequestAdapter';
import { prepareMetasoH3Request } from './useGeneration/metasoH3Service';
import { resolveNodeApiKey } from '../utils/nodeApiKeyResolver';
import { museVideoPollUrl, planMuseVideoRequest } from './useGeneration/museVideoRequestAdapter';
import { isAliyunVideoOfficialModel, isWan30OfficialModel, isHappyHorseOfficialModel, aliyunVideoSubmitUrl, aliyunVideoPollUrl, assertWan30OfficialReferenceCounts } from '../utils/aliyunVideoOfficial';
import { buildHappyHorseOfficialPayload } from './useGeneration/happyHorseOfficialRequestAdapter';
import { resolveAliyunVideoMediaUrl } from '../utils/aliyunVideoMedia';
import { fetchWithTauriProxy } from '../utils/tauriProxy';
import { resolveModelConfigApiKey } from '../utils/savedApiKeys';
import { createTaskCompletionNotifier } from '../utils/taskCompletionNotification';
import { mergeStoryboardSplitShots } from '../utils/mergeStoryboardSplitShots';
import { useCallback, useRef, useEffect, useLayoutEffect } from 'react';
import type { GenerationDocumentSession } from '../app/generation/generationDocumentSession';
import { commitStoryboardSplit } from '../app/externalInput/commitStoryboardSplit';
import { generateId } from '../utils/helpers';
import { stringifyPayload } from '../utils/jsonStringifyWorker';
import type { CanvasNode, HistoryItem } from '../types';
import {
    getDefaultDurationForModel,
    isVeoModel,
    isGrokVideoModel,
    isGrok15VideoModel,
    isGrok15VideoFalModel,
    isGrokImagineVideoFalModel,
    isGeminiOmniFlashCanvasModel,
    isFlux3VideoFalModel,
    isHailuoModel,
    isVeo31ProModel,
    isVeo31FastModel,
    isVeo31LiteModel,
    resolveVeoGatewayAspectRatio,
    isWan26Model,
    isWan26OfficialModel,
    isHappyWanComflyModel,
    METASO_HAPPYWAN_MODEL,
    MINIMAX_H3_METASO_BASE_URL,
    isKlingO1Model,
    isKlingOmniVideoModel,
    isKlingV3OmniModel,
    isSeedanceModel,
    isSeedanceSdolsUnifiedModel,
    isSeedance25SdolsModel,
    isSeedance26SdolsModel,
    isSeedanceFalModel,
    buildSeedanceSdolsArkResolutionFields,
    buildSeedanceVolcArkResolutionFields,
    normalizeSdolsUnifiedModelName,
    normalizeSeedanceSdolsUiResolution,
    normalizeSeedanceVideoDuration,
    getResolutionsForModel,
    getSeedanceArkContentsGenerationsPath,
    isOminiVideoModel,
    resolveOminiVideoSize,
    OMINI_FLASH_10S_API_MODEL,
    isMiniMaxH3Model,
    isWan30ApiVideoModel,
    isWan30ApiPrimeEnabled,
    API_VIDEO_POLL_TIMEOUT_MS,
} from '../config/api.constants';
import { parseSeedanceVideoTaskPoll } from '../utils/seedancePoll';
import { uploadAudioFile } from '../utils/audioUploader';
import { splitGridImage } from '../utils/helpers';
import { assetStore } from '../utils/assetStore';
import { getBlobFromUrl } from './useGeneration/helpers';
import { pickShotSettingsForNewShot } from '../utils/storyboardShotSettings';
import {
    getShotImageUrls,
    getStoryboardShotMaxRefImages,
    applyStoryboardPromptRefAliases,
    finalizeStoryboardGeneratedVideo,
    prepareStoryboardVeoRefImages,
} from '../utils/storyboardShotMedia';
import {
    buildPlainTextSegmentSystemPrompt,
    buildStoryboardChartCellsUpdate,
    parsePlainTextSegmentResponse,
    tryParseStoryboardChartInput,
} from '../utils/storyboardChartPromptParse';
import { tUi } from '../i18n/uiLanguage';


interface ApiConfig {
    id: string;
    type: string;
    provider?: string;
    modelName?: string;
    key?: string;
    savedApiKeyId?: string;
    url?: string;
}

interface UseStoryboardParams {
    documentSession?: GenerationDocumentSession;
    nodesMap: Map<string, CanvasNode>;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    getConnectedVideoAnalyzeNode: (targetNodeId: string) => CanvasNode | null;
    updateNodeSettings: (nodeId: string, settings: Partial<CanvasNode['settings']>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
}

export const useStoryboard = ({
    documentSession,
    nodesMap,
    apiConfigs,
    globalApiKey,
    getConnectedVideoAnalyzeNode,
    updateNodeSettings,
    setNodes,
    setHistory
}: UseStoryboardParams) => {
    const splitNodesRef = useRef(nodesMap);
    const splitTargetsRef = useRef(new Set<{ id: string; alive: boolean }>());
    useLayoutEffect(() => {
        splitNodesRef.current = nodesMap;
        for (const target of splitTargetsRef.current) if (!nodesMap.has(target.id)) target.alive = false;
    }, [nodesMap]);
    useEffect(() => () => { for (const target of splitTargetsRef.current) target.alive = false; splitTargetsRef.current.clear(); }, []);

    
    // ????????taskId -> { nodeId, shotId }?
    const storyboardTaskMapRef = useRef<Map<string, { nodeId: string; shotId: string }>>(new Map());
    // ???????????taskId -> lastProgress?
    const pollingProgressRef = useRef<Map<string, number>>(new Map());

    // ????????????????????????? URL ??? Blob URL
    useEffect(() => {
        const handleAssetCached = async (assetId: string, record: any) => {
            // ???? taskId?????? _audio, _mj_0 ??
            const baseTaskId = assetId.split('_')[0];
            
            // ???? Blob URL
            const blobUrl = await assetStore.getAssetUrl(assetId);
            if (!blobUrl) return;

            // ?????????? URL ? assetId
            setHistory(prev => prev.map(h => {
                if (h.id !== baseTaskId) return h;

                const updated = { ...h };
                const mjAssetIds = (updated as any)._mjAssetIds || [];

                // ??? URL
                if (assetId === baseTaskId && h.url && h.url.startsWith('http')) {
                    updated.url = blobUrl;
                    (updated as any)._assetId = assetId;
                    console.log(`[useStoryboard] ? ???????? URL: ${baseTaskId}`);
                }

                // ???? URL
                if (assetId === `${baseTaskId}_audio` && h.audioUrl && h.audioUrl.startsWith('http')) {
                    updated.audioUrl = blobUrl;
                    (updated as any)._audioAssetId = assetId;
                    console.log(`[useStoryboard] ? ????????? URL: ${baseTaskId}`);
                }

                // ?? MJ ??
                if (assetId.startsWith(`${baseTaskId}_mj_`) && h.mjImages) {
                    const mjIndex = parseInt(assetId.split('_mj_')[1]);
                    if (!isNaN(mjIndex) && h.mjImages[mjIndex] && h.mjImages[mjIndex].startsWith('http')) {
                        updated.mjImages = [...h.mjImages];
                        updated.mjImages[mjIndex] = blobUrl;
                        
                        // ?? assetId ???????
                        if (!mjAssetIds.includes(assetId)) {
                            mjAssetIds.push(assetId);
                        }
                        (updated as any)._mjAssetIds = mjAssetIds;
                        
                        console.log(`[useStoryboard] ? ????????? ${mjIndex}: ${baseTaskId}`);
                    }
                }

                // ?? MJ ??
                if (assetId === `${baseTaskId}_mj_original` && h.mjOriginalUrl && h.mjOriginalUrl.startsWith('http')) {
                    updated.mjOriginalUrl = blobUrl;
                    (updated as any)._mjOriginalAssetId = assetId;
                    console.log(`[useStoryboard] ? ???????????: ${baseTaskId}`);
                }

                // ?????
                if (assetId === `${baseTaskId}_thumbnail` && h.thumbnailUrl && h.thumbnailUrl.startsWith('http')) {
                    updated.thumbnailUrl = blobUrl;
                    (updated as any)._thumbnailAssetId = assetId;
                    console.log(`[useStoryboard] ? ??????????: ${baseTaskId}`);
                }

                return updated;
            }));
        };

        // ????????
        const unsubscribe = assetStore.addListener(handleAssetCached);
        return () => unsubscribe();
    }, [setHistory]);

    // ============================================
    // ?????????????????
    // ============================================
    const importShotsFromAnalysis = useCallback((nodeId: string) => {
        const storyboardNode = nodesMap.get(nodeId);
        if (!storyboardNode || storyboardNode.type !== 'storyboard-node') return;
        
        const analyzeNode = getConnectedVideoAnalyzeNode(nodeId);
        if (!analyzeNode) {
            alert('????????????');
            return;
        }

        const analysisResults = (analyzeNode.settings?.analysisResults as Array<Record<string, unknown>>) || (analyzeNode.analysisResults as Array<Record<string, unknown>>) || [];
        if (analysisResults.length === 0) {
            alert('???????????????????');
            return;
        }

        const newShots = analysisResults.map((result, idx) => {
            const keyframes = result.keyframes as Array<Record<string, unknown>> | undefined;
            const keyframe = keyframes?.find(k => k.type === 'current') || keyframes?.[0];
            const mjPrompt = (keyframe?.mj_prompt as string) || '';
            const jimengPrompt = (keyframe?.jimeng_prompt as string) || '';
            const description = (keyframe?.description as string) || '';
            
            // ????
            const globalTags = result.global_tags as Record<string, string[]> | undefined;
            const tags: string[] = [];
            if (globalTags?.style?.[0]) tags.push(globalTags.style[0]);
            if (globalTags?.camera?.[0]) tags.push(globalTags.camera[0]);
            
            // ??????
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

        updateNodeSettings(nodeId, { shots: newShots });
    }, [nodesMap, getConnectedVideoAnalyzeNode, updateNodeSettings]);

    // ============================================
    // ???????
    // ============================================
    const updateShot = useCallback((nodeId: string, shotId: string, updates: Record<string, unknown>) => {
        setNodes(prev => prev.map(n => {
            if (n.id === nodeId && n.settings?.shots) {
                const shots = (n.settings.shots as Array<Record<string, unknown>>).map(shot => 
                    shot.id === shotId ? { ...shot, ...updates } : shot
                );
                return { ...n, settings: { ...n.settings, shots } };
            }
            return n;
        }));
    }, [setNodes]);

    const syncStoryboardShotGeneratingProgress = useCallback(
        (taskId: string, progress: number) => {
            const storyboardTask = storyboardTaskMapRef.current.get(taskId);
            if (!storyboardTask) return;
            updateShot(storyboardTask.nodeId, storyboardTask.shotId, {
                generatingProgress: Math.min(100, Math.max(0, progress)),
            });
        },
        [updateShot]
    );

    /** 分镜视频轮询成功：OSS / 本地缓存与 AI 视频节点一致，写入 history + shot */
    const completeStoryboardVideoGeneration = useCallback(
        async (taskId: string, remoteVideoUrl: string) => {
            const finalized = await finalizeStoryboardGeneratedVideo(remoteVideoUrl, taskId);
            setHistory((prev) =>
                prev.map((h) => {
                    if (h.id !== taskId) return h;
                    const durationMs = h.startTime ? Date.now() - h.startTime : undefined;
                    return {
                        ...h,
                        ...finalized.historyUpdate,
                        durationMs,
                    };
                })
            );
            const storyboardTask = storyboardTaskMapRef.current.get(taskId);
            if (storyboardTask) {
                updateShot(storyboardTask.nodeId, storyboardTask.shotId, {
                    status: 'done',
                    generatingProgress: 0,
                    ...finalized.shotMediaPatch,
                });
                storyboardTaskMapRef.current.delete(taskId);
                pollingProgressRef.current.delete(taskId);
            }
        },
        [setHistory, updateShot]
    );

    // ============================================
    // ??????
    // ============================================
    const addEmptyShot = useCallback((nodeId: string, insertAfterIndex?: number) => {
        setNodes(prev => prev.map(n => {
            if (n.id === nodeId) {
                const currentShots = (n.settings?.shots as Array<Record<string, unknown>>) || [];
                const templateIndex =
                    insertAfterIndex !== undefined && insertAfterIndex >= 0
                        ? insertAfterIndex
                        : currentShots.length > 0
                          ? currentShots.length - 1
                          : -1;
                const templateShot = templateIndex >= 0 ? currentShots[templateIndex] : undefined;
                const inherited = pickShotSettingsForNewShot(templateShot);
                const newShot = {
                    id: `shot-${Date.now()}`,
                    scene_index: insertAfterIndex !== undefined 
                        ? (currentShots[insertAfterIndex]?.scene_index as number || insertAfterIndex + 1) + 1
                        : currentShots.length + 1,
                    time_range: '',
                    image_url: '',
                    description: '',
                    prompt: '',
                    status: 'draft',
                    ...inherited,
                };
                
                if (insertAfterIndex !== undefined && insertAfterIndex >= 0 && insertAfterIndex < currentShots.length) {
                    // ?????????
                    const newShots = [...currentShots];
                    newShots.splice(insertAfterIndex + 1, 0, newShot);
                    
                    // ???????scene_index
                    for (let i = insertAfterIndex + 2; i < newShots.length; i++) {
                        newShots[i] = {
                            ...newShots[i],
                            scene_index: (newShots[i].scene_index as number) + 1
                        };
                    }
                    
                    return { ...n, settings: { ...n.settings, shots: newShots } };
                } else {
                    // ?????
                    return { ...n, settings: { ...n.settings, shots: [...currentShots, newShot] } };
                }
            }
            return n;
        }));
    }, [setNodes]);

    // ============================================
    // ????
    // ============================================
    const deleteShot = useCallback((nodeId: string, shotId: string) => {
        setNodes(prev => prev.map(n => {
            if (n.id === nodeId && n.settings?.shots) {
                const shots = (n.settings.shots as Array<Record<string, unknown>>).filter(shot => shot.id !== shotId);
                return { ...n, settings: { ...n.settings, shots } };
            }
            return n;
        }));
    }, [setNodes]);

    // ============================================
    // ?????????????
    // ============================================
    const startVideoPolling = useCallback((taskId: string, remoteTaskId: string, baseUrl: string, apiKey: string, modelId: string, soonChannelGroup?: string) => {
        const pollStartedAt = Date.now();
        const maxAttempts = Math.ceil(API_VIDEO_POLL_TIMEOUT_MS / (6000 * 0.85));
        
        const pollTask = async (attempt = 0) => {
            if (Date.now() - pollStartedAt > API_VIDEO_POLL_TIMEOUT_MS || attempt > maxAttempts) {
                // ??
                setHistory(prev => prev.map(h => 
                    h.id === taskId ? { ...h, status: 'failed', progress: 0, errorMsg: '生成超时（45分钟）' } : h
                ));
                
                // ???????
                const storyboardTask = storyboardTaskMapRef.current.get(taskId);
                if (storyboardTask) {
                    updateShot(storyboardTask.nodeId, storyboardTask.shotId, {
                        status: 'draft',
                        generatingProgress: 0,
                    });
                    storyboardTaskMapRef.current.delete(taskId);
                    pollingProgressRef.current.delete(taskId); // ??????
                }
                return;
            }
            
            try {
                // ??????????
                let pollUrl: string;
                const metasoHappyWan = modelId === METASO_HAPPYWAN_MODEL.id;
                if (metasoHappyWan) {
                    pollUrl = `${baseUrl}/v2/query/video_generation/${encodeURIComponent(remoteTaskId)}`;
                } else if (isMuseVideoModel(modelId)) {
                    pollUrl = museVideoPollUrl(remoteTaskId, `${baseUrl}/v1/videos`);
                } else if (isAliyunVideoOfficialModel(modelId)) {
                    pollUrl = aliyunVideoPollUrl(baseUrl, remoteTaskId);
                } else if (isKlingOmniVideoModel(modelId)) {
                    pollUrl = `${baseUrl}/kling/v1/videos/omni-video/${encodeURIComponent(remoteTaskId)}`;
                } else if (isMiniMaxH3Model(modelId) && isSoonMiniMaxH3Url(baseUrl)) {
                    pollUrl = soonMiniMaxH3PollUrl(remoteTaskId, baseUrl);
                } else if (
                    isOminiVideoModel(modelId) ||
                    isMiniMaxH3Model(modelId) ||
                    isWan30ApiVideoModel(modelId) ||
                    isHappyWanComflyModel(modelId)
                ) {
                    pollUrl = `${baseUrl}/v1/videos/${encodeURIComponent(remoteTaskId)}`;
                } else if (isVeoModel(modelId) || isGrokVideoModel(modelId) || isWan26Model(modelId)) {
                    pollUrl = `${baseUrl}/v2/videos/generations/${encodeURIComponent(remoteTaskId)}`;
                } else if (isGrok15VideoModel(modelId)) {
                    pollUrl = `${String(baseUrl || '').replace(/\/+$/, '')}/xai/v1/videos/${encodeURIComponent(remoteTaskId)}`;
                } else if (isSeedanceModel(modelId)) {
                    pollUrl = `${baseUrl}${getSeedanceArkContentsGenerationsPath(modelId)}/${encodeURIComponent(remoteTaskId)}`;
                } else {
                    pollUrl = `${baseUrl}/v1/videos/${encodeURIComponent(remoteTaskId)}`;
                }
                
                const pollHeaders: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
                if (isMuseVideoModel(modelId)) Object.assign(pollHeaders, soonVideoRequestHeaders(modelId, apiKey));
                if (isMuseVideoModel(modelId) && soonChannelGroup) pollHeaders['x-studio-channel-group'] = soonChannelGroup;
                const isSoonH3Poll = isMiniMaxH3Model(modelId) && isSoonMiniMaxH3Url(pollUrl);
                if (isSoonH3Poll) {
                    Object.assign(pollHeaders, soonMiniMaxH3RequestHeaders(undefined, apiKey, soonChannelGroup));
                }
                if (isGrok15VideoModel(modelId)) {
                    pollHeaders['debug_accept_unset_ratio_model'] = 'true';
                }
                const pollResp = await (isAliyunVideoOfficialModel(modelId) || isSoonH3Poll || metasoHappyWan ? fetchWithTauriProxy : fetch)(pollUrl, {
                    method: 'GET',
                    headers: pollHeaders,
                });
                
                if (!pollResp.ok) {
                    setTimeout(() => pollTask(attempt + 1), 6000);
                    return;
                }
                
                const rawPollData = await pollResp.json();
                const pollData = isSoonH3Poll || metasoHappyWan
                    ? flattenMiniMaxH3MetasoPoll(rawPollData as Record<string, unknown>)
                    : rawPollData;

                // Seedance????????????? data.content.video_url????????
                if (isSeedanceModel(modelId)) {
                    const parsed = parseSeedanceVideoTaskPoll(pollData);
                    if (parsed.terminal === 'success' && parsed.videoUrl) {
                        await completeStoryboardVideoGeneration(taskId, parsed.videoUrl);
                        return;
                    }
                    if (parsed.terminal === 'failed') {
                        const errorMsg = String(parsed.errorMsg || '????');
                        setHistory(prev => prev.map(h =>
                            h.id === taskId ? { ...h, status: 'failed', progress: 0, errorMsg } : h
                        ));
                        const storyboardTask = storyboardTaskMapRef.current.get(taskId);
                        if (storyboardTask) {
                            updateShot(storyboardTask.nodeId, storyboardTask.shotId, {
                                status: 'draft',
                                generatingProgress: 0,
                            });
                            storyboardTaskMapRef.current.delete(taskId);
                            pollingProgressRef.current.delete(taskId);
                        }
                        return;
                    }
                    const progress = Math.min(10 + attempt * 2, 90);
                    const lastProgress = pollingProgressRef.current.get(taskId) || 0;
                    if (Math.abs(progress - lastProgress) >= 10 || progress === 0) {
                        pollingProgressRef.current.set(taskId, progress);
                        setHistory(prev => prev.map(h =>
                            h.id === taskId ? { ...h, progress } : h
                        ));
                        syncStoryboardShotGeneratingProgress(taskId, progress);
                    }
                    setTimeout(() => pollTask(attempt + 1), 6000);
                    return;
                }

                const status = pollData.output?.task_status || pollData.data?.status || pollData.status || pollData.data?.task_status || pollData.task_status || '';
                const progress = pollData.data?.progress || pollData.progress || Math.min(10 + attempt * 2, 90);
                
                if (status === 'SUCCESS' || status === 'SUCCEEDED' || status === 'succeeded' || status === 'FINISHED' || status === 'completed' || status === 'done' || status === 'DONE') {
                    // ???Veo/Grok ??
                    const nestedVideoUrl =
                        pollData.video && typeof pollData.video === 'object' && !Array.isArray(pollData.video)
                            ? (pollData.video as { url?: string }).url
                            : undefined;
                    const videoUrl = pollData.output?.video_url || nestedVideoUrl ||
                        pollData.content?.video_url ||
                        pollData.data?.output || pollData.output || 
                        pollData.data?.video_url || pollData.data?.url || 
                        pollData.video_url || pollData.url ||
                        pollData.data?.video?.[0]?.url || pollData.video?.[0]?.url;
                    
                    if (videoUrl) {
                        await completeStoryboardVideoGeneration(taskId, videoUrl);
                    } else {
                        // ?????URL
                        setHistory(prev => prev.map(h => 
                            h.id === taskId ? { ...h, status: 'failed', progress: 0, errorMsg: '?????URL' } : h
                        ));
                        const storyboardTask = storyboardTaskMapRef.current.get(taskId);
                        if (storyboardTask) {
                            updateShot(storyboardTask.nodeId, storyboardTask.shotId, {
                                status: 'draft',
                                generatingProgress: 0,
                            });
                            storyboardTaskMapRef.current.delete(taskId);
                            pollingProgressRef.current.delete(taskId); // ??????
                        }
                    }
                } else if (status === 'FAILED' || status === 'ERROR' || status === 'FAILURE' || status === 'CANCELLED' || status === 'CANCELED' || status === 'UNKNOWN' || status === 'expired' || status === 'EXPIRED' || status === 'failed') {
                    // ??
                    const failReason = pollData.output?.message || pollData.output?.code || pollData.failReason || pollData.fail_reason ||
                        pollData.data?.failReason || pollData.data?.fail_reason ||
                        pollData.message || pollData.error || '';
                    // ??errorMsg????
                    const errorMsg = typeof failReason === 'string' 
                        ? (failReason || `????: ${status}`)
                        : (typeof failReason === 'object' && failReason !== null && 'message' in failReason)
                            ? String((failReason as {message: unknown}).message)
                            : `????: ${status}`;
                    
                    setHistory(prev => prev.map(h => 
                        h.id === taskId ? { ...h, status: 'failed', progress: 0, errorMsg } : h
                    ));
                    
                    const storyboardTask = storyboardTaskMapRef.current.get(taskId);
                    if (storyboardTask) {
                        updateShot(storyboardTask.nodeId, storyboardTask.shotId, {
                            status: 'draft',
                            generatingProgress: 0,
                        });
                        storyboardTaskMapRef.current.delete(taskId);
                        pollingProgressRef.current.delete(taskId); // ??????
                    }
                } else {
                    // ?????????????????????10%??????????
                    const lastProgress = pollingProgressRef.current.get(taskId) || 0;
                    const progressDiff = Math.abs(progress - lastProgress);
                    if (progressDiff >= 10 || progress === 0 || progress === 100) {
                        // ??????
                        pollingProgressRef.current.set(taskId, progress);
                        setHistory(prev => prev.map(h => 
                            h.id === taskId ? { ...h, progress } : h
                        ));
                        syncStoryboardShotGeneratingProgress(taskId, progress);
                    }
                    setTimeout(() => pollTask(attempt + 1), 6000);
                }
            } catch {
                // ?????????
                setTimeout(() => pollTask(attempt + 1), 6000);
            }
        };
        
        pollTask();
    }, [updateShot, setHistory, syncStoryboardShotGeneratingProgress, completeStoryboardVideoGeneration]);

    // ============================================
    // ????????????AI??????????
    // ============================================
    const generateSingleShot = useCallback(async (nodeId: string, shot: Record<string, unknown>) => {
        // 1. ?? Prompt
        let finalPrompt = (shot.prompt as string) || '';
        
        if (!finalPrompt && shot.description) {
            finalPrompt = shot.description as string;
        }

        // ??????
        if (shot.tags && Array.isArray(shot.tags) && shot.tags.length > 0) {
            const styleText = shot.tags.join(', ');
            finalPrompt += `, ${styleText}`;
        }

        // ????
        if (shot.camera) {
            finalPrompt += `, ${shot.camera} camera movement`;
        }

        if (!finalPrompt) {
            alert('?????????????');
            return;
        }

        // 2. ?????????
        const selectedModel = (shot.model as string) || apiConfigs.find(c => c.type === 'Video' && c.id === 'sora-2')?.id || apiConfigs.find(c => c.type === 'Video')?.id || 'sora-2';
        const modelConfig = apiConfigs.find(c => c.id === selectedModel);
        
        if (!modelConfig || modelConfig.type !== 'Video') {
            alert('??????????');
            return;
        }
        
        const metasoHappyWan = selectedModel === METASO_HAPPYWAN_MODEL.id;
        const apiKey = metasoHappyWan
            ? resolveNodeApiKey(modelConfig.key, '', undefined, { modelId: selectedModel, modelSavedApiKeyId: modelConfig.savedApiKeyId })
            : isMuseVideoModel(selectedModel)
              ? resolveNodeApiKey(modelConfig.key, globalApiKey, undefined, { modelId: selectedModel, baseUrl: soonVideoApiOrigin(), platformGroup: String(shot.platformGroup || '') })
              : modelConfig.key || globalApiKey;
        if (!apiKey) {
            alert(metasoHappyWan ? '请先在设置中配置秘塔模型的 API Key' : '???? API Key');
            return;
        }
        
        const baseUrl = isMuseVideoModel(selectedModel) ? soonVideoApiOrigin() : (modelConfig.url || (metasoHappyWan ? MINIMAX_H3_METASO_BASE_URL : 'https://ai.comfly.chat')).replace(/\/+$/, '');

        // 3. ????????????
        const sourceImages: string[] = [];
        
        // ???????????
        const enableFrames = shot.enableFrames as boolean;
        const startFrame = shot.startFrame as string;
        const endFrame = shot.endFrame as string;
        
        const maxRefImages = getStoryboardShotMaxRefImages(selectedModel);

        if (enableFrames && (startFrame || endFrame)) {
            if (startFrame) sourceImages.push(startFrame);
            if (endFrame) sourceImages.push(endFrame);
        } else {
            const refUrls = getShotImageUrls(shot).slice(0, maxRefImages);
            sourceImages.push(...refUrls);
        }

        if (sourceImages.length > 0 && finalPrompt && !isGrokVideoModel(selectedModel) && !isGrok15VideoModel(selectedModel) && !isGrok15VideoFalModel(selectedModel) && !isGrokImagineVideoFalModel(selectedModel) && !isGeminiOmniFlashCanvasModel(selectedModel) && !isFlux3VideoFalModel(selectedModel)) {
            finalPrompt = applyStoryboardPromptRefAliases(finalPrompt, sourceImages.length, selectedModel);
        }

        if (sourceImages.length > 0) {
            const {
                isGlobalOssUploadEnabled,
                resolveShotMediaUrlForApi,
            } = await import('../utils/globalOssMaterial');
            const { resolveContentRefsForGeneration } = await import('../utils/agentAliyunOssMedia');
            let resolvedSources = sourceImages.map((u) => resolveShotMediaUrlForApi(u));
            try {
                resolvedSources = await resolveContentRefsForGeneration(resolvedSources);
            } catch (e) {
                console.warn('[分镜视表] 参考图 content_ref 解析失败:', e);
            }
            if (isGlobalOssUploadEnabled()) {
                const { resolveGenReferenceUrlsForApi } = await import('../utils/agentAliyunOssMedia');
                try {
                    resolvedSources = await resolveGenReferenceUrlsForApi(resolvedSources, { useOss: true });
                } catch (e) {
                    console.warn('[分镜视表] 参考图 OSS 解析失败:', e);
                }
            }
            sourceImages.length = 0;
            sourceImages.push(...resolvedSources.filter((u) => typeof u === 'string' && u.trim().length > 0));
        }

        // 4. ?? shot ?????? + ????????? AI ??????
        let simulatedProgressInterval: ReturnType<typeof setInterval> | null = null;
        const stopSimulatedShotProgress = () => {
            if (simulatedProgressInterval) {
                clearInterval(simulatedProgressInterval);
                simulatedProgressInterval = null;
            }
        };
        updateShot(nodeId, shot.id as string, { status: 'generating', generatingProgress: 10 });
        let simulatedProgress = 10;
        simulatedProgressInterval = setInterval(() => {
            simulatedProgress += 10;
            if (simulatedProgress < 90) {
                updateShot(nodeId, shot.id as string, { generatingProgress: simulatedProgress });
            }
        }, 500);

        // 5. ????ID?????
        const taskId = Date.now().toString();
        const ratio = (shot.ratio as string) || '16:9';
        const resolution = (shot.resolution as string) || '1080P';
        const duration = (shot.duration as string) || getDefaultDurationForModel(selectedModel);
        
        // ??????ID?????????
        const virtualNodeId = `storyboard-${nodeId}-shot-${shot.id}`;
        
        // ??????
        storyboardTaskMapRef.current.set(taskId, { nodeId, shotId: shot.id as string });
        console.log('[???] ?????:', { taskId, nodeId, shotId: shot.id, model: selectedModel });

        const historyItem: HistoryItem = {
            id: taskId,
            type: 'video',
            url: '',
            prompt: finalPrompt,
            time: new Date().toLocaleTimeString(),
            status: 'generating',
            progress: 0,
            modelName: modelConfig.provider || selectedModel,
            ratio,
            sourceNodeId: virtualNodeId,
            // ??API???????????????
            apiConfig: {
                ...(isMuseVideoModel(selectedModel)
                    ? { soonChannelGroup: museVideoChannelGroup(shot, apiKey) }
                    : isMiniMaxH3Model(selectedModel) && isSoonMiniMaxH3BaseUrl(baseUrl)
                      ? { soonChannelGroup: resolveSoonChannelGroup(shot.platformGroup, apiKey) }
                      : {}),
                modelId: selectedModel,
                baseUrl: baseUrl,
                apiKey: apiKey,
            },
        };
        
        setHistory(prev => [historyItem, ...prev]);

        try {
            // 6. ??API??????AI??????????
            const durationNum = parseInt(duration.replace('s', ''), 10) || 8;
            let endpoint = '';
            let payload: FormData | Record<string, unknown> = {};
            let useMultipart = false;
            
            // ???? content_ref ? getBlobFromUrl??? import ??????? chunk ???????????
            
            const blobToDataURL = (blob: Blob): Promise<string> => {
                return new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(reader.result as string);
                    reader.onerror = reject;
                    reader.readAsDataURL(blob);
                });
            };
            
            /**
             * ??????????????
             * - ?? Base64 ?????? JPEG data URL????????? JPG ????
             * @param url ??URL
             * @param needsBase64 ????Base64??
             */
            const prepareImageForAPI = async (url: string, needsBase64: boolean): Promise<string | Blob> => {
                if (url.startsWith('content_ref:')) {
                    const blob = await getBlobFromUrl(url);
                    return needsBase64 ? await blobToDataURL(blob) : blob;
                }
                if (!needsBase64) {
                    // ???Base64?????Blob
                    if (url.startsWith('blob:') || url.startsWith('http')) {
                        return url; // ????URL
                    }
                    if (url.startsWith('data:')) {
                        // DataURL?Blob???????
                        try {
                            const blob = await getBlobFromUrl(url);
                            return blob;
                        } catch {
                            return url;
                        }
                    }
                    return url;
                }
                
                // ??Base64????? JPEG data URL?
                if (url.startsWith('data:')) {
                    const { ensureJpegDataUrl } = await import('../utils/image');
                    return await ensureJpegDataUrl(url); // ???Base64????? JPEG
                }
                
                if (url.startsWith('blob:') || url.startsWith('http')) {
                    try {
                        const blob = await getBlobFromUrl(url);
                        const base64 = await blobToDataURL(blob);
                        const { ensureJpegDataUrl } = await import('../utils/image');
                        return await ensureJpegDataUrl(base64);
                    } catch (error) {
                        console.error('[prepareImageForAPI] ????:', error);
                        return url;
                    }
                }
                
                return url;
            };

            // ??????????
            if (isMuseVideoModel(selectedModel)) {
                const { resolveOriginalImageBlobForGenApi, resolveAgentImageUrlForApi } = await import('../utils/agentAliyunOssMedia');
                const vip = museVideoChannelGroup(shot, apiKey) === 'vip';
                const images = await Promise.all(sourceImages.map(async raw =>
                    vip ? (/^https:\/\//i.test(raw) ? raw : resolveAgentImageUrlForApi(raw, { purpose: 'gen', useOss: true }))
                        : blobToDataURL(await resolveOriginalImageBlobForGenApi(raw))));
                const plan = planMuseVideoRequest({ apiKey, prompt: finalPrompt, duration, ratio, settings: shot,
                    images: vip && enableFrames ? [] : images,
                    firstImage: vip && enableFrames && startFrame ? images[0] : undefined,
                    lastImage: vip && enableFrames && endFrame ? images[startFrame ? 1 : 0] : undefined });
                endpoint = plan.endpoint;
                payload = plan.payload;
                useMultipart = false;
            } else if (isGrok15VideoModel(selectedModel)) {
                // 分镜以图生/参考生/文生为主（剪辑/扩展走视频节点）
                const {
                    GROK_15_VIDEO_API_MODEL,
                    clampGrok15VideoDuration,
                    convertGrokPromptToOfficialImageTags,
                    grok15VideoSubmitPath,
                    resolveGrok15VideoAspectRatio,
                    resolveGrok15VideoMode,
                    resolveGrok15VideoResolution,
                } = await import('../utils/grokImagineVideo15');
                const mode = resolveGrok15VideoMode(sourceImages.length);
                endpoint = grok15VideoSubmitPath(baseUrl, mode);
                const durationInt = clampGrok15VideoDuration(parseInt(String(durationNum), 10));
                const aspectRatioStr = resolveGrok15VideoAspectRatio(ratio);
                const resolutionStr = resolveGrok15VideoResolution(resolution, mode);
                const grokPrompt = convertGrokPromptToOfficialImageTags((finalPrompt || '').trim());
                const grok15Payload: Record<string, unknown> = {
                    model: modelConfig.modelName || GROK_15_VIDEO_API_MODEL,
                    prompt: grokPrompt || 'Animate',
                    duration: durationInt,
                    aspect_ratio: aspectRatioStr,
                    resolution: resolutionStr,
                };
                if (mode === 'i2v' && sourceImages.length >= 1) {
                    const result = await prepareImageForAPI(sourceImages[0], true);
                    const imgUrl = typeof result === 'string' ? result : await blobToDataURL(result);
                    grok15Payload.image = { url: imgUrl };
                } else if (mode === 'r2v') {
                    const grokRefCount = Math.min(sourceImages.length, 7);
                    const base64Images = await Promise.all(
                        sourceImages.slice(0, grokRefCount).map(async (imgUrl) => {
                            const result = await prepareImageForAPI(imgUrl, true);
                            return typeof result === 'string' ? result : await blobToDataURL(result);
                        }),
                    );
                    grok15Payload.reference_images = base64Images.map((url) => ({ url }));
                    if (!grokPrompt) {
                        grok15Payload.prompt =
                            Array.from({ length: grokRefCount }, (_, i) => `<IMAGE_${i + 1}>`).join(' ') + ' ';
                    }
                }
                payload = grok15Payload;
            } else if (isGrokVideoModel(selectedModel)) {
                // Grok Video ??????????? @img1 @img2 ... @img7???7??@imgN ?????
                endpoint = `${baseUrl}/v2/videos/generations`;
                const durationInt = parseInt(String(durationNum), 10);
                const aspectRatioStr = ratio !== 'Auto' ? ratio : '3:2';
                const resolutionStr = resolution !== 'Auto' ? resolution : '1080P';
                const grokRefCount = Math.min(sourceImages.length, 7);
                
                const { convertGrokPromptToImgTags } = await import('../utils/grokImagineVideo15');
                let grokPrompt = (finalPrompt || '').trim();
                if (grokRefCount > 0 && !grokPrompt) {
                    grokPrompt = Array.from({ length: grokRefCount }, (_, i) => `@img${i + 1}`).join(' ') + ' ';
                } else if (grokRefCount > 0) {
                    grokPrompt = convertGrokPromptToImgTags(finalPrompt || '');
                }
                
                payload = {
                    model: modelConfig.modelName || 'grok-video-3',
                    prompt: grokPrompt || '????',
                    ratio: aspectRatioStr,
                    resolution: resolutionStr
                };
                
                if (Number.isFinite(durationInt) && durationInt > 0) {
                    payload.duration = durationInt;
                }
                
                if (grokRefCount > 0) {
                    const base64Images = await Promise.all(
                        sourceImages.slice(0, 7).map(async (imgUrl) => {
                            const result = await prepareImageForAPI(imgUrl, true);
                            return typeof result === 'string' ? result : await blobToDataURL(result);
                        })
                    );
                    payload.images = base64Images;
                    console.log('[???] Grok??????', base64Images.length, '?????prompt:', grokPrompt);
                }
            } else if (isSeedanceModel(selectedModel) && !isSeedanceFalModel(selectedModel)) {
                // Seedance 1.5 pro / 1.0 pro??? /api/v3/...???? /seedance/v3/...
                endpoint = `${baseUrl}${getSeedanceArkContentsGenerationsPath(selectedModel)}`;
                const ratioStr = ratio && ratio !== 'Auto' ? ratio : 'adaptive';
                const content: Array<Record<string, unknown>> = [{ type: 'text', text: finalPrompt }];
                if (sourceImages.length >= 2) {
                    // ???
                    const firstImg = await prepareImageForAPI(sourceImages[0], true);
                    const lastImg = await prepareImageForAPI(sourceImages[1], true);
                    content.push({ type: 'image_url', image_url: { url: typeof firstImg === 'string' ? firstImg : await blobToDataURL(firstImg) }, role: 'first_frame' });
                    content.push({ type: 'image_url', image_url: { url: typeof lastImg === 'string' ? lastImg : await blobToDataURL(lastImg) }, role: 'last_frame' });
                } else if (sourceImages.length === 1) {
                    // ?? only
                    const firstImg = await prepareImageForAPI(sourceImages[0], true);
                    content.push({
                        type: 'image_url',
                        image_url: { url: typeof firstImg === 'string' ? firstImg : await blobToDataURL(firstImg) },
                        ...(isSeedance20ArkOfficialModel(selectedModel) || isSeedance25ArkOfficialModel(selectedModel) ? { role: 'first_frame' } : {}),
                    });
                }
                const seedanceResolutionNorm = normalizeSeedanceSdolsUiResolution(
                    (resolution as string) || getResolutionsForModel(selectedModel)[0] || '480p',
                    selectedModel,
                );
                const seedanceResolutionFields = isSeedanceSdolsUnifiedModel(selectedModel)
                    ? buildSeedanceSdolsArkResolutionFields(seedanceResolutionNorm, selectedModel)
                    : buildSeedanceVolcArkResolutionFields(seedanceResolutionNorm, selectedModel);
                const seedanceDurationStr = normalizeSeedanceVideoDuration(selectedModel, String(duration || `${durationNum}s`));
                const isSeedance25Adaptive =
                    (isSeedance25SdolsModel(selectedModel) || isSeedance26SdolsModel(selectedModel) || isSeedance25ArkOfficialModel(selectedModel) || isSeedance20ArkOfficialModel(selectedModel)) &&
                    (seedanceDurationStr === '自适应' || seedanceDurationStr === '-1');
                const seedanceDurationInt = isSeedance25Adaptive
                    ? -1
                    : parseInt(seedanceDurationStr.replace(/s$/i, ''), 10) || 5;
                const seedanceBaseId = selectedModel.replace(/-api$/, '');
                const seedanceDurationMin = seedanceBaseId === 'seedance-1.5-pro' || isJimengSeedanceModel(selectedModel) ? 4 : 2;
                const seedanceDurationMax = (isSeedance25SdolsModel(selectedModel) || isSeedance26SdolsModel(selectedModel) || isSeedance25ArkOfficialModel(selectedModel))
                    ? 30
                    : isJimengSeedanceModel(selectedModel)
                      ? 15
                      : 12;
                payload = {
                    model: isSeedanceSdolsUnifiedModel(selectedModel)
                        ? normalizeSdolsUnifiedModelName(modelConfig.modelName, modelConfig.id)
                        : modelConfig.modelName || 'doubao-seedance-1-5-pro-251215',
                    content,
                    ratio: isSeedance25ArkOfficialModel(selectedModel) && sourceImages.length ? 'adaptive' : ratioStr,
                    duration: isSeedance25Adaptive
                        ? -1
                        : Math.min(seedanceDurationMax, Math.max(seedanceDurationMin, seedanceDurationInt)),
                    ...seedanceResolutionFields,
                    watermark: false,
                    generate_audio: shot.seedanceGenerateAudio !== false,
                };
                if (isSeedance25SdolsModel(selectedModel) || isSeedance26SdolsModel(selectedModel) || isSeedance25ArkOfficialModel(selectedModel)) {
                    (payload as Record<string, unknown>).output_format = 'mp4';
                    (payload as Record<string, unknown>).generate_audio =
                        shot.seedanceGenerateAudio !== false;
                }
            } else if (isVeoModel(selectedModel)) {
                // Veo ??
                endpoint = `${baseUrl}/v2/videos/generations`;
                const veoAspectRatio = resolveVeoGatewayAspectRatio(ratio);
                
                // ???????
                // Veo 3.1 (veo3.1-components) ?? 720P, 1080P ? 4K
                // Veo 3.1 Pro (veo3.1-pro) ?? 1080P ? 4K
                let veoResolution = (resolution && resolution !== 'Auto') ? resolution : '720P';
                
                // ?? API ???1080P ???? enable_upsample: true
                const enableUpsample = veoResolution === '1080P';
                if (enableUpsample) {
                    console.log('[???] 1080P ?????? enable_upsample');
                }
                
                // ???? MODEL ID
                // ???
                // Veo 3.1 Fast?
                //   - ????????? veo3.1-fast
                // ??????1-2????
                //   - Veo 3.1 Pro + 720P -> veo3.1-pro
                //   - Veo 3.1 Pro + 1080P -> veo3.1-pro + enable_upsample
                //   - Veo 3.1 Pro + 4K -> veo3.1-pro-4k
                //   - Veo 3.1 + 720P -> veo3.1
                //   - Veo 3.1 + 1080P -> veo3.1 + enable_upsample
                //   - Veo 3.1 + 4K -> veo3.1-4k
                // ???????????
                //   - Veo 3.1 Pro + ?4K -> veo3.1-pro
                //   - Veo 3.1 Pro + 4K -> veo3.1-pro-4k
                // ????(2-3??????)?
                //   - ???? -> veo3.1-components ? veo3.1-components-4k
                // ?????
                //   - Veo 3.1 Pro + ?4K -> veo3.1-pro
                //   - Veo 3.1 Pro + 4K -> veo3.1-pro-4k
                //   - Veo 3.1 + ?4K -> veo3.1-components
                //   - Veo 3.1 + 4K -> veo3.1-components-4k
                let finalModelName = modelConfig.modelName || 'veo3.1-components';
                // ?????1???????2????????
                const hasFrames = enableFrames && sourceImages.length >= 1 && sourceImages.length <= 2;
                const isProModel = isVeo31ProModel(selectedModel);
                const isVeo31FastOnly = isVeo31FastModel(selectedModel);
                const isVeo31LiteOnly = isVeo31LiteModel(selectedModel);
                // ????????????????? resolution ??
                const is4K = (resolution === '4K') || (veoResolution === '4K');
                const is1080P = (resolution === '1080P') || (veoResolution === '1080P');
                
                // Veo 3.1 Fast / Lite???? model ???????
                if (isVeo31FastOnly) {
                    finalModelName = 'veo3.1-fast';
                    if (hasFrames) {
                        console.log(`[???] Fast??????${sourceImages.length}???+ ${resolution || '??'}??? MODEL ID: ${finalModelName}`);
                    } else if (sourceImages.length > 0) {
                        console.log(`[???] Fast???????${sourceImages.length}?????? MODEL ID: ${finalModelName}`);
                    } else {
                        console.log(`[???] Fast????????? MODEL ID: ${finalModelName}`);
                    }
                } else if (isVeo31LiteOnly) {
                    finalModelName = 'veo3.1-lite';
                    if (hasFrames) {
                        console.log(`[???] Lite??????${sourceImages.length}???+ ${resolution || '??'}??? MODEL ID: ${finalModelName}`);
                    } else if (sourceImages.length > 0) {
                        console.log(`[???] Lite???????${sourceImages.length}?????? MODEL ID: ${finalModelName}`);
                    } else {
                        console.log(`[???] Lite????????? MODEL ID: ${finalModelName}`);
                    }
                } else if (hasFrames) {
                    // ??????1-2??????????????????
                    if (isProModel) {
                        // Veo 3.1 Pro ???
                        if (is4K) {
                            finalModelName = 'veo3.1-pro-4k';
                            console.log(`[???] Pro??????${sourceImages.length}???+ 4K??? MODEL ID: ${finalModelName}`);
                        } else {
                            finalModelName = 'veo3.1-pro';
                            console.log(`[???] Pro??????${sourceImages.length}???+ ${resolution || '??'}??? MODEL ID: ${finalModelName}`);
                        }
                    } else {
                        // Veo 3.1 ??????
                        if (is4K) {
                            finalModelName = 'veo3.1-4k';
                            console.log(`[???] ??????${sourceImages.length}???+ 4K??? MODEL ID: ${finalModelName}`);
                        } else {
                            finalModelName = 'veo3.1';
                            console.log(`[???] ??????${sourceImages.length}???+ ${resolution || '??'}??? MODEL ID: ${finalModelName}`);
                        }
                    }
                } else if (sourceImages.length > 0) {
                    // ???????1-3????????
                    if (isProModel && sourceImages.length === 1) {
                        // Veo 3.1 Pro + ????? veo3.1-pro ? veo3.1-pro-4k
                        finalModelName = is4K ? 'veo3.1-pro-4k' : 'veo3.1-pro';
                        console.log(`[???] Pro?????1???????: ${resolution || 'Auto'}??? MODEL ID: ${finalModelName}`);
                    } else {
                        // Veo 3.1 ? Veo 3.1 Pro??(2-3?)??? veo3.1-components ? veo3.1-components-4k
                        finalModelName = is4K ? 'veo3.1-components-4k' : 'veo3.1-components';
                        console.log(`[???] ?????${sourceImages.length}???????: ${resolution || 'Auto'}??? MODEL ID: ${finalModelName}`);
                    }
                } else {
                    // ??????
                    if (is4K) {
                        // 4K??????????????
                        finalModelName = isProModel ? 'veo3.1-pro-4k' : 'veo3.1-components-4k';
                        console.log(`[???] ???? + 4K??? MODEL ID: ${finalModelName}`);
                    } else {
                        // ?4K???????????
                        finalModelName = isProModel ? 'veo3.1-pro' : 'veo3.1-components';
                        console.log(`[???] ??????? MODEL ID: ${finalModelName}`);
                    }
                }
                
                payload = {
                    model: finalModelName,
                    prompt: finalPrompt,
                    resolution: veoResolution,
                    ...(veoAspectRatio ? { aspect_ratio: veoAspectRatio } : {}),
                    ...(enableUpsample ? { enable_upsample: true } : {}),
                    enhance_prompt: false
                };
                
                if (sourceImages.length > 0) {
                    const veoImages = await prepareStoryboardVeoRefImages(
                        sourceImages,
                        selectedModel,
                        async (imgUrl) => {
                            const result = await prepareImageForAPI(imgUrl, true);
                            const base64 =
                                typeof result === 'string' ? result : await blobToDataURL(result);
                            if (!base64.startsWith('data:image/')) {
                                throw new Error(`参考图格式无效: ${base64.substring(0, 50)}`);
                            }
                            return base64;
                        }
                    );
                    payload.images = veoImages;
                    const isVeoFastOrLite =
                        isVeo31FastModel(selectedModel) || isVeo31LiteModel(selectedModel);
                    console.log('[分镜] Veo 图生视频 images 数量:', veoImages.length);
                    console.log(
                        '[分镜] Veo 参考图格式:',
                        veoImages.map((img, i) => ({
                            index: i,
                            type: img.startsWith('data:')
                                ? 'base64'
                                : img.startsWith('http')
                                  ? 'http'
                                  : 'other',
                            preview: img.substring(0, 80),
                            ...(img.startsWith('data:')
                                ? { sizeMB: (img.length / 1024 / 1024).toFixed(2) }
                                : {}),
                        }))
                    );
                    if (!isVeoFastOrLite) {
                        const invalid = veoImages.filter((img) => !img.startsWith('data:image/'));
                        if (invalid.length > 0) {
                            throw new Error(`${invalid.length} 张参考图不是 base64 格式`);
                        }
                    }
                } else {
                    console.log('[分镜] Veo 文生视频（无 images）');
                }
            } else if (isHailuoModel(selectedModel)) {
                const hailuoBaseUrl = resolveHailuoBaseUrl(baseUrl);
                endpoint = `${hailuoBaseUrl}/minimax/v1/video_generation`;
                
                const hailuoPayload: Record<string, unknown> = {
                    model: modelConfig.modelName || 'MiniMax-Hailuo-2.3',
                    prompt: finalPrompt
                };
                
                // ??aspect_ratio?????????????
                if (ratio && ratio !== 'Auto') {
                    hailuoPayload.aspect_ratio = ratio;
                }
                
                // ??????????
                const isFirstLastFrameMode = sourceImages.length === 2;
                
                // ???????? 768P ? 1080P
                let finalResolution = resolution;
                if (isFirstLastFrameMode) {
                    if (resolution !== '768P' && resolution !== '1080P' && resolution !== 'Auto') {
                        finalResolution = '768P'; // ???? 768P
                        console.log('[???] Hailuo?????????768P?????:', resolution, '?');
                    }
                }
                
                // ??duration?resolution
                if (durationNum) {
                    hailuoPayload.duration = durationNum;
                }
                if (finalResolution !== 'Auto') {
                    hailuoPayload.resolution = finalResolution;
                } else {
                    // ???? 768P
                    hailuoPayload.resolution = '768P';
                }
                
                // ?????
                if (sourceImages.length === 2) {
                    // ??????? Hailuo 2.0 ???
                    console.log('[???] Hailuo??????????:', modelConfig.modelName, '???:', hailuoPayload.resolution);
                    // ??????Hailuo??Base64?????
                    const [startImg, endImg] = await Promise.all(
                        sourceImages.map(async (imgUrl) => {
                            const result = await prepareImageForAPI(imgUrl, true); // Hailuo??Base64
                            return typeof result === 'string' ? result : await blobToDataURL(result);
                        })
                    );
                    hailuoPayload.first_frame_image = startImg;
                    hailuoPayload.last_frame_image = endImg;
                } else if (sourceImages.length === 1) {
                    // ??????
                    console.log('[???] Hailuo????????');
                    const imgUrl = sourceImages[0];
                    const result = await prepareImageForAPI(imgUrl, true); // Hailuo??Base64
                    const resolvedImage = typeof result === 'string' ? result : await blobToDataURL(result);
                    hailuoPayload.first_frame_image = resolvedImage;
                } else {
                    console.log('[???] Hailuo????????');
                }
                
                payload = hailuoPayload;
            } else if (metasoHappyWan) {
                const request = await prepareMetasoH3Request({
                    node: { id: virtualNodeId, type: 'gen-video', x: 0, y: 0, width: 0, height: 0,
                        settings: { model: selectedModel, ratio, duration, resolution: String(shot.resolution || '720p'),
                            veoFramesMode: enableFrames, wanAudio: (shot as Record<string, unknown>).wanAudio, wanWatermark: (shot as Record<string, unknown>).wanWatermark } },
                    prompt: finalPrompt, refImages: sourceImages,
                    startPort: enableFrames && startFrame ? sourceImages[0] : undefined,
                    endPort: enableFrames && endFrame ? sourceImages[startFrame ? 1 : 0] : undefined,
                }, { baseUrl, apiKey, modelName: modelConfig.modelName });
                endpoint = request.endpoint;
                payload = request.payload;
            } else if (isHappyWanComflyModel(selectedModel)) {
                const { buildHappyWanComflyPayload, planHappyWanComflyRequest } = await import('./useGeneration/happyWanComflyRequestAdapter');
                const happyWanPlan = planHappyWanComflyRequest({
                    currentModel: selectedModel,
                    baseUrl,
                    prompt: finalPrompt,
                    modelName: modelConfig.modelName,
                    durationUi: duration,
                    resolutionUi: (shot.resolution as string) || '720P',
                    ratioUi: ratio,
                })!;
                endpoint = happyWanPlan.endpoint;
                const preparedImages: string[] = [];
                for (const imgUrl of sourceImages.slice(0, 2)) {
                    const result = await prepareImageForAPI(imgUrl, true);
                    preparedImages.push(typeof result === 'string' ? result : await blobToDataURL(result));
                }
                payload = buildHappyWanComflyPayload({
                    model: happyWanPlan.model,
                    prompt: happyWanPlan.prompt,
                    resolution: happyWanPlan.resolution,
                    duration: happyWanPlan.duration,
                    ratio: happyWanPlan.ratio,
                    framesMode: false,
                    promptExtend: happyWanPlan.promptExtend,
                    watermark: happyWanPlan.watermark,
                    images: preparedImages,
                });
            } else if (isWan26Model(selectedModel)) {
                // Wan 2.6 ??????????????
                const isOfficial = isWan26OfficialModel(selectedModel);
                const enableMultiShot = !!(shot.wan26MultiShot as boolean);
                const audioConfig = (shot.wan26AudioConfig as 'none' | 'auto' | 'upload') || 'none';
                const audioFile = shot.wan26AudioFile as File | null;
                const audioSegment = shot.wan26AudioSegment as { startTime: number; endTime: number } | null;
                const wan26Resolution = (shot.resolution as string) || (shot.wan26Resolution as string) || '720P';

                if (isOfficial) {
                    endpoint = aliyunVideoSubmitUrl(baseUrl);
                } else {
                    endpoint = `${baseUrl}/v2/videos/generations`;
                }

                let wanInput: Record<string, unknown> = { prompt: finalPrompt };
                if (audioConfig === 'upload' && audioFile) {
                    try {
                        const audioUrl = isOfficial ? await (await import('../utils/aliyunVideoMedia')).uploadAliyunVideoAudio(audioFile, audioSegment || undefined) : await uploadAudioFile(audioFile, audioSegment || undefined, apiKey, baseUrl);
                        wanInput.audio_url = audioUrl;
                    } catch (err) {
                        console.error('[???] Wan 2.6 ??????:', err);
                        throw new Error('?????????????????');
                    }
                }

                if (sourceImages.length > 0) {
                    const imgUrl = sourceImages[0];
                    const result = await prepareImageForAPI(imgUrl, true);
                    wanInput.images = [typeof result === 'string' ? result : await blobToDataURL(result)];
                }

                if (isOfficial) {
                    payload = buildWan26VideoPayload({
                        useNestedFormat: true, isOfficial: true, prompt: finalPrompt,
                        model: modelConfig.modelName || 'wan2.6-i2v-flash',
                        resolution: wan26Resolution, duration: durationNum, ratio,
                        enableMultiShot, audioConfig,
                        images: wanInput.images as string[] | undefined,
                        audioUrl: wanInput.audio_url as string | undefined,
                    });
                } else {
                    payload = {
                        model: 'wan2.6-i2v',
                        prompt: finalPrompt,
                        resolution: wan26Resolution,
                        prompt_extend: true,
                        duration: durationNum
                    };
                    if (enableMultiShot) (payload as Record<string, unknown>).shot_type = 'multi';
                    if (wanInput.images) (payload as Record<string, unknown>).images = wanInput.images;
                    if (wanInput.audio_url) (payload as Record<string, unknown>).audio_url = wanInput.audio_url;
                    else {
                        if (audioConfig === 'auto' || !audioConfig) (payload as Record<string, unknown>).audio = true;
                        else if (audioConfig === 'none') (payload as Record<string, unknown>).audio = false;
                    }
                }
            } else if (isKlingOmniVideoModel(selectedModel)) {
                // Kling O1 / 3.0 Omni — omni-video 接口
                endpoint = `${baseUrl}/kling/v1/videos/omni-video`;
                const isV3Omni = isKlingV3OmniModel(selectedModel);
                let klingVideoUrl = shot.klingVideoUrl as string | undefined;
                const klingVideoReferType = (shot.klingVideoReferType as 'base' | 'feature') || 'base';
                const klingVideoKeepSound = (shot.klingVideoKeepSound as 'yes' | 'no') || 'yes';
                const klingVideoSegment = shot.klingVideoSegment as { startTime: number; endTime: number } | undefined;
                let klingImages = shot.klingImages as Array<{ url: string; file: File }> | undefined;
                const klingSubjects = shot.klingSubjects as string[] | undefined;

                if ((klingImages?.length ?? 0) > 0 || klingVideoUrl) {
                    const { isGlobalOssUploadEnabled } = await import('../utils/mediaHostingOss');
                    if (isGlobalOssUploadEnabled()) {
                        try {
                            const { resolveKlingO1MediaForApi } = await import('../utils/agentAliyunOssMedia');
                            const resolved = await resolveKlingO1MediaForApi({
                                images: klingImages,
                                videoUrl: klingVideoUrl,
                                videoFile: shot.klingVideoFile as File | undefined,
                            });
                            if (resolved.images) klingImages = resolved.images;
                            if (resolved.videoUrl) klingVideoUrl = resolved.videoUrl;
                        } catch (e) {
                            console.warn('[分镜视表] 可灵 O1 参考素材 OSS 解析失败:', e);
                        }
                    }
                }

                let finalDurationNum = durationNum;
                if (klingVideoUrl && klingVideoReferType === 'base' && klingVideoSegment) {
                    finalDurationNum = Math.round(klingVideoSegment.endTime - klingVideoSegment.startTime);
                }

                const klingPayload: Record<string, unknown> = {
                    model_name: isV3Omni ? 'kling-v3-omni' : 'kling-video-o1',
                    prompt: finalPrompt,
                    aspect_ratio: ratio === 'Auto' ? '16:9' : ratio,
                    duration: String(finalDurationNum)
                };

                if (isV3Omni) {
                    const userResolution = (shot.resolution as string) || '720P';
                    klingPayload.mode =
                        userResolution === '4K' ? '4k' : userResolution === '1080P' ? 'pro' : 'std';
                    const userSound = (shot.klingV3Sound as string) || 'on';
                    klingPayload.sound = klingVideoUrl ? 'off' : userSound === 'on' ? 'on' : 'off';
                } else {
                    klingPayload.mode = 'pro';
                }

                if (klingImages && klingImages.length > 0) {
                    klingPayload.image_list = klingImages.map(img => ({ image_url: img.url }));
                } else if (sourceImages.length > 0) {
                    const imageList = await Promise.all(
                        sourceImages.map(async (imgUrl) => {
                            const processed = await prepareImageForAPI(imgUrl, true);
                            return { image_url: typeof processed === 'string' ? processed : await blobToDataURL(processed) };
                        })
                    );
                    klingPayload.image_list = imageList;
                }

                if (klingSubjects && klingSubjects.length > 0) {
                    klingPayload.element_list = klingSubjects.map(id => ({ element_id: String(id) }));
                }
                if (klingVideoUrl) {
                    klingPayload.video_list = [{
                        video_url: klingVideoUrl,
                        refer_type: klingVideoReferType,
                        keep_original_sound: klingVideoKeepSound
                    }];
                }

                payload = klingPayload;
            } else if (isOminiVideoModel(selectedModel)) {
                endpoint = `${baseUrl}/v1/videos`;
                useMultipart = true;

                const ominiFormData = new FormData();
                ominiFormData.append('model', modelConfig.modelName || OMINI_FLASH_10S_API_MODEL);
                ominiFormData.append('prompt', finalPrompt);
                ominiFormData.append('size', resolveOminiVideoSize(ratio));
                ominiFormData.append('seconds', String(durationNum));
                ominiFormData.append('watermark', 'false');

                if (sourceImages.length > 0) {
                    const { resolveOminiInputReferenceUrl, isLikelyVideoRefUrl } = await import(
                        '../utils/agentAliyunOssMedia'
                    );
                    const refUrlRaw = sourceImages[0];
                    const mediaType = isLikelyVideoRefUrl(refUrlRaw) ? 'video' : 'image';
                    const resolvedRefUrl = await resolveOminiInputReferenceUrl(refUrlRaw, {
                        perNodeOss: false,
                        apiKey,
                        baseUrl,
                        mediaType,
                    });
                    ominiFormData.append('input_reference', resolvedRefUrl);
                }

                payload = ominiFormData;
            } else if (isMiniMaxH3Model(selectedModel)) {
                const { resolveMiniMaxH3MediaUrl, isLikelyVideoRefUrl } = await import(
                    '../utils/agentAliyunOssMedia'
                );
                const { isLikelyAudioReferenceUrl } = await import('../utils/connectedReferenceStripUtils');

                const imageUrlsRaw: string[] = [];
                const videoUrlsRaw: string[] = [];
                const audioUrlsRaw: string[] = [];
                for (const u of sourceImages.slice(0, 9)) {
                    if (isLikelyVideoRefUrl(u)) videoUrlsRaw.push(u);
                    else if (isLikelyAudioReferenceUrl(u)) audioUrlsRaw.push(u);
                    else imageUrlsRaw.push(u);
                }
                const clampedImages = imageUrlsRaw.slice(0, 9);
                const clampedVideos = videoUrlsRaw.slice(0, 3);
                const clampedAudios = audioUrlsRaw.slice(0, 3);
                const h3Plan = planMiniMaxH3Request({
                    currentModel: selectedModel,
                    baseUrl,
                    modelName: modelConfig.modelName,
                    durationNum,
                    ratio,
                    resolution: String(resolution || '2K'),
                    imageCount: clampedImages.length,
                    videoCount: clampedVideos.length,
                    audioCount: clampedAudios.length,
                    apiKey,
                    platformGroup: shot.platformGroup,
                })!;
                endpoint = h3Plan.endpoint;
                useMultipart = h3Plan.useMultipart;
                const isSoonV2 = h3Plan.protocol === 'soon-v2';

                const resolveOne = (raw: string, mediaType: 'image' | 'video' | 'audio') =>
                    resolveMiniMaxH3MediaUrl(raw, {
                        perNodeOss: false,
                        apiKey,
                        baseUrl,
                        mediaType,
                        allowInlineImageDataUrl: isSoonV2,
                    });

                const [resolvedImages, resolvedVideos, resolvedAudios] = await Promise.all([
                    Promise.all(clampedImages.map((u) => resolveOne(u, 'image'))),
                    Promise.all(clampedVideos.map((u) => resolveOne(u, 'video'))),
                    Promise.all(clampedAudios.map((u) => resolveOne(u, 'audio'))),
                ]);

                if (isSoonV2) {
                    if (resolvedAudios.length > 0 && resolvedImages.length === 0 && resolvedVideos.length === 0) {
                        throw new Error('MiniMax-H3 参考音频需要同时提供参考图或参考视频');
                    }
                    payload = buildSoonMiniMaxH3Payload({
                        model: h3Plan.model,
                        prompt: finalPrompt,
                        seconds: h3Plan.seconds,
                        resolution: h3Plan.resolution,
                        aspectRatio: h3Plan.aspectRatio,
                        imageUrls: resolvedImages,
                        videoUrls: resolvedVideos,
                        audioUrls: resolvedAudios,
                    });
                } else {
                    const h3FormData = new FormData();
                    h3FormData.append('model', h3Plan.model);
                    h3FormData.append('prompt', finalPrompt);
                    h3FormData.append('seconds', String(h3Plan.seconds));
                    h3FormData.append('resolution', h3Plan.resolution);
                    h3FormData.append('aspect_ratio', h3Plan.aspectRatio);
                    for (const u of resolvedImages) h3FormData.append('imageUrls', u);
                    for (const u of resolvedVideos) h3FormData.append('videoUrls', u);
                    for (const u of resolvedAudios) h3FormData.append('audioUrls', u);

                    payload = h3FormData;
                }
            } else if (isHappyHorseOfficialModel(selectedModel)) {
                const { isLikelyVideoRefUrl } = await import('../utils/agentAliyunOssMedia');
                const { isLikelyAudioReferenceUrl } = await import('../utils/connectedReferenceStripUtils');
                endpoint = aliyunVideoSubmitUrl(baseUrl);
                useMultipart = false;
                const args = { modelId: selectedModel, prompt: finalPrompt, resolution: String(resolution || '1080P'),
                    duration: String(duration || '5s'), ratio: String(ratio || '16:9'),
                    imageUrls: sourceImages.filter(u => !isLikelyVideoRefUrl(u) && !isLikelyAudioReferenceUrl(u)),
                    videoUrls: sourceImages.filter(isLikelyVideoRefUrl), audioUrls: sourceImages.filter(isLikelyAudioReferenceUrl) };
                buildHappyHorseOfficialPayload(args);
                payload = buildHappyHorseOfficialPayload({ ...args, imageUrls: await Promise.all(
                    args.imageUrls.map(url => resolveAliyunVideoMediaUrl(url, 'image')),
                ) });
            } else if (isWan30ApiVideoModel(selectedModel) || isWan30OfficialModel(selectedModel)) {
                const { buildWan30ApiPayload } = await import('../utils/wan30Api');
                endpoint = isWan30OfficialModel(selectedModel) ? aliyunVideoSubmitUrl(baseUrl) : `${baseUrl}/v1/videos`;
                useMultipart = false;

                const { resolveMiniMaxH3MediaUrl, isLikelyVideoRefUrl } = await import(
                    '../utils/agentAliyunOssMedia'
                );
                const { isLikelyAudioReferenceUrl } = await import('../utils/connectedReferenceStripUtils');
                const shotSettings = (shot || {}) as Record<string, unknown>;
                const isFramesMode = !!shotSettings.veoFramesMode;
                const imageUrlsRaw: string[] = [];
                const videoUrlsRaw: string[] = [];
                const audioUrlsRaw: string[] = [];
                for (const u of (isWan30OfficialModel(selectedModel) ? sourceImages : sourceImages.slice(0, 10))) {
                    if (isLikelyVideoRefUrl(u)) videoUrlsRaw.push(u);
                    else if (isLikelyAudioReferenceUrl(u)) audioUrlsRaw.push(u);
                    else imageUrlsRaw.push(u);
                }
                if (isWan30OfficialModel(selectedModel) && !isFramesMode) assertWan30OfficialReferenceCounts(imageUrlsRaw.length, videoUrlsRaw.length, audioUrlsRaw.length);
                const startRaw = isFramesMode ? imageUrlsRaw[0] || '' : '';
                const endRaw = isFramesMode ? imageUrlsRaw[1] || '' : '';
                const refImages = isFramesMode ? [] : imageUrlsRaw;
                const resolveOne = (raw: string, mediaType: 'image' | 'video' | 'audio') =>
                    isWan30OfficialModel(selectedModel) ? resolveAliyunVideoMediaUrl(raw, mediaType) : resolveMiniMaxH3MediaUrl(raw, {
                        perNodeOss: false,
                        apiKey,
                        baseUrl,
                        mediaType,
                    });
                const [resolvedImages, resolvedVideos, resolvedAudios, resolvedStart, resolvedEnd] =
                    await Promise.all([
                        Promise.all(refImages.slice(0, 10).map((u) => resolveOne(u, 'image'))),
                        Promise.all(
                            (isFramesMode ? [] : videoUrlsRaw).slice(0, 5).map((u) => resolveOne(u, 'video')),
                        ),
                        Promise.all(
                            (isFramesMode ? [] : audioUrlsRaw).slice(0, 5).map((u) => resolveOne(u, 'audio')),
                        ),
                        startRaw ? resolveOne(startRaw, 'image') : Promise.resolve(''),
                        endRaw ? resolveOne(endRaw, 'image') : Promise.resolve(''),
                    ]);
                if (isFramesMode && !resolvedStart) {
                    throw new Error('万相3.0 首尾帧模式需要首帧图片');
                }
                const hasRefs =
                    resolvedImages.length > 0 ||
                    resolvedVideos.length > 0 ||
                    resolvedAudios.length > 0 ||
                    Boolean(resolvedStart);
                payload = buildWan30ApiPayload({
                    modelId: selectedModel,
                    modelName: modelConfig.modelName,
                    prime: isWan30ApiPrimeEnabled(selectedModel, shotSettings),
                    framesMode: isFramesMode,
                    prompt: finalPrompt || (hasRefs ? '请参考输入素材生成视频' : '生成视频'),
                    durationUi: String(duration || '5s'),
                    resolutionUi: String(
                        resolution || getResolutionsForModel(selectedModel)[0] || '1080P',
                    ),
                    ratioUi: String(ratio || '16:9'),
                    audio: shotSettings.wanAudio !== false,
                    promptExtend: Boolean(shotSettings.promptExtend),
                    watermark: Boolean(shotSettings.wanWatermark),
                    imageUrls: resolvedImages,
                    videoUrls: resolvedVideos,
                    audioUrls: resolvedAudios,
                    startImage: resolvedStart || undefined,
                    endImage: resolvedEnd || undefined,
                });
            } else {
                // Sora ?? - ?? API ?????????
                // ??????????? /v2/videos/generations ???JSON?
                // ?? OpenAI ?? /videos ???FormData?
                const isOpenAIOfficial = baseUrl.includes('api.openai.com');
                
                const finalRatio = resolveVeoGatewayAspectRatio(ratio) || '16:9';
                
                if (!isOpenAIOfficial) {
                    // ???????????- ?????????????
                    endpoint = `${baseUrl}/v2/videos/generations`;
                    useMultipart = false;
                    
                    const soraPayload: Record<string, unknown> = {
                        model: modelConfig.modelName || 'sora-2',
                        prompt: finalPrompt,
                        aspect_ratio: finalRatio,
                        duration: String(durationNum),
                    };
                    
                    // ?????
                    if (sourceImages.length > 0) {
                        // ??????Sora???????Base64?????
                        const imageUrls = await Promise.all(
                            sourceImages.slice(0, 1).map(async (imgUrl) => {
                                const result = await prepareImageForAPI(imgUrl, true); // Sora??Base64
                                return typeof result === 'string' ? result : await blobToDataURL(result);
                            })
                        );
                        soraPayload.images = imageUrls;
                        console.log('[???] Sora?????????????????????');
                    }
                    
                    payload = soraPayload;
                } else {
                    // ?? OpenAI ??
                    endpoint = `${baseUrl}/videos`;
                    useMultipart = true;
                    
                    const isPortrait = finalRatio === '9:16';
                    const sizeStr = isPortrait ? '720x1280' : '1280x720';
                    
                    const formData = new FormData();
                    formData.append('model', modelConfig.modelName || 'sora-2');
                    formData.append('prompt', finalPrompt);
                    formData.append('size', sizeStr);
                    formData.append('seconds', String(durationNum));
                    
                    // ?????
                    if (sourceImages.length > 0) {
                        const blob = await getBlobFromUrl(sourceImages[0]);
                        formData.append('input_reference', blob, 'ref.png');
                        formData.append('image', blob, 'ref.png');
                        console.log('[???] Sora?????????????');
                    }
                    
                    payload = formData;
                }
            }
            
            // 7. ??API??
            const headers: Record<string, string> = useMultipart 
                ? { 'Authorization': `Bearer ${apiKey}` }
                : { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` };
            if (isAliyunVideoOfficialModel(selectedModel)) headers['X-DashScope-Async'] = 'enable';
            if (isMuseVideoModel(selectedModel)) Object.assign(headers, soonVideoRequestHeaders(selectedModel, apiKey), { 'x-studio-channel-group': museVideoChannelGroup(shot, apiKey) });
            const isSoonMiniMaxH3Submit = isMiniMaxH3Model(selectedModel) && isSoonMiniMaxH3Url(endpoint);
            if (isSoonMiniMaxH3Submit) {
                Object.assign(headers, soonMiniMaxH3RequestHeaders(modelConfig.modelName, apiKey, shot.platformGroup));
            }
            if (isGrok15VideoModel(selectedModel)) {
                headers['debug_accept_unset_ratio_model'] = 'true';
            }
            
            console.log('[???] ??API??:', {
                endpoint,
                model: selectedModel,
                useMultipart,
                hasImages: sourceImages.length > 0,
                imageCount: sourceImages.length
            });
            
            const response = await (isAliyunVideoOfficialModel(selectedModel) || isSoonMiniMaxH3Submit || metasoHappyWan ? fetchWithTauriProxy : fetch)(endpoint, {
                method: 'POST',
                headers,
                body: useMultipart ? (payload as FormData) : await stringifyPayload(payload),
            });
            
            if (!response.ok) {
                const errorText = await response.text();
                console.error('[???] API??:', { status: response.status, errorText });
                throw new Error(`API????: ${response.status} - ${errorText}`);
            }
            
            const result = await response.json();
            console.log('[???] API??:', result);
            if (isMiniMaxH3Model(selectedModel) || metasoHappyWan) {
                const h3CreateError = readMiniMaxH3MetasoCreateError(result as Record<string, unknown>);
                if (h3CreateError) throw new Error(h3CreateError);
            }
            
            // 8. ????
            const remoteTaskId =
                (isAliyunVideoOfficialModel(selectedModel) ? (result.output as Record<string, unknown> | undefined)?.task_id : undefined) ??
                result.request_id ??
                result.requestId ??
                result.task_id ??
                (result.data as Record<string, unknown> | undefined)?.request_id ??
                (result.data as Record<string, unknown> | undefined)?.task_id ??
                result.id ??
                (result.data as Record<string, unknown> | undefined)?.id;
            
            if (remoteTaskId) {
                stopSimulatedShotProgress();
                setHistory(prev => prev.map(h => 
                    h.id === taskId ? { ...h, status: 'generating', progress: 10, remoteTaskId } : h
                ));
                syncStoryboardShotGeneratingProgress(taskId, 10);
                // ????
                const pollChannelGroup = isMuseVideoModel(selectedModel)
                    ? museVideoChannelGroup(shot, apiKey)
                    : isSoonMiniMaxH3Submit
                      ? resolveSoonChannelGroup(shot.platformGroup, apiKey)
                      : undefined;
                startVideoPolling(taskId, remoteTaskId, baseUrl, apiKey, selectedModel, pollChannelGroup);
                console.log('[???] ????????????:', { taskId, remoteTaskId, model: selectedModel });
            } else {
                throw new Error('??????ID');
            }
            
        } catch (error) {
            stopSimulatedShotProgress();
            console.error('[???] ??????:', error);
            const errorMsg = error instanceof Error ? error.message : '????';
            
            // ?????????
            setHistory(prev => prev.map(h => 
                h.id === taskId ? { ...h, status: 'failed', progress: 0, errorMsg } : h
            ));
            
            // ??shot???draft
            updateShot(nodeId, shot.id as string, { status: 'draft', generatingProgress: 0 });
            
            // ??????
            storyboardTaskMapRef.current.delete(taskId);
            pollingProgressRef.current.delete(taskId); // ??????
            
            // ??????alert????????????????
            // alert(`????: ${errorMsg}`);
        }
    }, [updateShot, apiConfigs, globalApiKey, startVideoPolling, setHistory, syncStoryboardShotGeneratingProgress]);

    // ============================================
    // ????????
    // ============================================
    const generateFromScript = useCallback(async (
        nodeId: string,
        scriptText: string,
        gridLayout?: { rows: number; cols: number } | null,
        modelId?: string
    ) => {
        const storyboardNode = nodesMap.get(nodeId);
        if (!storyboardNode || storyboardNode.type !== 'storyboard-node') {
            throw new Error('??????');
        }

        if (!scriptText.trim()) {
            alert('???????');
            return;
        }

        // 1. ??API????????modelId?????
        const targetModelId = modelId || 'gemini-3-pro-preview';
        const modelConfig = apiConfigs.find(c => 
            c.type === 'Chat' && (c.id === targetModelId || c.modelName === targetModelId)
        ) || apiConfigs.find(c => c.type === 'Chat' && c.id === 'gemini-3-pro') 
        || apiConfigs.find(c => c.type === 'Chat');
        
        if (!modelConfig) {
            alert('???? Chat API');
            return;
        }

        const apiKey = resolveModelConfigApiKey(modelConfig, globalApiKey);
        if (!apiKey) {
            alert('???? API Key');
            return;
        }

        const baseUrl = (modelConfig.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
        const notifyCompletion = createTaskCompletionNotifier('agent', {
            id: crypto.randomUUID(), label: '分镜脚本', modelName: modelConfig.modelName || modelConfig.id,
        });

        try {
            // 2. ?????
            const layoutHint = gridLayout 
                ? `??? ${gridLayout.rows * gridLayout.cols} ???????? ${gridLayout.rows}x${gridLayout.cols} ????`
                : '????????????????????????';

            const systemPrompt = `????????????????????????????????

${layoutHint}

??JSON??????????
{
  "shots": [
    {
      "shot_number": 1,
      "shot_size": "??",
      "description_zh": "????????",
      "description_en": "Shot description (English)",
      "prompt": "???????????????"
    },
    // ... ????
  ]
}`;

            // 3. ??API?????????????- ?????????
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 120000); // 120???
            
            let response: Response;
            try {
                response = await fetch(`${baseUrl}/v1/chat/completions`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${apiKey}`
                    },
                    body: JSON.stringify({
                        model: modelConfig.modelName || 'gemini-3-pro-preview',
                        messages: [
                            { role: 'system', content: systemPrompt },
                            { role: 'user', content: scriptText }
                        ],
                        max_tokens: 16000,
                        temperature: 0.7,
                        stream: false
                    }),
                    signal: controller.signal
                });

                clearTimeout(timeoutId);

                if (!response.ok) {
                    const errorText = await response.text();
                    throw new Error(`API????: ${response.status} - ${errorText}`);
                }
            } catch (error) {
                clearTimeout(timeoutId);
                
                // ?????????
                if (error instanceof Error) {
                    if (error.name === 'AbortError') {
                        throw new Error('?????120???????????????');
                    } else if (error.message.includes('Failed to fetch') || error.message.includes('ERR_CONNECTION_CLOSED')) {
                        throw new Error(`??????: ${error.message}?????????API??????`);
                    } else if (error.message.includes('NetworkError')) {
                        throw new Error(`????: ${error.message}????????`);
                    }
                }
                
                // ????????
                throw error;
            }

            const result = await response.json();
            
            // 4. ??????????????
            const content = result.choices?.[0]?.message?.content || 
                           result.data?.choices?.[0]?.message?.content ||
                           result.content || '';

            // 5. ??JSON
            const jsonMatch = content.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                throw new Error('???JSON???????');
            }

            const jsonData = jsonMatch[0];
            const parsedData = JSON.parse(jsonData);
            const shots = parsedData.shots || [];

            if (shots.length === 0) {
                throw new Error('?????????');
            }

            // 6. ???????
            const newShots = shots.map((shot: any, idx: number) => ({
                id: `shot-${Date.now()}-${idx}`,
                scene_index: idx + 1,
                time_range: '',
                image_url: '',
                description: shot.description_zh || shot.description_en || '',
                prompt: shot.prompt || shot.description_en || shot.description_zh || '',
                camera: shot.shot_size || '',
                tags: [],
                status: 'draft' as const,
                model: 'sora-2',
                ratio: '16:9',
                duration: '15s'
            }));

            // 7. ????????JSON??????????
            const totalShots = newShots.length;
            let layoutSpec = 'auto';
            
            // ????????layout_specification
            if (gridLayout) {
                layoutSpec = `${gridLayout.rows}x${gridLayout.cols}`;
            } else {
                // ????????????????????????
                const cols = Math.ceil(Math.sqrt(totalShots));
                const rows = Math.ceil(totalShots / cols);
                layoutSpec = `${rows}x${cols}`;
            }
            
            // ????????JSON??
            const completeJsonData = {
                layout_specification: layoutSpec,
                total_shots: totalShots,
                shots: shots // ???????????shots??
            };
            
            // ???JSON?????????????
            const completeJsonString = JSON.stringify(completeJsonData, null, 2);

            // 8. ???????????????JSON??????????
            const currentShots = (storyboardNode.settings?.shots as Array<Record<string, unknown>>) || [];
            updateNodeSettings(nodeId, {
                shots: [...currentShots, ...newShots],
                jsonData: completeJsonString // ????????JSON??????????
            });

            // ????????JSON??
            notifyCompletion();
            return completeJsonData;
        } catch (error) {
            console.error('[Storyboard] ?????????:', error);
            // ??????alert????????????
            throw error;
        }
    }, [nodesMap, apiConfigs, globalApiKey, updateNodeSettings]);

    // ============================================
    // ?????????????????Chat ???? ? JSON ? ????????
    // ============================================
    const generateFromScriptForChart = useCallback(async (
        nodeId: string,
        scriptText: string,
        currentRows: number,
        currentCols: number,
        modelId?: string,
        totalShots?: number
    ) => {
        const chartNode = nodesMap.get(nodeId);
        if (!chartNode || chartNode.type !== 'storyboard-chart-node') {
            throw new Error('分镜图表节点不存在或类型错误');
        }
        if (!scriptText.trim()) {
            throw new Error('剧本文本为空');
        }

        const existingCells = (chartNode.settings?.cells as Array<{
            id: string;
            prompt: string;
            refs?: number[];
            linkNodeId?: string;
        }>) || [];
        const gridMode = (chartNode.settings?.gridMode as 'grid' | 'rows-cols' | undefined) ?? 'grid';
        const totalCells = totalShots != null ? totalShots : currentRows * currentCols;

        const parsedInput = tryParseStoryboardChartInput(scriptText);
        if (parsedInput?.kind === 'json') {
            const updatePayload = buildStoryboardChartCellsUpdate({
                existingCells,
                parsed: parsedInput.data,
                currentRows,
                currentCols,
                totalShots,
                gridMode,
            });
            updateNodeSettings(nodeId, updatePayload);
            return;
        }
        if (parsedInput?.kind === 'prompt_array') {
            const updatePayload = buildStoryboardChartCellsUpdate({
                existingCells,
                plainPrompts: parsedInput.prompts,
                currentRows,
                currentCols,
                totalShots,
                gridMode,
            });
            updateNodeSettings(nodeId, updatePayload);
            return;
        }

        const targetModelId = modelId || 'gemini-3-pro-preview';
        const modelConfig = apiConfigs.find(c =>
            c.type === 'Chat' && (c.id === targetModelId || c.modelName === targetModelId)
        ) || apiConfigs.find(c => c.type === 'Chat');
        if (!modelConfig) {
            throw new Error('请先配置 Chat API');
        }
        const apiKey = resolveModelConfigApiKey(modelConfig, globalApiKey);
        if (!apiKey) {
            throw new Error('请先配置 API Key');
        }
        const baseUrl = (modelConfig.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
        const notifyCompletion = createTaskCompletionNotifier('agent', {
            id: crypto.randomUUID(), label: '分镜拆分', modelName: modelConfig.modelName || modelConfig.id,
        });
        const systemPrompt = buildPlainTextSegmentSystemPrompt(totalCells);

        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 120000);
            let response: Response;
            try {
                response = await fetch(`${baseUrl}/v1/chat/completions`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${apiKey}`,
                    },
                    body: JSON.stringify({
                        model: modelConfig.modelName || 'gemini-3-pro-preview',
                        messages: [
                            { role: 'system', content: systemPrompt },
                            { role: 'user', content: scriptText },
                        ],
                        max_tokens: 16000,
                        temperature: 0.3,
                        stream: false,
                    }),
                    signal: controller.signal,
                });
                clearTimeout(timeoutId);
                if (!response.ok) {
                    const errorText = await response.text();
                    throw new Error(`API 请求失败: ${response.status} - ${errorText}`);
                }
            } catch (error) {
                clearTimeout(timeoutId);
                if (error instanceof Error && error.name === 'AbortError') {
                    throw new Error('请求超时（120秒），请检查网络或稍后重试');
                }
                throw error;
            }
            const result = await response.json();
            const content = result.choices?.[0]?.message?.content ||
                result.data?.choices?.[0]?.message?.content ||
                result.content || '';
            const plainPrompts = parsePlainTextSegmentResponse(content);
            const updatePayload = buildStoryboardChartCellsUpdate({
                existingCells,
                plainPrompts,
                currentRows,
                currentCols,
                totalShots,
                gridMode,
            });
            updateNodeSettings(nodeId, updatePayload);
            notifyCompletion();
        } catch (error) {
            console.error('[Storyboard] 分镜图表从文本生成失败:', error);
            throw error;
        }
    }, [nodesMap, apiConfigs, globalApiKey, updateNodeSettings]);

    // ============================================
    // ??????????
    // ============================================
    const splitImageToShots = useCallback(async (
        nodeId: string,
        imageUrl: string,
        gridLayout: { rows: number; cols: number },
        sourceCurrent: () => boolean = () => true
    ) => {
        const lease = documentSession?.lease(), target = { id: nodeId, alive: true };
        const current = () => target.alive && (!lease || lease.isCurrent()) && sourceCurrent();
        if (!current()) return;
        splitTargetsRef.current.add(target);
        let awaitingCommit = false;
        try {
        // ????????????????
        let storyboardNode = splitNodesRef.current.get(nodeId);
        if (!storyboardNode || storyboardNode.type !== 'storyboard-node') {
            // ???????????????????????3??
            for (let retry = 0; retry < 3; retry++) {
                await new Promise(resolve => setTimeout(resolve, 50));
                if (!current()) return;
                storyboardNode = splitNodesRef.current.get(nodeId);
                if (storyboardNode && storyboardNode.type === 'storyboard-node') {
                    break;
                }
            }
            if (!storyboardNode || storyboardNode.type !== 'storyboard-node') {
                throw new Error('???????????????????');
            }
        }

        if (!imageUrl) {
            // ?? alert??? dialog.message ????
            throw new Error('?????');
        }

        try {
            // ????? splitGridImage ??
            const croppedImages = await splitGridImage(imageUrl, gridLayout.cols, gridLayout.rows);
            if (!current()) return;

            // ??????????????????scene_index
            const currentShots = (storyboardNode.settings?.shots as Array<Record<string, unknown>>) || [];
            const baseIndex = currentShots.length;

            // ????????????????????????
            // ?????????????????????????
            const getPositionDescription = (idx: number, total: number, rows: number, cols: number) => {
                const row = Math.floor(idx / cols) + 1;
                const col = (idx % cols) + 1;
                const positionNames = ['??', '??', '??', '??'];
                const positionNamesEn = ['Top Left', 'Top Right', 'Bottom Left', 'Bottom Right'];
                
                if (total === 4 && rows === 2 && cols === 2) {
                    // 2x2???????
                    return {
                        zh: `${positionNames[idx]}?? - ???? ${idx + 1}/${total}`,
                        en: `${positionNamesEn[idx]} Area - Split Sequence ${idx + 1}/${total}`
                    };
                } else {
                    return {
                        zh: `?${row}??${col}? - ???? ${idx + 1}/${total}`,
                        en: `Row ${row} Col ${col} - Split Sequence ${idx + 1}/${total}`
                    };
                }
            };

            const newShots = croppedImages.map((img, idx) => {
                const positionDesc = getPositionDescription(idx, croppedImages.length, gridLayout.rows, gridLayout.cols);
                return {
                    id: `shot-${generateId()}`,
                    scene_index: baseIndex + idx + 1,
                    time_range: '',
                    image_url: img.url,
                    description: positionDesc.zh,
                    description_zh: positionDesc.zh,
                    description_en: positionDesc.en,
                    prompt: `Cinematic shot, ${positionDesc.en.toLowerCase()}, detailed composition, high quality`,
                    tags: [],
                    status: 'draft' as const,
                    model: 'sora-2',
                    ratio: '16:9',
                    duration: '15s',
                    resolution: '1080P',
                    shot_size: idx === 0 ? '?? (Medium Shot)' : '?? (Medium Shot)' // ????????????
                };
            });

            // ???????????
            const totalShots = currentShots.length + newShots.length;
            const layoutSpec = `${gridLayout.rows}x${gridLayout.cols}`;

            // ?????shots?????????????
            awaitingCommit = commitStoryboardSplit(setNodes, storyboardNode, current, currentNode =>
                mergeStoryboardSplitShots(
                    (currentNode.settings?.shots as Array<Record<string, unknown>>) || [],
                    newShots,
                    gridLayout,
                ), () => splitTargetsRef.current.delete(target));
            console.log('[Storyboard] ??????:', {
                totalShots,
                layoutSpec,
                newShotsCount: newShots.length
            });

            return newShots;
        } catch (error) {
            if (!current()) return;
            console.error('[Storyboard] ??????:', error);
            const errorMsg = error instanceof Error ? error.message : '????';
            alert(tUi("????: {0}", errorMsg));
            throw error;
        }
        } finally { if (!awaitingCommit) splitTargetsRef.current.delete(target); }
    }, [documentSession, setNodes]);

    // ============================================
    // ????????????????????
    // ============================================
    const generateSequenceFromShot = useCallback(async (
        nodeId: string,
        shot: Record<string, unknown>,
        sequenceCount: number = 4,
        modelId?: string,
        insertAfterIndex?: number,  // ?????????????????
        skipUpdate?: boolean,  // ????????????????shots
        updateShotCallback?: (nodeId: string, shotId: string, updates: Record<string, unknown>) => void  // ?????shot???
    ) => {
        const storyboardNode = nodesMap.get(nodeId);
        if (!storyboardNode || storyboardNode.type !== 'storyboard-node') {
            throw new Error('??????');
        }

        const shotPrompt = (shot.prompt as string) || (shot.description as string) || '';
        if (!shotPrompt.trim()) {
            alert('??????????????');
            return;
        }

        // ???????????
        let progressInterval: NodeJS.Timeout | null = null;
        if (shot.id && updateShotCallback) {
            updateShotCallback(nodeId, shot.id as string, { 
                status: 'generating',
                generatingProgress: 10 
            });
            
            // ??????
            let currentProgress = 10;
            progressInterval = setInterval(() => {
                if (shot.id && updateShotCallback) {
                    currentProgress += 10;
                    if (currentProgress < 90) {
                        updateShotCallback(nodeId, shot.id as string, { 
                            generatingProgress: currentProgress 
                        });
                    }
                }
            }, 500);
        }

        // 1. ??API??
        const targetModelId = modelId || 'gemini-3-pro-preview';
        const modelConfig = apiConfigs.find(c => 
            c.type === 'Chat' && (c.id === targetModelId || c.modelName === targetModelId)
        ) || apiConfigs.find(c => c.type === 'Chat' && c.id === 'gemini-3-pro') 
        || apiConfigs.find(c => c.type === 'Chat');
        
        if (!modelConfig) {
            alert('???? Chat API');
            return;
        }

        const apiKey = resolveModelConfigApiKey(modelConfig, globalApiKey);
        if (!apiKey) {
            alert('???? API Key');
            return;
        }

        const baseUrl = (modelConfig.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
        const notifyCompletion = createTaskCompletionNotifier('agent', {
            id: crypto.randomUUID(), label: '分镜续写', modelName: modelConfig.modelName || modelConfig.id,
        });

        try {
            // 2. ?????
            const systemPrompt = `???????????????????????????????????????????

??? ${sequenceCount} ?????????????
1. ??????????????
2. ???????????
3. ??????????????????????????

??JSON??????????
{
  "shots": [
    {
      "shot_number": 1,
      "shot_size": "??",
      "description_zh": "????????",
      "description_en": "Shot description (English)",
      "prompt": "???????????????"
    },
    // ... ????
  ]
}`;

            // 3. ??API??
            const response = await fetch(`${baseUrl}/v1/chat/completions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`
                },
                body: JSON.stringify({
                    model: modelConfig.modelName || 'gemini-3-pro-preview',
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: `????????\n${shotPrompt}\n\n????????? ${sequenceCount} ?????????` }
                    ],
                    max_tokens: 16000,
                    temperature: 0.7,
                    stream: false
                })
            });

            if (!response.ok) {
                const errorText = await response.text();
                throw new Error(`API????: ${response.status} - ${errorText}`);
            }

            const result = await response.json();
            
            // 4. ????
            const content = result.choices?.[0]?.message?.content || 
                           result.data?.choices?.[0]?.message?.content ||
                           result.content || '';

            // 5. ??JSON
            const jsonMatch = content.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                throw new Error('???JSON???????');
            }

            const jsonData = jsonMatch[0];
            const parsedData = JSON.parse(jsonData);
            const shots = parsedData.shots || [];

            if (shots.length === 0) {
                throw new Error('?????????');
            }

            // 6. ?????????
            if (progressInterval) {
                clearInterval(progressInterval);
            }

            // 7. ???????
            const currentShots = (storyboardNode.settings?.shots as Array<Record<string, unknown>>) || [];
            
            // ???????????
            let insertIndex: number;
            let baseIndex: number;
            
            if (insertAfterIndex !== undefined && insertAfterIndex >= 0 && insertAfterIndex < currentShots.length) {
                // ?????????
                insertIndex = insertAfterIndex + 1;
                baseIndex = (currentShots[insertAfterIndex].scene_index as number) || insertAfterIndex + 1;
            } else {
                // ?????
                insertIndex = currentShots.length;
                baseIndex = currentShots.length;
            }
            
            const newShots = shots.map((shotData: any, idx: number) => ({
                id: `shot-${Date.now()}-${idx}`,
                scene_index: baseIndex + idx + 1,
                time_range: '',
                image_url: shot.image_url || '', // ?????????????
                description: shotData.description_zh || shotData.description_en || '',
                prompt: shotData.prompt || shotData.description_en || shotData.description_zh || '',
                camera: shotData.shot_size || shot.camera || '',
                tags: [],
                status: 'draft' as const,
                model: (shot.model as string) || 'sora-2',
                ratio: (shot.ratio as string) || '16:9',
                duration: (shot.duration as string) || '15s'
            }));

            // 8. ???? - ??????????skipUpdate?false?undefined?
            if (!skipUpdate) {
                const updatedShots = [...currentShots];
                updatedShots.splice(insertIndex, 0, ...newShots);
                
                // ???????scene_index
                for (let i = insertIndex + newShots.length; i < updatedShots.length; i++) {
                    updatedShots[i] = {
                        ...updatedShots[i],
                        scene_index: (updatedShots[i].scene_index as number) + newShots.length
                    };
                }
                
                updateNodeSettings(nodeId, {
                    shots: updatedShots
                });
            } else {
                // ?????????scene_index?1?????????
                newShots.forEach((s: Record<string, unknown>, idx: number) => {
                    s.scene_index = idx + 1;
                });
            }

            // 9. ??????????
            if (shot.id && updateShotCallback) {
                updateShotCallback(nodeId, shot.id as string, { 
                    status: 'draft',
                    generatingProgress: 100 
                });
                // ???????
                setTimeout(() => {
                    if (updateShotCallback) {
                        updateShotCallback(nodeId, shot.id as string, { 
                            generatingProgress: 0 
                        });
                    }
                }, 1000);
            }

            notifyCompletion();
            return newShots;
        } catch (error) {
            console.error('[Storyboard] ??????????:', error);
            
            // ?????????
            if (progressInterval) {
                clearInterval(progressInterval);
            }
            
            // ??????????
            if (shot.id && updateShotCallback) {
                updateShotCallback(nodeId, shot.id as string, { 
                    status: 'draft',
                    generatingProgress: 0 
                });
            }
            
            // ??????alert????????????
            throw error;
        }
    }, [nodesMap, apiConfigs, globalApiKey, updateNodeSettings]);

    return {
        importShotsFromAnalysis,
        updateShot,
        addEmptyShot,
        deleteShot,
        generateSingleShot,
        startVideoPolling,
        storyboardTaskMapRef,
        // ????
        generateFromScript,
        generateFromScriptForChart,
        splitImageToShots,
        generateSequenceFromShot,
    };
};
