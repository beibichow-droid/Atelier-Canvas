import type { ToolboxRunContext } from './toolboxService';
import { imageOutput, layersOutput, originalBlob, type ToolboxOutput } from './toolboxArtifacts';

export async function prepareNativeTool(id: string, p: Record<string, unknown>, c: ToolboxRunContext): Promise<(task: string) => Promise<ToolboxOutput>> {
    if (id === 'media-download') {
        const runtime = await import('../mediaDownload/mediaDownload');
        const health = await runtime.mediaDownloadHealth(); if (!health.ready) throw new Error(health.message);
        const url = String(p.url); if (!/^https?:\/\//i.test(url)) throw new Error('请输入用户提供的HTTP分享链接');
        if (!p.format) throw new Error('先 inspect 获取真实格式，再指定 format 下载');
        const { ensureCacheRootReadyForWrite, localCacheManager } = await import('../../hooks/useCacheDirectory');
        await ensureCacheRootReadyForWrite(); const root = localCacheManager.getDirectoryPathTauri()?.trim(); if (!root) throw new Error('请先配置本地缓存目录');
        return async task => {
            c.remoteTask(task);
            const probe = await runtime.mediaDownloadParse(url, `${task}-probe`);
            if (!probe.formats.some(f => f.id === p.format)) throw new Error('所选格式不在该媒体的可用目录中，请重新 inspect');
            return runtime.storeMediaDownload(await runtime.mediaDownloadCreate(probe.url || url, String(p.format), root, task));
        };
    }
    const source = await c.image(Number(p.source)), blob = await originalBlob(source);
    const { localModelCommand } = await import('../../services/localModels');
    const status = await localModelCommand<import('../../services/localModels').LocalModelStatus>('local_models_status', { providerId: `atelier-${id}` });
    const taskOptions = (task: string) => ({ taskId: task, nodeId: task, isCurrent: () => true, onProgress: c.progress });
    if (id === 'image-wash') {
        const logic = await import('../imageWash/imageWash');
        const problem = logic.washUnavailable(status); if (problem) throw new Error(problem);
        if (!status.root || !status.imageWashMissingFiles || status.imageWashMissingFiles.length) throw new Error('质感增强模型未安装完整，请先在工具页安装');
        const options = { style: (p.style || 'natural') as import('../imageWash/imageWash').WashStyle, intensity: Number(p.intensity ?? .5) };
        return async task => imageOutput(await logic.runWashImage(logic.DEFAULT_WASH_CONFIG, new File([blob], source.name, { type: blob.type }), options, taskOptions(task)), task);
    }
    if (id === 'image-upscale') {
        const logic = await import('../imageUpscale/imageUpscale');
        const options = { ...logic.UPSCALE_DEFAULTS, ...p.options as object };
        logic.upscaleTarget(source.width, source.height, options.scale);
        const problem = logic.upscaleUnavailable(status); if (problem) throw new Error(problem);
        const creative = options.engine === 'creative' && options.optimization !== 'poster' && options.creativity > -10;
        const modelFiles = [`upscale_models/${options.upscaler === 'anime' ? 'RealESRGAN_x4plus_anime_6B.pth' : 'RealESRGAN_x4plus.pth'}`, ...(creative ? [options.model === 'klein4b' ? 'diffusion_models/flux-2-klein-4b-Q4_K_M.gguf' : 'diffusion_models/flux-2-klein-9b-Q4_K_M.gguf', options.model === 'klein4b' ? 'text_encoders/Qwen3-4B-Q4_K_M.gguf' : 'text_encoders/qwen_3_8b_fp8mixed.safetensors', 'vae/flux2-vae.safetensors'] : [])];
        const cached = !creative && status.imageUpscaleVulkanReady || !status.imageUpscaleMissingFiles?.length && modelFiles.every(name => status.imageUpscaleModels?.includes(name));
        if (!cached) throw new Error('所选放大模型未缓存完整，请先在工具页完成安装');
        return async task => imageOutput(await logic.runUpscale(new File([blob], source.name, { type: blob.type }), options, taskOptions(task)), task);
    }
    if (id === 'see-through') {
        const { SEE_THROUGH_CONFIG, DEFAULT_SEE_THROUGH } = await import('../seeThrough/seeThrough');
        const options = { ...DEFAULT_SEE_THROUGH, ...p };
        if (status.seeThroughMissingFiles === undefined || status.seeThroughMissingFiles.length || !status.seeThroughModels?.includes(options.lowVram ? 'nf4' : 'bf16')) throw new Error('所选 See-through 模型未安装完整，请先在工具页安装');
        const { runCharacterLocal } = await import('../seeThrough/seeThroughRuntime');
        return async task => layersOutput(await runCharacterLocal(SEE_THROUGH_CONFIG, blob, options, taskOptions(task)), task);
    }
    throw new Error(`没有原生执行器：${id}`);
}
