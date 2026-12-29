export type LocalGenerationSettings = {
    localImageGenerationMode?: string;
    localVideoGenerationMode?: string;
    localFaceOptimization?: boolean;
    localGenerateAudio?: boolean;
};

/** UI and IPC share defaults, including existing providers whose saved protocol lacks these fields. */
export function getLocalGenerationOptions(model: string, settings: LocalGenerationSettings = {}) {
    if (['qwen-image-2.1', 'qwen-image-2.1-turbo', 'moss-image'].includes(model)) return { generationMode: 'standard', faceOptimizationEnabled: false };
    if (model === 'h3') return {
        generationMode: settings.localVideoGenerationMode === 'standard' ? 'standard' : 'fast',
        generateAudio: settings.localGenerateAudio !== false,
    };
    return {
        generationMode: ['fast', 'high'].includes(settings.localImageGenerationMode || '')
            ? settings.localImageGenerationMode! : 'standard',
        faceOptimizationEnabled: settings.localFaceOptimization === true,
    };
}

export function validateLocalImageReferences(model: string, count: number, hasMask = false): void {
    if (model === 'moss-image' && (count > 0 || hasMask)) throw new Error('MOSS Image 当前工作流仅支持文生图，请断开参考图；图片编辑请选择 Qwen Image 2.1 或 Turbo');
    const limit = model.startsWith('qwen-image-2.1') ? 10 : 2;
    if (count > limit) throw new Error(`本地 ${model.startsWith('qwen-image-2.1') ? 'Qwen' : 'Flux'} 最多支持 ${limit} 张参考图`);
}
