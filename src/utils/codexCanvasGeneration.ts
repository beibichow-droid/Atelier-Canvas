import { invoke } from '@tauri-apps/api/core';
import type { ApiConfig } from '../config/api.types';
import type { CanvasNode, HistoryItem } from '../types';
import { assetStore } from './assetStore';
import {
    clearCodexLocalAssetSettings,
    isCodexOssBridgeResult,
    resolveCodexInputImagePayload,
    type CodexImageBridgeResult,
} from './codexImageBridge';
import { buildHistoryItemPatchFromGlobalOss, type GenOssPack } from './globalOssMaterial';

export const CODEX_IMAGE_MODEL_ID = 'codex-image';
export const CODEX_IMAGE_RESULT_MARKER = 'QDM_CODEX_RESULT:';

export const CODEX_IMAGE_API_CONFIG: ApiConfig = {
    id: CODEX_IMAGE_MODEL_ID,
    provider: 'Codex',
    modelName: 'Codex 生图',
    type: 'Image',
    key: '',
    url: 'codex://local/imagegen',
    enabled: true,
    resolutions: ['Auto'],
};

/** 绘画节点下拉：Codex 跟在 GPT Image 组后面，不单独置顶 */
export function insertCodexImageInModelList(configs: ApiConfig[]): ApiConfig[] {
    const withoutCodex = configs.filter((config) => config.id !== CODEX_IMAGE_MODEL_ID);
    const codexConfig = configs.find((config) => config.id === CODEX_IMAGE_MODEL_ID) ?? CODEX_IMAGE_API_CONFIG;

    let lastGptIndex = -1;
    for (let i = 0; i < withoutCodex.length; i += 1) {
        const id = withoutCodex[i].id;
        if (id.startsWith('gpt-image')) {
            lastGptIndex = i;
        }
    }

    if (lastGptIndex < 0) {
        return [codexConfig, ...withoutCodex];
    }

    return [
        ...withoutCodex.slice(0, lastGptIndex + 1),
        codexConfig,
        ...withoutCodex.slice(lastGptIndex + 1),
    ];
}

type ConnectedInputItem = {
    url: string;
    type: 'image' | 'video' | 'audio';
    assetId?: string;
};

type NativeRunResult = {
    ok: boolean;
    code: number | null;
    timedOut: boolean;
    stdout: string;
    stderr: string;
    durationMs: number;
};

export type CodexImageWorkerResult = {
    ok: boolean;
    imagePath?: string;
    mimeType?: string;
    threadId?: string;
    finalResponse?: string;
    probe?: boolean;
    accountConnected?: boolean;
    imagegenAvailable?: boolean;
    authMode?: string;
    message?: string;
    error?: string;
};

type CodexGenerationParams = {
    node: CanvasNode;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    generateId: () => string;
    getConnectedInputImages: (nodeId: string) => string[];
    getConnectedInputItems?: (nodeId: string) => ConnectedInputItem[];
};

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error || new Error('读取参考图失败'));
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(blob);
    });
}

function isLocalPath(value: string): boolean {
    const raw = String(value || '').trim();
    return /^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('\\\\') || raw.startsWith('file://');
}

async function referenceToWorkerInput(url: string, assetId?: string): Promise<string | null> {
    if (assetId) {
        try {
            const blob = await assetStore.getAssetBlob(assetId);
            if (blob?.size && blob.type.startsWith('image/')) return blobToDataUrl(blob);
        } catch {
            // 继续尝试显示 URL。
        }
    }

    const raw = String(url || '').trim();
    if (!raw) return null;
    if (isLocalPath(raw)) return raw;
    try {
        const response = await fetch(raw);
        if (!response.ok) return null;
        const blob = await response.blob();
        if (!blob.size || !blob.type.startsWith('image/')) return null;
        return blobToDataUrl(blob);
    } catch {
        return null;
    }
}

export function parseCodexImageWorkerResult(stdout: string): CodexImageWorkerResult {
    const lines = String(stdout || '').split(/\r?\n/).reverse();
    const line = lines.find((entry) => entry.startsWith(CODEX_IMAGE_RESULT_MARKER));
    if (!line) throw new Error('Codex 没有返回可识别的图片结果');
    const parsed = JSON.parse(line.slice(CODEX_IMAGE_RESULT_MARKER.length)) as CodexImageWorkerResult;
    if (!parsed || typeof parsed !== 'object') throw new Error('Codex 返回格式无效');
    return parsed;
}

