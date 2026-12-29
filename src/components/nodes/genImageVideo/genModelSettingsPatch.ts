import type { CanvasNode } from '../../../types';
import { getCustomModelConfig } from '../../../config/customModelTemplates';
import { resolveCustomVideoControls } from '../../../config/customVideoControls';
import { getJimengCanvasModel } from '../../../utils/jimengCanvasModels';
import { isJimengCliVideoModel } from '../../../utils/jimengCliUrl';
import { getDurationsForModel, getResolutionsForModel, supportsStartEndFrames,
    isMiniMaxH3Model, isMetasoVideoModel, isMiniMaxH3MaxFalModel,
    METASO_HAPPYWAN_MODEL,
} from '../../../config/api.constants';
import {
    isMiniMaxH3MaxFalCameraEnabled,
    MINIMAX_H3_MAX_FAL_CAMERA_RESOLUTIONS,
    MINIMAX_H3_MAX_FAL_LIPSYNC_RESOLUTIONS,
    MINIMAX_H3_MAX_FAL_REF_DIRECTOR_RESOLUTIONS,
    MINIMAX_H3_MAX_FAL_REFRAME_RESOLUTIONS,
    isMiniMaxH3MaxFalLipSyncEnabled,
    isMiniMaxH3MaxFalReferenceDirectorEnabled,
    isMiniMaxH3MaxFalReframeEnabled,
} from '../../../utils/minimaxH3MaxFal';

/** 只计算兼容修正；有效参数和与模型无关的设置保持原样。 */
export function genModelSettingsPatch(node: CanvasNode, currentModel: string) {
    const settings = node.settings || {};
    const patch: Partial<NonNullable<CanvasNode['settings']>> = {};
    const canvasModel = getJimengCanvasModel(currentModel);
    if (canvasModel) {
        if (!canvasModel.resolutions.includes(String(settings.resolution || ''))) patch.resolution = canvasModel.resolutions[0];
        if (!canvasModel.ratios.includes(String(settings.ratio || ''))) patch.ratio = canvasModel.type === 'Image' ? '1:1' : '16:9';
    }
    const model = String(settings.model || '').trim();
    if (currentModel === 'jimeng-cli-5.0-pro' && String(settings.resolution || '').toUpperCase() === '1K') {
        patch.resolution = '1.5K';
    }
    if (model === 'jimeng-cli-seedance2.0-mini') patch.model = 'jimeng-cli-seedance2.0mini';
    if (node.type === 'gen-video') {
        const localH3 = getCustomModelConfig(currentModel)?.localComfy?.model === 'h3';
        const custom = getCustomModelConfig(currentModel);
        if (custom?.customProtocol && !custom.localComfy) {
            const controls = resolveCustomVideoControls(custom.customProtocol, settings);
            if (controls.options.length && settings.veoFramesMode !== (controls.mode !== 'reference')) patch.veoFramesMode = controls.mode !== 'reference';
        }
        if (!isMiniMaxH3MaxFalModel(currentModel)) {
            if (settings.h3MaxFalCameraControls) patch.h3MaxFalCameraControls = false;
            if (settings.h3MaxFalTurbo) patch.h3MaxFalTurbo = false;
            if (settings.h3MaxFalDirector) patch.h3MaxFalDirector = false;
            if (settings.h3MaxFalLipSync) patch.h3MaxFalLipSync = false;
            if (settings.h3MaxFalReframe) patch.h3MaxFalReframe = false;
            if (settings.h3MaxFalReferenceDirector) patch.h3MaxFalReferenceDirector = false;
        }
        if (settings.veoFramesMode && !supportsStartEndFrames(currentModel)) patch.veoFramesMode = false;
        if (localH3 || isJimengCliVideoModel(currentModel) || isMiniMaxH3Model(currentModel) || isMetasoVideoModel(currentModel) || isMiniMaxH3MaxFalModel(currentModel)) {
            const resolutions = isMiniMaxH3MaxFalLipSyncEnabled(settings)
                ? [...MINIMAX_H3_MAX_FAL_LIPSYNC_RESOLUTIONS]
                : isMiniMaxH3MaxFalCameraEnabled(settings)
                  ? [...MINIMAX_H3_MAX_FAL_CAMERA_RESOLUTIONS]
                  : isMiniMaxH3MaxFalReframeEnabled(settings)
                    ? [...MINIMAX_H3_MAX_FAL_REFRAME_RESOLUTIONS]
                    : isMiniMaxH3MaxFalReferenceDirectorEnabled(settings)
                      ? [...MINIMAX_H3_MAX_FAL_REF_DIRECTOR_RESOLUTIONS]
                      : getResolutionsForModel(currentModel);
            const duration = String(settings.duration || ''), resolution = String(settings.resolution || '');
            const nextResolution = currentModel === METASO_HAPPYWAN_MODEL.id
                ? resolutions.find(value => value === resolution.toLowerCase()) || '720p'
                : resolution && resolutions.includes(resolution) ? resolution : localH3 ? '720P' : resolutions[0] || '2K';
            const durations = getDurationsForModel(
                currentModel,
                isMetasoVideoModel(currentModel) ? String(nextResolution || resolution) : undefined,
            );
            const nextDuration = duration && durations.includes(duration) ? duration : durations.includes('5s') ? '5s' : durations[0] || '5s';
            if (duration !== nextDuration && (duration || !isJimengCliVideoModel(currentModel))) patch.duration = nextDuration;
            if (resolution !== nextResolution && (resolution || !isJimengCliVideoModel(currentModel))) patch.resolution = nextResolution;
        }
    }
    return Object.keys(patch).length ? patch : null;
}
