import {
    useCallback,
    useState,
    type Dispatch,
    type SetStateAction,
} from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../../../types';
import {
    DEFAULT_FAL_BASE_URL,
    FAL_GLOBAL_BASE_URL_KEY,
    getFalPrefix,
    normalizeBaseUrl,
} from '../../../utils/falComflyApi';
import {
    NB3_DENSE_PERCEPTION_API_PATH,
    NB3_DENSE_TASK_LABELS,
    buildNb3DensePerceptionInput,
    normalizeNb3DenseTask,
    runNb3FalImageTool,
    type Nb3DenseTask,
} from '../../../utils/nanoBanana3ToolsFal';
import { apiConfigManager } from '../../../config';
import {
    GOOGLE_NANO_BANANA_3_OFFICIAL_ID,
    GOOGLE_OFFICIAL_BASE_URL,
    isGoogleOfficialModel,
    normalizeGoogleOfficialBaseUrl,
} from '../../../config/googleOfficialModels';
import { resolveModelConfigApiKey } from '../../../utils/savedApiKeys';
import { fetchWithTauriProxy } from '../../../utils/tauriProxy';
import { blobToDataURL, getBlobFromUrl } from '../../../hooks/useGeneration/helpers';
import {
    extractGeminiImageOfficialOutput,
    toGeminiImageOfficialInlineData,
} from '../../../hooks/useGeneration/geminiImageOfficialRequestAdapter';
import { contentStore } from '../../../utils/contentStore';
import { persistRembgResultToLocalCache } from '../../../utils/rembgLocalCache';
import { scheduleHistoryThumbnailSave } from '../../../utils/scheduleHistoryThumbnailSave';
import { createNode } from '../../../utils/nodeFactory';
import { getGenNodeOssOriginalUrl } from '../../../utils/globalOssMaterial';
import { resolveGenMediaToolOriginalUrl } from './resolveGenMediaToolOriginalUrl';
import { showAppToast } from '../../../utils/appToastBridge';
import { sanitizeGenerationApiErrorMessage } from '../../../utils/apiGenerationErrorMessage';

type UseGenMediaNb3DenseToolParams = {
    node: CanvasNode;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections?: Dispatch<SetStateAction<Connection[]>>;
    nodes?: CanvasNode[];
    globalApiKey: string;
    liveDisplayUrl: string;
    generateId: () => string;
    setHistory?: Dispatch<SetStateAction<HistoryItem[]>>;
    /** 开始前关闭其它互斥工具 */
    onBeforeRun?: () => void;
};

const NB3_DENSE_MODEL_NAME = `Fal / ${NB3_DENSE_PERCEPTION_API_PATH}`;
const NB3_DENSE_GOOGLE_MODEL_NAME = 'Nano Banana 3 · Google';

const NB3_DENSE_GOOGLE_PROMPTS: Record<Nb3DenseTask, string> = {
    metric_depth:
        'Generate an accurate, high-precision pixel-aligned metric depth map for this image (smooth continuous depth gradient from near to far, preserving exact object boundaries, camera perspective, and aspect ratio, with no text or annotations).',
    surface_normals:
        'Generate an accurate, pixel-aligned tangent-space RGB surface normal map for this image (standard X=Red, Y=Green, Z=Blue surface normal encoding, preserving fine 3D geometry details, exact silhouettes, and aspect ratio, with no text or annotations).',
    instance_segmentation:
        'Generate an accurate, pixel-aligned instance segmentation map for this image where every distinct object instance and background region is filled with a clean, flat, high-contrast solid color with crisp boundaries and no shading, text, or labels.',
};

/**
 * 绘画节点：Nano Banana 3 dense-perception（深度图 / 法线图 / 实例分割图）。
 * 结果落到旁路 preview（对齐去除背景），不改写本节点 content。
 */
