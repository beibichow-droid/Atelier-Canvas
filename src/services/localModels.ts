import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { ApiConfig } from '../config/api.types';
import { isTauri } from '@tauri-apps/api/core';
import { isElectronNativeShell } from '../utils/tauriProxy';
import { validateLocalImageReferences } from '../utils/localGenerationOptions';
import { beginLiveGenerationPoll, endLiveGenerationPoll, isPollingCancelledForTask, isPollingCancelledForNode, isStaleGenerationTask } from '../hooks/useGeneration/generationTaskLifecycle';

export interface LocalImageModelStatus {
    id: 'qwen-image-2.1' | 'qwen-image-2.1-turbo' | 'moss-image';
    label: string; diffusion: string; encoder: string; vae: string; missingFiles: string[];
}

export interface LocalModelStatus {
    root: string; version: string; state: 'unconfigured' | 'stopped' | 'starting' | 'ready' | 'busy';
    backend?: 'auto' | 'cuda' | 'rocm' | 'vulkan'; python?: string;
    imageModelSource?: string; imageModels?: LocalImageModelStatus[]; imageModelsError?: string | null;
    imageWashMissingFiles?: string[]; imageWashError?: string | null;
    imageWashCacheRoot?: string;
    imageUpscaleMissingFiles?: string[];
    seeThroughMissingFiles?: string[];
    seeThroughCacheRoot?: string;
    seeThroughModels?: string[];
    imageUpscaleCreativeMissingFiles?: string[];
    imageUpscaleCacheRoot?: string;
    imageUpscaleModels?: string[];
    imageUpscaleCreativeSupported?: boolean;
    imageUpscaleVulkanReady?: boolean;
    port: number | null; logs: string[]; missingFiles: string[]; pendingTasks: number; h3MissingFiles?: string[]; lowVram?: boolean;
    hardware: { backend?: 'auto' | 'cuda' | 'rocm' | 'vulkan'; gpuName: string; vramMib: number; freeVramMib: number; ramGib: number; driver: string; error?: string };
}

export function localModelCommand<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (!isTauri() || isElectronNativeShell()) return Promise.reject(new Error('本地模型运行管理需要画布 Tauri 桌面版，请更新并打开桌面程序'));
    return invoke<T>(command, args).catch((error) => { throw new Error(typeof error === 'string' ? error : String(error)); });
}

/** 返回现有通用媒体协议的响应，后续节点更新、历史保存和媒体落盘继续复用原流程。 */
export async function localComfyResponse(config: ApiConfig, payload: FormData | Record<string, unknown>, options: {
    taskId: string; nodeId: string; onProgress: (progress: number, message?: string) => void; isCurrent?: () => boolean;
}): Promise<Response> {
    if (!config.localComfy || payload instanceof FormData) throw new Error('本地模型配置无效');
    if (['qwen-image-2.1', 'qwen-image-2.1-turbo', 'moss-image'].includes(config.localComfy.model || '')) {
        validateLocalImageReferences(config.localComfy.model!, Array.isArray(payload.images) ? payload.images.length : 0, !!payload.mask);
    }
    const { taskId, nodeId, onProgress } = options;
    const invalidated = () => options.isCurrent?.() === false || isPollingCancelledForTask(taskId) || isPollingCancelledForNode(nodeId) || isStaleGenerationTask(nodeId, taskId);
    let cancelled = invalidated();
    if (cancelled) throw new Error('已取消本地生成');
    if (!isTauri() || isElectronNativeShell()) throw new Error('本地模型生成需要画布 Tauri 桌面版');
    const cancel = () => { void localModelCommand('local_models_cancel', { requestId: taskId }).catch(() => {}); };
    const onCancel = (event: Event) => {
        const detail = (event as CustomEvent<{ taskId?: string; nodeId?: string }>).detail;
        if (detail?.taskId === taskId || detail?.nodeId === nodeId) { cancelled = true; cancel(); }
    };
    const unlisten = await listen<{ requestId: string; progress: number; message?: string }>('local-model-progress', ({ payload }) => {
        if (payload.requestId === taskId && !cancelled && !invalidated()) { if (payload.message) onProgress(payload.progress, payload.message); else onProgress(payload.progress); }
    });
    window.addEventListener('cancelPolling', onCancel);
    // Repeat only a cancellation, never a submission. This covers IPC registration races.
    const cancelTimer = setInterval(() => { if (invalidated()) cancelled = true; if (cancelled) cancel(); }, 1000);
    beginLiveGenerationPoll(taskId);
    try {
        if (invalidated()) throw new Error('已取消本地生成');
        const seed = Number(payload.seed);
        const result = await localModelCommand('local_models_generate', { request: {
            providerId: config.localComfy.providerId, requestId: taskId,
            prompt: String(payload.prompt || ''), images: Array.isArray(payload.images) ? payload.images : [],
            ratio: String(payload.ratio || '1:1'), resolution: String(payload.resolution || '1K'),
            model: config.localComfy.model || 'flux', mode: String(payload.mode || ''),
            duration: payload.duration == null ? null : Number(payload.duration),
            generationMode: typeof payload.generationMode === 'string' ? payload.generationMode : null,
            faceOptimizationEnabled: payload.faceOptimizationEnabled === true,
            generateAudio: payload.generateAudio !== false,
            mask: typeof payload.mask === 'string' && payload.mask ? payload.mask : null,
            ...(config.localComfy.model === 'image-wash' ? { imageEnhancement: payload.imageEnhancement } : {}),
            ...(config.localComfy.model === 'image-upscale' ? { imageUpscale: payload.imageUpscale } : {}),
            ...(config.localComfy.model === 'see-through' ? { seeThrough: payload.seeThrough } : {}),
            seed: payload.seed != null && Number.isSafeInteger(seed) && seed >= 0 ? seed : null,
        } });
        if (cancelled || invalidated()) throw new Error('已取消本地生成');
        return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } });
    } finally {
        clearInterval(cancelTimer); unlisten(); window.removeEventListener('cancelPolling', onCancel); endLiveGenerationPoll(taskId);
    }
}