function codexImageErrorMessage(error: unknown): string {
    let message = error instanceof Error ? error.message : String(error);
    try {
        const payload = JSON.parse(message);
        const detail = payload.error?.message || payload.message;
        if (typeof detail === 'string') message = detail;
    } catch {
        // 普通错误文本无需解析。
    }
    if (/model.*not supported.*Codex.*ChatGPT/i.test(message)) {
        return '当前 Codex 运行时或登录账号不支持所用模型，请更新 Codex 桌面端并重新检测连接后重试。';
    }
    return message;
}

function nowLabel(): string {
    return new Date().toLocaleTimeString('zh-CN', { hour12: false });
}

export function resolveCodexCanvasSizeRequest(settings: Record<string, unknown>): {
    ratio: string;
    resolution: string;
    storedResolution: string;
} {
    const storedResolution = String(settings.gptImage2Resolution || settings.resolution || 'Auto');
    const ratio = String(
        storedResolution.toLowerCase() === 'auto'
            ? 'Auto'
            : settings.gptImage2AspectRatio || settings.ratio || 'Auto',
    );
    const resolution =
        storedResolution.toLowerCase() === 'custom'
            ? String(settings.gptImage2CustomSize || settings.ratio || 'Custom')
            : storedResolution.toUpperCase();
    return { ratio, resolution, storedResolution };
}

export function resolveCodexCanvasBackgroundRequest(
    settings: Record<string, unknown>,
): 'auto' | 'transparent' {
    return String(settings.gptImageBackground || 'auto').toLowerCase() === 'transparent'
        ? 'transparent'
        : 'auto';
}

function generationElapsed(startedAt: number): { durationMs: number; generationTime: string } {
    const durationMs = Date.now() - startedAt;
    return { durationMs, generationTime: `${(durationMs / 1000).toFixed(1)}s` };
}

export function buildCodexOssCanvasCompletion(params: {
    settings: Record<string, unknown>;
    ossPack: GenOssPack;
    ratio: string;
    storedResolution: string;
    background: 'auto' | 'transparent';
    worker: Pick<CodexImageWorkerResult, 'threadId' | 'finalResponse'>;
    startedAt: number;
}): {
    nodeUpdates: Partial<CanvasNode>;
    historyPatch: Partial<HistoryItem>;
} {
    const { settings, ossPack, ratio, storedResolution, background, worker, startedAt } = params;
    const display =
        String(ossPack.displayUrls.find(Boolean) || ossPack.ossSettings?._ossThumbnailUrl || '').trim() ||
        String(ossPack.remoteUrls.find(Boolean) || ossPack.ossSettings?._ossRemoteUrl || '').trim();
    const elapsed = generationElapsed(startedAt);
    return {
        nodeUpdates: {
            content: display,
            _contentAssetId: undefined,
            previewType: 'image',
            isGenerating: false,
            errorMsg: undefined,
            settings: {
                ...clearCodexLocalAssetSettings({
                    ...settings,
                    ...ossPack.ossSettings,
                }),
                model: CODEX_IMAGE_MODEL_ID,
                ratio,
                gptImage2AspectRatio: ratio === 'Auto' ? settings.gptImage2AspectRatio : ratio,
                gptImage2Resolution: storedResolution.toLowerCase(),
                gptImageBackground: background,
                gptImageOutputFormat: 'png',
                generatedImages: ossPack.generatedImages,
                isGenerating: false,
                progress: 100,
                error: null,
                codexStatus: '已返回画布',
                codexThreadId: worker.threadId,
                codexFinalResponse: worker.finalResponse,
            },
        },
        historyPatch: {
            ...buildHistoryItemPatchFromGlobalOss(ossPack, { type: 'image' }),
            status: 'completed',
            progress: 100,
            ...elapsed,
            remoteTaskId: worker.threadId,
        },
    };
}