export function useGenMediaNb3DenseTool({
    node,
    updateNode,
    setNodes,
    setConnections,
    nodes,
    globalApiKey,
    liveDisplayUrl,
    generateId,
    setHistory,
    onBeforeRun,
}: UseGenMediaNb3DenseToolParams) {
    const [isNb3DenseProcessing, setIsNb3DenseProcessing] = useState(false);

    const resolveSourceUrl = useCallback(async (): Promise<string> => {
        const oss = getGenNodeOssOriginalUrl(node);
        if (typeof oss === 'string' && oss.trim() && !/\/thumbnails\//i.test(oss)) {
            return oss.trim();
        }
        try {
            const resolved = await resolveGenMediaToolOriginalUrl(node, liveDisplayUrl);
            const url = String(resolved.url || '').trim();
            if (url) return url;
        } catch {
            /* fall through */
        }
        return (
            String(liveDisplayUrl || '').trim() ||
            (typeof node.content === 'string' ? node.content.trim() : '')
        );
    }, [node, liveDisplayUrl]);

    const clearShellFlag = useCallback(() => {
        updateNode(node.id, {
            settings: {
                ...node.settings,
                nb3DenseToolActive: undefined,
                suppressHoverUi: undefined,
            },
        });
    }, [node.id, node.settings, updateNode]);

    const runNb3Dense = useCallback(
        async (taskInput: Nb3DenseTask = 'metric_depth') => {
            if (isNb3DenseProcessing) return;
            const task = normalizeNb3DenseTask(taskInput);
            const taskLabel = NB3_DENSE_TASK_LABELS[task];
            const googleNb3Config = apiConfigManager.getConfigById(GOOGLE_NANO_BANANA_3_OFFICIAL_ID);
            const googleOfficialKey = resolveModelConfigApiKey(googleNb3Config, '');
            const useGoogleOfficialDense =
                Boolean(googleOfficialKey) &&
                (isGoogleOfficialModel(String(node.settings?.model || '')) || !globalApiKey);
            if (!useGoogleOfficialDense && !globalApiKey) {
                showAppToast('error', '请先在 API 设置中填写 Google 或 Fal 渠道 Key');
                return;
            }
            if (!setNodes || !setConnections) {
                showAppToast('error', '无法创建预览节点，请刷新画布后重试');
                return;
            }

            onBeforeRun?.();
            setIsNb3DenseProcessing(true);
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    nb3DenseToolActive: true,
                    suppressHoverUi: true,
                },
            });

            const previewNodeId = generateId();
            const historyId = setHistory ? generateId() : '';
            const startedAt = Date.now();
            const originX = node.x + node.width + 80;
            const originY = node.y;
            const promptLabel = `Nano Banana 3 · ${taskLabel}`;

            const previewNode = createNode(
                previewNodeId,
                'preview',
                originX,
                originY,
                taskLabel,
                {
                    nb3DenseTask: task,
                    /** 禁止预览窗透传上游原图（生成中/平移都不挂载） */
                    blockUpstreamPassthrough: true,
                },
                nodes || [],
            );
            previewNode.content = '';
            previewNode.previewType = 'image';
            (previewNode as CanvasNode & { _expandPending?: boolean; _expandTaskStartTime?: number })._expandPending =
                true;
            (previewNode as CanvasNode & { _expandTaskStartTime?: number })._expandTaskStartTime =
                startedAt;

            setNodes((prev) => [...prev, previewNode]);
            setConnections((prev) => [
                ...prev,
                { id: generateId(), from: node.id, to: previewNodeId },
            ]);

            if (setHistory && historyId) {
                setHistory((prev) => [
                    {
                        id: historyId,
                        url: '',
                        type: 'image',
                        prompt: promptLabel,
                        time: new Date().toLocaleTimeString(),
                        status: 'generating',
                        progress: 5,
                        modelName: useGoogleOfficialDense ? NB3_DENSE_GOOGLE_MODEL_NAME : NB3_DENSE_MODEL_NAME,
                        sourceNodeId: node.id,
                        targetPreviewId: previewNodeId,
                        startTime: startedAt,
                    },
                    ...prev.slice(0, 99),
                ]);
            }

            try {
                const imageUrl = await resolveSourceUrl();
                if (!imageUrl) throw new Error('无法解析图片地址');

                let resultUrls: string[] = [];
                if (useGoogleOfficialDense) {
                    const googleBase = normalizeGoogleOfficialBaseUrl(
                        apiConfigManager.getResolvedModelBaseUrl(GOOGLE_NANO_BANANA_3_OFFICIAL_ID) ||
                            googleNb3Config?.url ||
                            GOOGLE_OFFICIAL_BASE_URL,
                    );
                    const srcBlob = await getBlobFromUrl(imageUrl, { compressForApi: true });
                    const srcDataUrl = await blobToDataURL(srcBlob);
                    const srcInline = toGeminiImageOfficialInlineData(srcDataUrl);
                    if (setHistory && historyId) {
                        setHistory((prev) =>
                            prev.map((h) => (h.id === historyId ? { ...h, progress: 35 } : h)),
                        );
                    }
                    const resp = await fetchWithTauriProxy(
                        `${googleBase}/v1beta/models/gemini-nano-banana-3:generateContent`,
                        {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'x-goog-api-key': googleOfficialKey,
                            },
                            body: JSON.stringify({
                                contents: [
                                    {
                                        role: 'user',
                                        parts: [srcInline, { text: NB3_DENSE_GOOGLE_PROMPTS[task] }],
                                    },
                                ],
                                generationConfig: {
                                    responseModalities: ['TEXT', 'IMAGE'],
                                    thinkingConfig: { thinkingLevel: 'MEDIUM' },
                                    imageConfig: { imageSize: '2K' },
                                },
                            }),
                        },
                    );
                    const respJson = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
                    if (!resp.ok) {
                        const errObj = respJson.error as { message?: string } | string | undefined;
                        const errMsg =
                            typeof errObj === 'string'
                                ? errObj
                                : errObj?.message || `Google Nano Banana 3 请求失败 (${resp.status})`;
                        throw new Error(errMsg);
                    }
                    resultUrls = extractGeminiImageOfficialOutput(respJson).imageDataUrls;
                } else {
                    const savedBaseUrl = localStorage.getItem(FAL_GLOBAL_BASE_URL_KEY) || '';
                    const falPrefix = getFalPrefix(
                        normalizeBaseUrl(savedBaseUrl || DEFAULT_FAL_BASE_URL),
                    );
                    resultUrls = await runNb3FalImageTool({
                        falPrefix,
                        apiKey: globalApiKey,
                        modelPath: NB3_DENSE_PERCEPTION_API_PATH,
                        body: buildNb3DensePerceptionInput({ imageUrl, task }),
                        onProgress: (p) => {
                            if (!setHistory || !historyId) return;
                            setHistory((prev) =>
                                prev.map((h) => (h.id === historyId ? { ...h, progress: p } : h)),
                            );
                        },
                    });
                }
                const resultUrl = resultUrls[0];
                if (!resultUrl) throw new Error('未返回结果图片');

                const stored = await contentStore.storeImageUrlAsRef(resultUrl);
                const persisted = await persistRembgResultToLocalCache(previewNodeId, resultUrl);

                let nextW = Math.max(150, Math.min(node.width || 300, 400));
                let nextH = nextW;
                let sizeLabel: string | undefined;
                // 本地缓存：用已落盘 blob 探尺寸并立刻 close，避免再 Image() 解码远程 URL
                if (persisted?.blob) {
                    try {
                        const bmp = await createImageBitmap(persisted.blob);
                        if (bmp.width > 0 && bmp.height > 0) {
                            sizeLabel = `${bmp.width}×${bmp.height}`;
                            const ratio = bmp.width / bmp.height;
                            nextW = Math.max(150, Math.min(node.width || 300, 400));
                            nextH = Math.max(150, Math.round(nextW / ratio));
                        }
                        bmp.close();
                    } catch {
                        /* 保留默认尺寸 */
                    }
                }
                // 不挂会话 blob：预览走 content_ref + assetId / convertFileSrc，降低 JS 堆双持
                if (persisted?.displayUrl?.startsWith('blob:')) {
                    try {
                        URL.revokeObjectURL(persisted.displayUrl);
                    } catch {
                        /* ignore */
                    }
                }

                const previewSettings: Record<string, unknown> = {
                    nb3DenseTask: task,
                    blockUpstreamPassthrough: true,
                    rembgLocalAssetId: persisted?.assetId,
                    ...(sizeLabel
                        ? {
                              previewActualSize: sizeLabel,
                              previewSize: sizeLabel,
                              imageSize: sizeLabel,
                          }
                        : {}),
                };
                if (persisted) {
                    previewSettings._localCacheAssetId = persisted.assetId;
                    previewSettings._assetId = persisted.assetId;
                    previewSettings._contentAssetId = persisted.assetId;
                }

                setNodes((prev) =>
                    prev.map((n) =>
                        n.id === previewNodeId
                            ? ({
                                  ...n,
                                  content: stored,
                                  previewType: 'image' as const,
                                  nodeName: n.nodeName || taskLabel,
                                  width: nextW,
                                  height: nextH,
                                  _expandPending: undefined,
                                  _expandTaskStartTime: undefined,
                                  settings: {
                                      ...(n.settings || {}),
                                      ...previewSettings,
                                  },
                              } as CanvasNode)
                            : n,
                    ),
                );

                if (setHistory && historyId) {
                    const finishedAt = Date.now();
                    setHistory((prev) =>
                        prev.map((h) =>
                            h.id === historyId
                                ? {
                                      ...h,
                                      url: resultUrl,
                                      prompt: promptLabel,
                                      time: new Date().toLocaleTimeString(),
                                      timestamp: finishedAt,
                                      status: 'completed' as const,
                                      progress: 100,
                                      modelName: useGoogleOfficialDense ? NB3_DENSE_GOOGLE_MODEL_NAME : NB3_DENSE_MODEL_NAME,
                                      sourceNodeId: node.id,
                                      targetPreviewId: previewNodeId,
                                      startTime: h.startTime ?? startedAt,
                                      durationMs: h.startTime
                                          ? finishedAt - h.startTime
                                          : finishedAt - startedAt,
                                      generationTime: (() => {
                                          const ms = h.startTime
                                              ? finishedAt - h.startTime
                                              : finishedAt - startedAt;
                                          return ms < 1000
                                              ? `${ms}ms`
                                              : `${(ms / 1000).toFixed(1)}s`;
                                      })(),
                                  }
                                : h,
                        ),
                    );
                    scheduleHistoryThumbnailSave(historyId, resultUrl, setHistory);
                }
                showAppToast('success', `${taskLabel}完成`);
            } catch (e) {
                const msg = sanitizeGenerationApiErrorMessage(
                    e instanceof Error ? e.message : `${taskLabel}失败`,
                );
                showAppToast('error', msg);
                setNodes((prev) =>
                    prev.map((n) =>
                        n.id === previewNodeId
                            ? ({
                                  ...n,
                                  _expandPending: undefined,
                                  _expandTaskStartTime: undefined,
                              } as CanvasNode)
                            : n,
                    ),
                );
                if (setHistory && historyId) {
                    setHistory((prev) =>
                        prev.map((h) =>
                            h.id === historyId
                                ? { ...h, status: 'failed', progress: 0, errorMsg: msg }
                                : h,
                        ),
                    );
                }
            } finally {
                setIsNb3DenseProcessing(false);
                clearShellFlag();
            }
        },
        [
            isNb3DenseProcessing,
            globalApiKey,
            setNodes,
            setConnections,
            onBeforeRun,
            updateNode,
            node,
            nodes,
            setHistory,
            generateId,
            resolveSourceUrl,
            clearShellFlag,
        ],
    );

    return { isNb3DenseProcessing, runNb3Dense };
}
