import {
    buildSeedanceSdolsArkResolutionFields,
    buildSeedanceVolcArkResolutionFields,
    getSeedanceArkContentsGenerationsPath,
    isSeedance15ProModel,
    isSeedance20ArkOfficialModel,
    isSeedance25ArkOfficialModel,
    isSeedance25SdolsModel,
    isSeedance26SdolsModel,
    isSeedanceSdolsUnifiedModel,
    normalizeSdolsUnifiedModelName,
    normalizeSeedanceSdolsUiResolution,
    normalizeSeedanceVideoDuration,
    supportsSeedanceStartEndFrames,
} from '../../config/api.constants';
import {
    assertSeedance25WorkflowInputs, resolveSeedance25WorkflowMode, seedance25WorkflowConstraints,
    seedance25WorkflowPrompt, type Seedance25WorkflowMode,
} from '../../utils/seedance25Workflow';

export type SeedanceArkRequestPlan = {
    seedanceDuration: string;
    isSeedance25AdaptiveDuration: boolean;
    durationInt: number;
    resolutionStr: string;
    ratioStr: string;
    baseModelId: string;
    isSeedance20MultiMaterial: boolean;
    isLiteT2v: boolean;
    supportsFrames: boolean;
    endpoint: string;
    workflowMode?: Seedance25WorkflowMode;
};

/** 方舟 Seedance / sdols：官方本地方舟代理 /api/v3/...；第三方 API：/seedance/v3/... */
export function planSeedanceArkRequest(params: {
    currentModel: string;
    durationSetting?: string;
    resolutionSetting: string;
    ratio: string;
    baseUrl: string;
    settings?: Record<string, unknown>;
}): SeedanceArkRequestPlan {
    const seedanceDuration = normalizeSeedanceVideoDuration(params.currentModel, params.durationSetting);
    const isSeedance25AdaptiveDuration =
        (isSeedance25SdolsModel(params.currentModel) || isSeedance26SdolsModel(params.currentModel) || isSeedance25ArkOfficialModel(params.currentModel) || isSeedance20ArkOfficialModel(params.currentModel)) &&
        (seedanceDuration === '自适应' || seedanceDuration === '-1' || /^auto$/i.test(seedanceDuration));
    const durationInt = isSeedance25AdaptiveDuration
        ? -1
        : parseInt(seedanceDuration.replace(/s$/i, ''), 10) || 5;
    const resolutionStr = normalizeSeedanceSdolsUiResolution(params.resolutionSetting, params.currentModel);
    const ratioStr = params.ratio && params.ratio !== 'Auto' ? params.ratio : 'adaptive';
    const baseModelId = params.currentModel.replace(/-api$/, '');
    return {
        seedanceDuration,
        isSeedance25AdaptiveDuration,
        durationInt,
        resolutionStr,
        ratioStr,
        baseModelId,
        isSeedance20MultiMaterial:
            isSeedanceSdolsUnifiedModel(baseModelId) || isSeedance20ArkOfficialModel(baseModelId) || isSeedance25ArkOfficialModel(baseModelId),
        isLiteT2v: baseModelId === 'seedance-1-0-lite-t2v',
        supportsFrames: supportsSeedanceStartEndFrames(params.currentModel),
        endpoint: `${params.baseUrl}${getSeedanceArkContentsGenerationsPath(params.currentModel)}`,
        workflowMode: isSeedance25SdolsModel(params.currentModel) || isSeedance26SdolsModel(params.currentModel) || isSeedance25ArkOfficialModel(params.currentModel)
            ? resolveSeedance25WorkflowMode(params.settings) : undefined,
    };
}

export function getSeedanceArkDurationBounds(params: {
    currentModel: string;
    isSeedance20MultiMaterial: boolean;
    baseModelId: string;
}): { min: number; max: number } {
    return {
        min: params.isSeedance20MultiMaterial ? 4 : params.baseModelId === 'seedance-1.5-pro' ? 4 : 2,
        // Seedance 2.5 / 2.6：4~30 或 -1（自适应）；2.0 多素材：4~15；其余 1.x：至多 12
        max: (isSeedance25SdolsModel(params.currentModel) || isSeedance26SdolsModel(params.currentModel) || isSeedance25ArkOfficialModel(params.currentModel))
            ? 30
            : params.isSeedance20MultiMaterial
              ? 15
              : 12,
    };
}

function contentHasRole(
    content: Array<Record<string, unknown>>,
    roles: readonly string[],
    extraType?: string,
): boolean {
    return content.some((item) => {
        const role = String((item as { role?: string }).role || '');
        return roles.includes(role) || (extraType != null && item.type === extraType);
    });
}