function buildCodexLocalCanvasCompletion(params: {
    settings: Record<string, unknown>;
    bridged: CodexImageBridgeResult;
    assetId: string;
    ratio: string;
    storedResolution: string;
    background: 'auto' | 'transparent';
    worker: Pick<CodexImageWorkerResult, 'threadId' | 'finalResponse'>;
    taskId: string;
    startedAt: number;
}): {
    nodeUpdates: Partial<CanvasNode>;
    historyPatch: Partial<HistoryItem>;
} {
    const { settings, bridged, assetId, ratio, storedResolution, background, worker, taskId, startedAt } =
        params;
    const elapsed = generationElapsed(startedAt);
    const generatedImage = {
        id: `${taskId}_0`,
        thumbUrl: bridged.content,
        fullUrl: bridged.content,
        createdAt: Date.now(),
        assetId,
    };
    return {
        nodeUpdates: {
            content: bridged.content,
            _contentAssetId: assetId,
            previewType: 'image',
            isGenerating: false,
            errorMsg: undefined,
            settings: {
                ...settings,
                ...bridged.settings,
                model: CODEX_IMAGE_MODEL_ID,
                ratio,
                gptImage2AspectRatio: ratio === 'Auto' ? settings.gptImage2AspectRatio : ratio,
                gptImage2Resolution: storedResolution.toLowerCase(),
                gptImageBackground: background,
                gptImageOutputFormat: 'png',
                generatedImages: [generatedImage],
                isGenerating: false,
                progress: 100,
                error: null,
                codexStatus: '已返回画布',
                codexThreadId: worker.threadId,
                codexFinalResponse: worker.finalResponse,
            },
        },
        historyPatch: {
            url: bridged.content,
            originalUrl: bridged.content,
            status: 'completed',
            progress: 100,
            ...elapsed,
            _assetId: assetId,
            remoteTaskId: worker.threadId,
        },
    };
}

export async function generateCodexImageForCanvas(params: CodexGenerationParams): Promise<void> {
    const { node, updateNode, setHistory, generateId } = params;
    const prompt = String(node.prompt || '').trim();
    if (!prompt) throw new Error('请先输入图片提示词');

    const settings = (node.settings || {}) as Record<string, unknown>;
    const { ratio, storedResolution } = resolveCodexCanvasSizeRequest(settings);
    const background = resolveCodexCanvasBackgroundRequest(settings);
    const taskId = node.settings?.harnessImageHistoryId || generateId();
    const startedAt = Date.now();
    const historyBase: HistoryItem = {
        id: taskId,
        type: 'image',
        url: '',
        prompt,
        time: nowLabel(),
        status: 'generating',
        progress: 8,
        modelName: 'Codex 生图',
        ratio,
        sourceNodeId: node.id,
        apiConfig: {
            modelId: CODEX_IMAGE_MODEL_ID,
            baseUrl: CODEX_IMAGE_API_CONFIG.url,
            apiKey: '',
        },
        startTime: startedAt,
        timestamp: startedAt,
    };

    updateNode(node.id, {
        isGenerating: true,
        errorMsg: undefined,
        settings: {
            ...settings,
            isGenerating: true,
            progress: 8,
            error: null,
            codexStatus: '正在整理提示词与参考图',
        },
    });
    setHistory((prev) => [historyBase, ...prev]);

    try {
        const rawItems = params.getConnectedInputItems?.(node.id) || [];
        const imageItems = rawItems.filter((item) => item.type === 'image');
        const fallbackUrls = imageItems.length ? [] : params.getConnectedInputImages(node.id);
        const references = (
            await Promise.all([
                ...imageItems.map((item) => referenceToWorkerInput(item.url, item.assetId)),
                ...fallbackUrls.map((url) => referenceToWorkerInput(url)),
            ])
        ).filter((value): value is string => Boolean(value));

        updateNode(node.id, {
            settings: {
                ...settings,
                isGenerating: true,
                progress: 18,
                error: null,
                codexStatus: '已发送到 Codex，正在生成图片',
            },
        });

        const native = await invoke<NativeRunResult>('run_codex_image_generation', {
            request: {
                prompt,
                ratio,
                background,
                references,
                nodeId: node.id,
                taskId,
            },
            timeoutMs: 600_000,
        });
        if (native.timedOut) throw new Error('Codex 生图超时，请稍后重试');
        const worker = parseCodexImageWorkerResult(native.stdout);
        if (!native.ok || !worker.ok || !worker.imagePath) {
            throw new Error(
                worker.error || native.stderr || 'Codex 生图失败',
            );
        }

        updateNode(node.id, {
            settings: {
                ...settings,
                isGenerating: true,
                progress: 92,
                error: null,
                codexStatus: '图片已生成，正在导入画布',
            },
        });

        const applyCompletion = (
            patch: { nodeUpdates: Partial<CanvasNode>; historyPatch: Partial<HistoryItem> },
        ) => {
            updateNode(node.id, patch.nodeUpdates);
            setHistory((prev) =>
                prev.map((item) => (item.id === taskId ? { ...item, ...patch.historyPatch } : item)),
            );
        };

        const { isGlobalOssUploadEnabled, isOssPublicHttpUrl, tryResolveGenResultForGlobalOss } =
            await import('./globalOssMaterial');
        if (isGlobalOssUploadEnabled()) {
            let tempBlobUrl = '';
            try {
                const { readFileAsBlob } = await import('./tauriBinaryIpc');
                const blob = await readFileAsBlob(worker.imagePath);
                if (blob?.size) {
                    tempBlobUrl = URL.createObjectURL(blob);
                    const ossPack = await tryResolveGenResultForGlobalOss([tempBlobUrl], taskId, false);
                    const hasPublicOss =
                        !!ossPack &&
                        [...ossPack.displayUrls, ...ossPack.remoteUrls].some((url) => isOssPublicHttpUrl(url));
                    if (ossPack && hasPublicOss) {
                        applyCompletion(
                            buildCodexOssCanvasCompletion({
                                settings,
                                ossPack,
                                ratio,
                                storedResolution,
                                background,
                                worker,
                                startedAt,
                            }),
                        );
                        return;
                    }
                }
            } catch (err) {
                console.warn('[Codex] 全局 OSS 回传失败，回退本地导入:', err);
            } finally {
                if (tempBlobUrl) {
                    try {
                        URL.revokeObjectURL(tempBlobUrl);
                    } catch {
                        /* ignore */
                    }
                }
            }
        }

        const bridged = await resolveCodexInputImagePayload({
            filePath: worker.imagePath,
            nodeName: node.nodeName || 'Codex Image',
            settings,
        });
        if (!bridged) throw new Error('图片已生成，但导入画布资产库失败');

        if (isCodexOssBridgeResult(bridged)) {
            const remote = String(bridged.settings._ossRemoteUrl || bridged.content || '').trim();
            const display = String(bridged.content || '').trim();
            applyCompletion(
                buildCodexOssCanvasCompletion({
                    settings,
                    ossPack: {
                        displayUrls: [display],
                        remoteUrls: [remote],
                        generatedImages: [
                            {
                                id: `${taskId}_0`,
                                thumbUrl: display,
                                fullUrl: remote || display,
                                createdAt: Date.now(),
                            },
                        ],
                        ossSettings: bridged.settings,
                    },
                    ratio,
                    storedResolution,
                    background,
                    worker,
                    startedAt,
                }),
            );
            return;
        }

        const assetId = String(
            bridged._contentAssetId || bridged.settings._contentAssetId || bridged.settings._assetId || taskId,
        );
        applyCompletion(
            buildCodexLocalCanvasCompletion({
                settings,
                bridged,
                assetId,
                ratio,
                storedResolution,
                background,
                worker,
                taskId,
                startedAt,
            }),
        );
    } catch (error) {
        const message = codexImageErrorMessage(error);
        updateNode(node.id, {
            isGenerating: false,
            errorMsg: message,
            settings: {
                ...settings,
                isGenerating: false,
                progress: 0,
                error: message,
                codexStatus: '生成失败',
            },
        });
        setHistory((prev) =>
            prev.map((item) =>
                item.id === taskId
                    ? { ...item, status: 'failed', progress: 0, errorMsg: message, durationMs: Date.now() - startedAt }
                    : item,
            ),
        );
    }
}