/**
 * 仅组 Ark contents JSON。不接收画布 setter / generate()；
 * 参考视频时长校验与首尾帧失败写回仍由装配层处理。
 */
export function buildSeedanceArkContentsPayload(params: {
    currentModel: string;
    configModelName?: string;
    configId?: string;
    content: Array<Record<string, unknown>>;
    ratioStr: string;
    durationInt: number;
    isSeedance25AdaptiveDuration: boolean;
    resolutionStr: string;
    isSeedance20MultiMaterial: boolean;
    generateAudio: boolean;
    outputFormat?: string;
    baseModelId: string;
    workflowMode?: Seedance25WorkflowMode;
}): Record<string, unknown> {
    const bounds = getSeedanceArkDurationBounds(params);
    const is25 = isSeedance25SdolsModel(params.currentModel) || isSeedance26SdolsModel(params.currentModel) || isSeedance25ArkOfficialModel(params.currentModel);
    const seedance25FramesAdaptive =
        (isSeedance25SdolsModel(params.currentModel) || isSeedance26SdolsModel(params.currentModel) || isSeedance25ArkOfficialModel(params.currentModel)) &&
        contentHasRole(params.content, ['first_frame', 'last_frame']);
    const workflowMode = seedance25FramesAdaptive ? 'frames' : params.workflowMode || 'auto';
    const counts = {
        images: params.content.filter((item) => item.type === 'image_url').length,
        videos: params.content.filter((item) => item.type === 'video_url').length,
        audios: params.content.filter((item) => item.type === 'audio_url').length,
    };
    if (is25) {
        assertSeedance25WorkflowInputs(workflowMode, counts);
        if (workflowMode === 'frames' && (
            params.content.filter((item) => item.role === 'first_frame').length !== 1 ||
            params.content.some((item) => item.type === 'image_url' && item.role !== 'first_frame' && item.role !== 'last_frame')
        )) throw new Error('Seedance 2.5 首尾帧需要先指定首帧，不能混入全能参考图片');
    }
    const constraints = seedance25WorkflowConstraints(workflowMode, counts.videos > 0);
    const content = is25 ? params.content.filter((item) => item.type !== 'text' || String(item.text || '').trim()).map((item) =>
        item.type === 'text' ? { ...item, text: seedance25WorkflowPrompt(String(item.text || ''), workflowMode) } : item,
    ) : params.content;
    if (is25 && (workflowMode === 'edit' || workflowMode === 'extend') && !content.some((item) => item.type === 'text')) {
        seedance25WorkflowPrompt('', workflowMode);
    }
    const seedanceResolutionFields = isSeedanceSdolsUnifiedModel(params.currentModel)
        ? buildSeedanceSdolsArkResolutionFields(params.resolutionStr, params.currentModel)
        : buildSeedanceVolcArkResolutionFields(params.resolutionStr, params.currentModel);
    const seedancePayload: Record<string, unknown> = {
        model: isSeedanceSdolsUnifiedModel(params.currentModel)
            ? normalizeSdolsUnifiedModelName(params.configModelName, params.configId)
            : (params.configModelName || (is25 ? 'doubao-seedance-2-5-260628' : 'doubao-seedance-1-5-pro-251215')),
        content,
        ratio: is25 && constraints.inheritRatio ? 'adaptive' : params.ratioStr,
        duration: (is25 && constraints.inheritDuration) || params.isSeedance25AdaptiveDuration
            ? -1
            : Math.min(bounds.max, Math.max(bounds.min, params.durationInt)),
        ...seedanceResolutionFields,
        watermark: false,
    };
    if (isSeedance15ProModel(params.currentModel) || params.isSeedance20MultiMaterial) {
        // 官方字段 generate_audio（boolean，默认 true）；第三方 /seedance/v3 与方舟 JSON 一致
        seedancePayload.generate_audio = params.generateAudio;
    }
    if (isSeedance25SdolsModel(params.currentModel) || isSeedance26SdolsModel(params.currentModel) || isSeedance25ArkOfficialModel(params.currentModel)) {
        if (workflowMode !== 'frames' && counts.images + counts.videos + counts.audios > 0) {
            seedancePayload.omni_reference_task_type = workflowMode;
        }
        const outFmt = String(params.outputFormat || 'mp4').trim().toLowerCase();
        seedancePayload.output_format = outFmt === 'mov' ? 'mov' : 'mp4';
        // Seedance 2.5 / 2.6 API：始终带官方 generate_audio，避免 2.0 多模态条件变更后漏发
        seedancePayload.generate_audio = params.generateAudio;
    }
    return seedancePayload;
}
